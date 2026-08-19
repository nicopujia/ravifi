/**
 * `reminder_schedule` — the materialized schedule of `architecture/09-reminders-and-push.md`
 * § Materialized schedule: one row per `(subscription_id, milestone_day)`, which is what makes
 * "at most one notification per installation per milestone" a property of the data.
 *
 * The state machine itself lives in the reminders service. This module moves rows and states; it
 * does not decide which transition is legal.
 */

import { optional, placeholders, requireRow, toSqlBoolean, type PrepareFn } from './sql.js';
import type { DateString } from '@ravifi/shared';
import type { Clock, IdGenerator } from '../types.js';

export type ReminderState = 'pending' | 'sent' | 'suppressed' | 'failed';

interface ReminderScheduleColumns {
  id: string;
  subscription_id: string;
  milestone_day: number;
  target_date: string;
  due_at: string;
  state: ReminderState;
  attempts: number;
  sent_at: string | null;
  updated_at: string;
}

interface DueReminderColumns extends ReminderScheduleColumns {
  account_id: string;
  endpoint: string;
  p256dh_key: string;
  auth_key: string;
  time_zone: string;
}

export interface ReminderScheduleRecord {
  id: string;
  subscriptionId: string;
  milestoneDay: number;
  /** Calendar date of the milestone. */
  targetDate: DateString;
  /** UTC instant of 08:00 local on `targetDate`, computed once and never re-derived. */
  dueAt: string;
  state: ReminderState;
  attempts: number;
  sentAt: string | null;
  updatedAt: string;
}

/** A due row joined to everything the dispatcher needs to send it. */
export interface DueReminder extends ReminderScheduleRecord {
  accountId: string;
  endpoint: string;
  p256dhKey: string;
  authKey: string;
  timeZone: string;
}

export interface ReminderUpsertInput {
  milestoneDay: number;
  targetDate: DateString;
  dueAt: string;
  state: ReminderState;
}

export interface ReminderStatePatch {
  state: ReminderState;
  attempts?: number;
  /** Explicitly `null` clears the column; omitted leaves it untouched. */
  sentAt?: string | null;
}

export interface ReminderScheduleRepository {
  /**
   * The dispatch loop's query (`architecture/09` § Dispatch loop): `pending` rows whose `due_at`
   * has passed, oldest first, capped per tick. Global by nature — the job has no account to scope
   * to — so it carries the owning account id out with every row for the caller's logging and for
   * the account-scoped writes that follow.
   */
  listPendingDue(nowIso: string, limit: number): DueReminder[];
  upsert(subscriptionId: string, input: ReminderUpsertInput): ReminderScheduleRecord;
  updateState(
    subscriptionId: string,
    scheduleId: string,
    patch: ReminderStatePatch,
  ): ReminderScheduleRecord | undefined;
  /** Recomputation drops rows that are still `pending`/`suppressed`; it never revives terminals. */
  deleteByStates(subscriptionId: string, states: readonly ReminderState[]): number;
  listBySubscription(subscriptionId: string): ReminderScheduleRecord[];
  deleteBySubscription(subscriptionId: string): number;
}

const COLUMNS = `id, subscription_id, milestone_day, target_date, due_at,
                 state, attempts, sent_at, updated_at`;

export function toReminderScheduleRecord(row: ReminderScheduleColumns): ReminderScheduleRecord {
  return {
    id: row.id,
    subscriptionId: row.subscription_id,
    milestoneDay: row.milestone_day,
    targetDate: row.target_date,
    dueAt: row.due_at,
    state: row.state,
    attempts: row.attempts,
    sentAt: row.sent_at,
    updatedAt: row.updated_at,
  };
}

function toDueReminder(row: DueReminderColumns): DueReminder {
  return {
    ...toReminderScheduleRecord(row),
    accountId: row.account_id,
    endpoint: row.endpoint,
    p256dhKey: row.p256dh_key,
    authKey: row.auth_key,
    timeZone: row.time_zone,
  };
}

export function createReminderScheduleRepository(
  prepare: PrepareFn,
  ids: IdGenerator,
  clock: Clock,
): ReminderScheduleRepository {
  function selectByMilestone(
    subscriptionId: string,
    milestoneDay: number,
  ): ReminderScheduleRecord | undefined {
    const row = prepare<ReminderScheduleColumns>(
      `SELECT ${COLUMNS}
         FROM reminder_schedule
        WHERE subscription_id = ? AND milestone_day = ?`,
    ).get(subscriptionId, milestoneDay);
    return row ? toReminderScheduleRecord(row) : undefined;
  }

  return {
    listPendingDue(nowIso, limit) {
      return prepare<DueReminderColumns>(
        `SELECT r.id, r.subscription_id, r.milestone_day, r.target_date, r.due_at,
                r.state, r.attempts, r.sent_at, r.updated_at,
                s.account_id, s.endpoint, s.p256dh_key, s.auth_key, s.time_zone
           FROM reminder_schedule r
           JOIN push_subscriptions s ON s.id = r.subscription_id
          WHERE r.state = 'pending' AND r.due_at <= ? AND s.enabled = 1
          ORDER BY r.due_at ASC
          LIMIT ?`,
      )
        .all(nowIso, limit)
        .map(toDueReminder);
    },

    upsert(subscriptionId, input) {
      const nowIso = clock.nowIso();
      prepare(
        `INSERT INTO reminder_schedule
           (id, subscription_id, milestone_day, target_date, due_at, state,
            attempts, sent_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?)
         ON CONFLICT(subscription_id, milestone_day) DO UPDATE SET
           target_date = excluded.target_date,
           due_at      = excluded.due_at,
           state       = excluded.state,
           updated_at  = excluded.updated_at`,
      ).run(
        ids.ulid(),
        subscriptionId,
        input.milestoneDay,
        input.targetDate,
        input.dueAt,
        input.state,
        nowIso,
      );
      return requireRow(selectByMilestone(subscriptionId, input.milestoneDay), 'reminder');
    },

    updateState(subscriptionId, scheduleId, patch) {
      const changes = prepare(
        `UPDATE reminder_schedule
            SET state      = ?,
                attempts   = COALESCE(?, attempts),
                sent_at    = CASE WHEN ? = 1 THEN ? ELSE sent_at END,
                updated_at = ?
          WHERE id = ? AND subscription_id = ?`,
      ).run(
        patch.state,
        optional(patch.attempts),
        toSqlBoolean(patch.sentAt !== undefined),
        patch.sentAt ?? null,
        clock.nowIso(),
        scheduleId,
        subscriptionId,
      ).changes;
      if (changes === 0) return undefined;
      const row = prepare<ReminderScheduleColumns>(
        `SELECT ${COLUMNS} FROM reminder_schedule WHERE id = ? AND subscription_id = ?`,
      ).get(scheduleId, subscriptionId);
      return row ? toReminderScheduleRecord(row) : undefined;
    },

    deleteByStates(subscriptionId, states) {
      if (states.length === 0) return 0;
      return prepare(
        `DELETE FROM reminder_schedule
          WHERE subscription_id = ? AND state IN (${placeholders(states.length)})`,
      ).run(subscriptionId, ...states).changes;
    },

    listBySubscription(subscriptionId) {
      return prepare<ReminderScheduleColumns>(
        `SELECT ${COLUMNS}
           FROM reminder_schedule
          WHERE subscription_id = ?
          ORDER BY milestone_day ASC`,
      )
        .all(subscriptionId)
        .map(toReminderScheduleRecord);
    },

    deleteBySubscription(subscriptionId) {
      return prepare('DELETE FROM reminder_schedule WHERE subscription_id = ?').run(subscriptionId)
        .changes;
    },
  };
}
