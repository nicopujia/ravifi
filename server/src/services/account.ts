/**
 * Account use cases: the authenticated account projection, username changes, profile visibility
 * and the destructive deletion flow (`functional/02-accounts-projects-and-data.md`
 * § Username changes, § Account deletion; `architecture/10-security-and-privacy.md`
 * § Account deletion).
 *
 * No Fastify type appears here: the cookie is the route's business, the invariants are this
 * module's (`architecture/05-server-runtime.md` § Layering rules).
 */

import { unlink } from 'node:fs/promises';
import { normalizeUsername, type AccountDto } from '@ravifi/shared';
import { verifyPassword } from '../lib/crypto.js';
import { DomainError } from '../lib/errors.js';
import { PUBLIC_PROFILE_PREFIX } from '../lib/security-headers.js';
import type { AccountRow, Config, Deps } from '../types.js';

/**
 * The stable public-profile URL of `functional/06` § Public-profile URL and discovery, built from
 * the display username so the owner can copy it verbatim. It is derived, never stored: a username
 * change moves the URL and leaves nothing behind to redirect from.
 */
export function publicProfileUrl(config: Config, username: string): string {
  return `${config.publicOrigin}${PUBLIC_PROFILE_PREFIX}${encodeURIComponent(username)}`;
}

/**
 * The `account` projection of `architecture/04-api-contract.md` § Session and accounts, in full:
 * `{ id, username, email, emailVerified, profilePublic, publicProfileUrl, hasProject, createdAt }`.
 *
 * `email` appears here and in outbound transactional mail and nowhere else
 * (`architecture/10` § Data minimization), which is why the public serializer is a separate
 * function that never sees an {@link AccountRow}. `passwordHash`, `emailLower` and `usernameLower`
 * are structurally absent rather than deleted.
 */
export function toAccountDto(deps: Deps, account: AccountRow): AccountDto {
  return {
    id: account.id,
    username: account.username,
    email: account.email,
    emailVerified: account.emailVerifiedAt !== null,
    profilePublic: account.profilePublic,
    publicProfileUrl: publicProfileUrl(deps.config, account.username),
    hasProject: deps.repos.projects.findByAccountId(account.id) !== undefined,
    createdAt: account.createdAt,
  };
}

/** A `UNIQUE` violation on `accounts.username_lower`, whatever else the statement touched. */
export function isUsernameConflict(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error as { code?: string }).code?.startsWith('SQLITE_CONSTRAINT') === true &&
    error.message.includes('accounts.username_lower')
  );
}

export interface AccountService {
  /** The projection every account-returning endpoint answers with. */
  projection(account: AccountRow): AccountDto;
  /**
   * Move the account to another available username. The row is updated in place: there is no
   * history table and no redirect, so the previous public URL simply stops resolving
   * (`functional/02` § Username changes).
   */
  changeUsername(account: AccountRow, username: string): AccountDto;
  setProfileVisibility(account: AccountRow, isPublic: boolean): AccountDto;
  /**
   * The destructive flow of `functional/02` § Account deletion: one transaction for the rows,
   * then the photo files, in that order (`architecture/02-data-model.md` § Deletion mechanics:
   * commit first, unlink after). Clearing the cookie is the route's half of the flow.
   */
  deleteAccount(
    account: AccountRow,
    input: { password: string; usernameConfirmation: string },
  ): Promise<void>;
}

export function createAccountService(deps: Deps): AccountService {
  const { repos } = deps;

  function reload(accountId: string): AccountRow {
    const fresh = repos.accounts.findById(accountId);
    if (!fresh) throw new DomainError('not_found');
    return fresh;
  }

  return {
    projection(account) {
      return toAccountDto(deps, account);
    },

    changeUsername(account, username) {
      const normalized = normalizeUsername(username);

      // Re-selecting the same name (possibly in a different letter case) is the owner's own row,
      // not a conflict.
      if (normalized !== account.usernameLower) {
        const holder = repos.accounts.findByUsernameLower(normalized);
        if (holder) throw new DomainError('username_taken');
      }

      try {
        deps.withTransaction(() => repos.accounts.updateUsername(account.id, username));
      } catch (error) {
        // The pre-check above is a courtesy; the UNIQUE index is the actual arbiter, so a name
        // claimed between the check and the write still fails as a conflict rather than a 500.
        if (isUsernameConflict(error)) throw new DomainError('username_taken');
        throw error;
      }

      return toAccountDto(deps, reload(account.id));
    },

    setProfileVisibility(account, isPublic) {
      deps.withTransaction(() => repos.accounts.updateProfileVisibility(account.id, isPublic));
      return toAccountDto(deps, reload(account.id));
    },

    async deleteAccount(account, input) {
      // Recent authentication (`functional/02` § Account deletion, step 3). argon2 is asynchronous
      // and better-sqlite3 transactions are synchronous, so the credential check happens before
      // the transaction opens; the destructive part below is still a single atomic unit.
      const authentic = await verifyPassword(account.passwordHash, input.password);
      if (!authentic) throw new DomainError('invalid_credentials');

      // Step 4: the typed username must match `accounts.username` exactly, case included.
      if (input.usernameConfirmation !== account.username) {
        throw new DomainError('validation_failed', {
          message: 'The typed username does not match this account.',
          fields: { usernameConfirmation: 'username_confirmation_mismatch' },
        });
      }

      const removedFiles = deps.withTransaction(() => {
        // Collected before the delete: both sets of rows cascade away with the account, and a
        // staged upload has no sweep of its own once its row is gone.
        const photoIds = repos.photos.listIdsByAccount(account.id);
        const uploadPaths = repos.importStagings.listUploadPathsByAccount(account.id);
        const removed = repos.accounts.deleteById(account.id);
        if (!removed) throw new DomainError('not_found');
        return { photoIds, uploadPaths };
      });

      // Committed: project, snapshots, photos, sessions, tokens, subscriptions, schedule rows and
      // stagings are gone and every session of the account is invalid. Only now are the files
      // unlinked, so a crash between the two leaves orphans for `photo-gc` rather than rows
      // pointing at missing bytes (`architecture/02` § Deletion mechanics).
      for (const photoId of removedFiles.photoIds) {
        await deps.media.unlink(photoId);
      }
      // `architecture/10` § Account deletion leaves nothing behind, and a staged import archive is
      // the account's own data. A file that is already gone is not an error.
      for (const uploadPath of removedFiles.uploadPaths) {
        await unlink(uploadPath).catch(() => undefined);
      }
    },
  };
}
