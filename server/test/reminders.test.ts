/**
 * The reminder schedule and its dispatch loop (`functional/05-reminders.md`,
 * `architecture/09-reminders-and-push.md`).
 *
 * The property under test is not "a notification goes out" but "at most one notification per
 * installation per milestone, at 08:00 local, never as catch-up" — so most of these assertions are
 * about rows that must *not* move: a `sent` row surviving a project edit, a recomputed past
 * instant that is suppressed rather than delivered, and a stale row that fails rather than fires.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { milestoneDays } from '@ravifi/shared';
import { createJobRunner, registerCoreJobs } from '../src/jobs.js';
import { createPushService } from '../src/services/push.js';
import {
  MAX_DISPATCH_ATTEMPTS,
  computeDueAt,
  dispatchDueReminders,
  recomputeSchedule,
} from '../src/services/reminders.js';
import type { PushSubscriptionRecord, ReminderScheduleRecord } from '../src/repositories/index.js';
import { createTestApp, seedAccount, seedProject, seedSnapshot, type TestApp } from './helpers/index.js';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    if (cleanup) await cleanup();
  }
});

async function makeApp(now?: string): Promise<TestApp> {
  const t = await createTestApp(now ? { now } : {});
  cleanups.push(() => t.cleanup());
  return t;
}

const ENDPOINT = 'https://push.example.test/send/installation-one';

/** Register an installation the way `PUT /api/push/subscriptions` does, then materialize. */
function subscribe(
  t: TestApp,
  accountId: string,
  options: { endpoint?: string; timeZone?: string } = {},
): PushSubscriptionRecord {
  const record = t.deps.repos.pushSubscriptions.upsertByEndpoint(accountId, {
    endpoint: options.endpoint ?? ENDPOINT,
    keys: { p256dh: 'p256dh-test-key', auth: 'auth-test-key' },
    timeZone: options.timeZone ?? 'Europe/Madrid',
  });
  recomputeSchedule(t.deps, accountId);
  return record;
}

function rowsOf(t: TestApp, subscriptionId: string): ReminderScheduleRecord[] {
  return t.deps.repos.reminderSchedule.listBySubscription(subscriptionId);
}

function rowFor(t: TestApp, subscriptionId: string, milestoneDay: number): ReminderScheduleRecord {
  const row = rowsOf(t, subscriptionId).find((candidate) => candidate.milestoneDay === milestoneDay);
  if (!row) throw new Error(`no reminder row for day ${String(milestoneDay)}`);
  return row;
}

/**
 * A project whose Day 50 is 2025-03-10, one installation in Madrid. Day 50 is therefore due at
 * 07:00Z (CET) and the fixture clock starts an hour before it.
 */
async function dueFixture(now = '2025-03-10T06:00:00.000Z'): Promise<{
  t: TestApp;
  accountId: string;
  subscription: PushSubscriptionRecord;
}> {
  const t = await makeApp(now);
  const account = await seedAccount(t);
  await seedProject(t, account.id, { startDate: '2025-01-20', durationDays: 100 });
  const subscription = subscribe(t, account.id);
  return { t, accountId: account.id, subscription };
}

describe('computeDueAt', () => {
  it('is 08:00 local expressed as a UTC instant, per zone and per season', () => {
    expect(computeDueAt('2025-03-10', 'Europe/Madrid')).toBe('2025-03-10T07:00:00.000Z');
    // Same wall time, but Madrid is on summer time in April.
    expect(computeDueAt('2025-04-10', 'Europe/Madrid')).toBe('2025-04-10T06:00:00.000Z');
    expect(computeDueAt('2025-04-10', 'America/New_York')).toBe('2025-04-10T12:00:00.000Z');
    expect(computeDueAt('2025-04-10', 'UTC')).toBe('2025-04-10T08:00:00.000Z');
  });
});

describe('recomputeSchedule', () => {
  it('materializes the twenty milestones of a thousand-day project', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    await seedProject(t, account.id, { startDate: '2025-01-01', durationDays: 1000 });
    const subscription = subscribe(t, account.id);

    const rows = rowsOf(t, subscription.id);
    expect(rows).toHaveLength(20);
    expect(rows.map((row) => row.milestoneDay)).toEqual(milestoneDays(1000));

    // Day N is the start date plus N - 1 days (`functional/05` § Schedule).
    expect(rowFor(t, subscription.id, 50).targetDate).toBe('2025-02-19');
    expect(rowFor(t, subscription.id, 100).targetDate).toBe('2025-04-10');
    expect(rowFor(t, subscription.id, 1000).targetDate).toBe('2027-09-27');
    expect(rowFor(t, subscription.id, 100).dueAt).toBe('2025-04-10T06:00:00.000Z');

    // The clock stands after Day 50's 08:00, so that one is suppressed rather than scheduled.
    expect(rowFor(t, subscription.id, 50).state).toBe('suppressed');
    expect(rowFor(t, subscription.id, 100).state).toBe('pending');
  });

  it('schedules nothing for a project shorter than one milestone', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    await seedProject(t, account.id, { startDate: '2025-06-01', durationDays: 49 });
    const subscription = subscribe(t, account.id);

    expect(rowsOf(t, subscription.id)).toHaveLength(0);
  });

  it('a shortened duration deletes future pending rows but never a sent one', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    await seedProject(t, account.id, { startDate: '2025-01-01', durationDays: 1000 });
    const subscription = subscribe(t, account.id);

    const day100 = rowFor(t, subscription.id, 100);
    t.deps.repos.reminderSchedule.updateState(subscription.id, day100.id, {
      state: 'sent',
      sentAt: '2025-04-10T06:00:01.000Z',
    });

    t.deps.repos.projects.update(account.id, { durationDays: 100 });
    recomputeSchedule(t.deps, account.id);

    const rows = rowsOf(t, subscription.id);
    expect(rows.map((row) => row.milestoneDay)).toEqual([50, 100]);
    // Day 150 and everything after it left the range.
    expect(rows.some((row) => row.milestoneDay === 150)).toBe(false);

    const survivor = rowFor(t, subscription.id, 100);
    expect(survivor.state).toBe('sent');
    expect(survivor.sentAt).toBe('2025-04-10T06:00:01.000Z');
    expect(survivor.id).toBe(day100.id);
  });

  it('a start-date change moves future target dates and instants', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    await seedProject(t, account.id, { startDate: '2025-01-01', durationDays: 200 });
    const subscription = subscribe(t, account.id);
    expect(rowFor(t, subscription.id, 100).targetDate).toBe('2025-04-10');

    t.deps.repos.projects.update(account.id, { startDate: '2025-01-11' });
    recomputeSchedule(t.deps, account.id);

    expect(rowFor(t, subscription.id, 100).targetDate).toBe('2025-04-20');
    expect(rowFor(t, subscription.id, 100).dueAt).toBe('2025-04-20T06:00:00.000Z');
  });

  it('a time-zone change moves due_at for that installation only', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    await seedProject(t, account.id, { startDate: '2025-01-01', durationDays: 200 });
    const madrid = subscribe(t, account.id);
    const other = subscribe(t, account.id, {
      endpoint: 'https://push.example.test/send/installation-two',
      timeZone: 'UTC',
    });
    expect(rowFor(t, madrid.id, 100).dueAt).toBe('2025-04-10T06:00:00.000Z');

    createPushService(t.deps).patch(account.id, madrid.id, { timeZone: 'America/New_York' });

    expect(rowFor(t, madrid.id, 100).dueAt).toBe('2025-04-10T12:00:00.000Z');
    expect(rowFor(t, other.id, 100).dueAt).toBe('2025-04-10T08:00:00.000Z');
  });

  it('a recomputed instant that has already passed is suppressed and never delivered', async () => {
    const t = await makeApp('2025-03-10T09:00:00.000Z');
    const account = await seedAccount(t);
    // Day 50 is today, and today's 08:00 Madrid (07:00Z) is already behind us.
    await seedProject(t, account.id, { startDate: '2025-01-20', durationDays: 60 });
    const subscription = subscribe(t, account.id);

    expect(rowFor(t, subscription.id, 50).state).toBe('suppressed');
    expect(rowFor(t, subscription.id, 50).dueAt).toBe('2025-03-10T07:00:00.000Z');

    await dispatchDueReminders(t.deps);
    expect(t.push.sent).toHaveLength(0);
    expect(rowFor(t, subscription.id, 50).state).toBe('suppressed');
  });

  it('never revives a sent row, so an edit cannot produce a second notification', async () => {
    const { t, accountId, subscription } = await dueFixture();
    t.clock.set('2025-03-10T07:30:00.000Z');

    await dispatchDueReminders(t.deps);
    expect(t.push.sent).toHaveLength(1);
    expect(rowFor(t, subscription.id, 50).state).toBe('sent');

    // Every recomputation trigger there is, one after another.
    recomputeSchedule(t.deps, accountId);
    createPushService(t.deps).patch(accountId, subscription.id, { timeZone: 'UTC' });
    t.deps.repos.projects.update(accountId, { durationDays: 400 });
    recomputeSchedule(t.deps, accountId);

    const row = rowFor(t, subscription.id, 50);
    expect(row.state).toBe('sent');
    await dispatchDueReminders(t.deps);
    expect(t.push.sent).toHaveLength(1);
  });

  it('drops pending rows of a disabled installation and restores them on enable', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    await seedProject(t, account.id, { startDate: '2025-01-01', durationDays: 200 });
    const subscription = subscribe(t, account.id);
    const service = createPushService(t.deps);
    expect(rowsOf(t, subscription.id).some((row) => row.state === 'pending')).toBe(true);

    service.patch(account.id, subscription.id, { enabled: false });
    expect(rowsOf(t, subscription.id).some((row) => row.state === 'pending')).toBe(false);

    service.patch(account.id, subscription.id, { enabled: true });
    expect(rowFor(t, subscription.id, 100).state).toBe('pending');
  });

  it('leaves an account with no project holding no rows', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    await seedProject(t, account.id, { startDate: '2025-01-01', durationDays: 200 });
    const subscription = subscribe(t, account.id);
    expect(rowsOf(t, subscription.id).length).toBeGreaterThan(0);

    t.deps.repos.projects.deleteByAccountId(account.id);
    recomputeSchedule(t.deps, account.id);
    expect(rowsOf(t, subscription.id)).toHaveLength(0);
  });

  it('scopes recomputation to one account', async () => {
    const t = await makeApp();
    const mine = await seedAccount(t);
    const theirs = await seedAccount(t);
    await seedProject(t, mine.id, { startDate: '2025-01-01', durationDays: 200 });
    await seedProject(t, theirs.id, { startDate: '2025-01-01', durationDays: 200 });
    const ours = subscribe(t, mine.id);
    const others = subscribe(t, theirs.id, {
      endpoint: 'https://push.example.test/send/their-installation',
    });

    t.deps.repos.projects.update(mine.id, { durationDays: 60 });
    recomputeSchedule(t.deps, mine.id);

    expect(rowsOf(t, ours.id).map((row) => row.milestoneDay)).toEqual([50]);
    expect(rowsOf(t, others.id).map((row) => row.milestoneDay)).toEqual([50, 100, 150, 200]);
  });
});

describe('dispatchDueReminders', () => {
  it('sends the milestone payload once the instant has arrived', async () => {
    const { t, subscription } = await dueFixture();
    await dispatchDueReminders(t.deps);
    expect(t.push.sent).toHaveLength(0); // 06:00Z: not due yet.

    t.clock.set('2025-03-10T07:30:00.000Z');
    await dispatchDueReminders(t.deps);

    expect(t.push.sent).toHaveLength(1);
    const delivery = t.push.sent[0];
    expect(delivery?.endpoint).toBe(ENDPOINT);
    expect(delivery?.keys).toEqual({ p256dh: 'p256dh-test-key', auth: 'auth-test-key' });
    expect(delivery?.ttlSeconds).toBe(12 * 60 * 60);
    expect(delivery?.payload).toEqual({
      type: 'milestone',
      milestoneDay: 50,
      targetDate: '2025-03-10',
      url: '/snapshots/new?date=2025-03-10',
      tag: 'ravifi-milestone-50',
    });

    const row = rowFor(t, subscription.id, 50);
    expect(row.state).toBe('sent');
    expect(row.sentAt).toBe('2025-03-10T07:30:00.000Z');
    // A later tick has nothing left to do.
    await dispatchDueReminders(t.deps);
    expect(t.push.sent).toHaveLength(1);
  });

  it('sends even when the milestone date already has a snapshot', async () => {
    const { t, accountId, subscription } = await dueFixture();
    await seedSnapshot(t, accountId, { date: '2025-03-10', pullUps: 12 });

    t.clock.set('2025-03-10T07:30:00.000Z');
    await dispatchDueReminders(t.deps);

    expect(t.push.sent).toHaveLength(1);
    expect(rowFor(t, subscription.id, 50).state).toBe('sent');
  });

  it('deletes the installation on 410 Gone, cascading its schedule', async () => {
    const { t, accountId, subscription } = await dueFixture();
    t.clock.set('2025-03-10T07:30:00.000Z');
    t.push.failWith(ENDPOINT, 410);

    await dispatchDueReminders(t.deps);

    expect(t.push.sent).toHaveLength(1);
    expect(t.deps.repos.pushSubscriptions.listByAccount(accountId)).toHaveLength(0);
    expect(rowsOf(t, subscription.id)).toHaveLength(0);
  });

  it('backs off exponentially after a 5xx and gives up after five attempts', async () => {
    const { t, accountId, subscription } = await dueFixture();
    t.clock.set('2025-03-10T07:30:00.000Z');
    t.push.failWith(ENDPOINT, 500);

    await dispatchDueReminders(t.deps);
    expect(t.push.sent).toHaveLength(1);
    expect(rowFor(t, subscription.id, 50).state).toBe('pending');
    expect(rowFor(t, subscription.id, 50).attempts).toBe(1);
    expect(t.deps.repos.pushSubscriptions.findById(accountId, subscription.id)?.failureCount).toBe(1);

    // Still inside the 2^1-tick backoff: the next tick must not retry.
    await dispatchDueReminders(t.deps);
    t.clock.advanceMs(60_000);
    await dispatchDueReminders(t.deps);
    expect(t.push.sent).toHaveLength(1);

    for (const attempt of [2, 3, 4, 5]) {
      t.clock.advanceMs(2 ** (attempt - 1) * 60_000);
      await dispatchDueReminders(t.deps);
      expect(t.push.sent).toHaveLength(attempt);
    }

    const row = rowFor(t, subscription.id, 50);
    expect(row.attempts).toBe(MAX_DISPATCH_ATTEMPTS);
    expect(row.state).toBe('failed');

    // A terminal row is never retried, and recomputation never resurrects it.
    t.clock.advanceMs(60 * 60_000);
    await dispatchDueReminders(t.deps);
    recomputeSchedule(t.deps, accountId);
    expect(t.push.sent).toHaveLength(MAX_DISPATCH_ATTEMPTS);
    expect(rowFor(t, subscription.id, 50).state).toBe('failed');
  });

  it('fails a row that aged past the twelve-hour ceiling instead of delivering it late', async () => {
    const { t, subscription } = await dueFixture();
    // The process was down all day; 07:00Z + 12 h is long gone.
    t.clock.set('2025-03-10T20:00:00.000Z');

    await dispatchDueReminders(t.deps);

    expect(t.push.sent).toHaveLength(0);
    expect(rowFor(t, subscription.id, 50).state).toBe('failed');
  });

  it('ignores rows of a disabled installation even when they are due', async () => {
    const { t, accountId, subscription } = await dueFixture();
    // Disable without recomputing, so the pending row is still there to be ignored.
    t.deps.repos.pushSubscriptions.update(accountId, subscription.id, { enabled: false });
    t.clock.set('2025-03-10T07:30:00.000Z');

    await dispatchDueReminders(t.deps);

    expect(t.push.sent).toHaveLength(0);
    expect(rowFor(t, subscription.id, 50).state).toBe('pending');
  });

  it('is the body of the registered reminder-dispatch job', async () => {
    const { t, subscription } = await dueFixture();
    t.clock.set('2025-03-10T07:30:00.000Z');

    const runner = createJobRunner(t.deps);
    registerCoreJobs(runner, t.deps);
    expect(runner.names()).toContain('reminder-dispatch');
    await runner.runOnce('reminder-dispatch');

    expect(t.push.sent).toHaveLength(1);
    expect(rowFor(t, subscription.id, 50).state).toBe('sent');
  });
});
