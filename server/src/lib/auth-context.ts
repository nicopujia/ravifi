/**
 * Request authentication context, CSRF gate and origin check
 * (`architecture/10-security-and-privacy.md` § Sessions, § CSRF and origin).
 *
 * Applied to the root instance rather than as an encapsulated plugin, so every route plugin
 * registered afterwards inherits the decorators without a `fastify-plugin` wrapper.
 */

import { CLIENT_HEADER, CLIENT_HEADER_VALUE, SESSION_COOKIE } from '@ravifi/shared';
import type { CookieSerializeOptions } from '@fastify/cookie';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { DomainError } from './errors.js';
import { SessionStore } from './session-store.js';
import type { AccountRow, Deps } from '../types.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Resolved from the session cookie by the global `onRequest` hook; `null` when anonymous. */
    account: AccountRow | null;
    sessionId: string | null;
  }

  interface FastifyInstance {
    /** The container of `architecture/05` § Composition, so route plugins need no options. */
    deps: Deps;
    /** Throws `unauthenticated` when no valid session cookie was presented. */
    requireSession(request: FastifyRequest, reply: FastifyReply): Promise<AccountRow>;
    /** `requireSession` plus the `email_unverified` gate of `functional/02` § Registration. */
    requireVerified(request: FastifyRequest, reply: FastifyReply): Promise<AccountRow>;
    /** Mint a session row and set the rolling cookie. */
    issueSession(reply: FastifyReply, accountId: string): Promise<void>;
    /** Delete the current session row and clear the cookie. */
    clearSession(request: FastifyRequest, reply: FastifyReply): Promise<void>;
    sessions: SessionStore;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function isApiPath(url: string): boolean {
  return url === '/api' || url.startsWith('/api/');
}

function isMutating(method: string): boolean {
  return !SAFE_METHODS.has(method.toUpperCase());
}

/**
 * `HttpOnly` + `SameSite=Lax` + host-only (no `domain`). `Secure` is production-only so the
 * development server and `app.inject()` tests, which speak plain HTTP, still round-trip a cookie.
 */
export function sessionCookieOptions(deps: Deps): CookieSerializeOptions {
  return {
    httpOnly: true,
    secure: deps.config.env === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: deps.config.sessionTtlDays * 24 * 60 * 60,
  };
}

/**
 * Wire the authentication context onto the root instance. Registration order matters: this runs
 * before any route plugin so their handlers can rely on `request.account`.
 */
export function applyAuthContext(app: FastifyInstance, deps: Deps): void {
  const sessions = new SessionStore(deps.db, deps.clock, deps.ids, deps.config.sessionTtlDays);

  app.decorate('deps', deps);
  app.decorate('sessions', sessions);
  app.decorateRequest('account', null);
  app.decorateRequest('sessionId', null);

  /**
   * CSRF: a custom header cannot be set by a cross-site form, and `Origin` — when the browser
   * sends it — must match the configured public origin. Checked before anything touches the
   * database, so a forged request costs nothing.
   */
  app.addHook('onRequest', async (request) => {
    if (!isApiPath(request.url) || !isMutating(request.method)) return;

    const client = request.headers[CLIENT_HEADER];
    if (client !== CLIENT_HEADER_VALUE) {
      throw new DomainError('forbidden', {
        message: 'This request is missing the Ravifi client header.',
      });
    }

    const origin = request.headers.origin;
    if (typeof origin === 'string' && origin !== '' && origin !== deps.config.publicOrigin) {
      throw new DomainError('forbidden', { message: 'This request came from another origin.' });
    }
  });

  /** Resolve the session cookie, and roll it forward when the session has gone a day untouched. */
  app.addHook('onRequest', async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    if (typeof token !== 'string' || token === '') return;

    const resolved = sessions.resolve(token);
    if (!resolved) {
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return;
    }

    request.account = resolved.account;
    request.sessionId = resolved.session.id;

    if (sessions.needsRoll(resolved.session)) {
      sessions.roll(resolved.session.id);
      reply.setCookie(SESSION_COOKIE, token, sessionCookieOptions(deps));
    }
  });

  app.decorate('requireSession', async function requireSession(
    request: FastifyRequest,
  ): Promise<AccountRow> {
    if (!request.account) throw new DomainError('unauthenticated');
    return request.account;
  });

  app.decorate('requireVerified', async function requireVerified(
    request: FastifyRequest,
  ): Promise<AccountRow> {
    if (!request.account) throw new DomainError('unauthenticated');
    if (request.account.emailVerifiedAt === null) throw new DomainError('email_unverified');
    return request.account;
  });

  app.decorate('issueSession', async function issueSession(
    reply: FastifyReply,
    accountId: string,
  ): Promise<void> {
    const issued = sessions.create(accountId);
    reply.request.sessionId = issued.id;
    reply.setCookie(SESSION_COOKIE, issued.token, sessionCookieOptions(deps));
  });

  app.decorate('clearSession', async function clearSession(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    if (request.sessionId) sessions.delete(request.sessionId);
    request.account = null;
    request.sessionId = null;
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
  });
}
