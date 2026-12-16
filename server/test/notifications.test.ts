/**
 * Reminders end to end on the server: the settings routes, the once-a-minute job, and the
 * transport. Nothing here reaches a push service.
 */

import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  REMINDER_FREQUENCIES,
  type NotificationsResponse,
  type ReminderFrequency,
} from '@ravifi/shared';
import { createPushTransport } from '../src/push/index.js';
import { createReminderDispatcher } from '../src/services/notifications.js';
import type { PushDelivery } from '../src/types.js';
import {
  createTestApp,
  fixtureDevice,
  generateVapid,
  seedAccount,
  signedInHeaders,
  type SeededAccount,
  type TestApp,
  type TestAppOverrides,
} from './helpers/index.js';

let t: TestApp;
let dispatch: () => Promise<void>;
const cleanups: (() => Promise<void>)[] = [];

async function start(overrides: TestAppOverrides = {}): Promise<void> {
  const app = await createTestApp({
    now: '2026-12-16T18:00:00.000Z',
    ...overrides,
    // These tests cross months; the ordinary session would not.
    config: { sessionTtlDays: 400, ...overrides.config },
  });
  cleanups.push(() => app.cleanup());
  t = app;
  dispatch = createReminderDispatcher(app.deps);
}

beforeEach(() => start());

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

type Method = 'GET' | 'PATCH' | 'PUT' | 'DELETE' | 'POST';

function call(account: SeededAccount | null, method: Method, path: string, payload?: object) {
  return t.app.inject({
    method,
    url: `/api${path}`,
    headers: account ? signedInHeaders(account) : { 'x-ravifi-client': '1' },
    ...(payload ? { payload } : {}),
  });
}

async function turnOn(account: SeededAccount, device = fixtureDevice('phone')) {
  const response = await call(account, 'PUT', '/notifications/devices', device);
  expect(response.statusCode, response.payload).toBe(200);
  const found = response
    .json<NotificationsResponse>()
    .devices.find((entry) => entry.endpoint === device.endpoint);
  if (!found) throw new Error('the device is missing from the answer');
  return found;
}

async function setFrequency(account: SeededAccount, frequency: ReminderFrequency): Promise<void> {
  const response = await call(account, 'PATCH', '/notifications', { frequency });
  expect(response.json<NotificationsResponse>().frequency).toBe(frequency);
}

async function at(iso: string): Promise<void> {
  t.clock.set(iso);
  await dispatch();
}

function storedEndpoints(): string[] {
  return (
    t.deps.db.prepare('SELECT endpoint FROM push_subscriptions ORDER BY endpoint').all() as {
      endpoint: string;
    }[]
  ).map((row) => row.endpoint);
}

describe('settings routes', () => {
  it('start at monthly with no devices, and hand out the public key only', async () => {
    const account = await seedAccount(t);
    const response = await call(account, 'GET', '/notifications');
    expect(response.json()).toEqual({
      publicKey: t.deps.config.vapid?.publicKey,
      frequency: 'monthly',
      devices: [],
    });
    expect(response.payload).not.toContain(t.deps.config.vapid?.privateKey);
  });

  it('turn a device on, report its next reminder, and turn it off', async () => {
    const account = await seedAccount(t);
    const device = await turnOn(account, fixtureDevice('phone', 'Europe/Madrid'));
    expect(device).toEqual({
      id: expect.any(String),
      endpoint: 'https://fcm.googleapis.com/fcm/send/phone',
      timeZone: 'Europe/Madrid',
      nextReminder: '2027-01-01',
    });

    await setFrequency(account, 'weekly');
    const weekly = await call(account, 'GET', '/notifications');
    expect(weekly.json<NotificationsResponse>().devices[0]?.nextReminder).toBe('2026-12-20');

    expect((await call(account, 'DELETE', `/notifications/devices/${device.id}`)).statusCode).toBe(204);
    expect(storedEndpoints()).toEqual([]);
    expect((await call(account, 'DELETE', `/notifications/devices/${device.id}`)).statusCode).toBe(404);
  });

  it('treat a repeated report from one browser as the same device', async () => {
    const account = await seedAccount(t);
    const first = await turnOn(account, fixtureDevice('phone', 'Europe/Madrid'));
    const again = await turnOn(account, fixtureDevice('phone', 'Asia/Tokyo'));
    expect(again.id).toBe(first.id);
    expect(again.timeZone).toBe('Asia/Tokyo');
    expect(storedEndpoints()).toHaveLength(1);
  });

  it('refuse bad input with a stable code', async () => {
    const account = await seedAccount(t);
    const cases: [object, object][] = [
      [{ ...fixtureDevice('x'), timeZone: 'Mars/Olympus' }, { timeZone: 'time_zone_invalid' }],
      [{ ...fixtureDevice('x'), endpoint: 'https://127.0.0.1/x' }, { endpoint: 'endpoint_invalid' }],
    ];
    for (const [payload, fields] of cases) {
      const response = await call(account, 'PUT', '/notifications/devices', payload);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'validation_failed', fields } });
    }
    const frequency = await call(account, 'PATCH', '/notifications', { frequency: 'daily' });
    expect(frequency.json()).toMatchObject({ error: { fields: { frequency: 'frequency_invalid' } } });
    expect(storedEndpoints()).toEqual([]);
  });

  it('need a verified account', async () => {
    const unverified = await seedAccount(t, { verified: false });
    const routes: [Method, string, object?][] = [
      ['GET', '/notifications'],
      ['PATCH', '/notifications', { frequency: 'weekly' }],
      ['PUT', '/notifications/devices', fixtureDevice('phone')],
      ['DELETE', '/notifications/devices/x'],
      ['POST', '/notifications/devices/x/test'],
    ];
    for (const [method, path, payload] of routes) {
      expect((await call(null, method, path, payload)).statusCode, `${method} ${path}`).toBe(401);
      expect((await call(unverified, method, path, payload)).statusCode, `${method} ${path}`).toBe(403);
    }
  });

  it('keep one account out of another', async () => {
    const ana = await seedAccount(t);
    const ben = await seedAccount(t);
    const device = await turnOn(ana);
    await setFrequency(ana, 'weekly');

    const seen = await call(ben, 'GET', '/notifications');
    expect(seen.json()).toMatchObject({ frequency: 'monthly', devices: [] });
    expect((await call(ben, 'DELETE', `/notifications/devices/${device.id}`)).statusCode).toBe(404);
    expect((await call(ben, 'POST', `/notifications/devices/${device.id}/test`)).statusCode).toBe(404);
    expect(t.push.sent).toEqual([]);
    expect(storedEndpoints()).toHaveLength(1);
  });

  it('move a browser to whoever turns notifications on there', async () => {
    const ana = await seedAccount(t);
    const ben = await seedAccount(t);
    await turnOn(ana);
    await turnOn(ben);
    expect((await call(ana, 'GET', '/notifications')).json()).toMatchObject({ devices: [] });
    await at('2027-01-01T10:00:00.000Z');
    expect(t.push.sent).toHaveLength(1);
  });

  it('say so when the server has no push keys', async () => {
    await start({ config: { vapid: null } });
    const account = await seedAccount(t);
    const response = await call(account, 'GET', '/notifications');
    expect(response.json()).toMatchObject({ publicKey: null, frequency: 'monthly' });
    const put = await call(account, 'PUT', '/notifications/devices', fixtureDevice('phone'));
    expect(put.statusCode).toBe(503);
    expect(put.json()).toMatchObject({ error: { code: 'push_unavailable' } });
    await at('2027-01-01T10:00:00.000Z');
    expect(t.push.sent).toEqual([]);
  });
});

describe('the test notification', () => {
  it('goes to the one device asked for, and is rate limited per account', async () => {
    const account = await seedAccount(t);
    const other = await seedAccount(t);
    await turnOn(account, fixtureDevice('laptop'));
    const phone = await turnOn(account, fixtureDevice('phone'));
    const path = `/notifications/devices/${phone.id}/test`;

    for (let index = 0; index < 5; index += 1) {
      expect((await call(account, 'POST', path)).statusCode).toBe(204);
    }
    expect(t.push.sent.map((delivery) => delivery.endpoint)).toEqual(Array(5).fill(phone.endpoint));

    const limited = await call(account, 'POST', path);
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ error: { code: 'rate_limited' } });
    expect((await call(other, 'POST', path)).statusCode).toBe(404);
    expect(t.push.sent).toHaveLength(5);
  });

  it('reports a refusal, and forgets a device that is gone', async () => {
    const account = await seedAccount(t);
    const phone = await turnOn(account);
    const path = `/notifications/devices/${phone.id}/test`;

    t.push.answer(phone.endpoint, { outcome: 'retry', reason: '503' });
    const refused = await call(account, 'POST', path);
    expect(refused.statusCode).toBe(502);
    expect(refused.json()).toMatchObject({ error: { code: 'push_failed' } });
    expect(storedEndpoints()).toHaveLength(1);

    t.push.answer(phone.endpoint, { outcome: 'gone', reason: '410' });
    expect((await call(account, 'POST', path)).statusCode).toBe(404);
    expect(storedEndpoints()).toEqual([]);
  });

  it('does not use up the reminder of the day', async () => {
    const account = await seedAccount(t);
    const phone = await turnOn(account);
    t.clock.set('2027-01-01T09:30:00.000Z');
    await call(account, 'POST', `/notifications/devices/${phone.id}/test`);
    await at('2027-01-01T10:00:00.000Z');
    expect(t.push.sent).toHaveLength(2);
  });
});

describe('leaving', () => {
  it('signing out silences that browser and no other', async () => {
    const account = await seedAccount(t);
    const other = await seedAccount(t);
    const phone = await turnOn(account, fixtureDevice('phone'));
    const laptop = await turnOn(account, fixtureDevice('laptop'));
    const theirs = await turnOn(other, fixtureDevice('theirs'));

    // Somebody else's endpoint is not theirs to remove, and a strange body never blocks the way out.
    const stranger = await seedAccount(t);
    const out = await call(stranger, 'POST', '/auth/sign-out', { endpoint: theirs.endpoint });
    expect(out.statusCode).toBe(204);
    expect((await call(await seedAccount(t), 'POST', '/auth/sign-out', { endpoint: 7 })).statusCode).toBe(204);

    expect((await call(account, 'POST', '/auth/sign-out', { endpoint: phone.endpoint })).statusCode).toBe(204);
    expect(storedEndpoints()).toEqual([laptop.endpoint, theirs.endpoint]);
  });

  it('a password reset silences every device, as it signs every device out', async () => {
    const account = await seedAccount(t);
    const other = await seedAccount(t);
    await turnOn(account);
    const theirs = await turnOn(other, fixtureDevice('theirs'));

    await call(null, 'POST', '/auth/password-reset/request', { email: account.email });
    const token = new URL(t.mailer.sent.at(-1)?.tokenLink ?? '').searchParams.get('token');
    const reset = await call(null, 'POST', '/auth/password-reset/confirm', {
      token,
      password: 'a completely new password',
    });
    expect(reset.statusCode).toBe(200);
    expect(storedEndpoints()).toEqual([theirs.endpoint]);
  });

  it('deleting the account removes its devices', async () => {
    const account = await seedAccount(t);
    await turnOn(account);
    const response = await call(account, 'POST', '/account/delete', {
      password: account.password,
      usernameConfirmation: account.username,
    });
    expect(response.statusCode).toBe(204);
    expect(storedEndpoints()).toEqual([]);
    await at('2027-01-01T10:00:00.000Z');
    expect(t.push.sent).toEqual([]);
  });
});

describe('the reminder job', () => {
  it('sends once on the day, from 10:00 local, with nothing personal in it', async () => {
    const account = await seedAccount(t);
    await turnOn(account, fixtureDevice('phone', 'America/Los_Angeles'));

    await at('2027-01-01T17:59:00.000Z'); // 09:59 in Los Angeles
    expect(t.push.sent).toEqual([]);
    await at('2027-01-01T18:00:00.000Z');
    expect(t.push.sent).toHaveLength(1);
    expect(t.push.sent[0]?.message).toEqual({
      title: 'Time for a progress photo',
      body: 'Add a snapshot whenever you are ready.',
      url: '/snapshots/new',
      tag: 'ravifi-reminder-2027-01-01',
    });
    // Undelivered by 22:00 local, it is dropped.
    expect(t.push.sent[0]?.ttlSeconds).toBe(12 * 60 * 60);

    for (let minute = 1; minute < 12 * 60; minute += 7) {
      await at(new Date(Date.parse('2027-01-01T18:00:00.000Z') + minute * 60_000).toISOString());
    }
    expect(t.push.sent).toHaveLength(1);

    await at('2027-01-15T18:00:00.000Z');
    expect(t.push.sent).toHaveLength(1);
    await at('2027-02-01T18:00:00.000Z');
    expect(t.push.sent).toHaveLength(2);
  });

  it('does not repeat itself after a restart', async () => {
    await turnOn(await seedAccount(t));
    await at('2027-01-01T10:00:00.000Z');
    dispatch = createReminderDispatcher(t.deps);
    await at('2027-01-01T10:01:00.000Z');
    expect(t.push.sent).toHaveLength(1);
  });

  it('claims the day before sending, so dying in the middle cannot repeat it', async () => {
    const phone = await turnOn(await seedAccount(t));
    t.push.answer(phone.endpoint, () => Promise.reject(new Error('the process died here')));
    await at('2027-01-01T10:00:00.000Z');
    dispatch = createReminderDispatcher(t.deps);
    await at('2027-01-01T10:05:00.000Z');
    expect(t.push.sent).toHaveLength(1);
  });

  it('catches up until 22:00 local and not after', async () => {
    const account = await seedAccount(t);
    await turnOn(account);
    await at('2027-01-01T22:00:00.000Z');
    expect(t.push.sent).toEqual([]);
    await at('2027-01-02T10:00:00.000Z');
    expect(t.push.sent).toEqual([]);
    await at('2027-02-01T21:59:00.000Z');
    expect(t.push.sent).toHaveLength(1);
    expect(t.push.sent[0]?.ttlSeconds).toBe(60);
  });

  it('follows the frequency of the account', async () => {
    for (const frequency of REMINDER_FREQUENCIES) {
      const account = await seedAccount(t);
      await setFrequency(account, frequency);
      await turnOn(account, fixtureDevice(frequency));
    }
    // Noon UTC every day from 17 December 2026 to 1 April 2027.
    for (let day = 1; day <= 106; day += 1) {
      await at(new Date(Date.parse('2026-12-16T12:00:00.000Z') + day * 86_400_000).toISOString());
    }
    expect(t.clock.nowIso()).toBe('2027-04-01T12:00:00.000Z');
    expect(
      REMINDER_FREQUENCIES.map((name) => [name, t.push.countTo(fixtureDevice(name).endpoint)]),
    ).toEqual([
      ['weekly', 15],
      ['twice_monthly', 7],
      ['monthly', 4],
      ['quarterly', 2],
    ]);
  });

  it('keeps 10:00 local on both sides of a clock change', async () => {
    const account = await seedAccount(t);
    await setFrequency(account, 'weekly');
    await turnOn(account, fixtureDevice('phone', 'America/New_York'));

    await at('2027-03-07T14:59:00.000Z');
    expect(t.push.sent).toHaveLength(0);
    await at('2027-03-07T15:00:00.000Z'); // UTC-5
    expect(t.push.sent).toHaveLength(1);
    // Sunday 14 March 2027 is the day the clocks go forward.
    await at('2027-03-14T13:59:00.000Z');
    expect(t.push.sent).toHaveLength(1);
    await at('2027-03-14T14:00:00.000Z'); // UTC-4
    expect(t.push.sent).toHaveLength(2);
    // Sunday 7 November 2027 is the day they go back.
    await at('2027-11-07T14:59:00.000Z');
    expect(t.push.sent).toHaveLength(2);
    await at('2027-11-07T15:00:00.000Z');
    expect(t.push.sent).toHaveLength(3);
  });

  it('uses the date where the device is', async () => {
    const account = await seedAccount(t);
    await turnOn(account, fixtureDevice('kiritimati', 'Pacific/Kiritimati')); // UTC+14
    await turnOn(account, fixtureDevice('pago-pago', 'Pacific/Pago_Pago')); // UTC-11
    const names = (): (string | undefined)[] =>
      t.push.sent.map((delivery) => delivery.endpoint.split('/').at(-1));

    await at('2026-12-31T20:00:00.000Z');
    expect(names()).toEqual(['kiritimati']);
    await at('2027-01-01T21:00:00.000Z');
    expect(names()).toEqual(['kiritimati', 'pago-pago']);
  });

  it('skips unverified accounts and zones that do not resolve, without losing the rest', async () => {
    const unverified = await seedAccount(t);
    await turnOn(unverified, fixtureDevice('unverified'));
    t.deps.db.prepare('UPDATE accounts SET email_verified_at = NULL WHERE id = ?').run(unverified.id);

    const account = await seedAccount(t);
    const lost = await turnOn(account, fixtureDevice('lost'));
    t.deps.db.prepare("UPDATE push_subscriptions SET time_zone = 'Mars/Olympus' WHERE id = ?").run(lost.id);
    const phone = await turnOn(account);

    await at('2027-01-01T10:00:00.000Z');
    expect(t.push.sent.map((delivery) => delivery.endpoint)).toEqual([phone.endpoint]);
    const listed = await call(account, 'GET', '/notifications');
    expect(listed.json<NotificationsResponse>().devices[0]?.nextReminder).toBeNull();
  });
});

describe('changing a setting on a reminder day', () => {
  const MORNING = '2027-01-01T09:59:00.000Z';
  const AFTER = '2027-01-01T10:30:00.000Z';

  it('turning on after 10:00 waits for the next day; before 10:00 does not', async () => {
    const account = await seedAccount(t);
    t.clock.set(MORNING);
    const early = await turnOn(account, fixtureDevice('early'));
    expect(early.nextReminder).toBe('2027-01-01');
    t.clock.set(AFTER);
    const late = await turnOn(account, fixtureDevice('late'));
    expect(late.nextReminder).toBe('2027-02-01');

    await dispatch();
    expect(t.push.countTo(early.endpoint)).toBe(1);
    expect(t.push.countTo(late.endpoint)).toBe(0);
    await at('2027-02-01T10:00:00.000Z');
    expect(t.push.countTo(late.endpoint)).toBe(1);
  });

  it('turning off and on again does not earn a second one', async () => {
    const account = await seedAccount(t);
    const phone = await turnOn(account);
    await at('2027-01-01T10:00:00.000Z');
    await call(account, 'DELETE', `/notifications/devices/${phone.id}`);
    await turnOn(account);
    await at(AFTER);
    expect(t.push.sent).toHaveLength(1);
  });

  it('another frequency does not fire for today', async () => {
    const account = await seedAccount(t);
    await setFrequency(account, 'weekly'); // 1 January 2027 is a Friday
    await turnOn(account);
    await at(AFTER);
    await setFrequency(account, 'monthly');
    await dispatch();
    expect(t.push.sent).toEqual([]);
    await at('2027-02-01T10:00:00.000Z');
    expect(t.push.sent).toHaveLength(1);
  });

  it('choosing the same frequency again cancels nothing', async () => {
    const account = await seedAccount(t);
    await turnOn(account);
    t.clock.set(AFTER);
    await setFrequency(account, 'monthly');
    await dispatch();
    expect(t.push.sent).toHaveLength(1);
  });

  it('reporting again from the same zone cancels nothing', async () => {
    const account = await seedAccount(t);
    const device = fixtureDevice('phone');
    await turnOn(account, device);
    t.clock.set(AFTER);
    await turnOn(account, device);
    await dispatch();
    expect(t.push.sent).toHaveLength(1);
  });

  it('a new time zone neither fires at once nor repeats the day', async () => {
    const account = await seedAccount(t);
    const device = fixtureDevice('phone', 'America/Los_Angeles');
    await turnOn(account, device);

    // 08:00 in Los Angeles becomes 11:00 in New York: past 10:00, so it waits.
    t.clock.set('2027-01-01T16:00:00.000Z');
    const moved = await turnOn(account, { ...device, timeZone: 'America/New_York' });
    expect(moved.nextReminder).toBe('2027-02-01');
    await dispatch();
    expect(t.push.sent).toEqual([]);

    // Reminded on 1 February in Tokyo, then west to where it is still 31 January.
    await turnOn(account, { ...device, timeZone: 'Asia/Tokyo' });
    await at('2027-02-01T01:00:00.000Z');
    expect(t.push.sent).toHaveLength(1);
    const west = await turnOn(account, device);
    expect(west.nextReminder).toBe('2027-03-01');
    await at('2027-02-01T18:00:00.000Z');
    expect(t.push.sent).toHaveLength(1);
  });
});

describe('failed deliveries', () => {
  it('forget a device that is gone', async () => {
    const account = await seedAccount(t);
    const gone = await turnOn(account, fixtureDevice('gone'));
    const phone = await turnOn(account);
    t.push.answer(gone.endpoint, { outcome: 'gone', reason: '410' });
    await at('2027-01-01T10:00:00.000Z');
    expect(storedEndpoints()).toEqual([phone.endpoint]);
    expect(t.push.countTo(phone.endpoint)).toBe(1);
  });

  it('retry with growing waits until accepted, and then stop', async () => {
    const phone = await turnOn(await seedAccount(t));
    t.push.answer(phone.endpoint, { outcome: 'retry', reason: '503' });
    const tries: number[] = [];
    const tick = async (minute: number): Promise<void> => {
      const before = t.push.sent.length;
      await at(new Date(Date.parse('2027-01-01T10:00:00.000Z') + minute * 60_000).toISOString());
      if (t.push.sent.length > before) tries.push(minute);
    };
    for (let minute = 0; minute < 40; minute += 1) await tick(minute);
    expect(tries).toEqual([0, 1, 3, 7, 15, 31]);

    t.push.answer(phone.endpoint, { outcome: 'accepted' });
    for (let minute = 40; minute < 12 * 60; minute += 1) await tick(minute);
    expect(tries).toEqual([0, 1, 3, 7, 15, 31, 63]);
  });

  it('give up for good at 22:00', async () => {
    const phone = await turnOn(await seedAccount(t));
    t.push.answer(phone.endpoint, { outcome: 'retry', reason: 'ENOTFOUND' });
    await at('2027-01-01T21:30:00.000Z');
    t.push.answer(phone.endpoint, { outcome: 'accepted' });
    await at('2027-01-01T22:00:00.000Z');
    await at('2027-01-02T10:00:00.000Z');
    expect(t.push.sent).toHaveLength(1);
  });

  it('do not retry what may have been accepted', async () => {
    const phone = await turnOn(await seedAccount(t));
    t.push.answer(phone.endpoint, { outcome: 'failed', reason: 'TimeoutError' });
    await at('2027-01-01T10:00:00.000Z');
    await at('2027-01-01T12:00:00.000Z');
    expect(t.push.sent).toHaveLength(1);
    expect(storedEndpoints()).toHaveLength(1);
  });

  it('never hold up the other devices', async () => {
    const account = await seedAccount(t);
    for (let index = 0; index < 12; index += 1) {
      const bad = await turnOn(account, fixtureDevice(`bad-${String(index)}`));
      t.push.answer(bad.endpoint, () => Promise.reject(new Error('broken')));
    }
    const phone = await turnOn(account);
    await at('2027-01-01T10:00:00.000Z');
    expect(t.push.countTo(phone.endpoint)).toBe(1);
  });

  it('a setting changed while a send is failing still settles the day', async () => {
    const account = await seedAccount(t);
    const phone = await turnOn(account);
    t.push.answer(phone.endpoint, async () => {
      t.clock.advanceMs(1);
      await setFrequency(account, 'twice_monthly');
      return { outcome: 'retry', reason: '503' };
    });
    await at('2027-01-01T10:00:00.000Z');
    t.push.answer(phone.endpoint, { outcome: 'accepted' });
    await at('2027-01-01T12:00:00.000Z');
    expect(t.push.sent).toHaveLength(1);
  });
});

describe('the Web Push transport', () => {
  const vapid = generateVapid();

  function delivery(endpoint: string): PushDelivery {
    return {
      ...fixtureDevice('x'),
      endpoint,
      message: { title: 'plain title', body: 'b', url: '/', tag: 't' },
      ttlSeconds: 60,
    };
  }

  async function serve(status: number): Promise<{ url: string; requests: [IncomingMessage, Buffer][] }> {
    const requests: [IncomingMessage, Buffer][] = [];
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        requests.push([request, Buffer.concat(chunks)]);
        response.writeHead(status, { location: 'http://127.0.0.1:1/' }).end('answer');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    cleanups.push(
      () =>
        new Promise((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        }),
    );
    return { url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/push`, requests };
  }

  it('sends an encrypted, signed request', async () => {
    const { url, requests } = await serve(201);
    expect(await createPushTransport(vapid).send(delivery(url))).toEqual({ outcome: 'accepted' });

    expect(requests).toHaveLength(1);
    const [request, body] = requests[0]!;
    expect(request.method).toBe('POST');
    expect(request.headers).toMatchObject({ ttl: '60', 'content-encoding': 'aes128gcm' });
    expect(request.headers.authorization).toContain(vapid.publicKey);
    expect(request.headers['content-length']).toBe(String(body.length));
    expect(body.toString('latin1')).not.toContain('plain title');
  });

  it('sorts the answers into gone, retry and failed', async () => {
    const outcomes: [number, string][] = [
      [404, 'gone'],
      [410, 'gone'],
      [429, 'retry'],
      [500, 'retry'],
      [503, 'retry'],
      [302, 'failed'],
      [400, 'failed'],
      [403, 'failed'],
    ];
    for (const [status, outcome] of outcomes) {
      const { url, requests } = await serve(status);
      expect(await createPushTransport(vapid).send(delivery(url))).toEqual({
        outcome,
        reason: String(status),
      });
      expect(requests).toHaveLength(1);
    }
  });

  it('retries when nothing answered, and not when the connection broke halfway', async () => {
    const { url } = await serve(201);
    await cleanups.pop()?.();
    expect(await createPushTransport(vapid).send(delivery(url))).toEqual({
      outcome: 'retry',
      reason: 'ECONNREFUSED',
    });

    const breaking = createServer((request) => request.socket.destroy());
    await new Promise<void>((resolve) => breaking.listen(0, '127.0.0.1', resolve));
    cleanups.push(() => new Promise((resolve) => breaking.close(() => resolve())));
    const { port } = breaking.address() as AddressInfo;
    const broken = await createPushTransport(vapid).send(delivery(`http://127.0.0.1:${String(port)}/`));
    expect(broken.outcome).toBe('failed');
  });

  it('reports unusable keys instead of throwing', async () => {
    const result = await createPushTransport(vapid).send({
      ...delivery('http://127.0.0.1:1/'),
      keys: { p256dh: 'A'.repeat(87), auth: 'A'.repeat(22) },
    });
    expect(result.outcome).toBe('failed');
  });
});
