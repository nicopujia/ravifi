/**
 * The timeline, written once for both viewers (`architecture/06-client-architecture.md`
 * § Reused view components).
 *
 * It is a journal of photographs: only entries with a photo are on it, and "Latest" is the newest
 * of those. Entries without one are in Charts, and a journal that has nothing else says so here.
 *
 * It reads the snapshots from `useViewer()`. The owner's "start the first snapshot" control arrives
 * through the `emptyAction` slot, which an owner-scoped container fills; a public route passes
 * nothing and therefore cannot mount an owner action even by mistake
 * (`functional/06-public-experience-and-pwa.md` § Public-profile content).
 *
 * Order is by snapshot CALENDAR DATE, newest first, and it comes from `sortNewestFirst` in
 * `@ravifi/shared` — never from `updatedAt`, never from a local comparison
 * (`functional/04-progress-views.md` § Timeline home).
 */

import { useMemo } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { sortNewestFirst } from '@ravifi/shared';
import { EmptyState, LinkButton } from '../../ui';
import { useIsOwner, useViewer } from '../../lib/viewer';
import { SnapshotCard } from './SnapshotCard';
import { chartsPath, snapshotDetailPath } from './paths';
import { hasPhoto } from './photoEntries';
import styles from './TimelineView.module.css';

export interface TimelineViewProps {
  /** Owner-only control offered when the journal is empty. Empty for a public profile. */
  emptyAction?: ReactNode;
}

export function TimelineView({ emptyAction }: TimelineViewProps): ReactElement {
  const viewer = useViewer();
  const isOwner = useIsOwner();
  const { snapshots } = viewer;

  const entries = useMemo(() => sortNewestFirst(snapshots).filter(hasPhoto), [snapshots]);

  return (
    <section className={styles.page}>
      <h1 className={styles.title}>Timeline</h1>

      {snapshots.length === 0 ? (
        <EmptyState
          title={isOwner ? 'No snapshots yet' : 'This journal has no snapshots yet'}
          action={emptyAction}
          frames={3}
        >
          <p>
            {isOwner
              ? 'The first snapshot begins the journal: a photo, the day it was taken, and whichever measurements you tested that day. Only the photo and the date are required.'
              : 'Nothing has been recorded so far.'}
          </p>
        </EmptyState>
      ) : entries.length === 0 ? (
        <EmptyState
          title="No photos yet"
          action={<LinkButton to={chartsPath(viewer)}>See the charts</LinkButton>}
          frames={3}
        >
          <p>
            {isOwner
              ? 'The timeline shows your entries that have a photo. The measurements you have recorded so far are in Charts.'
              : 'The timeline shows entries that have a photo. The measurements recorded so far are in Charts.'}
          </p>
        </EmptyState>
      ) : (
        <ol className={styles.list}>
          {entries.map((snapshot, index) => (
            <SnapshotCard
              key={snapshot.id}
              snapshot={snapshot}
              to={snapshotDetailPath(viewer, snapshot.date)}
              latest={index === 0}
            />
          ))}
        </ol>
      )}
    </section>
  );
}
