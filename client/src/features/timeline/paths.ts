/**
 * Where a snapshot lives, for whoever is looking.
 *
 * The owner reads `/snapshots/:date`; a visitor reads `/u/:username/day/:date`. Snapshots are
 * addressed by calendar date because a date is unique inside an account and is what a person can
 * read in the URL (`architecture/06-client-architecture.md` § Route table).
 *
 * The shared views never branch on the viewer to build a link — they call this.
 */

import type { DateString } from '@ravifi/shared';
import type { Viewer } from '../../lib/viewer';

/** The detail route for one snapshot date, in the space the current viewer is allowed to browse. */
export function snapshotDetailPath(viewer: Viewer, date: DateString): string {
  if (viewer.kind === 'public') {
    return `/u/${encodeURIComponent(viewer.username)}/day/${encodeURIComponent(date)}`;
  }
  return `/snapshots/${encodeURIComponent(date)}`;
}

/** The compare route of the space the current viewer is browsing. */
export function comparePath(viewer: Viewer): string {
  return viewer.kind === 'public' ? `/u/${encodeURIComponent(viewer.username)}/compare` : '/compare';
}

/** The charts route of the space the current viewer is browsing. */
export function chartsPath(viewer: Viewer): string {
  return viewer.kind === 'public' ? `/u/${encodeURIComponent(viewer.username)}/charts` : '/charts';
}
