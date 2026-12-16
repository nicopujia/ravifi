/**
 * `accounts` — the only table that is not owned by another account, so its lookups are the
 * scoping resolvers every other repository depends on (`architecture/10-security-and-privacy.md`
 * § Authorization enforcement points).
 */

import { normalizeEmail, normalizeUsername, type ReminderFrequency } from '@ravifi/shared';
import { mapAccountRow } from '../lib/session-store.js';
import { requireRow, toSqlBoolean, type PrepareFn } from './sql.js';
import type { AccountRow, Clock, IdGenerator } from '../types.js';

/**
 * The `accounts` column shape, borrowed from `lib/session-store.ts` rather than restated: the
 * authentication path already owns the one mapper for this table and two would be one too many
 * (`architecture/05-server-runtime.md` § Layering rules).
 */
type AccountColumns = Parameters<typeof mapAccountRow>[0];

export interface AccountCreateInput {
  /** Display form as entered; the lower-cased uniqueness key is derived here. */
  username: string;
  email: string;
  /** Already an argon2id encoded string; hashing belongs to `lib/crypto.ts`. */
  passwordHash: string;
}

export interface AccountsRepository {
  /**
   * Inserts an unverified, private account. A duplicate `username_lower`/`email_lower` surfaces
   * as the raw SQLite `UNIQUE` error: only the calling service knows whether that is
   * `username_taken` or `email_taken` (`architecture/04-api-contract.md` § Error envelope).
   */
  create(input: AccountCreateInput): AccountRow;
  findById(accountId: string): AccountRow | undefined;
  findByEmailLower(emailLower: string): AccountRow | undefined;
  findByUsernameLower(usernameLower: string): AccountRow | undefined;
  markVerified(accountId: string): AccountRow | undefined;
  updateUsername(accountId: string, username: string): AccountRow | undefined;
  updateProfileVisibility(accountId: string, isPublic: boolean): AccountRow | undefined;
  updateReminderFrequency(accountId: string, frequency: ReminderFrequency): AccountRow | undefined;
  updatePasswordHash(accountId: string, passwordHash: string): AccountRow | undefined;
  /** Cascades snapshots, photos, sessions, tokens, push subscriptions and staged imports. */
  deleteById(accountId: string): boolean;
  countAll(): number;
}

const COLUMNS = `id, username, username_lower, email, email_lower, password_hash,
                 email_verified_at, profile_public, reminder_frequency, created_at, updated_at`;

export function createAccountsRepository(
  prepare: PrepareFn,
  ids: IdGenerator,
  clock: Clock,
): AccountsRepository {
  function selectBy(column: 'id' | 'email_lower' | 'username_lower', value: string): AccountRow | undefined {
    const row = prepare<AccountColumns>(
      `SELECT ${COLUMNS} FROM accounts WHERE ${column} = ?`,
    ).get(value);
    return row ? mapAccountRow(row) : undefined;
  }

  return {
    create(input) {
      const id = ids.ulid();
      const nowIso = clock.nowIso();
      prepare(
        `INSERT INTO accounts
           (id, username, username_lower, email, email_lower, password_hash,
            email_verified_at, profile_public, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, 0, ?, ?)`,
      ).run(
        id,
        input.username,
        normalizeUsername(input.username),
        input.email,
        normalizeEmail(input.email),
        input.passwordHash,
        nowIso,
        nowIso,
      );
      return requireRow(selectBy('id', id), 'account');
    },

    findById(accountId) {
      return selectBy('id', accountId);
    },

    findByEmailLower(emailLower) {
      return selectBy('email_lower', emailLower);
    },

    findByUsernameLower(usernameLower) {
      return selectBy('username_lower', usernameLower);
    },

    markVerified(accountId) {
      const nowIso = clock.nowIso();
      prepare('UPDATE accounts SET email_verified_at = ?, updated_at = ? WHERE id = ?').run(
        nowIso,
        nowIso,
        accountId,
      );
      return selectBy('id', accountId);
    },

    updateUsername(accountId, username) {
      const nowIso = clock.nowIso();
      prepare(
        'UPDATE accounts SET username = ?, username_lower = ?, updated_at = ? WHERE id = ?',
      ).run(username, normalizeUsername(username), nowIso, accountId);
      return selectBy('id', accountId);
    },

    updateProfileVisibility(accountId, isPublic) {
      const nowIso = clock.nowIso();
      prepare('UPDATE accounts SET profile_public = ?, updated_at = ? WHERE id = ?').run(
        toSqlBoolean(isPublic),
        nowIso,
        accountId,
      );
      return selectBy('id', accountId);
    },

    updateReminderFrequency(accountId, frequency) {
      const nowIso = clock.nowIso();
      prepare('UPDATE accounts SET reminder_frequency = ?, updated_at = ? WHERE id = ?').run(
        frequency,
        nowIso,
        accountId,
      );
      return selectBy('id', accountId);
    },

    updatePasswordHash(accountId, passwordHash) {
      const nowIso = clock.nowIso();
      prepare('UPDATE accounts SET password_hash = ?, updated_at = ? WHERE id = ?').run(
        passwordHash,
        nowIso,
        accountId,
      );
      return selectBy('id', accountId);
    },

    deleteById(accountId) {
      return prepare('DELETE FROM accounts WHERE id = ?').run(accountId).changes > 0;
    },

    countAll() {
      const row = prepare<{ total: number }>('SELECT COUNT(*) AS total FROM accounts').get();
      return row?.total ?? 0;
    },
  };
}
