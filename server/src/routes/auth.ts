/**
 * `POST /api/auth/*` and `GET /api/session` — the session surface of
 * `architecture/04-api-contract.md` § Session and accounts.
 *
 * Handlers parse with the shared zod schemas, call exactly one service method and let the
 * app-level error handler turn a `DomainError` into the envelope. No SQL and no rules live here
 * (`architecture/05-server-runtime.md` § Layering rules).
 */

import {
  emailVerificationSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  registrationSchema,
  signInSchema,
} from '@ravifi/shared';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { ADMIN_PASS_COOKIE } from '../lib/admin-check.js';
import { DomainError } from '../lib/errors.js';
import { createAccountService } from '../services/account.js';
import { createAdminSignInService } from '../services/admin-sign-in.js';
import { createAuthService } from '../services/auth.js';
import { createNotificationService } from '../services/notifications.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/**
 * `architecture/10-security-and-privacy.md` § Rate limits. The IP buckets ride on the route's own
 * `config.rateLimit`; the identifier buckets need the parsed body, so they run as a `preHandler`
 * over a second limiter (see {@link identifierLimit}).
 */
const LIMITS = {
  register: { max: 5, timeWindow: HOUR },
  signInPerIp: { max: 10, timeWindow: 15 * MINUTE },
  signInPerEmail: { max: 10, timeWindow: 15 * MINUTE },
  resetPerIp: { max: 10, timeWindow: HOUR },
  resetPerEmail: { max: 3, timeWindow: HOUR },
  resendPerAccount: { max: 3, timeWindow: HOUR },
  /** Not in that table, because the route is not in the spec. */
  adminPerIp: { max: 30, timeWindow: 15 * MINUTE },
} as const;

/**
 * `@fastify/rate-limit` *throws* whatever its `errorResponseBuilder` returns, so returning a
 * `DomainError` — rather than a bare envelope object — is what lets the app-level error handler
 * recognise it and answer `429 rate_limited` instead of `500`.
 */
function rateLimitError(): DomainError {
  return new DomainError('rate_limited');
}

/** The submitted address, lower-cased, as a rate-limit key; absent or malformed bodies key by IP. */
function emailKey(request: FastifyRequest): string | null {
  const body: unknown = request.body;
  if (typeof body !== 'object' || body === null) return null;
  const email = (body as { email?: unknown }).email;
  if (typeof email !== 'string' || email.trim() === '') return null;
  return `email:${email.trim().toLowerCase()}`;
}

const authRoutes: FastifyPluginAsync = async (app) => {
  const auth = createAuthService(app.deps);
  const accounts = createAccountService(app.deps);
  const notifications = createNotificationService(app.deps);

  /**
   * A second rate-limit bucket for the same route, keyed by something only the parsed body knows.
   * `@fastify/rate-limit` allows one `config.rateLimit` per route, and the table in
   * `architecture/10` asks for two on sign-in and on the reset request, so the second one is
   * applied by hand. Its store is a private child, so the two buckets never share counters.
   */
  function identifierLimit(
    limit: { max: number; timeWindow: number },
    key: (request: FastifyRequest) => string | null,
  ): (request: FastifyRequest, reply: FastifyReply) => Promise<void> {
    const check = app.createRateLimit({
      max: limit.max,
      timeWindow: limit.timeWindow,
      keyGenerator: (request) => key(request) ?? `ip:${request.ip}`,
    });
    return async function enforce(request, reply) {
      const result = await check(request);
      // `isAllowed` is only true for an allow-listed request; every other caller comes back with
      // the counters, and `isExceeded` is the one that says the bucket is empty.
      if (result.isAllowed || !result.isExceeded) return;
      reply.header('retry-after', String(result.ttlInSeconds));
      throw rateLimitError();
    };
  }

  /**
   * `201` and a session cookie. Registration is open and deliberately signs the new account in
   * while it is still unverified: it has to be able to complete verification, and `requireVerified`
   * is what keeps it out of everything else (`functional/02` § Registration and verification).
   */
  app.post(
    '/auth/register',
    { config: { rateLimit: { ...LIMITS.register, errorResponseBuilder: rateLimitError } } },
    async (request, reply) => {
      const input = registrationSchema.parse(request.body);
      const result = await auth.register(input);
      await app.issueSession(reply, result.accountId);
      return reply.status(201).send({ account: result.account });
    },
  );

  app.post(
    '/auth/sign-in',
    {
      config: { rateLimit: { ...LIMITS.signInPerIp, errorResponseBuilder: rateLimitError } },
      preHandler: identifierLimit(LIMITS.signInPerEmail, emailKey),
    },
    async (request, reply) => {
      const input = signInSchema.parse(request.body);
      const result = await auth.signIn(input);
      await app.issueSession(reply, result.accountId);
      return reply.status(200).send({ account: result.account });
    },
  );

  /**
   * A body is optional and never a reason to refuse: signing out has to work. The endpoint is this
   * browser's own push subscription, which must not outlive the session it was made in.
   */
  app.post('/auth/sign-out', async (request, reply) => {
    const { endpoint } = (request.body ?? {}) as { endpoint?: unknown };
    if (request.account && typeof endpoint === 'string') {
      notifications.forgetBrowser(request.account, endpoint);
    }
    await app.clearSession(request, reply);
    return reply.status(204).send();
  });

  /** Anonymous callers get `{ account: null }`, not a `401`: the SPA boots on this answer. */
  app.get('/session', async (request) => ({
    account: request.account ? accounts.projection(request.account) : null,
  }));

  app.post('/auth/email-verification/confirm', async (request, reply) => {
    const input = emailVerificationSchema.parse(request.body);
    const account = await auth.confirmEmailVerification(input.token);
    return reply.status(200).send({ account });
  });

  /**
   * `202` regardless: the caller is the account owner, so there is nothing to conceal, and an
   * already-verified address simply produces no mail.
   */
  app.post(
    '/auth/email-verification/resend',
    {
      config: {
        rateLimit: {
          ...LIMITS.resendPerAccount,
          errorResponseBuilder: rateLimitError,
          keyGenerator: (request: FastifyRequest) =>
            request.account ? `account:${request.account.id}` : `ip:${request.ip}`,
        },
      },
    },
    async (request, reply) => {
      const account = await app.requireSession(request, reply);
      await auth.resendEmailVerification(account);
      return reply.status(202).send();
    },
  );

  /** Always `202`, so the response cannot be used to test whether an address is registered. */
  app.post(
    '/auth/password-reset/request',
    {
      config: { rateLimit: { ...LIMITS.resetPerIp, errorResponseBuilder: rateLimitError } },
      preHandler: identifierLimit(LIMITS.resetPerEmail, emailKey),
    },
    async (request, reply) => {
      const input = passwordResetRequestSchema.parse(request.body);
      await auth.requestPasswordReset(input.email);
      return reply.status(202).send();
    },
  );

  /**
   * The reset drops every session of the account; the cookie issued here is therefore the only one
   * left, which is exactly "all sessions except the one created by the reset flow"
   * (`architecture/10` § Credentials).
   */
  app.post('/auth/password-reset/confirm', async (request, reply) => {
    const input = passwordResetConfirmSchema.parse(request.body);
    const result = await auth.confirmPasswordReset(input);
    await app.issueSession(reply, result.accountId);
    return reply.status(200).send({ account: result.account });
  });

  /**
   * An operator option outside the specification: a link on the operator's admin site opens this
   * page, and a browser signed in there arrives on the timeline without a second sign-in. Anyone
   * else is sent to the ordinary sign-in page with their session, if any, untouched.
   *
   * It is a `GET` that can start a session, so the CSRF gate does not cover it. The most another
   * site can do by opening it is sign the operator in to their own account. It reads nothing but
   * cookies, so a visitor cannot choose the account or where the redirect goes.
   */
  const { adminSignIn: settings } = app.deps.config;
  if (settings !== null) {
    const adminSignIn = createAdminSignInService(app.deps, settings);
    app.get(
      '/auth/admin',
      { config: { rateLimit: { ...LIMITS.adminPerIp, errorResponseBuilder: rateLimitError } } },
      async (request, reply) => {
        const accountId = await adminSignIn.authorize(
          request.account,
          request.cookies[ADMIN_PASS_COOKIE],
        );
        if (accountId === null) return reply.redirect('/sign-in');
        if (request.account?.id !== accountId) await app.issueSession(reply, accountId);
        return reply.redirect('/timeline');
      },
    );
  }
};

export default authRoutes;
