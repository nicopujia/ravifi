/**
 * The order of the snapshot detail view.
 *
 * `functional/04-progress-views.md` § Snapshot detail: "The detail view presents the photo
 * prominently, followed by [...] calendar date, filled metrics, and safely rendered
 * notes." `functional/08` § Information hierarchy fixes the same sequence: photo, calendar date,
 * filled measurements, then notes and secondary actions.
 *
 * Nothing in the stylesheet reorders the page — `.detail` is a plain flex column with no `order`
 * — so document order IS the rendered order, and `react-dom/server` can prove it without a DOM.
 */

import { renderToStaticMarkup } from 'react-dom/server';
import type { SnapshotDto } from '@ravifi/shared';
import { describe, expect, it } from 'vitest';

import { SnapshotDetail } from './SnapshotDetail';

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
    <SnapshotDetail
      snapshot={snapshot}
      actions={withActions ? <button type="button">Edit</button> : undefined}
    />,
  );
}

describe('snapshot detail order', () => {
  it('puts the photograph before the date and the measurements', () => {
    const html = markup(false);
    const photo = html.indexOf('/api/photos/s1');
    const date = html.indexOf('<h1');
    const measurements = html.indexOf('Measurements');
    const notes = html.indexOf('Felt strong.');

    expect(photo).toBeGreaterThanOrEqual(0);
    expect(date).toBeGreaterThan(photo);
    expect(measurements).toBeGreaterThan(date);
    expect(notes).toBeGreaterThan(measurements);
  });

  it('keeps the owner actions secondary to the photograph', () => {
    const html = markup(true);
    expect(html.indexOf('/api/photos/s1')).toBeLessThan(html.indexOf('Edit'));
  });
});
