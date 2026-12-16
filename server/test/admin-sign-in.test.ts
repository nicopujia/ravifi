/**
 * The operator's admin sign-in, an option outside the specification: `GET /api/auth/admin` and its
 * two settings. A real HTTP server on a loopback port stands in for the login service.
 */

import { createServer, type IncomingMessage, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { CLIENT_HEADER, CLIENT_HEADER_VALUE, SESSION_COOKIE } from '@ravifi/shared';
import { ConfigError, loadConfig, testConfig } from '../src/config.js';
import { createLogger } from '../src/lib/logger.js';
import type { Config } from '../src/types.js';
import { createTestApp, seedAccount, type SeededAccount, type TestApp } from './helpers/index.js';

const PASS = 'a-valid-pass';
const PASS_COOKIE = `__Secure-pujia_sso=${PASS}`;
const PUBLIC_ORIGIN = 'https://ravifi.example.test';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    if (cleanup) await cleanup();
  }
});

interface FakeCheck {
  url: string;
  requests: IncomingMessage[];
}

/** By default answers as the real service does: `204` for the valid pass, a redirect otherwise. */
async function fakeCheck(answer?: RequestListener): Promise<FakeCheck> {
  const requests: IncomingMessage[] = [];
  const server = createServer((request, response) => {
    requests.push(request);
    if (answer) {
      answer(request, response);
      return;
    }
    if (request.headers.cookie === PASS_COOKIE) response.writeHead(204).end();
    else response.writeHead(302, { location: '/allowed' }).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(
    () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      }),
  );
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${String(port)}/sso/verify`, requests };
}

interface Setup {
  t: TestApp;
  admin: SeededAccount;
}

/** The id is only known once the account exists, and routes read it when the app is built. */
async function makeApp(
  verifyUrl: string,
  options: { verified?: boolean; logs?: string[] } = {},
): Promise<Setup> {
  const settings = { verifyUrl, accountId: '' };
  const logs = options.logs;
  const t = await createTestApp({
    config: { publicOrigin: PUBLIC_ORIGIN, adminSignIn: settings },
    ...(logs && {
      logger: createLogger(testConfig({ logLevel: 'trace' }), {
        write(line: string) {
          logs.push(line);
        },
      }),
    }),
  });
  cleanups.push(() => t.cleanup());
  const admin = await seedAccount(t, { verified: options.verified ?? true });
  settings.accountId = admin.id;
  return { t, admin };
}

function open(t: TestApp, cookie?: string) {
  return t.app.inject({ method: 'GET', url: '/api/auth/admin', headers: cookie ? { cookie } : {} });
}

type Response = Awaited<ReturnType<typeof open>>;

function sessionCookie(response: Response): string | undefined {
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)?.value;
}

function expectRefused(response: Response): void {
  expect(response.statusCode).toBe(302);
  expect(response.headers.location).toBe('/sign-in');
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.headers['set-cookie']).toBeUndefined();
}

async function signedInAs(t: TestApp, cookie: string): Promise<string | undefined> {
  const response = await t.app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
  return response.json<{ account: { id: string } | null }>().account?.id;
}

function sessionCount(t: TestApp): number {
  const row = t.deps.db.prepare('SELECT COUNT(*) AS total FROM sessions').get() as { total: number };
  return row.total;
}

describe('GET /api/auth/admin', () => {
  it('signs the admin in to the configured account and opens the timeline', async () => {
    const check = await fakeCheck();
    const { t, admin } = await makeApp(check.url);

    const response = await open(t, PASS_COOKIE);

    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe('/timeline');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.cookies).toEqual([
      expect.objectContaining({ name: SESSION_COOKIE, httpOnly: true, sameSite: 'Lax', path: '/' }),
    ]);
    expect(await signedInAs(t, `${SESSION_COOKIE}=${sessionCookie(response) ?? ''}`)).toBe(admin.id);
  });

  it('sends the check only the pass and the public host', async () => {
    const check = await fakeCheck();
    const { t } = await makeApp(check.url);
    const other = await seedAccount(t);

    await t.app.inject({
      method: 'GET',
      url: '/api/auth/admin?to=https://evil.example.test',
      headers: { cookie: `${other.cookie}; ${PASS_COOKIE}`, 'x-forwarded-for': '203.0.113.9' },
    });

    expect(check.requests).toHaveLength(1);
    expect(check.requests[0]?.url).toBe('/sso/verify');
    expect(check.requests[0]?.headers).toEqual({
      host: 'ravifi.example.test',
      cookie: PASS_COOKIE,
      connection: expect.any(String) as string,
    });
  });

  it('refuses a visitor without a pass, without asking', async () => {
    const check = await fakeCheck();
    const { t } = await makeApp(check.url);

    expectRefused(await open(t));
    expectRefused(await open(t, '__Secure-pujia_sso='));
    expect(check.requests).toHaveLength(0);
  });

  it('refuses a wrong pass and does not follow the redirect', async () => {
    // Following it would reach a 204.
    const check = await fakeCheck((request, response) => {
      if (request.url === '/allowed') response.writeHead(204).end();
      else response.writeHead(302, { location: '/allowed' }).end();
    });
    const { t } = await makeApp(check.url);

    expectRefused(await open(t, '__Secure-pujia_sso=wrong'));
    expect(check.requests).toHaveLength(1);
  });

  it('keeps a crafted pass inside its own cookie', async () => {
    const check = await fakeCheck();
    const { t } = await makeApp(check.url);

    // Decodes to `x; __Secure-pujia_sso=a-valid-pass`, then to a line break and another header.
    expectRefused(await open(t, `__Secure-pujia_sso=x%3B%20__Secure-pujia_sso%3D${PASS}`));
    expectRefused(await open(t, '__Secure-pujia_sso=x%0D%0AHost%3A%20evil.example.test'));
    expect(check.requests.map((request) => request.headers.cookie?.split(';').length)).toEqual([1, 1]);
  });

  it.each([200, 401, 403, 500])('takes a %i answer as no', async (status) => {
    const check = await fakeCheck((_request, response) => response.writeHead(status).end('body'));
    const { t } = await makeApp(check.url);

    expectRefused(await open(t, PASS_COOKIE));
  });

  it('takes an unreachable check as no', async () => {
    // Port 1 on loopback has no listener.
    const { t } = await makeApp('http://127.0.0.1:1/sso/verify');

    expectRefused(await open(t, PASS_COOKIE));
  });

  it('takes a dropped connection as no', async () => {
    const check = await fakeCheck((request) => request.socket.destroy());
    const { t } = await makeApp(check.url);

    expectRefused(await open(t, PASS_COOKIE));
  });

  it('gives up on a check that never answers', async () => {
    const check = await fakeCheck(() => undefined);
    const { t } = await makeApp(check.url);

    const startedAt = performance.now();
    expectRefused(await open(t, PASS_COOKIE));
    expect(performance.now() - startedAt).toBeLessThan(4000);
  });

  it('takes a missing or unverified account as no', async () => {
    const check = await fakeCheck();

    const missing = await makeApp(check.url);
    missing.t.deps.repos.accounts.deleteById(missing.admin.id);
    expectRefused(await open(missing.t, PASS_COOKIE));

    const unverified = await makeApp(check.url, { verified: false });
    expectRefused(await open(unverified.t, PASS_COOKIE));
    expectRefused(await open(unverified.t, `${unverified.admin.cookie}; ${PASS_COOKIE}`));
  });

  it('only redirects when the admin is already signed in', async () => {
    const check = await fakeCheck();
    const { t, admin } = await makeApp(check.url);
    const before = sessionCount(t);

    const response = await open(t, `${admin.cookie}; ${PASS_COOKIE}`);

    expect(response.headers.location).toBe('/timeline');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(sessionCount(t)).toBe(before);
  });

  it('moves the admin from another account to the configured one', async () => {
    const check = await fakeCheck();
    const { t, admin } = await makeApp(check.url);
    const other = await seedAccount(t);
    // Old enough that the rolling refresh reissues the other cookie on the same response.
    t.clock.advanceDays(2);

    const response = await open(t, `${other.cookie}; ${PASS_COOKIE}`);

    expect(response.headers.location).toBe('/timeline');
    expect(response.cookies).toHaveLength(1);
    expect(await signedInAs(t, `${SESSION_COOKIE}=${sessionCookie(response) ?? ''}`)).toBe(admin.id);
  });

  it('leaves another visitor signed in as they were when refused', async () => {
    const check = await fakeCheck();
    const { t } = await makeApp(check.url);
    const other = await seedAccount(t);

    expectRefused(await open(t, other.cookie));
    expectRefused(await open(t, `${other.cookie}; __Secure-pujia_sso=wrong`));
    expect(await signedInAs(t, other.cookie)).toBe(other.id);
  });

  it('does not let the pass count anywhere else, or change password sign-in', async () => {
    const check = await fakeCheck();
    const { t } = await makeApp(check.url);
    const other = await seedAccount(t);

    expect(await signedInAs(t, PASS_COOKIE)).toBeUndefined();

    const signIn = (password: string) =>
      t.app.inject({
        method: 'POST',
        url: '/api/auth/sign-in',
        headers: { [CLIENT_HEADER]: CLIENT_HEADER_VALUE, cookie: PASS_COOKIE },
        payload: { email: other.email, password },
      });
    expect((await signIn('not the password')).statusCode).toBe(401);
    const response = await signIn(other.password);
    expect(response.statusCode).toBe(200);
    expect(response.json<{ account: { id: string } }>().account.id).toBe(other.id);
    expect(check.requests).toHaveLength(0);
  });

  it('limits attempts per address without using up password sign-in', async () => {
    const check = await fakeCheck();
    const { t } = await makeApp(check.url);
    const other = await seedAccount(t);

    for (let attempt = 0; attempt < 30; attempt += 1) {
      expectRefused(await open(t, '__Secure-pujia_sso=wrong'));
    }
    const blocked = await open(t, PASS_COOKIE);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['cache-control']).toBe('no-store');
    expect(blocked.headers['set-cookie']).toBeUndefined();
    expect(check.requests).toHaveLength(30);

    const signIn = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in',
      headers: { [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
      payload: { email: other.email, password: other.password },
    });
    expect(signIn.statusCode).toBe(200);
  });

  it('never logs the pass', async () => {
    const logs: string[] = [];
    const check = await fakeCheck();
    const allowed = await makeApp(check.url, { logs });
    await open(allowed.t, PASS_COOKIE);
    const unreachable = await makeApp('http://127.0.0.1:1/sso/verify', { logs });
    await open(unreachable.t, PASS_COOKIE);

    expect(logs.join('')).toContain('/api/auth/admin');
    expect(logs.join('')).toContain('ECONNREFUSED');
    expect(logs.join('')).not.toContain(PASS);
  });

  it('does not exist when the option is off', async () => {
    const t = await createTestApp();
    cleanups.push(() => t.cleanup());

    const response = await open(t, PASS_COOKIE);

    expect(response.statusCode).toBe(404);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('not_found');
    expect(response.headers['set-cookie']).toBeUndefined();
  });
});

describe('admin sign-in settings', () => {
  const REQUIRED = {
    RAVIFI_PUBLIC_ORIGIN: PUBLIC_ORIGIN,
    RAVIFI_DATA_DIR: '/tmp/ravifi-config-test',
    RAVIFI_SMTP_URL: 'memory:',
    RAVIFI_MAIL_FROM: 'Ravifi <ravifi@example.test>',
    RAVIFI_SUPPORT_EMAIL: 'support@example.test',
    RAVIFI_VAPID_PUBLIC_KEY: 'public',
    RAVIFI_VAPID_PRIVATE_KEY: 'private',
    RAVIFI_VAPID_SUBJECT: 'mailto:support@example.test',
  };
  const URL_SETTING = { RAVIFI_ADMIN_VERIFY_URL: 'http://127.0.0.1:8044/sso/verify' };
  const ID_SETTING = { RAVIFI_ADMIN_ACCOUNT_ID: '01HZZZZZZZZZZZZZZZZZZZZZZZ' };

  function load(extra: Record<string, string>): Config['adminSignIn'] {
    return loadConfig({ ...REQUIRED, ...extra }).adminSignIn;
  }

  it('is off with neither setting and on with both', () => {
    expect(load({})).toBeNull();
    expect(load({ RAVIFI_ADMIN_VERIFY_URL: '', RAVIFI_ADMIN_ACCOUNT_ID: ' ' })).toBeNull();
    expect(load({ ...URL_SETTING, ...ID_SETTING })).toEqual({
      verifyUrl: URL_SETTING.RAVIFI_ADMIN_VERIFY_URL,
      accountId: ID_SETTING.RAVIFI_ADMIN_ACCOUNT_ID,
    });
  });

  it('refuses to start with only one of them, naming the missing one', () => {
    expect(() => load(URL_SETTING)).toThrow(ConfigError);
    expect(() => load(URL_SETTING)).toThrow(/^ {2}RAVIFI_ADMIN_ACCOUNT_ID:/m);
    expect(() => load(ID_SETTING)).toThrow(/^ {2}RAVIFI_ADMIN_VERIFY_URL:/m);
  });

  it('refuses an address it cannot ask', () => {
    for (const url of ['not a url', 'https://example.test/verify', 'file:///etc/passwd']) {
      expect(() => load({ ...ID_SETTING, RAVIFI_ADMIN_VERIFY_URL: url })).toThrow(ConfigError);
    }
  });
});
