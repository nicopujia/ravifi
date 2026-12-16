import { describe, expect, it } from 'vitest';
import { inAppPath, readPushMessage } from './push-message';

const ORIGIN = 'https://ravifi.example.test';

describe('inAppPath', () => {
  it('accepts a path inside the app', () => {
    expect(inAppPath('/snapshots/new', ORIGIN)).toBe('/snapshots/new');
    expect(inAppPath('/snapshots/new?date=2027-01-01', ORIGIN)).toBe('/snapshots/new?date=2027-01-01');
  });

  it('refuses everything that leads elsewhere', () => {
    for (const value of [
      'https://evil.test/',
      `${ORIGIN}/timeline`,
      '//evil.test/x',
      '/\\evil.test/x',
      '/\t/evil.test/x',
      'javascript:alert(1)',
      'timeline',
      '',
      null,
      7,
    ]) {
      expect(inAppPath(value, ORIGIN), String(value)).toBeNull();
    }
  });
});

describe('readPushMessage', () => {
  const message = { title: 'Time', body: 'Now', url: '/snapshots/new', tag: 't' };

  it('reads what the server sends', () => {
    expect(readPushMessage(JSON.stringify(message), ORIGIN)).toEqual({
      title: 'Time',
      body: 'Now',
      path: '/snapshots/new',
      tag: 't',
    });
  });

  it('still shows something, taken from nothing in the message, when it cannot be trusted', () => {
    for (const text of [
      undefined,
      '',
      'not json',
      'null',
      '[]',
      JSON.stringify({ ...message, url: 'https://evil.test/' }),
      JSON.stringify({ ...message, title: '' }),
      JSON.stringify({ ...message, body: 7 }),
    ]) {
      const shown = readPushMessage(text, ORIGIN);
      expect(shown, String(text)).toMatchObject({ title: 'Ravifi', path: '/timeline' });
    }
  });
});
