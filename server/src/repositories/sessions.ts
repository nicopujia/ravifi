/**
 * `sessions` — opaque server-side sessions (`architecture/10-security-and-privacy.md`
 * § Sessions). Only the SHA-256 of the cookie token is ever stored, so a row read here can never
 * reveal a usable credential.
 *
 * `lib/session-store.ts` owns the request-path implementation of the same table; this repository
 * exists for the use cases that reason about sessions as data — password reset revoking the other
 * sessions, account deletion, and the `expired-cleanup` job.
 */

import { requireRow, type PrepareFn } from './sql.js';
import type { Clock, IdGenerator } from '../types.js';

interface SessionColumns {
  id: string;
  account_id: string;
  token_hash: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
}

export interface SessionRecord {
  id: string;
  accountId: string;
  tokenHash: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

export interface SessionCreateInput {
  /** SHA-256 hex of the plaintext cookie token, produced by `lib/crypto.ts`. */
  tokenHash: string;
  expiresAt: string;
}

export interface SessionsRepository {
  create(accountId: string, input: SessionCreateInput): SessionRecord;
  /**
   * The authentication resolver: a cookie carries no account id, so this is the lookup that
   * produces one. It returns the hashed row and nothing else.
   */
  findByTokenHash(tokenHash: string): SessionRecord | undefined;
  /** Rolling refresh: stamp `last_seen_at` and extend `expires_at`. */
  touch(accountId: string, sessionId: string, expiresAt: string): boolean;
  deleteById(accountId: string, sessionId: string): boolean;
  deleteByAccountId(accountId: string): number;
  /** A completed password reset keeps only the session the reset flow just issued. */
  deleteAllExceptForAccount(accountId: string, keepSessionId: string): number;
  /** `expired-cleanup` (`architecture/05-server-runtime.md` § Background jobs). */
  deleteExpired(nowIso: string): number;
}

const COLUMNS = 'id, account_id, token_hash, created_at, last_seen_at, expires_at';

export function toSessionRecord(row: SessionColumns): SessionRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    tokenHash: row.token_hash,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    expiresAt: row.expires_at,
  };
}

export function createSessionsRepository(
  prepare: PrepareFn,
  ids: IdGenerator,
  clock: Clock,
): SessionsRepository {
  return {
    create(accountId, input) {
      const id = ids.ulid();
      const nowIso = clock.nowIso();
      prepare(
        `INSERT INTO sessions (id, account_id, token_hash, created_at, last_seen_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, accountId, input.tokenHash, nowIso, nowIso, input.expiresAt);
      const row = prepare<SessionColumns>(
        `SELECT ${COLUMNS} FROM sessions WHERE id = ? AND account_id = ?`,
      ).get(id, accountId);
      return toSessionRecord(requireRow(row, 'session'));
    },

    findByTokenHash(tokenHash) {
      const row = prepare<SessionColumns>(
        `SELECT ${COLUMNS} FROM sessions WHERE token_hash = ?`,
      ).get(tokenHash);
      return row ? toSessionRecord(row) : undefined;
    },

    touch(accountId, sessionId, expiresAt) {
      return (
        prepare(
          'UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ? AND account_id = ?',
        ).run(clock.nowIso(), expiresAt, sessionId, accountId).changes > 0
      );
    },

    deleteById(accountId, sessionId) {
      return (
        prepare('DELETE FROM sessions WHERE id = ? AND account_id = ?').run(sessionId, accountId)
          .changes > 0
      );
    },

    deleteByAccountId(accountId) {
      return prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId).changes;
    },

    deleteAllExceptForAccount(accountId, keepSessionId) {
      return prepare('DELETE FROM sessions WHERE account_id = ? AND id <> ?').run(
        accountId,
        keepSessionId,
      ).changes;
    },

    deleteExpired(nowIso) {
      return prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso).changes;
    },
  };
}
