/**
 * `push_subscriptions` — one row per browser that asked for notifications, identified by its push
 * `endpoint`.
 *
 * `handled_date` is the whole memory of the reminder job: the latest local date this device was
 * either sent a reminder or deliberately passed over. Two rules keep "at most one per day" true:
 * a date is claimed here before anything is sent, and {@link PushSubscriptionsRepository.claimDate}
 * succeeds only when it moves the date forward.
 */

import { requireRow, type PrepareFn } from './sql.js';
import type { DateString, ReminderFrequency } from '@ravifi/shared';
import type { Clock, IdGenerator } from '../types.js';

interface PushSubscriptionColumns {
  id: string;
  account_id: string;
  endpoint: string;
  p256dh_key: string;
  auth_key: string;
  time_zone: string;
  handled_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface PushSubscriptionRecord {
  id: string;
  accountId: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  timeZone: string;
  handledDate: DateString | null;
  createdAt: string;
  updatedAt: string;
}

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  timeZone: string;
  handledDate: DateString | null;
}

export interface ReminderCandidate extends PushSubscriptionRecord {
  frequency: ReminderFrequency;
}

export interface PushSubscriptionsRepository {
  /**
   * Keyed by `endpoint`. The row follows the caller's account, because one endpoint is one browser
   * and it can only serve whoever is signed in there.
   */
  upsert(accountId: string, input: PushSubscriptionInput): PushSubscriptionRecord;
  listByAccount(accountId: string): PushSubscriptionRecord[];
  findById(accountId: string, subscriptionId: string): PushSubscriptionRecord | undefined;
  /** Unscoped: an endpoint names a browser, whichever account it last belonged to. */
  findByEndpoint(endpoint: string): PushSubscriptionRecord | undefined;
  setHandledDate(accountId: string, subscriptionId: string, date: DateString): void;
  deleteById(accountId: string, subscriptionId: string): boolean;
  deleteByEndpoint(accountId: string, endpoint: string): boolean;
  deleteByAccount(accountId: string): number;

  /** The reminder job's sweep: every device of every verified account. */
  listForReminders(): ReminderCandidate[];
  /** Takes `date` for this device. `false` when it was already taken, or the device is gone. */
  claimDate(accountId: string, subscriptionId: string, date: DateString): boolean;
  /**
   * Undoes the claim made on `record`, so the same date can be tried again. It does nothing when
   * the person changed a setting in the meantime, because that change settled the date itself.
   */
  releaseDate(record: PushSubscriptionRecord, date: DateString): void;
}

const COLUMNS = `id, account_id, endpoint, p256dh_key, auth_key, time_zone, handled_date,
                 created_at, updated_at`;

export function toPushSubscriptionRecord(row: PushSubscriptionColumns): PushSubscriptionRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    endpoint: row.endpoint,
    keys: { p256dh: row.p256dh_key, auth: row.auth_key },
    timeZone: row.time_zone,
    handledDate: row.handled_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createPushSubscriptionsRepository(
  prepare: PrepareFn,
  ids: IdGenerator,
  clock: Clock,
): PushSubscriptionsRepository {
  function findByEndpoint(endpoint: string): PushSubscriptionRecord | undefined {
    const row = prepare<PushSubscriptionColumns>(
      `SELECT ${COLUMNS} FROM push_subscriptions WHERE endpoint = ?`,
    ).get(endpoint);
    return row ? toPushSubscriptionRecord(row) : undefined;
  }

  return {
    upsert(accountId, input) {
      const nowIso = clock.nowIso();
      prepare(
        `INSERT INTO push_subscriptions (${COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET
           account_id   = excluded.account_id,
           p256dh_key   = excluded.p256dh_key,
           auth_key     = excluded.auth_key,
           time_zone    = excluded.time_zone,
           handled_date = excluded.handled_date,
           updated_at   = excluded.updated_at`,
      ).run(
        ids.ulid(),
        accountId,
        input.endpoint,
        input.keys.p256dh,
        input.keys.auth,
        input.timeZone,
        input.handledDate,
        nowIso,
        nowIso,
      );
      return requireRow(findByEndpoint(input.endpoint), 'push subscription');
    },

    listByAccount(accountId) {
      return prepare<PushSubscriptionColumns>(
        `SELECT ${COLUMNS} FROM push_subscriptions WHERE account_id = ? ORDER BY created_at, id`,
      )
        .all(accountId)
        .map(toPushSubscriptionRecord);
    },

    findById(accountId, subscriptionId) {
      const row = prepare<PushSubscriptionColumns>(
        `SELECT ${COLUMNS} FROM push_subscriptions WHERE id = ? AND account_id = ?`,
      ).get(subscriptionId, accountId);
      return row ? toPushSubscriptionRecord(row) : undefined;
    },

    findByEndpoint,

    setHandledDate(accountId, subscriptionId, date) {
      prepare(
        `UPDATE push_subscriptions SET handled_date = ?, updated_at = ?
          WHERE id = ? AND account_id = ?`,
      ).run(date, clock.nowIso(), subscriptionId, accountId);
    },

    deleteById(accountId, subscriptionId) {
      return (
        prepare('DELETE FROM push_subscriptions WHERE id = ? AND account_id = ?').run(
          subscriptionId,
          accountId,
        ).changes > 0
      );
    },

    deleteByEndpoint(accountId, endpoint) {
      return (
        prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND account_id = ?').run(
          endpoint,
          accountId,
        ).changes > 0
      );
    },

    deleteByAccount(accountId) {
      return prepare('DELETE FROM push_subscriptions WHERE account_id = ?').run(accountId).changes;
    },

    listForReminders() {
      return prepare<PushSubscriptionColumns & { reminder_frequency: ReminderFrequency }>(
        `SELECT s.*, a.reminder_frequency
           FROM push_subscriptions s
           JOIN accounts a ON a.id = s.account_id
          WHERE a.email_verified_at IS NOT NULL
          ORDER BY s.created_at, s.id`,
      )
        .all()
        .map((row) => ({ ...toPushSubscriptionRecord(row), frequency: row.reminder_frequency }));
    },

    claimDate(accountId, subscriptionId, date) {
      return (
        prepare(
          `UPDATE push_subscriptions SET handled_date = ?
            WHERE id = ? AND account_id = ? AND (handled_date IS NULL OR handled_date < ?)`,
        ).run(date, subscriptionId, accountId, date).changes > 0
      );
    },

    releaseDate(record, date) {
      prepare(
        `UPDATE push_subscriptions SET handled_date = ?
          WHERE id = ? AND account_id = ? AND handled_date = ? AND updated_at = ?`,
      ).run(record.handledDate, record.id, record.accountId, date, record.updatedAt);
    },
  };
}
