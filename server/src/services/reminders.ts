/**
 * The reminder scheduler and dispatcher (`functional/05-reminders.md`,
 * `architecture/09-reminders-and-push.md` § Materialized schedule, § Dispatch loop).
 *
 * Two entry points and one guarantee:
 *
 * - {@link recomputeSchedule} materializes, per enabled installation, one row per milestone day
 *   with the UTC instant of 08:00 local. It is the *only* way schedule rows are created, so every
 *   trigger listed in `architecture/09` — subscribe, enable, time-zone change, project create,
 *   project edit, import apply — converges on the same reconciliation.
 * - {@link dispatchDueReminders} is the 60 s job body. It reads `pending` rows whose instant has
 *   arrived and moves each to a terminal state.
 *
 * The guarantee is at most one notification per installation per milestone, across project edits,
 * time-zone changes and restarts. It holds because `sent` and `failed` are terminal *rows*:
 * recomputation deletes and rewrites `pending`/`suppressed` rows only, and never resurrects or
 * removes a terminal one. Timing luck is not part of it.
 *
 * The dispatcher has no access to snapshot state anywhere — no repository call here can reach the
 * `snapshots` table — which is what structurally satisfies `functional/05`
 * § Snapshot-independent ritual rather than leaving it to a reviewer's vigilance.
 */

import { DateTime, IANAZone } from 'luxon';
import { dateForProjectDay, milestoneDays, type DateString } from '@ravifi/shared';
import { REMINDER_DISPATCH_INTERVAL_MS, setReminderDispatch } from '../jobs.js';
import { MILESTONE_PUSH_TTL_SECONDS, buildMilestonePayload } from '../push/payload.js';
import type { DueReminder, ReminderState } from '../repositories/index.js';
import type { Deps } from '../types.js';

/** Local delivery hour of `functional/05` § Delivery time and local time. */
export const REMINDER_LOCAL_HOUR = 8;

/** Rows examined per dispatch tick; a bound, not a schedule. */
export const DISPATCH_BATCH_LIMIT = 100;

/** After this many failed attempts the row is abandoned (`architecture/09` § Dispatch loop). */
export const MAX_DISPATCH_ATTEMPTS = 5;

/**
 * The no-catch-up ceiling: a due row that ages this far past its instant is abandoned rather than
 * delivered late (`functional/05` § Project changes).
 */
export const DELIVERY_WINDOW_MS = 12 * 60 * 60 * 1000;

/** States recomputation is allowed to rewrite. `sent` and `failed` are deliberately absent. */
const PROVISIONAL_STATES = ['pending', 'suppressed'] as const satisfies readonly ReminderState[];

export function isValidTimeZone(timeZone: string): boolean {
  return IANAZone.isValidZone(timeZone);
}

/**
 * The UTC instant of 08:00 local on `targetDate` in `timeZone`.
 *
 * Ambiguous and skipped local times (DST transitions) resolve to luxon's default forward shift.
 * The result is stored, so a later read never re-derives it and a tzdata update cannot silently
 * move an already-scheduled notification (`architecture/09` § Materialized schedule).
 *
 * @throws RangeError when the zone or the date cannot be resolved; callers validate the zone at
 * the point a user supplies it, so reaching this is a defect rather than a domain failure.
 */
export function computeDueAt(targetDate: DateString, timeZone: string): string {
  const local = DateTime.fromISO(`${targetDate}T${String(REMINDER_LOCAL_HOUR).padStart(2, '0')}:00:00`, {
    zone: timeZone,
  });
  if (!local.isValid) {
    throw new RangeError(`cannot resolve 08:00 local on ${targetDate} in ${timeZone}`);
  }
  const iso = local.toUTC().toISO({ suppressMilliseconds: false });
  if (iso === null) throw new RangeError(`cannot format the due instant for ${targetDate}`);
  return iso;
}

/**
 * Reconcile every installation of one account against the project calendar.
 *
 * The single entry point of `architecture/09` § Materialized schedule. Cheap and idempotent by
 * design: callers do not decide what changed, they just say whose schedule may have moved.
 */
export function recomputeSchedule(deps: Deps, accountId: string): void {
  const project = deps.repos.projects.findByAccountId(accountId);
  const nowIso = deps.clock.nowIso();

  deps.withTransaction(() => {
    for (const subscription of deps.repos.pushSubscriptions.listByAccount(accountId)) {
      if (!subscription.enabled) {
        // A disabled installation keeps no future work (`architecture/09` § Materialized schedule).
        deps.repos.reminderSchedule.deleteByStates(subscription.id, ['pending']);
        continue;
      }

      if (!isValidTimeZone(subscription.timeZone)) {
        // Never abandon the whole account for one installation reporting an unusable zone.
        deps.logger.warn(
          { subscriptionId: subscription.id, timeZone: subscription.timeZone },
          'skipping reminder recomputation for an unresolvable time zone',
        );
        continue;
      }

      const terminalDays = new Set(
        deps.repos.reminderSchedule
          .listBySubscription(subscription.id)
          .filter((row) => row.state === 'sent' || row.state === 'failed')
          .map((row) => row.milestoneDay),
      );

      // Everything still provisional is rewritten from scratch, which is also how a milestone that
      // left the range disappears. Terminal rows survive untouched.
      deps.repos.reminderSchedule.deleteByStates(subscription.id, PROVISIONAL_STATES);
      if (!project) continue;

      for (const milestoneDay of milestoneDays(project.durationDays)) {
        if (terminalDays.has(milestoneDay)) continue;
        const targetDate = dateForProjectDay(milestoneDay, project);
        const dueAt = computeDueAt(targetDate, subscription.timeZone);
        // A recomputed instant that has already passed is never delivered late.
        const state: ReminderState = dueAt <= nowIso ? 'suppressed' : 'pending';
        deps.repos.reminderSchedule.upsert(subscription.id, {
          milestoneDay,
          targetDate,
          dueAt,
          state,
        });
      }
    }
  });
}

/** `2^attempts` ticks of silence after a retryable failure (`architecture/09` § Dispatch loop). */
function isBackingOff(row: DueReminder, nowMs: number): boolean {
  if (row.attempts === 0) return false;
  const lastAttemptMs = Date.parse(row.updatedAt);
  if (Number.isNaN(lastAttemptMs)) return false;
  return nowMs < lastAttemptMs + 2 ** row.attempts * REMINDER_DISPATCH_INTERVAL_MS;
}

/** Past the twelve-hour ceiling the same-day ritual is over; the row is abandoned. */
function isExpired(row: DueReminder, nowMs: number): boolean {
  return nowMs > Date.parse(row.dueAt) + DELIVERY_WINDOW_MS;
}

/**
 * The `reminder-dispatch` job body (`architecture/05-server-runtime.md` § Background jobs).
 *
 * Deliveries are attempted one row at a time and each outcome is a single-row write, so a crash
 * mid-tick costs at most one in-flight attempt and never a duplicate `sent`.
 */
export async function dispatchDueReminders(deps: Deps): Promise<void> {
  const nowIso = deps.clock.nowIso();
  const nowMs = deps.clock.now().getTime();
  const due = deps.repos.reminderSchedule.listPendingDue(nowIso, DISPATCH_BATCH_LIMIT);

  for (const row of due) {
    if (isBackingOff(row, nowMs)) continue;

    if (isExpired(row, nowMs)) {
      deps.repos.reminderSchedule.updateState(row.subscriptionId, row.id, { state: 'failed' });
      continue;
    }

    const result = await deps.push.send({
      endpoint: row.endpoint,
      keys: { p256dh: row.p256dhKey, auth: row.authKey },
      payload: buildMilestonePayload(row.milestoneDay, row.targetDate),
      ttlSeconds: MILESTONE_PUSH_TTL_SECONDS,
    });

    if (result.ok) {
      deps.repos.reminderSchedule.updateState(row.subscriptionId, row.id, {
        state: 'sent',
        sentAt: deps.clock.nowIso(),
      });
      deps.repos.pushSubscriptions.update(row.accountId, row.subscriptionId, {
        failureCount: 0,
        lastErrorAt: null,
      });
      continue;
    }

    if (result.gone) {
      // The installation is gone: drop it, and its schedule rows with it.
      deps.repos.pushSubscriptions.deleteById(row.accountId, row.subscriptionId);
      deps.logger.info(
        { subscriptionId: row.subscriptionId, statusCode: result.statusCode },
        'push subscription pruned',
      );
      continue;
    }

    const attempts = row.attempts + 1;
    const exhausted = attempts >= MAX_DISPATCH_ATTEMPTS || isExpired(row, nowMs);
    deps.repos.reminderSchedule.updateState(row.subscriptionId, row.id, {
      state: exhausted ? 'failed' : 'pending',
      attempts,
    });

    const subscription = deps.repos.pushSubscriptions.findById(row.accountId, row.subscriptionId);
    if (subscription) {
      deps.repos.pushSubscriptions.update(row.accountId, row.subscriptionId, {
        failureCount: subscription.failureCount + 1,
        lastErrorAt: deps.clock.nowIso(),
      });
    }
  }
}

// The job runner's body is fixed by the foundation; this is the increment that fills it in.
setReminderDispatch(dispatchDueReminders);
