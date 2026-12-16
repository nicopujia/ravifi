/**
 * The owner half of the viewer contract, shared by the three progress views.
 *
 * `/timeline`, `/compare` and `/charts` all render the same components over the same cached
 * read, so the boundary that turns that read into a `Viewer` is written once here rather than
 * three times. The public routes have their own boundary over `usePublicProfile`; that is the only
 * other place a `ViewerProvider` is created.
 *
 * No view refetches on its own: `useSnapshots` is the cache, and every mutation in the
 * product invalidates it through `useInvalidateProgress`
 * (`architecture/06-client-architecture.md` § Data layer).
 *
 * A failed read is stated and retried; it is never rendered as an empty journal, because "we could
 * not load your snapshots" and "you have no snapshots" are different facts.
 */

import type { ReactElement, ReactNode } from 'react';
import { Banner, Button } from '../../ui';
import { RouteFallback } from '../../app/RouteFallback';
import { messageForApiError } from '../../lib/messages';
import { useSnapshots } from '../../lib/queries';
import { ViewerProvider } from '../../lib/viewer';
import styles from './OwnerProgressBoundary.module.css';

export interface OwnerProgressBoundaryProps {
  /** What is being waited for, in a few words, while the read is in flight. */
  label?: string;
  children: ReactNode;
}

export function OwnerProgressBoundary({
  label = 'Loading your journal',
  children,
}: OwnerProgressBoundaryProps): ReactElement {
  const snapshots = useSnapshots();

  if (snapshots.isError) {
    return (
      <div className={styles.problem}>
        <Banner kind="error" title="Could not load your journal">
          <p>{messageForApiError(snapshots.error)}</p>
        </Banner>
        <div className={styles.actions}>
          <Button
            variant="primary"
            onClick={() => {
              void snapshots.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (snapshots.isPending) {
    return <RouteFallback label={label} />;
  }

  return (
    <ViewerProvider viewer={{ kind: 'owner', snapshots: snapshots.data }}>
      {children}
    </ViewerProvider>
  );
}
