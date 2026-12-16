/**
 * Asks the operator's own login service whether a browser's pass belongs to the operator.
 *
 * This is an operator option outside the specification; see `services/admin-sign-in.ts`.
 */

import { request } from 'node:http';

/** Set by the login service for every site on the operator's domain. */
export const ADMIN_PASS_COOKIE = '__Secure-pujia_sso';

/** Covers the whole exchange, so a service that answers slowly counts as one that does not. */
const CHECK_TIMEOUT_MS = 2000;

/**
 * The status the login service answers with. Rejects when there is no answer in time.
 *
 * `node:http` rather than `fetch`, because the service decides by the `Host` header and `fetch`
 * does not let a caller set it. It also never follows a redirect, which here means "no".
 */
export function askAdminCheck(verifyUrl: string, host: string, pass: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const outgoing = request(verifyUrl, {
      // Encoded, so a crafted value cannot add a second cookie. A real pass is unchanged by it.
      headers: { host, cookie: `${ADMIN_PASS_COOKIE}=${encodeURIComponent(pass)}` },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    outgoing.on('response', (response) => {
      resolve(response.statusCode ?? 0);
      // Only the status matters, so the body is never read.
      response.destroy();
    });
    outgoing.on('error', reject);
    // A connection can also end with neither of the above; settling twice is harmless.
    outgoing.on('close', () => {
      reject(new Error('the admin check closed without an answer'));
    });
    outgoing.end();
  });
}
