/**
 * The charts view always contains all five charts.
 *
 * `functional/04-progress-views.md` § Automatic charts: "Charts is a dedicated view containing one
 * automatically generated line chart for each numeric category: 1. weight; 2. pull-ups;
 * 3. push-ups; 4. pistol squats …; 5. 1 km run time", and the no-data case belongs to the metric —
 * "a metric with no points displays a restrained no-data state" — not to the page. A view-level
 * empty state is prescribed for Compare and deliberately not for Charts, so an empty journal must
 * still show five charts, each saying nothing is recorded yet.
 */

import { renderToStaticMarkup } from 'react-dom/server';
import type { SnapshotDto } from '@ravifi/shared';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { ViewerProvider, type Viewer } from '../../lib/viewer';
import { CHART_EMPTY_MESSAGE } from './chartModel';
import { ChartsView } from './ChartsView';

const TITLES = ['Weight', 'Pull-ups', 'Push-ups', 'Pistol squats', '1 km run time'];

function render(viewer: Viewer): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <ViewerProvider viewer={viewer}>
        <ChartsView />
      </ViewerProvider>
    </MemoryRouter>,
  );
}

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

const blankSnapshot: SnapshotDto = {
  id: 's1',
  date: '2026-01-05',
  weightKg: null,
  pullUps: null,
  pushUps: null,
  pistolSquatsLeft: null,
  pistolSquatsRight: null,
  runSeconds: null,
  notesMarkdown: null,
  photo: null,
  updatedAt: '2026-01-05T10:00:00.000Z',
};

describe('ChartsView', () => {
  it('renders all five charts for an owner with no snapshots at all', () => {
    const html = render({ kind: 'owner', snapshots: [] });
    for (const title of TITLES) expect(html, title).toContain(title);
    // Each of the five carries the per-metric no-data state, and no page-level one replaces them.
    expect(occurrences(html, CHART_EMPTY_MESSAGE)).toBe(5);
    expect(html).not.toContain('No measurements to chart yet');
  });

  it('renders the same five for a public visitor with no snapshots', () => {
    const html = render({ kind: 'public', username: 'ada', snapshots: [] });
    for (const title of TITLES) expect(html, title).toContain(title);
    expect(occurrences(html, CHART_EMPTY_MESSAGE)).toBe(5);
  });

  it('treats a journal of value-less snapshots exactly the same way', () => {
    const html = render({ kind: 'owner', snapshots: [blankSnapshot] });
    for (const title of TITLES) expect(html, title).toContain(title);
    expect(occurrences(html, CHART_EMPTY_MESSAGE)).toBe(5);
  });
});

describe('the entries without a photo', () => {
  const photo = { id: 'ph1', url: '/api/photos/ph1', width: 900, height: 1200 };
  const entry = (date: string, values: Partial<SnapshotDto> = {}): SnapshotDto => ({
    ...blankSnapshot,
    id: date,
    date,
    ...values,
  });
  const snapshots = [
    entry('2025-12-30', { weightKg: '74.2' }),
    entry('2026-01-05', { weightKg: '75.1', pullUps: 8 }),
    entry('2026-02-01', { weightKg: '76.4', photo }),
    entry('2026-03-09', { weightKg: '77.3' }),
  ];

  it('are counted in a section that starts closed', () => {
    const html = render({ kind: 'owner', snapshots });
    expect(html).toContain('3 entries without a photo');
    expect(html).toContain('<details');
    expect(html).not.toMatch(/<details[^>]*\sopen/);
  });

  it('are grouped by year, newest first, and each links to its own page', () => {
    const html = render({ kind: 'owner', snapshots });
    const order = ['>2026<', '/snapshots/2026-03-09', '/snapshots/2026-01-05', '>2025<', '/snapshots/2025-12-30'];
    const positions = order.map((needle) => html.indexOf(needle));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(html).toContain('75.1 kg · Pull-ups 8');
    // The entry with a photo is on the timeline, so it is not repeated here.
    expect(html).not.toContain('/snapshots/2026-02-01');
  });

  it('still have their points on the charts', () => {
    expect(render({ kind: 'owner', snapshots })).toMatch(/aria-label="[^"]*77\.3 kg"/);
  });

  it('link a visitor to the public page of the day', () => {
    const html = render({ kind: 'public', username: 'ada', snapshots });
    expect(html).toContain('/u/ada/day/2026-03-09');
    expect(html).not.toContain('/snapshots/');
  });

  it('leave no section behind when every entry has a photo', () => {
    const html = render({ kind: 'owner', snapshots: [entry('2026-02-01', { photo })] });
    expect(html).not.toContain('without a photo');
  });
});
