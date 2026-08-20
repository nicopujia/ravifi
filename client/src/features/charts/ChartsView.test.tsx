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
import type { ProjectDto, SnapshotDto } from '@ravifi/shared';
import { describe, expect, it } from 'vitest';

import { ViewerProvider, type Viewer } from '../../lib/viewer';
import { CHART_EMPTY_MESSAGE } from './chartModel';
import { ChartsView } from './ChartsView';

const project: ProjectDto = {
  id: 'p1',
  name: 'A thousand days',
  startDate: '2026-01-01',
  durationDays: 1000,
  firstDate: '2026-01-01',
  lastDate: '2028-09-26',
};

const TITLES = ['Weight', 'Pull-ups', 'Push-ups', 'Pistol squats', '1 km run time'];

function render(viewer: Viewer): string {
  return renderToStaticMarkup(
    <ViewerProvider viewer={viewer}>
      <ChartsView />
    </ViewerProvider>,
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
    const html = render({ kind: 'owner', project, snapshots: [] });
    for (const title of TITLES) expect(html, title).toContain(title);
    // Each of the five carries the per-metric no-data state, and no page-level one replaces them.
    expect(occurrences(html, CHART_EMPTY_MESSAGE)).toBe(5);
    expect(html).not.toContain('No measurements to chart yet');
  });

  it('renders the same five for a public visitor with no snapshots', () => {
    const html = render({ kind: 'public', username: 'ada', project, snapshots: [] });
    for (const title of TITLES) expect(html, title).toContain(title);
    expect(occurrences(html, CHART_EMPTY_MESSAGE)).toBe(5);
  });

  it('treats a journal of value-less snapshots exactly the same way', () => {
    const html = render({ kind: 'owner', project, snapshots: [blankSnapshot] });
    for (const title of TITLES) expect(html, title).toContain(title);
    expect(occurrences(html, CHART_EMPTY_MESSAGE)).toBe(5);
  });
});
