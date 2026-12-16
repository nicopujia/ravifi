/**
 * The timeline, written once for both viewers (`architecture/06-client-architecture.md`
 * § Reused view components).
 *
 * It reads the snapshots from `useViewer()` and never asks who is looking. The
 * owner's "start a snapshot" control arrives through the `actions` and `emptyAction` slots, which
 * an owner-scoped container fills; a public route passes nothing and therefore cannot mount an
 * owner action even by mistake (`functional/06-public-experience-and-pwa.md` § Public-profile
 * content).
 *
 * Order is by snapshot CALENDAR DATE, newest first, and it comes from `sortNewestFirst` in
 * `@ravifi/shared` — never from `updatedAt`, never from a local comparison
 * (`functional/04-progress-views.md` § Timeline home).
 */

import { useMemo } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { sortNewestFirst } from '@ravifi/shared';
import { EmptyState } from '../../ui';
import { useIsOwner, useViewer } from '../../lib/viewer';
import { SnapshotCard } from './SnapshotCard';
import { snapshotDetailPath } from './paths';
import styles from './TimelineView.module.css';

export interface TimelineViewProps {
  /** Owner-only controls shown beside the heading. Empty for a public profile. */
  actions?: ReactNode;
  /** Owner-only control offered by the empty state. Empty for a public profile. */
  emptyAction?: ReactNode;
}

export function TimelineView({ actions, emptyAction }: TimelineViewProps): ReactElement {
  const viewer = useViewer();
  const isOwner = useIsOwner();
  const { snapshots } = viewer;

  const ordered = useMemo(() => sortNewestFirst(snapshots), [snapshots]);

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>Timeline</h1>
        {actions === undefined ? null : <div className={styles.actions}>{actions}</div>}
      </header>

      {ordered.length === 0 ? (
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
      ) : (
        <ol className={styles.list}>
          {ordered.map((snapshot, index) => (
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
