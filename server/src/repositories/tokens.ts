/**
 * `account_tokens` — the single-use email-verification and password-reset tokens of
 * `architecture/10-security-and-privacy.md` § Credentials. Only the SHA-256 is stored; the
 * plaintext exists solely inside the mail link.
 */

import { requireRow, type PrepareFn } from './sql.js';
import type { Clock, IdGenerator } from '../types.js';

export type AccountTokenPurpose = 'email_verification' | 'password_reset';

interface AccountTokenColumns {
  id: string;
  account_id: string;
  purpose: AccountTokenPurpose;
  token_hash: string;
  expires_at: string;
  consumed_at: string | null;
  created_at: string;
}

export interface AccountTokenRecord {
  id: string;
  accountId: string;
  purpose: AccountTokenPurpose;
  tokenHash: string;
  expiresAt: string;
  /** `null` while the token is still usable. */
  consumedAt: string | null;
  createdAt: string;
}

export interface AccountTokenCreateInput {
  purpose: AccountTokenPurpose;
  tokenHash: string;
  expiresAt: string;
}

export interface AccountTokensRepository {
  create(accountId: string, input: AccountTokenCreateInput): AccountTokenRecord;
  /**
   * The token resolver: a link carries no account id. Expiry and consumption are reported, not
   * enforced — `invalid_token` is the service's call (`architecture/10` § Credentials).
   */
  findByHash(tokenHash: string): AccountTokenRecord | undefined;
  /** Stamps `consumed_at`; `false` when the token was already consumed or is not the account's. */
  consume(accountId: string, tokenId: string): boolean;
  /** Supersede any outstanding token of that purpose before issuing a new one. */
  deleteForAccountAndPurpose(accountId: string, purpose: AccountTokenPurpose): number;
  /** `expired-cleanup` (`architecture/05-server-runtime.md` § Background jobs). */
  deleteExpiredOrConsumed(nowIso: string): number;
}

const COLUMNS = 'id, account_id, purpose, token_hash, expires_at, consumed_at, created_at';

export function toAccountTokenRecord(row: AccountTokenColumns): AccountTokenRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    purpose: row.purpose,
    tokenHash: row.token_hash,
    expiresAt: row.expires_at,
    consumedAt: row.consumed_at,
    createdAt: row.created_at,
  };
}

export function createAccountTokensRepository(
  prepare: PrepareFn,
  ids: IdGenerator,
  clock: Clock,
): AccountTokensRepository {
  return {
    create(accountId, input) {
      const id = ids.ulid();
      prepare(
        `INSERT INTO account_tokens
           (id, account_id, purpose, token_hash, expires_at, consumed_at, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?)`,
      ).run(id, accountId, input.purpose, input.tokenHash, input.expiresAt, clock.nowIso());
      const row = prepare<AccountTokenColumns>(
        `SELECT ${COLUMNS} FROM account_tokens WHERE id = ? AND account_id = ?`,
      ).get(id, accountId);
      return toAccountTokenRecord(requireRow(row, 'account token'));
    },

    findByHash(tokenHash) {
      const row = prepare<AccountTokenColumns>(
        `SELECT ${COLUMNS} FROM account_tokens WHERE token_hash = ?`,
      ).get(tokenHash);
      return row ? toAccountTokenRecord(row) : undefined;
    },

    consume(accountId, tokenId) {
      return (
        prepare(
          `UPDATE account_tokens
              SET consumed_at = ?
            WHERE id = ? AND account_id = ? AND consumed_at IS NULL`,
        ).run(clock.nowIso(), tokenId, accountId).changes > 0
      );
    },

    deleteForAccountAndPurpose(accountId, purpose) {
      return prepare('DELETE FROM account_tokens WHERE account_id = ? AND purpose = ?').run(
        accountId,
        purpose,
      ).changes;
    },

    deleteExpiredOrConsumed(nowIso) {
      return prepare(
        'DELETE FROM account_tokens WHERE expires_at <= ? OR consumed_at IS NOT NULL',
      ).run(nowIso).changes;
    },
  };
}
