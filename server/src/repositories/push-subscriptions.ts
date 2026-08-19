/**
 * `push_subscriptions` — one row per installation, identified by its push `endpoint`
 * (`architecture/09-reminders-and-push.md` § Installation identity).
 */

import {
  fromSqlBoolean,
  optional,
  optionalBoolean,
  requireRow,
  toSqlBoolean,
  type PrepareFn,
} from './sql.js';
import type { PushSubscriptionDto } from '@ravifi/shared';
import type { Clock, IdGenerator } from '../types.js';

interface PushSubscriptionColumns {
  id: string;
  account_id: string;
  endpoint: string;
  p256dh_key: string;
  auth_key: string;
  time_zone: string;
  enabled: number;
  failure_count: number;
  last_error_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PushSubscriptionRecord {
  id: string;
  accountId: string;
  endpoint: string;
  p256dhKey: string;
  authKey: string;
  /** IANA zone reported by the installation. */
  timeZone: string;
  enabled: boolean;
  failureCount: number;
  lastErrorAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PushSubscriptionUpsertInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  timeZone: string;
}

export interface PushSubscriptionPatch {
  enabled?: boolean;
  timeZone?: string;
  failureCount?: number;
  /** Explicitly `null` clears the column; omitted leaves it untouched. */
  lastErrorAt?: string | null;
}

export interface PushSubscriptionsRepository {
  /**
   * Upsert keyed by `endpoint`, which is what makes re-subscription after a browser key rotation
   * idempotent (`architecture/09` § Installation identity). The row's `account_id` follows the
   * caller, because one endpoint is one browser installation and it can only serve whoever is
   * signed in there; `enabled` is deliberately preserved so a client that re-`PUT`s on every app
   * start cannot silently re-enable reminders the user turned off.
   */
  upsertByEndpoint(
    accountId: string,
    input: PushSubscriptionUpsertInput,
  ): PushSubscriptionRecord;
  listByAccount(accountId: string): PushSubscriptionRecord[];
  listEnabledByAccount(accountId: string): PushSubscriptionRecord[];
  findById(accountId: string, subscriptionId: string): PushSubscriptionRecord | undefined;
  update(
    accountId: string,
    subscriptionId: string,
    patch: PushSubscriptionPatch,
  ): PushSubscriptionRecord | undefined;
  /** Cascades the installation's `reminder_schedule` rows. */
  deleteById(accountId: string, subscriptionId: string): boolean;
  deleteByEndpoint(accountId: string, endpoint: string): boolean;
}

const COLUMNS = `id, account_id, endpoint, p256dh_key, auth_key, time_zone,
                 enabled, failure_count, last_error_at, created_at, updated_at`;

export function toPushSubscriptionRecord(row: PushSubscriptionColumns): PushSubscriptionRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    endpoint: row.endpoint,
    p256dhKey: row.p256dh_key,
    authKey: row.auth_key,
    timeZone: row.time_zone,
    enabled: fromSqlBoolean(row.enabled),
    failureCount: row.failure_count,
    lastErrorAt: row.last_error_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** The wire projection of `architecture/04-api-contract.md` § Push: keys never leave the server. */
export function toPushSubscriptionDto(record: PushSubscriptionRecord): PushSubscriptionDto {
  return {
    id: record.id,
    endpoint: record.endpoint,
    timeZone: record.timeZone,
    enabled: record.enabled,
    createdAt: record.createdAt,
  };
}

export function createPushSubscriptionsRepository(
  prepare: PrepareFn,
  ids: IdGenerator,
  clock: Clock,
): PushSubscriptionsRepository {
  function selectById(
    accountId: string,
    subscriptionId: string,
  ): PushSubscriptionRecord | undefined {
    const row = prepare<PushSubscriptionColumns>(
      `SELECT ${COLUMNS} FROM push_subscriptions WHERE id = ? AND account_id = ?`,
    ).get(subscriptionId, accountId);
    return row ? toPushSubscriptionRecord(row) : undefined;
  }

  return {
    upsertByEndpoint(accountId, input) {
      const nowIso = clock.nowIso();
      prepare(
        `INSERT INTO push_subscriptions
           (id, account_id, endpoint, p256dh_key, auth_key, time_zone,
            enabled, failure_count, last_error_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, 0, NULL, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET
           account_id = excluded.account_id,
           p256dh_key = excluded.p256dh_key,
           auth_key   = excluded.auth_key,
           time_zone  = excluded.time_zone,
           updated_at = excluded.updated_at`,
      ).run(
        ids.ulid(),
        accountId,
        input.endpoint,
        input.keys.p256dh,
        input.keys.auth,
        input.timeZone,
        nowIso,
        nowIso,
      );
      const row = prepare<PushSubscriptionColumns>(
        `SELECT ${COLUMNS} FROM push_subscriptions WHERE endpoint = ? AND account_id = ?`,
      ).get(input.endpoint, accountId);
      return toPushSubscriptionRecord(requireRow(row, 'push subscription'));
    },

    listByAccount(accountId) {
      return prepare<PushSubscriptionColumns>(
        `SELECT ${COLUMNS} FROM push_subscriptions WHERE account_id = ? ORDER BY created_at ASC`,
      )
        .all(accountId)
        .map(toPushSubscriptionRecord);
    },

    listEnabledByAccount(accountId) {
      return prepare<PushSubscriptionColumns>(
        `SELECT ${COLUMNS}
           FROM push_subscriptions
          WHERE account_id = ? AND enabled = 1
          ORDER BY created_at ASC`,
      )
        .all(accountId)
        .map(toPushSubscriptionRecord);
    },

    findById(accountId, subscriptionId) {
      return selectById(accountId, subscriptionId);
    },

    update(accountId, subscriptionId, patch) {
      const changes = prepare(
        `UPDATE push_subscriptions
            SET enabled       = COALESCE(?, enabled),
                time_zone     = COALESCE(?, time_zone),
                failure_count = COALESCE(?, failure_count),
                last_error_at = CASE WHEN ? = 1 THEN ? ELSE last_error_at END,
                updated_at    = ?
          WHERE id = ? AND account_id = ?`,
      ).run(
        optionalBoolean(patch.enabled),
        optional(patch.timeZone),
        optional(patch.failureCount),
        toSqlBoolean(patch.lastErrorAt !== undefined),
        patch.lastErrorAt ?? null,
        clock.nowIso(),
        subscriptionId,
        accountId,
      ).changes;
      if (changes === 0) return undefined;
      return selectById(accountId, subscriptionId);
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
  };
}
