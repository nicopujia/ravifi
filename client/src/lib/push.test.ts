/**
 * The claim the settings page makes: on means a notification would really arrive. There is no DOM
 * here, so the rule is tested as the pure function it is; `e2e/notifications.spec.ts` drives the
 * page itself.
 */

import { describe, expect, it } from 'vitest';
import type { NotificationsResponse } from '@ravifi/shared';
import { bytesToBase64Url, derivePushState, type BrowserPush } from './push';

const device = {
  id: 'd1',
  endpoint: 'https://fcm.googleapis.com/fcm/send/phone',
  timeZone: 'Europe/Madrid',
  nextReminder: '2027-01-01',
};
const server: NotificationsResponse = { publicKey: 'KEY', frequency: 'monthly', devices: [device] };
const browser: BrowserPush = {
  supported: true,
  installed: true,
  permission: 'granted',
  subscription: { endpoint: device.endpoint, key: 'KEY' },
};

describe('derivePushState', () => {
  it('is on only when permission, subscription and server agree', () => {
    expect(derivePushState(browser, server)).toEqual({ state: 'on', device });
  });

  it('works in a browser tab wherever the browser supports it', () => {
    expect(derivePushState({ ...browser, installed: false }, server).state).toBe('on');
  });

  it('is off when any one of them is missing', () => {
    const off: [string, BrowserPush, NotificationsResponse][] = [
      ['never asked', { ...browser, permission: 'default' }, server],
      ['no subscription', { ...browser, subscription: null }, server],
      ['unknown to the server', browser, { ...server, devices: [] }],
      ['another browser of this account', { ...browser, subscription: { endpoint: 'x', key: 'KEY' } }, server],
      ['the server key changed', browser, { ...server, publicKey: 'NEW' }],
    ];
    for (const [why, client, answer] of off) {
      expect(derivePushState(client, answer), why).toEqual({ state: 'off', device: null });
    }
  });

  it('trusts a browser that does not name the key it used', () => {
    const silent = { ...browser, subscription: { endpoint: device.endpoint, key: null } };
    expect(derivePushState(silent, server).state).toBe('on');
  });

  it('says what stands in the way', () => {
    const none = { ...browser, supported: false, permission: 'default', subscription: null } as const;
    expect(derivePushState({ ...none, installed: false }, server).state).toBe('not_installed');
    expect(derivePushState(none, server).state).toBe('unsupported');
    expect(derivePushState({ ...browser, permission: 'denied' }, server).state).toBe('blocked');
    expect(derivePushState(browser, { ...server, publicKey: null }).state).toBe('unavailable');
  });
});

describe('bytesToBase64Url', () => {
  it('matches the form the server compares keys in', () => {
    const bytes = new Uint8Array([251, 255, 254, 0]);
    expect(bytesToBase64Url(bytes.buffer)).toBe(Buffer.from(bytes).toString('base64url'));
    expect(bytesToBase64Url(null)).toBeNull();
  });
});
