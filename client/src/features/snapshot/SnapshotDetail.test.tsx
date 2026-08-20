/**
 * The order of the snapshot detail view.
 *
 * `functional/04-progress-views.md` § Snapshot detail: "The detail view presents the photo
 * prominently, followed by project day, calendar date, filled metrics, and safely rendered
 * notes." `functional/08` § Information hierarchy fixes the same sequence: photo, project day,
 * calendar date, filled measurements, then notes and secondary actions.
 *
 * Nothing in the stylesheet reorders the page — `.detail` is a plain flex column with no `order`
 * — so document order IS the rendered order, and `react-dom/server` can prove it without a DOM.
 */

import { renderToStaticMarkup } from 'react-dom/server';
import type { ProjectDto, SnapshotDto } from '@ravifi/shared';
import { describe, expect, it } from 'vitest';

import { ViewerProvider } from '../../lib/viewer';
import { SnapshotDetail } from './SnapshotDetail';

const project: ProjectDto = {
  id: 'p1',
  name: 'A thousand days',
  startDate: '2026-01-01',
  durationDays: 1000,
  firstDate: '2026-01-01',
  lastDate: '2028-09-26',
};

const snapshot: SnapshotDto = {
  id: 's1',
  date: '2026-01-05',
  weightKg: '82.4',
  pullUps: 12,
  pushUps: null,
  pistolSquatsLeft: null,
  pistolSquatsRight: null,
  runSeconds: null,
  notesMarkdown: 'Felt strong.',
  photo: { id: 'ph1', url: '/api/photos/s1', width: 1200, height: 1600 },
  updatedAt: '2026-01-05T10:00:00.000Z',
};

function markup(withActions: boolean): string {
  return renderToStaticMarkup(
    <ViewerProvider viewer={{ kind: 'owner', project, snapshots: [snapshot] }}>
      <SnapshotDetail
        snapshot={snapshot}
        actions={withActions ? <button type="button">Edit</button> : undefined}
      />
    </ViewerProvider>,
  );
}

describe('snapshot detail order', () => {
  it('puts the photograph before the project day, the date and the measurements', () => {
    const html = markup(false);
    const photo = html.indexOf('/api/photos/s1');
    const day = html.indexOf('Day 5');
    const date = html.indexOf('January');
    const measurements = html.indexOf('Measurements');
    const notes = html.indexOf('Felt strong.');

    expect(photo).toBeGreaterThanOrEqual(0);
    expect(day).toBeGreaterThan(photo);
    expect(date).toBeGreaterThan(day);
    expect(measurements).toBeGreaterThan(date);
    expect(notes).toBeGreaterThan(measurements);
  });

  it('keeps the owner actions secondary to the photograph', () => {
    const html = markup(true);
    expect(html.indexOf('/api/photos/s1')).toBeLessThan(html.indexOf('Edit'));
  });
});
