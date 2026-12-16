/**
 * Signs the operator in to their own account when they are already signed in to their admin site.
 *
 * This is an operator option outside the specification. It is off unless both of its settings are
 * present, and it can only ever answer with the one configured account.
 */

import { askAdminCheck } from '../lib/admin-check.js';
import type { AccountRow, AdminSignInConfig, Deps } from '../types.js';

export interface AdminSignInService {
  /**
   * The configured account's id when this browser may use it, otherwise `null`. Every failure is a
   * `null`: the visitor can still sign in with a password.
   */
  authorize(current: AccountRow | null, pass: string | undefined): Promise<string | null>;
}

export function createAdminSignInService(
  deps: Deps,
  settings: AdminSignInConfig,
): AdminSignInService {
  const host = new URL(deps.config.publicOrigin).host;

  async function isAdmin(pass: string): Promise<boolean> {
    try {
      return (await askAdminCheck(settings.verifyUrl, host, pass)) === 204;
    } catch (error) {
      // The name and code only: neither can carry the pass.
      const { name, code } = error as NodeJS.ErrnoException;
      deps.logger.warn({ name, code }, 'admin check failed');
      return false;
    }
  }

  return {
    async authorize(current, pass) {
      if (current?.id === settings.accountId && current.emailVerifiedAt !== null) return current.id;
      if (!pass || !(await isAdmin(pass))) return null;

      const account = deps.repos.accounts.findById(settings.accountId);
      if (!account || account.emailVerifiedAt === null) {
        deps.logger.warn('the configured admin account is missing or unverified');
        return null;
      }
      return account.id;
    },
  };
}
