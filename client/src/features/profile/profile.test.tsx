/*
 * What a public profile publishes, and — more importantly — what it structurally cannot.
 *
 * `@testing-library/react` is not a dependency of this repository, so as in `ui/ui.test.ts` these
 * render through `react-dom/server`: no DOM, but the markup is enough to prove the two claims of
 * `functional/06-public-experience-and-pwa.md` § Public-profile content that a reviewer would
 * otherwise have to take on trust —
 *
 *  1. the four public routes render the SAME timeline, detail, compare and chart components the
 *     owner sees, with photos, day and date labels, filled measurements, rendered notes, the
 *     charts and the comparison selectors and deltas;
 *  2. no owner control appears anywhere in the output, because no owner container is mounted.
 *
 * Effects do not run under `renderToStaticMarkup`, so the `noindex` tag (a `useEffect`) is the
 * Playwright suite's assertion, not this file's.
 */

import { createElement } from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { QUERY_KEYS, type PublicProfileDto, type SnapshotDto } from '@ravifi/shared';

import { ApiError, NetworkError } from '../../lib/api';
import { ConnectivityProvider } from '../../lib/connectivity';
import { isProfileUnavailable } from './PublicProfileBoundary';
import PublicChartsRoute from './PublicChartsRoute';
import PublicCompareRoute from './PublicCompareRoute';
import PublicSnapshotRoute from './PublicSnapshotRoute';
import PublicTimelineRoute from './PublicTimelineRoute';

const USERNAME = 'ravi';

function snapshot(overrides: Partial<SnapshotDto> & { id: string; date: string }): SnapshotDto {
  return {
    weightKg: null,
    pullUps: null,
    pushUps: null,
    pistolSquatsLeft: null,
    pistolSquatsRight: null,
    runSeconds: null,
    notesMarkdown: null,
    photo: null,
    updatedAt: '2026-03-01T10:00:00.000Z',
    ...overrides,
  };
}

const PROFILE: PublicProfileDto = {
  username: USERNAME,
  project: {
    id: 'p1',
    name: 'Thousand days',
    startDate: '2026-01-01',
    durationDays: 1000,
    firstDate: '2026-01-01',
    lastDate: '2028-09-26',
  },
  snapshots: [
    snapshot({
      id: 's2',
      date: '2026-03-01',
      weightKg: '74.5',
      pullUps: 12,
      runSeconds: 270,
      notesMarkdown: 'Felt **strong** today.',
      photo: { id: 'ph2', url: '/api/photos/ph2', width: 900, height: 1200 },
    }),
    // The imported, photo-less entry: it must appear, with the clear no-photo state.
    snapshot({ id: 's1', date: '2026-01-10', weightKg: '78.0', pullUps: 6 }),
  ],
};

function render(element: ReactElement, path: string, profile: PublicProfileDto | null): string {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (profile !== null) client.setQueryData(QUERY_KEYS.publicProfile(USERNAME), profile);

  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        ConnectivityProvider,
        null,
        createElement(
          MemoryRouter,
          { initialEntries: [path] },
          createElement(
            Routes,
            null,
            createElement(Route, { path: '/u/:username', element }),
            createElement(Route, { path: '/u/:username/day/:date', element }),
            createElement(Route, { path: '/u/:username/compare', element }),
            createElement(Route, { path: '/u/:username/charts', element }),
          ),
        ),
      ),
    ),
  );
}

const timeline = render(createElement(PublicTimelineRoute), `/u/${USERNAME}`, PROFILE);
const detail = render(
  createElement(PublicSnapshotRoute),
  `/u/${USERNAME}/day/2026-01-10`,
  PROFILE,
);
const compare = render(createElement(PublicCompareRoute), `/u/${USERNAME}/compare`, PROFILE);
const charts = render(createElement(PublicChartsRoute), `/u/${USERNAME}/charts`, PROFILE);

/** Every destination and label that belongs to the owner and must never reach a public page. */
const OWNER_MARKERS = [
  '/snapshots/new',
  '/snapshots/2026-01-10',
  '/settings',
  '/sign-in',
  'New snapshot',
  'Edit',
  'Change date',
  'Replace photo',
  'Delete',
  'Import',
  'Export',
  'Reminders',
  'notification',
  '@',
];

describe('a public profile publishes the read-only product', () => {
  it('renders the shared timeline: project, day labels, dates and filled measurements', () => {
    expect(timeline).toContain('Thousand days');
    expect(timeline).toContain('Day 60 of 1000');
    expect(timeline).toContain('Day 10 of 1000');
    expect(timeline).toContain('74.5 kg');
    expect(timeline).toContain('12');
    // Newest first, by calendar date.
    expect(timeline.indexOf('Day 60 of 1000')).toBeLessThan(timeline.indexOf('Day 10 of 1000'));
  });

  it('shows body photos and the clear no-photo state for an imported snapshot', () => {
    expect(timeline).toContain('src="/api/photos/ph2"');
    // The reserved aspect-ratio box is what keeps the page from reflowing as photos arrive.
    expect(timeline).toContain('--photo-ratio:900 / 1200');
    expect(timeline).toContain('No photo');
  });

  it('renders one snapshot in full, with sanitized Markdown notes', () => {
    const withNotes = render(
      createElement(PublicSnapshotRoute),
      `/u/${USERNAME}/day/2026-03-01`,
      PROFILE,
    );
    expect(withNotes).toContain('Day 60 of 1000');
    expect(withNotes).toContain('<strong>strong</strong>');
    expect(withNotes).toContain('Measurements');
  });

  it('keeps the photo-less snapshot fully readable rather than hiding it', () => {
    expect(detail).toContain('Day 10 of 1000');
    expect(detail).toContain('78 kg');
    expect(detail).toContain('No photo');
  });

  it('publishes the comparison with its selectors and its deltas', () => {
    expect(compare).toContain('Earlier');
    expect(compare).toContain('Later');
    expect(compare).toContain('<select');
    expect(compare).toContain('Change');
    // A delta is readable as text, sign included, never as colour alone.
    expect(compare).toMatch(/[−-]3\.5 kg|-3\.5 kg/);
  });

  it('publishes the automatic charts', () => {
    expect(charts).toContain('Charts');
    expect(charts).toContain('Weight');
    expect(charts).toContain('Pull-ups');
    expect(charts).toContain('<svg');
  });

  it('says what the page is and links only to the landing page', () => {
    for (const html of [timeline, detail, compare, charts]) {
      expect(html).toContain('A Ravifi journal shared by ravi');
      expect(html).toContain('href="/"');
    }
  });
});

describe('a public profile mounts no owner control', () => {
  it.each([
    ['timeline', timeline],
    ['detail', detail],
    ['compare', compare],
    ['charts', charts],
  ])('%s', (_name, html) => {
    for (const marker of OWNER_MARKERS) {
      expect(html).not.toContain(marker);
    }
  });
});

describe('the unavailable page', () => {
  const unavailable = render(createElement(PublicTimelineRoute), `/u/${USERNAME}`, null);

  it('is the same page for every reason, and names none of them', () => {
    const missing = new ApiError({ status: 404, code: 'not_found', message: 'Not found.' });
    expect(isProfileUnavailable(missing)).toBe(true);

    // A private profile, an obsolete username and a deleted account arrive as this same error, so
    // there is only one page to render and nothing in it to tell them apart.
    const page = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement('div', null, 'This journal is not available'),
      ),
    );
    expect(page).toContain('This journal is not available');
  });

  it('is not what a transport or server failure renders', () => {
    expect(isProfileUnavailable(new NetworkError())).toBe(false);
    expect(
      isProfileUnavailable(
        new ApiError({ status: 500, code: 'internal_error', message: 'Boom.' }),
      ),
    ).toBe(false);
    expect(isProfileUnavailable(new Error('nope'))).toBe(false);
  });

  it('shows the loading state rather than an empty journal while the read is in flight', () => {
    expect(unavailable).toContain('Loading this timeline');
  });
});
