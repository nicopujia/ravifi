/** Comparison is between photographs: what can be chosen, and what it opens on. */

import { renderToStaticMarkup } from 'react-dom/server';
import type { SnapshotDto } from '@ravifi/shared';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { formatCalendarDate } from '../../lib/format';
import { ViewerProvider, type Viewer } from '../../lib/viewer';
import { CompareView } from './CompareView';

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
        <CompareView />
      </ViewerProvider>
    </MemoryRouter>,
  );
}

function count(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

describe('CompareView', () => {
  it('opens on the oldest and the newest entry with a photo', () => {
    const html = render([
      entry('2025-01-01', false),
      entry('2025-06-01', true),
      entry('2025-09-01', true),
      entry('2026-03-09', true),
      entry('2026-04-20', false),
    ]);
    const images = [...html.matchAll(/src="([^"]+)"/g)].map((match) => match[1]);
    expect(images).toEqual(['/api/photos/2025-06-01', '/api/photos/2026-03-09']);
  });

  it('offers only entries with a photo in both pickers', () => {
    const html = render([
      entry('2025-01-01', false),
      entry('2025-06-01', true),
      entry('2026-03-09', true),
    ]);
    expect(count(html, '<option')).toBe(4);
    expect(html).not.toContain(formatCalendarDate('2025-01-01'));
  });

  it('shows a single photo on both sides and says that it is the only one', () => {
    const html = render([entry('2025-01-01', false), entry('2025-06-01', true)]);
    expect(html).toContain('Only one photo so far');
    expect(count(html, 'src="/api/photos/2025-06-01"')).toBe(2);
  });

  it('offers a Share button for the photos, to the owner and to a public viewer', () => {
    const snapshots = [entry('2025-06-01', true), entry('2026-03-09', true)];
    for (const kind of ['owner', 'public'] as const) {
      expect(render(snapshots, kind)).toMatch(/<button[^>]*>.*Share<\/span><\/button>/);
    }
  });

  it('compares nothing when no entry has a photo', () => {
    for (const snapshots of [[], [entry('2025-01-01', false), entry('2026-01-01', false)]]) {
      const html = render(snapshots);
      expect(html).toContain('No photos to compare yet');
      expect(html).not.toContain('<select');
      expect(html).not.toContain('Share');
    }
  });
});
