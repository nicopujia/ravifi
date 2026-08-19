/**
 * Registration, sign-in, sign-out, session read, email verification and password recovery
 * (`functional/02-accounts-projects-and-data.md` § Registration and verification, § Authentication;
 * `architecture/10-security-and-privacy.md` § Credentials, § Rate limits).
 */

import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyPluginAsync } from 'fastify';
import { CLIENT_HEADER, CLIENT_HEADER_VALUE, SESSION_COOKIE } from '@ravifi/shared';
import { EMAIL_VERIFICATION_TTL_MS, PASSWORD_RESET_TTL_MS } from '../src/services/auth.js';
import { createTestApp, seedAccount, type TestApp } from './helpers/index.js';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    if (cleanup) await cleanup();
  }
});

/** A probe for the `requireVerified` gate; the real guarded routes belong to later increments. */
const probeRoutes: FastifyPluginAsync = async (app) => {
  app.get('/probe/verified', async (request, reply) => {
    const account = await app.requireVerified(request, reply);
    return { accountId: account.id };
  });
};

async function makeApp(overrides?: Parameters<typeof createTestApp>[0]): Promise<TestApp> {
  const t = await createTestApp({ testRoutes: probeRoutes, ...overrides });
  cleanups.push(() => t.cleanup());
  return t;
}

const CLIENT: Record<string, string> = { [CLIENT_HEADER]: CLIENT_HEADER_VALUE };

function cookieFrom(response: { cookies: unknown[] }): string | undefined {
  for (const raw of response.cookies) {
    const cookie = raw as { name?: string; value?: string };
    if (cookie.name === SESSION_COOKIE && cookie.value !== undefined && cookie.value !== '') {
      return `${SESSION_COOKIE}=${cookie.value}`;
    }
  }
  return undefined;
}

const CREDENTIALS = {
  username: 'nadia',
  email: 'Nadia@Example.Test',
  password: 'correct horse battery staple',
};

function register(t: TestApp, overrides: Partial<typeof CREDENTIALS> = {}) {
  return t.app.inject({
    method: 'POST',
    url: '/api/auth/register',
    headers: CLIENT,
    payload: { ...CREDENTIALS, ...overrides },
  });
}

describe('POST /api/auth/register', () => {
  it('creates an unverified, private account, signs it in and mails a verification link', async () => {
    const t = await makeApp();

    const response = await register(t);

    expect(response.statusCode).toBe(201);
    const body = response.json<{ account: Record<string, unknown> }>();
    expect(Object.keys(body.account).sort()).toEqual([
      'createdAt',
      'email',
      'emailVerified',
      'hasProject',
      'id',
      'profilePublic',
      'publicProfileUrl',
      'username',
    ]);
    expect(body.account).toMatchObject({
      username: 'nadia',
      email: 'Nadia@Example.Test',
      emailVerified: false,
      profilePublic: false,
      hasProject: false,
      publicProfileUrl: `${t.deps.config.publicOrigin}/u/nadia`,
    });
    expect(JSON.stringify(body)).not.toContain('argon2');

    const cookie = cookieFrom(response);
    expect(cookie).toBeDefined();

    const message = t.mailer.lastFor('Nadia@Example.Test');
    expect(message?.template).toBe('email_verification');
    expect(t.mailer.tokenFor('Nadia@Example.Test')).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('signs the new account in but keeps it out of every verified route', async () => {
    const t = await makeApp();
    const cookie = cookieFrom(await register(t));

    const session = await t.app.inject({ method: 'GET', url: '/api/session', headers: { cookie: cookie ?? '' } });
    expect(session.json<{ account: { id: string } | null }>().account).not.toBeNull();

    const guarded = await t.app.inject({
      method: 'GET',
      url: '/api/probe/verified',
      headers: { cookie: cookie ?? '' },
    });
    expect(guarded.statusCode).toBe(403);
    expect(guarded.json<{ error: { code: string } }>().error.code).toBe('email_unverified');
  });

  it('rejects a taken username case-insensitively', async () => {
    const t = await makeApp();
    await register(t);

    const response = await register(t, { username: 'NADIA', email: 'other@example.test' });

    expect(response.statusCode).toBe(409);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('username_taken');
    expect(t.mailer.lastFor('other@example.test')).toBeUndefined();
  });

  it('rejects a taken email case-insensitively', async () => {
    const t = await makeApp();
    await register(t);

    const response = await register(t, { username: 'someoneelse', email: 'NADIA@example.TEST' });

    expect(response.statusCode).toBe(409);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('email_taken');
  });

  it('returns the shared validator issue codes for a bad body', async () => {
    const t = await makeApp();

    const response = await register(t, { username: 'admin', password: 'short' });

    expect(response.statusCode).toBe(400);
    const error = response.json<{ error: { code: string; fields: Record<string, string> } }>().error;
    expect(error.code).toBe('validation_failed');
    expect(error.fields['username']).toBe('username_reserved');
    expect(error.fields['password']).toBe('password_too_short');
  });

  it('is limited to five attempts an hour per IP', async () => {
    const t = await makeApp();

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const ok = await register(t, { username: `user${attempt}`, email: `user${attempt}@example.test` });
      expect(ok.statusCode).toBe(201);
    }

    const blocked = await register(t, { username: 'user6', email: 'user6@example.test' });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json<{ error: { code: string } }>().error.code).toBe('rate_limited');
    expect(blocked.headers['retry-after']).toBeDefined();
  });
});

describe('POST /api/auth/sign-in', () => {
  it('returns the account and a session cookie', async () => {
    const t = await makeApp();
    const seeded = await seedAccount(t, { email: 'ana@example.test', password: 'a long enough password' });

    const response = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in',
      headers: CLIENT,
      payload: { email: 'ANA@EXAMPLE.TEST', password: 'a long enough password' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<{ account: { id: string } }>().account.id).toBe(seeded.id);
    expect(cookieFrom(response)).toBeDefined();
  });

  it('answers identically for an unknown address and a wrong password', async () => {
    const t = await makeApp();
    await seedAccount(t, { email: 'ana@example.test', password: 'a long enough password' });

    const startedUnknown = Date.now();
    const unknown = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in',
      headers: CLIENT,
      payload: { email: 'nobody@example.test', password: 'a long enough password' },
    });
    const unknownMs = Date.now() - startedUnknown;

    const wrongPassword = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in',
      headers: CLIENT,
      payload: { email: 'ana@example.test', password: 'some other password' },
    });

    expect(unknown.statusCode).toBe(401);
    expect(wrongPassword.statusCode).toBe(401);
    expect(unknown.json()).toEqual(wrongPassword.json());
    expect(unknown.json<{ error: { code: string } }>().error.code).toBe('invalid_credentials');
    expect(cookieFrom(unknown)).toBeUndefined();
    expect(cookieFrom(wrongPassword)).toBeUndefined();
    // The unknown-address path still pays for one argon2 verify, so it cannot be told apart by
    // how quickly it answers.
    expect(unknownMs).toBeGreaterThan(5);
  });

  it('is rate limited', async () => {
    const t = await makeApp();
    await seedAccount(t, { email: 'ana@example.test', password: 'a long enough password' });

    let last = 0;
    for (let attempt = 1; attempt <= 11; attempt += 1) {
      const response = await t.app.inject({
        method: 'POST',
        url: '/api/auth/sign-in',
        headers: CLIENT,
        payload: { email: 'ana@example.test', password: 'wrong password here' },
      });
      last = response.statusCode;
    }

    expect(last).toBe(429);
  });
});

describe('GET /api/session and POST /api/auth/sign-out', () => {
  it('reports null for an anonymous caller', async () => {
    const t = await makeApp();
    const response = await t.app.inject({ method: 'GET', url: '/api/session' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ account: null });
  });

  it('clears the cookie and the session row on sign-out', async () => {
    const t = await makeApp();
    const seeded = await seedAccount(t);

    const response = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-out',
      headers: { ...CLIENT, cookie: seeded.cookie },
    });

    expect(response.statusCode).toBe(204);
    const rows = t.deps.db
      .prepare('SELECT COUNT(*) AS total FROM sessions WHERE account_id = ?')
      .get(seeded.id) as { total: number };
    expect(rows.total).toBe(0);

    const after = await t.app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { cookie: seeded.cookie },
    });
    expect(after.json()).toEqual({ account: null });
  });
});

describe('email verification', () => {
  it('confirms the address once and only once', async () => {
    const t = await makeApp();
    await register(t);
    const token = t.mailer.tokenFor(CREDENTIALS.email);

    const first = await t.app.inject({
      method: 'POST',
      url: '/api/auth/email-verification/confirm',
      headers: CLIENT,
      payload: { token },
    });

    expect(first.statusCode).toBe(200);
    expect(first.json<{ account: { emailVerified: boolean } }>().account.emailVerified).toBe(true);
    expect(t.mailer.lastFor(CREDENTIALS.email)?.template).toBe('email_verified');

    const second = await t.app.inject({
      method: 'POST',
      url: '/api/auth/email-verification/confirm',
      headers: CLIENT,
      payload: { token },
    });
    expect(second.statusCode).toBe(400);
    expect(second.json<{ error: { code: string } }>().error.code).toBe('invalid_token');
  });

  it('rejects an unknown token and an expired one, changing nothing', async () => {
    const t = await makeApp();
    await register(t);
    const token = t.mailer.tokenFor(CREDENTIALS.email);

    const unknown = await t.app.inject({
      method: 'POST',
      url: '/api/auth/email-verification/confirm',
      headers: CLIENT,
      payload: { token: 'not-a-real-token' },
    });
    expect(unknown.json<{ error: { code: string } }>().error.code).toBe('invalid_token');

    t.clock.advanceMs(EMAIL_VERIFICATION_TTL_MS + 1);
    const expired = await t.app.inject({
      method: 'POST',
      url: '/api/auth/email-verification/confirm',
      headers: CLIENT,
      payload: { token },
    });
    expect(expired.statusCode).toBe(400);
    expect(expired.json<{ error: { code: string } }>().error.code).toBe('invalid_token');

    const row = t.deps.db
      .prepare('SELECT email_verified_at FROM accounts WHERE email_lower = ?')
      .get('nadia@example.test') as { email_verified_at: string | null };
    expect(row.email_verified_at).toBeNull();
  });

  it('resends a link that supersedes the previous one', async () => {
    const t = await makeApp();
    const seeded = await seedAccount(t, { verified: false, email: 'unverified@example.test' });

    const first = await t.app.inject({
      method: 'POST',
      url: '/api/auth/email-verification/resend',
      headers: { ...CLIENT, cookie: seeded.cookie },
    });
    expect(first.statusCode).toBe(202);
    const firstToken = t.mailer.tokenFor(seeded.email);

    await t.app.inject({
      method: 'POST',
      url: '/api/auth/email-verification/resend',
      headers: { ...CLIENT, cookie: seeded.cookie },
    });
    const secondToken = t.mailer.tokenFor(seeded.email);
    expect(secondToken).not.toBe(firstToken);

    const stale = await t.app.inject({
      method: 'POST',
      url: '/api/auth/email-verification/confirm',
      headers: CLIENT,
      payload: { token: firstToken },
    });
    expect(stale.json<{ error: { code: string } }>().error.code).toBe('invalid_token');

    const fresh = await t.app.inject({
      method: 'POST',
      url: '/api/auth/email-verification/confirm',
      headers: CLIENT,
      payload: { token: secondToken },
    });
    expect(fresh.statusCode).toBe(200);
  });

  it('requires a session and is limited to three resends an hour per account', async () => {
    const t = await makeApp();
    const seeded = await seedAccount(t, { verified: false });

    const anonymous = await t.app.inject({
      method: 'POST',
      url: '/api/auth/email-verification/resend',
      headers: CLIENT,
    });
    expect(anonymous.statusCode).toBe(401);

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const ok = await t.app.inject({
        method: 'POST',
        url: '/api/auth/email-verification/resend',
        headers: { ...CLIENT, cookie: seeded.cookie },
      });
      expect(ok.statusCode).toBe(202);
    }

    const blocked = await t.app.inject({
      method: 'POST',
      url: '/api/auth/email-verification/resend',
      headers: { ...CLIENT, cookie: seeded.cookie },
    });
    expect(blocked.statusCode).toBe(429);
  });
});

describe('password reset', () => {
  function requestReset(t: TestApp, email: string) {
    return t.app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/request',
      headers: CLIENT,
      payload: { email },
    });
  }

  it('answers 202 for a registered and an unregistered address alike', async () => {
    const t = await makeApp();
    await seedAccount(t, { email: 'ana@example.test' });

    const known = await requestReset(t, 'ana@example.test');
    const unknown = await requestReset(t, 'nobody@example.test');

    expect(known.statusCode).toBe(202);
    expect(unknown.statusCode).toBe(202);
    expect(known.body).toBe(unknown.body);
    expect(t.mailer.lastFor('ana@example.test')?.template).toBe('password_reset');
    expect(t.mailer.lastFor('nobody@example.test')).toBeUndefined();
  });

  it('changes the password, keeps only the session it created and mails a notice', async () => {
    const t = await makeApp();
    const seeded = await seedAccount(t, { email: 'ana@example.test', password: 'the old password' });
    await requestReset(t, 'ana@example.test');
    const token = t.mailer.tokenFor('ana@example.test');

    const response = await t.app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/confirm',
      headers: CLIENT,
      payload: { token, password: 'a brand new password' },
    });

    expect(response.statusCode).toBe(200);
    expect(t.mailer.lastFor('ana@example.test')?.template).toBe('password_changed');

    // The session that existed before the reset is gone; the one the reset issued still works.
    const oldSession = await t.app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { cookie: seeded.cookie },
    });
    expect(oldSession.json()).toEqual({ account: null });

    const newCookie = cookieFrom(response);
    expect(newCookie).toBeDefined();
    const kept = await t.app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { cookie: newCookie ?? '' },
    });
    expect(kept.json<{ account: { id: string } | null }>().account?.id).toBe(seeded.id);

    const sessions = t.deps.db
      .prepare('SELECT COUNT(*) AS total FROM sessions WHERE account_id = ?')
      .get(seeded.id) as { total: number };
    expect(sessions.total).toBe(1);

    const signIn = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in',
      headers: CLIENT,
      payload: { email: 'ana@example.test', password: 'a brand new password' },
    });
    expect(signIn.statusCode).toBe(200);

    const stalePassword = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in',
      headers: CLIENT,
      payload: { email: 'ana@example.test', password: 'the old password' },
    });
    expect(stalePassword.statusCode).toBe(401);
  });

  it('refuses a consumed or expired token and leaves the password alone', async () => {
    const t = await makeApp();
    await seedAccount(t, { email: 'ana@example.test', password: 'the old password' });
    await requestReset(t, 'ana@example.test');
    const token = t.mailer.tokenFor('ana@example.test');

    const first = await t.app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/confirm',
      headers: CLIENT,
      payload: { token, password: 'a brand new password' },
    });
    expect(first.statusCode).toBe(200);

    const replay = await t.app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/confirm',
      headers: CLIENT,
      payload: { token, password: 'yet another password' },
    });
    expect(replay.statusCode).toBe(400);
    expect(replay.json<{ error: { code: string } }>().error.code).toBe('invalid_token');

    await requestReset(t, 'ana@example.test');
    const secondToken = t.mailer.tokenFor('ana@example.test');
    t.clock.advanceMs(PASSWORD_RESET_TTL_MS + 1);
    const expired = await t.app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/confirm',
      headers: CLIENT,
      payload: { token: secondToken, password: 'a third password entry' },
    });
    expect(expired.statusCode).toBe(400);
    expect(expired.json<{ error: { code: string } }>().error.code).toBe('invalid_token');

    // Still the password the first, successful reset installed.
    const signIn = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in',
      headers: CLIENT,
      payload: { email: 'ana@example.test', password: 'a brand new password' },
    });
    expect(signIn.statusCode).toBe(200);
  });

  it('is limited to three requests an hour for the same address', async () => {
    const t = await makeApp();
    await seedAccount(t, { email: 'ana@example.test' });
    await seedAccount(t, { email: 'bea@example.test' });

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      expect((await requestReset(t, 'ana@example.test')).statusCode).toBe(202);
    }

    const blocked = await requestReset(t, 'ana@example.test');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json<{ error: { code: string } }>().error.code).toBe('rate_limited');

    // A different address has its own bucket and is still below the per-IP allowance.
    expect((await requestReset(t, 'bea@example.test')).statusCode).toBe(202);
  });
});
