/**
 * The app-start time-zone report.
 *
 * `functional/05-reminders.md` § Delivery time and local time: "Local time means the current
 * browser or operating-system time zone associated with the enabled PWA installation. When Ravifi
 * observes that an enabled installation's time zone has changed, future notifications for that
 * installation use the new local time zone." `architecture/09` § Installation identity fixes the
 * mechanism: the client reports the zone on subscribe **and on every app start**.
 *
 * There is no DOM in this suite, so the two halves are pinned separately: the decision itself, and
 * the fact that the hook carrying it is mounted by the frame every signed-in route renders in
 * rather than by one settings screen.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { PushSubscriptionDto } from '@ravifi/shared';
import { describe, expect, it } from 'vitest';

import { shouldReportTimeZone } from './push';

function record(overrides: Partial<PushSubscriptionDto> = {}): PushSubscriptionDto {
  return {
    id: 'sub1',
    endpoint: 'https://push.example/abc',
    timeZone: 'Europe/Madrid',
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('shouldReportTimeZone', () => {
  it('reports a moved installation', () => {
    const derived = { state: 'enabled' as const, record: record() };
    expect(shouldReportTimeZone(derived, 'America/Los_Angeles', new Map())).toBe(true);
  });

  it('says nothing when the stored zone is already right', () => {
    const derived = { state: 'enabled' as const, record: record() };
    expect(shouldReportTimeZone(derived, 'Europe/Madrid', new Map())).toBe(false);
  });

  it('reports each zone once per session per installation', () => {
    const derived = { state: 'enabled' as const, record: record() };
    const reported = new Map([['https://push.example/abc', 'America/Los_Angeles']]);
    expect(shouldReportTimeZone(derived, 'America/Los_Angeles', reported)).toBe(false);
    // Moving again in the same session is still a change worth reporting.
    expect(shouldReportTimeZone(derived, 'Asia/Tokyo', reported)).toBe(true);
  });

  it('leaves an installation that is not enabled alone', () => {
    expect(shouldReportTimeZone({ state: 'disabled', record: record() }, 'Asia/Tokyo', new Map())).toBe(
      false,
    );
    expect(shouldReportTimeZone({ state: 'enabled', record: null }, 'Asia/Tokyo', new Map())).toBe(false);
  });
});

describe('where the report is mounted', () => {
  it('runs from the signed-in frame, not from one settings screen', () => {
    // Mounted only by `usePushEnablement`, the report would run on /settings/reminders alone: an
    // installation that moved zones and is then used only through the timeline would keep firing
    // its 8:00 AM push in the zone it left, indefinitely.
    const shell = readFileSync(
      fileURLToPath(new URL('../app/AppShell.tsx', import.meta.url)),
      'utf8',
    );
    expect(shell).toContain('usePushTimeZoneReport');
    const appShell = shell.slice(shell.indexOf('export function AppShell('));
    expect(appShell.slice(0, appShell.indexOf('return ('))).toContain('usePushTimeZoneReport()');
  });
});
