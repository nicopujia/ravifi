/**
 * Opaque server-side sessions (`architecture/10-security-and-privacy.md` § Sessions).
 *
 * Session lookup is the authentication primitive itself and therefore cannot be account-scoped,
 * which is exactly why it does not live in `repositories/` — every repository method there takes
 * an `accountId` first parameter. It is infrastructure for `auth-context.ts` and nothing else.
 */

import type Database from 'better-sqlite3';
import type { ReminderFrequency } from '@ravifi/shared';
import { generateToken, hashToken } from './crypto.js';
import type { AccountRow, Clock, IdGenerator } from '../types.js';

/** A request arriving more than this long after `last_seen_at` rolls the session forward. */
export const ROLLING_REFRESH_MS = 24 * 60 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SessionRow {
  id: string;
  accountId: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

export interface ResolvedSession {
  session: SessionRow;
  account: AccountRow;
}

interface AccountColumns {
  id: string;
  username: string;
  username_lower: string;
  email: string;
  email_lower: string;
  password_hash: string;
  email_verified_at: string | null;
  profile_public: number;
  reminder_frequency: ReminderFrequency;
  created_at: string;
  updated_at: string;
}

interface JoinedColumns extends AccountColumns {
  session_id: string;
  session_created_at: string;
  session_last_seen_at: string;
  session_expires_at: string;
}

/** The one place `accounts` columns become camelCase for the authentication path. */
export function mapAccountRow(row: AccountColumns): AccountRow {
  return {
    id: row.id,
    username: row.username,
    usernameLower: row.username_lower,
    email: row.email,
    emailLower: row.email_lower,
    passwordHash: row.password_hash,
    emailVerifiedAt: row.email_verified_at,
    profilePublic: row.profile_public === 1,
    reminderFrequency: row.reminder_frequency,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface IssuedSession {
  id: string;
  token: string;
  expiresAt: string;
}

export class SessionStore {
  constructor(
    private readonly db: Database.Database,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly sessionTtlDays: number,
  ) {}

  /** Mint a session row and return the plaintext token; only its SHA-256 is stored. */
  create(accountId: string): IssuedSession {
    const now = this.clock.now();
    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + this.sessionTtlDays * DAY_MS).toISOString();
    const id = this.ids.ulid();
    const token = generateToken();
    this.db
      .prepare(
        `INSERT INTO sessions (id, account_id, token_hash, created_at, last_seen_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, accountId, hashToken(token), nowIso, nowIso, expiresAt);
    return { id, token, expiresAt };
  }

  /** Resolve a cookie token to its session and owning account, or `null` when expired/unknown. */
  resolve(token: string): ResolvedSession | null {
    const nowIso = this.clock.nowIso();
    const row = this.db
      .prepare(
        `SELECT a.*,
                s.id           AS session_id,
                s.created_at   AS session_created_at,
                s.last_seen_at AS session_last_seen_at,
                s.expires_at   AS session_expires_at
           FROM sessions s
           JOIN accounts a ON a.id = s.account_id
          WHERE s.token_hash = ? AND s.expires_at > ?`,
      )
      .get(hashToken(token), nowIso) as JoinedColumns | undefined;
    if (!row) return null;
    return {
      session: {
        id: row.session_id,
        accountId: row.id,
        createdAt: row.session_created_at,
        lastSeenAt: row.session_last_seen_at,
        expiresAt: row.session_expires_at,
      },
      account: mapAccountRow(row),
    };
  }

  /** True when the session is stale enough to warrant extending it and reissuing the cookie. */
  needsRoll(session: SessionRow): boolean {
    const lastSeen = Date.parse(session.lastSeenAt);
    if (Number.isNaN(lastSeen)) return true;
    return this.clock.now().getTime() - lastSeen > ROLLING_REFRESH_MS;
  }

  /** Extend `expires_at` from now and stamp `last_seen_at`. Returns the new expiry. */
  roll(sessionId: string): string {
    const now = this.clock.now();
    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + this.sessionTtlDays * DAY_MS).toISOString();
    this.db
      .prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?')
      .run(nowIso, expiresAt, sessionId);
    return expiresAt;
  }

  delete(sessionId: string): void {
    this.db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
  }

  /** Used by password reset, which keeps only the session it just created. */
  deleteAllForAccount(accountId: string, exceptSessionId?: string): void {
    if (exceptSessionId) {
      this.db
        .prepare('DELETE FROM sessions WHERE account_id = ? AND id <> ?')
        .run(accountId, exceptSessionId);
      return;
    }
    this.db.prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId);
  }

  /** Cookie `Max-Age`, in seconds. */
  maxAgeSeconds(): number {
    return this.sessionTtlDays * 24 * 60 * 60;
  }
}
