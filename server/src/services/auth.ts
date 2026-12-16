/**
 * Registration, sign-in, email verification and password recovery
 * (`functional/02-accounts-projects-and-data.md` § Registration and verification, § Authentication;
 * `architecture/10-security-and-privacy.md` § Credentials).
 *
 * Session cookies are not this module's business — it hands the route an account id and the route
 * mints the cookie (`architecture/05-server-runtime.md` § Layering rules).
 */

import { normalizeEmail, normalizeUsername, type AccountDto } from '@ravifi/shared';
import { generateToken, hashPassword, hashToken, verifyPassword } from '../lib/crypto.js';
import { DomainError } from '../lib/errors.js';
import { renderMail } from '../mail/index.js';
import { toAccountDto } from './account.js';
import type { AccountTokenPurpose, AccountTokenRecord } from '../repositories/index.js';
import type { AccountRow, Deps } from '../types.js';

/** `architecture/10` § Credentials: verification 24 h, reset 1 h. */
export const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;

/** The client token-landing routes of `architecture/06-client-architecture.md` § Route table. */
const VERIFY_EMAIL_PATH = '/verify-email';
const RESET_PASSWORD_PATH = '/reset-password';

/**
 * A throwaway argon2id hash, computed at most once per process.
 *
 * Sign-in must answer `invalid_credentials` for an unknown address and a wrong password alike, and
 * an answer that arrives before any hashing happened would say "no such account" just as loudly as
 * a different message would. Verifying the submitted password against this hash makes the unknown
 * address path do exactly the same work as the known one.
 */
let equalizerHash: Promise<string> | null = null;
function timingEqualizerHash(): Promise<string> {
  equalizerHash ??= hashPassword('ravifi-sign-in-timing-equalizer');
  return equalizerHash;
}

export interface RegistrationInput {
  username: string;
  email: string;
  password: string;
}

export interface SignInInput {
  email: string;
  password: string;
}

export interface PasswordResetConfirmInput {
  token: string;
  password: string;
}

/** What a route needs to answer with the account projection and mint a session cookie. */
export interface AuthenticatedAccount {
  accountId: string;
  account: AccountDto;
}

export interface AuthService {
  /**
   * Open registration (`functional/02` § Registration and verification). The account starts
   * unverified and private, and a verification message goes out. The caller issues a session: an
   * unverified account must be able to reach the verification flow, while `requireVerified` keeps
   * it out of every snapshot, photo, import and export route.
   */
  register(input: RegistrationInput): Promise<AuthenticatedAccount>;
  signIn(input: SignInInput): Promise<AuthenticatedAccount>;
  confirmEmailVerification(token: string): Promise<AccountDto>;
  /** Silent when the address is already confirmed; the caller answers `202` either way. */
  resendEmailVerification(account: AccountRow): Promise<void>;
  /** Always resolves, whether or not the address is registered (`architecture/04` § Session). */
  requestPasswordReset(email: string): Promise<void>;
  /**
   * Consumes the token, rewrites the hash and drops **every** session of the account. The caller
   * then issues one, which is what leaves exactly the session the reset flow created
   * (`architecture/10` § Credentials).
   */
  confirmPasswordReset(input: PasswordResetConfirmInput): Promise<AuthenticatedAccount>;
}

/** `SQLITE_CONSTRAINT_UNIQUE` on one of the two lower-cased identity columns. */
function conflictCodeFor(error: unknown): 'username_taken' | 'email_taken' | null {
  if (!(error instanceof Error)) return null;
  if ((error as { code?: string }).code?.startsWith('SQLITE_CONSTRAINT') !== true) return null;
  if (error.message.includes('accounts.username_lower')) return 'username_taken';
  if (error.message.includes('accounts.email_lower')) return 'email_taken';
  return null;
}

export function createAuthService(deps: Deps): AuthService {
  const { clock, config, repos } = deps;

  function expiryFrom(ttlMs: number): string {
    return new Date(clock.now().getTime() + ttlMs).toISOString();
  }

  /**
   * Mint a single-use token, superseding any outstanding one of the same purpose, and return the
   * plaintext for the mail link. Only the SHA-256 reaches the database.
   */
  function issueToken(accountId: string, purpose: AccountTokenPurpose, ttlMs: number): string {
    const token = generateToken();
    deps.withTransaction(() => {
      repos.tokens.deleteForAccountAndPurpose(accountId, purpose);
      repos.tokens.create(accountId, {
        purpose,
        tokenHash: hashToken(token),
        expiresAt: expiryFrom(ttlMs),
      });
    });
    return token;
  }

  /**
   * An unknown, expired, consumed or wrong-purpose token is one and the same failure, and none of
   * them changes anything (`architecture/10` § Credentials).
   */
  function usableToken(token: string, purpose: AccountTokenPurpose): AccountTokenRecord {
    const record = repos.tokens.findByHash(hashToken(token));
    if (!record) throw new DomainError('invalid_token');
    if (record.purpose !== purpose) throw new DomainError('invalid_token');
    if (record.consumedAt !== null) throw new DomainError('invalid_token');
    if (Date.parse(record.expiresAt) <= clock.now().getTime()) throw new DomainError('invalid_token');
    return record;
  }

  async function sendVerification(account: AccountRow): Promise<void> {
    const token = issueToken(account.id, 'email_verification', EMAIL_VERIFICATION_TTL_MS);
    await deps.mail.send(
      renderMail(config, {
        template: 'email_verification',
        to: account.email,
        username: account.username,
        tokenLink: `${config.publicOrigin}${VERIFY_EMAIL_PATH}?token=${token}`,
      }),
    );
  }

  return {
    async register(input) {
      // A courtesy pre-check so the common case names the offending field; the UNIQUE indexes on
      // `username_lower`/`email_lower` remain the arbiters for a concurrent claim.
      if (repos.accounts.findByUsernameLower(normalizeUsername(input.username))) {
        throw new DomainError('username_taken');
      }
      if (repos.accounts.findByEmailLower(normalizeEmail(input.email))) {
        throw new DomainError('email_taken');
      }

      // argon2 is asynchronous, so hashing happens before the transaction opens.
      const passwordHash = await hashPassword(input.password);

      let account: AccountRow;
      try {
        account = deps.withTransaction(() =>
          repos.accounts.create({
            username: input.username,
            email: input.email,
            passwordHash,
          }),
        );
      } catch (error) {
        const code = conflictCodeFor(error);
        if (code) throw new DomainError(code);
        throw error;
      }

      await sendVerification(account);
      return { accountId: account.id, account: toAccountDto(deps, account) };
    },

    async signIn(input) {
      const account = repos.accounts.findByEmailLower(normalizeEmail(input.email));
      // Exactly one verify runs on both paths; see `timingEqualizerHash`.
      const hash = account?.passwordHash ?? (await timingEqualizerHash());
      const matches = await verifyPassword(hash, input.password);
      if (!account || !matches) throw new DomainError('invalid_credentials');
      return { accountId: account.id, account: toAccountDto(deps, account) };
    },

    async confirmEmailVerification(token) {
      const record = usableToken(token, 'email_verification');

      const account = deps.withTransaction(() => {
        // `consume` is the atomic claim: a token used twice concurrently loses here, not above.
        if (!repos.tokens.consume(record.accountId, record.id)) {
          throw new DomainError('invalid_token');
        }
        const current = repos.accounts.findById(record.accountId);
        if (!current) throw new DomainError('invalid_token');
        // Re-confirming an already verified address consumes the link but leaves the original
        // `email_verified_at` instant intact.
        if (current.emailVerifiedAt !== null) return current;
        const verified = repos.accounts.markVerified(record.accountId);
        if (!verified) throw new DomainError('invalid_token');
        return verified;
      });

      await deps.mail.send(
        renderMail(config, {
          template: 'email_verified',
          to: account.email,
          username: account.username,
        }),
      );

      return toAccountDto(deps, account);
    },

    async resendEmailVerification(account) {
      if (account.emailVerifiedAt !== null) return;
      await sendVerification(account);
    },

    async requestPasswordReset(email) {
      const account = repos.accounts.findByEmailLower(normalizeEmail(email));
      // No account, no mail, same answer: the endpoint never reveals whether an address exists
      // (`architecture/04` § Session and accounts).
      if (!account) return;

      const token = issueToken(account.id, 'password_reset', PASSWORD_RESET_TTL_MS);
      await deps.mail.send(
        renderMail(config, {
          template: 'password_reset',
          to: account.email,
          username: account.username,
          tokenLink: `${config.publicOrigin}${RESET_PASSWORD_PATH}?token=${token}`,
        }),
      );
    },

    async confirmPasswordReset(input) {
      const record = usableToken(input.token, 'password_reset');
      const passwordHash = await hashPassword(input.password);

      const account = deps.withTransaction(() => {
        if (!repos.tokens.consume(record.accountId, record.id)) {
          throw new DomainError('invalid_token');
        }
        const updated = repos.accounts.updatePasswordHash(record.accountId, passwordHash);
        if (!updated) throw new DomainError('invalid_token');
        // Every session is dropped here; the caller issues the one the reset flow keeps.
        repos.sessions.deleteByAccountId(record.accountId);
        // A reset signs every device out, and a signed-out device gets no notifications. It is
        // also the only way to silence a lost phone.
        repos.pushSubscriptions.deleteByAccount(record.accountId);
        return updated;
      });

      await deps.mail.send(
        renderMail(config, {
          template: 'password_changed',
          to: account.email,
          username: account.username,
        }),
      );

      return { accountId: account.id, account: toAccountDto(deps, account) };
    },
  };
}
