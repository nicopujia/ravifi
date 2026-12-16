/**
 * When the form asks for a photo: for a new snapshot always, for an edit never.
 *
 * `react-dom/server` proves what the form says on opening; that saving follows the same rule needs
 * a browser and a server, and is in `e2e/progress.spec.ts` and `e2e/snapshot-form.spec.ts`.
 */

import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SnapshotDto } from '@ravifi/shared';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { ConnectivityProvider } from '../../lib/connectivity';
import { SnapshotForm } from './SnapshotForm';

const withoutPhoto: SnapshotDto = {
  id: 's1',
  date: '2026-01-05',
  weightKg: '82.4',
  pullUps: null,
  pushUps: null,
  pistolSquatsLeft: null,
  pistolSquatsRight: null,
  runSeconds: null,
  notesMarkdown: null,
  photo: null,
  updatedAt: '2026-01-05T10:00:00.000Z',
};
const withPhoto: SnapshotDto = {
  ...withoutPhoto,
  photo: { id: 'ph1', url: '/api/photos/ph1', width: 900, height: 1200 },
};

function render(existing: SnapshotDto | null): string {
  // The unsaved-changes guard blocks navigation, which needs a data router.
  const router = createMemoryRouter([
    { path: '/', element: <SnapshotForm snapshots={[]} existing={existing} /> },
  ]);
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <ConnectivityProvider>
        <RouterProvider router={router} />
      </ConnectivityProvider>
    </QueryClientProvider>,
  );
}

/** The words of the photo section's own heading; the date field says "(required)" as well. */
function photoHeading(html: string): string {
  return (/<legend[^>]*>(.*?)<\/legend>/.exec(html)?.[1] ?? '').replace(/<[^>]+>/g, '');
}

const REQUIRED = 'A photo is required before this snapshot can be saved.';

describe('the photo in the snapshot form', () => {
  it('is required for a new snapshot', () => {
    const html = render(null);
    expect(photoHeading(html)).toBe('Photo (required)');
    expect(html).toContain(REQUIRED);
  });

  it('is optional when editing a snapshot that has none, and can still be added', () => {
    const html = render(withoutPhoto);
    expect(photoHeading(html)).toBe('Photo (optional)');
    expect(html).toContain('You can add one, or save without it.');
    expect(html).toContain('Choose from library');
    expect(html).not.toContain(REQUIRED);
    // It is an ordinary edit, so nothing warns about it.
    expect(html).not.toContain('This snapshot has no photo</p>');
  });

  it('is the stored one, kept unless replaced, when editing a snapshot that has one', () => {
    const html = render(withPhoto);
    expect(html).toContain('/api/photos/ph1');
    expect(html).toContain('This is the stored photo.');
    expect(photoHeading(html)).toBe('Photo');
  });
});
