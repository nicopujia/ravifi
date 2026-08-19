/**
 * The owner half of the viewer contract, shared by the three progress views.
 *
 * `/timeline`, `/compare` and `/charts` all render the same components over the same two cached
 * reads, so the boundary that turns those reads into a `Viewer` is written once here rather than
 * three times. The public routes have their own boundary over `usePublicProfile`; that is the only
 * other place a `ViewerProvider` is created.
 *
 * No view refetches on its own: `useProject` and `useSnapshots` are the cache, and every mutation
 * in the product invalidates them together through `useInvalidateProgress`
 * (`architecture/06-client-architecture.md` § Data layer).
 *
 * A failed read is stated and retried; it is never rendered as an empty journal, because "we could
 * not load your snapshots" and "you have no snapshots" are different facts.
 */

import type { ReactElement, ReactNode } from 'react';
import { Banner, Button } from '../../ui';
import { RouteFallback } from '../../app/RouteFallback';
import { messageForApiError } from '../../lib/messages';
import { useProject, useSnapshots } from '../../lib/queries';
import { ViewerProvider } from '../../lib/viewer';
import styles from './OwnerProgressBoundary.module.css';

export interface OwnerProgressBoundaryProps {
  /** What is being waited for, in a few words, while the reads are in flight. */
  label?: string;
  children: ReactNode;
}

export function OwnerProgressBoundary({
  label = 'Loading your journal',
  children,
}: OwnerProgressBoundaryProps): ReactElement {
  const project = useProject();
  const snapshots = useSnapshots();

  if (project.isError || snapshots.isError) {
    const error = project.isError ? project.error : snapshots.error;
    return (
      <div className={styles.problem}>
        <Banner kind="error" title="Could not load your journal">
          <p>{messageForApiError(error)}</p>
        </Banner>
        <div className={styles.actions}>
          <Button
            variant="primary"
            onClick={() => {
              if (project.isError) void project.refetch();
              if (snapshots.isError) void snapshots.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  // `RequireProject` has already redirected an account without a project, so a null project here
  // only means the cache is still settling.
  if (project.isPending || snapshots.isPending || project.data === null) {
    return <RouteFallback label={label} />;
  }

  return (
    <ViewerProvider viewer={{ kind: 'owner', project: project.data, snapshots: snapshots.data }}>
      {children}
    </ViewerProvider>
  );
}
