/** The timeline is a journal of photographs: which entries are on it, and what each one says. */

import { renderToStaticMarkup } from 'react-dom/server';
import type { SnapshotDto } from '@ravifi/shared';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { formatCalendarDate } from '../../lib/format';
import { ViewerProvider, type Viewer } from '../../lib/viewer';
import { TimelineView } from './TimelineView';

function entry(date: string, hasPhoto: boolean, values: Partial<SnapshotDto> = {}): SnapshotDto {
  return {
    id: date,
    date,
    weightKg: null,
    pullUps: null,
    pushUps: null,
    pistolSquatsLeft: null,
    pistolSquatsRight: null,
    runSeconds: null,
    notesMarkdown: null,
    photo: hasPhoto
      ? { id: `ph-${date}`, url: `/api/photos/${date}`, width: 900, height: 1200 }
      : null,
    updatedAt: `${date}T10:00:00.000Z`,
    ...values,
  };
}

function render(snapshots: SnapshotDto[], kind: 'owner' | 'public' = 'owner'): string {
  const viewer: Viewer =
    kind === 'owner' ? { kind, snapshots } : { kind, username: 'ada', snapshots };
  return renderToStaticMarkup(
    <MemoryRouter>
      <ViewerProvider viewer={viewer}>
        <TimelineView />
      </ViewerProvider>
    </MemoryRouter>,
  );
}

describe('TimelineView', () => {
  it('shows only entries with a photo, newest first', () => {
    const html = render([
      entry('2026-01-05', true),
      entry('2026-02-01', false),
      entry('2026-03-09', true),
    ]);
    expect(html.match(/<\/li>/g)).toHaveLength(2);
    expect(html).not.toContain(formatCalendarDate('2026-02-01'));
    expect(html.indexOf('/api/photos/2026-03-09')).toBeLessThan(
      html.indexOf('/api/photos/2026-01-05'),
    );
  });

  it('calls the newest photo the latest, even when a later entry has none', () => {
    const html = render([
      entry('2026-01-05', true),
      entry('2026-03-09', true),
      entry('2026-04-20', false, { weightKg: '80' }),
    ]);
    expect(html.match(/Latest/g)).toHaveLength(1);
    const latest = html.slice(0, html.indexOf('</li>'));
    expect(latest).toContain('Latest');
    expect(latest).toContain('/snapshots/2026-03-09');
    expect(html).not.toContain('80 kg');
  });

  it('gives the latest entry all its numbers and an older one only its weight', () => {
    const html = render([
      entry('2026-01-05', true, { weightKg: '74.2', pullUps: 8 }),
      entry('2026-03-09', true, { weightKg: '77.3', pullUps: 15 }),
    ]);
    const split = html.indexOf('</li>');
    expect(html.slice(0, split)).toContain('77.3 kg');
    expect(html.slice(0, split)).toContain('Pull-ups');
    expect(html.slice(split)).toContain('74.2 kg');
    expect(html.slice(split)).not.toContain('Pull-ups');
  });

  it('points to Charts when there are entries and none has a photo', () => {
    const owner = render([entry('2026-02-01', false)]);
    expect(owner).toContain('No photos yet');
    expect(owner).toContain('href="/charts"');
    expect(render([entry('2026-02-01', false)], 'public')).toContain('href="/u/ada/charts"');
  });

  it('keeps the first-snapshot state for a journal with nothing in it', () => {
    const html = render([]);
    expect(html).toContain('No snapshots yet');
    expect(html).not.toContain('/charts');
  });
});
