/**
 * The push subscription endpoints (`architecture/04-api-contract.md` § Push).
 *
 * The endpoint URL is the installation's identity, so the interesting assertions are about
 * identity and reach: a repeated `PUT` updates one row instead of creating a second deliverable
 * installation, keys never travel back out, and no route lets one account touch another's row.
 */

import { afterEach, describe, expect, it } from 'vitest';
import type { LightMyRequestResponse } from 'fastify';
import type { ApiErrorBody, PushSubscriptionDto } from '@ravifi/shared';
import {
  createTestApp,
  seedAccount,
  seedProject,
  signedInHeaders,
  type SeededAccount,
  type TestApp,
} from './helpers/index.js';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    if (cleanup) await cleanup();
  }
});

async function makeApp(): Promise<TestApp> {
  const t = await createTestApp();
  cleanups.push(() => t.cleanup());
  return t;
}

const ENDPOINT = 'https://push.example.test/send/installation-one';

function subscriptionBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    endpoint: ENDPOINT,
    keys: { p256dh: 'p256dh-test-key', auth: 'auth-test-key' },
    timeZone: 'Europe/Madrid',
    ...overrides,
  };
}

function errorOf(response: LightMyRequestResponse): ApiErrorBody['error'] {
  return (response.json() as ApiErrorBody).error;
}

function subscriptionOf(response: LightMyRequestResponse): PushSubscriptionDto {
  return (response.json() as { subscription: PushSubscriptionDto }).subscription;
}

async function put(
  t: TestApp,
  account: SeededAccount,
  body: Record<string, unknown> = subscriptionBody(),
): Promise<LightMyRequestResponse> {
  return t.app.inject({
    method: 'PUT',
    url: '/api/push/subscriptions',
    headers: signedInHeaders(account),
    payload: body,
  });
}

describe('GET /api/push/public-key', () => {
  it('returns the configured VAPID application server key', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);

    const response = await t.app.inject({
      method: 'GET',
      url: '/api/push/public-key',
      headers: { cookie: account.cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ publicKey: t.deps.config.vapidPublicKey });
  });

  it('requires a session and a verified address', async () => {
    const t = await makeApp();
    const unverified = await seedAccount(t, { verified: false });

    const anonymous = await t.app.inject({ method: 'GET', url: '/api/push/public-key' });
    expect(anonymous.statusCode).toBe(401);
    expect(errorOf(anonymous).code).toBe('unauthenticated');

    const pending = await t.app.inject({
      method: 'GET',
      url: '/api/push/public-key',
      headers: { cookie: unverified.cookie },
    });
    expect(pending.statusCode).toBe(403);
    expect(errorOf(pending).code).toBe('email_unverified');
  });
});

describe('PUT /api/push/subscriptions', () => {
  it('registers an installation and never echoes its keys', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);

    const response = await put(t, account);

    expect(response.statusCode).toBe(200);
    const subscription = subscriptionOf(response);
    expect(subscription).toMatchObject({
      endpoint: ENDPOINT,
      timeZone: 'Europe/Madrid',
      enabled: true,
    });
    expect(Object.keys(subscription).sort()).toEqual([
      'createdAt',
      'enabled',
      'endpoint',
      'id',
      'timeZone',
    ]);
    expect(response.body).not.toContain('p256dh-test-key');
    expect(response.body).not.toContain('auth-test-key');
  });

  it('upserts on the endpoint: a re-subscription after key rotation is one installation', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);

    const first = subscriptionOf(await put(t, account));
    const second = subscriptionOf(
      await put(
        t,
        account,
        subscriptionBody({ keys: { p256dh: 'rotated-p256dh', auth: 'rotated-auth' } }),
      ),
    );

    expect(second.id).toBe(first.id);
    expect(t.deps.repos.pushSubscriptions.listByAccount(account.id)).toHaveLength(1);
    const stored = t.deps.repos.pushSubscriptions.findById(account.id, first.id);
    expect(stored?.p256dhKey).toBe('rotated-p256dh');
    expect(stored?.authKey).toBe('rotated-auth');
  });

  it('materializes the schedule for the new installation', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    await seedProject(t, account.id, { startDate: '2025-01-01', durationDays: 200 });

    const subscription = subscriptionOf(await put(t, account));

    const rows = t.deps.repos.reminderSchedule.listBySubscription(subscription.id);
    expect(rows.map((row) => row.milestoneDay)).toEqual([50, 100, 150, 200]);
  });

  it('rejects a malformed endpoint, key or zone with field issues', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);

    const badEndpoint = await put(t, account, subscriptionBody({ endpoint: 'not-a-url' }));
    expect(badEndpoint.statusCode).toBe(400);
    expect(errorOf(badEndpoint).code).toBe('validation_failed');
    expect(errorOf(badEndpoint).fields).toMatchObject({ endpoint: 'endpoint_invalid' });

    const badKey = await put(
      t,
      account,
      subscriptionBody({ keys: { p256dh: '', auth: 'auth-test-key' } }),
    );
    expect(errorOf(badKey).fields).toMatchObject({ 'keys.p256dh': 'push_key_invalid' });

    // Shaped like a zone, but no such zone exists: only the zone database can tell.
    const badZone = await put(t, account, subscriptionBody({ timeZone: 'Mars/Phobos' }));
    expect(badZone.statusCode).toBe(400);
    expect(errorOf(badZone).fields).toMatchObject({ timeZone: 'time_zone_invalid' });
    expect(t.deps.repos.pushSubscriptions.listByAccount(account.id)).toHaveLength(0);
  });

  it('is refused without the client header', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);

    const response = await t.app.inject({
      method: 'PUT',
      url: '/api/push/subscriptions',
      headers: { cookie: account.cookie },
      payload: subscriptionBody(),
    });

    expect(response.statusCode).toBe(403);
    expect(errorOf(response).code).toBe('forbidden');
  });
});

describe('GET /api/push/subscriptions', () => {
  it('lists only the installations of this account', async () => {
    const t = await makeApp();
    const mine = await seedAccount(t);
    const theirs = await seedAccount(t);
    await put(t, mine);
    await put(t, theirs, subscriptionBody({ endpoint: 'https://push.example.test/send/theirs' }));

    const response = await t.app.inject({
      method: 'GET',
      url: '/api/push/subscriptions',
      headers: { cookie: mine.cookie },
    });

    expect(response.statusCode).toBe(200);
    const { subscriptions } = response.json() as { subscriptions: PushSubscriptionDto[] };
    expect(subscriptions.map((subscription) => subscription.endpoint)).toEqual([ENDPOINT]);
  });
});

describe('PATCH /api/push/subscriptions/:id', () => {
  async function withSubscription(): Promise<{
    t: TestApp;
    account: SeededAccount;
    subscription: PushSubscriptionDto;
  }> {
    const t = await makeApp();
    const account = await seedAccount(t);
    await seedProject(t, account.id, { startDate: '2025-01-01', durationDays: 200 });
    const subscription = subscriptionOf(await put(t, account));
    return { t, account, subscription };
  }

  it('disables an installation and clears its pending schedule', async () => {
    const { t, account, subscription } = await withSubscription();

    const response = await t.app.inject({
      method: 'PATCH',
      url: `/api/push/subscriptions/${subscription.id}`,
      headers: signedInHeaders(account),
      payload: { enabled: false },
    });

    expect(response.statusCode).toBe(200);
    expect(subscriptionOf(response).enabled).toBe(false);
    const pending = t.deps.repos.reminderSchedule
      .listBySubscription(subscription.id)
      .filter((row) => row.state === 'pending');
    expect(pending).toHaveLength(0);
  });

  it('records a new time zone and reschedules on it', async () => {
    const { t, account, subscription } = await withSubscription();

    const response = await t.app.inject({
      method: 'PATCH',
      url: `/api/push/subscriptions/${subscription.id}`,
      headers: signedInHeaders(account),
      payload: { timeZone: 'America/New_York' },
    });

    expect(response.statusCode).toBe(200);
    expect(subscriptionOf(response).timeZone).toBe('America/New_York');
    const row = t.deps.repos.reminderSchedule
      .listBySubscription(subscription.id)
      .find((candidate) => candidate.milestoneDay === 100);
    expect(row?.dueAt).toBe('2025-04-10T12:00:00.000Z');
  });

  it('is 404 for an unknown id and for an installation of another account', async () => {
    const { t, account, subscription } = await withSubscription();
    const stranger = await seedAccount(t);

    const unknown = await t.app.inject({
      method: 'PATCH',
      url: '/api/push/subscriptions/01JQZZZZZZZZZZZZZZZZZZZZZZ',
      headers: signedInHeaders(account),
      payload: { enabled: false },
    });
    expect(unknown.statusCode).toBe(404);
    expect(errorOf(unknown).code).toBe('not_found');

    const foreign = await t.app.inject({
      method: 'PATCH',
      url: `/api/push/subscriptions/${subscription.id}`,
      headers: signedInHeaders(stranger),
      payload: { enabled: false },
    });
    expect(foreign.statusCode).toBe(404);
    expect(t.deps.repos.pushSubscriptions.findById(account.id, subscription.id)?.enabled).toBe(true);
  });
});

describe('DELETE /api/push/subscriptions/:id', () => {
  it('removes the installation and its schedule rows', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    await seedProject(t, account.id, { startDate: '2025-01-01', durationDays: 200 });
    const subscription = subscriptionOf(await put(t, account));

    const response = await t.app.inject({
      method: 'DELETE',
      url: `/api/push/subscriptions/${subscription.id}`,
      headers: signedInHeaders(account),
    });

    expect(response.statusCode).toBe(204);
    expect(t.deps.repos.pushSubscriptions.listByAccount(account.id)).toHaveLength(0);
    expect(t.deps.repos.reminderSchedule.listBySubscription(subscription.id)).toHaveLength(0);
  });

  it('is 404 when the installation belongs to another account', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    const stranger = await seedAccount(t);
    const subscription = subscriptionOf(await put(t, account));

    const response = await t.app.inject({
      method: 'DELETE',
      url: `/api/push/subscriptions/${subscription.id}`,
      headers: signedInHeaders(stranger),
    });

    expect(response.statusCode).toBe(404);
    expect(t.deps.repos.pushSubscriptions.listByAccount(account.id)).toHaveLength(1);
  });
});
