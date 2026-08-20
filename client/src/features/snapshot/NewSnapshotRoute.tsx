/**
 * `/snapshots/new` — creating a snapshot (`functional/03-snapshots.md`).
 *
 * The route resolves the owner's project and snapshot list through the shared progress boundary
 * and hands both to the one snapshot form; every rule about photos, dates, blanks and saving lives
 * there. The starting date is decided by `initialSnapshotDate`, so "today, unless today is outside
 * the project" is written once.
 *
 * This is also where a milestone reminder lands. `functional/05` § Snapshot-independent ritual
 * requires activating the notification to open Ravifi at **the milestone date's** snapshot flow,
 * and to open the existing snapshot rather than attempt a duplicate when that date is already
 * taken — so the `?date=` the push carries is read here, not ignored. Push delivery may be delayed
 * and a notification may sit in the tray for days, so "today" is not the milestone date.
 */

import type { ReactElement } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { useViewer } from '../../lib/viewer';
import { OwnerProgressBoundary } from '../timeline/OwnerProgressBoundary';
import { SnapshotForm } from './SnapshotForm';
import { SnapshotHeader } from './SnapshotHeader';
import { deepLinkSnapshotDate, snapshotForDate } from './form-state';

function NewSnapshot(): ReactElement {
  const { project, snapshots } = useViewer();
  const [params] = useSearchParams();

  // The snapshot list only exists inside the boundary, so the redirect has to be decided here.
  const requested = deepLinkSnapshotDate(project, params.get('date'));
  if (requested !== null && snapshotForDate(snapshots, requested) !== null) {
    return <Navigate to={`/snapshots/${encodeURIComponent(requested)}`} replace />;
  }

  return (
    <>
      <SnapshotHeader title="New snapshot">
        <p>
          A photo and a date make a snapshot. Every measurement below them is optional, so record
          what you actually tested today.
        </p>
      </SnapshotHeader>
      <SnapshotForm
        project={project}
        snapshots={snapshots}
        existing={null}
        initialDate={requested}
      />
    </>
  );
}

export default function NewSnapshotRoute(): ReactElement {
  useDocumentTitle('New snapshot');

  return (
    <OwnerProgressBoundary label="Loading your project">
      <NewSnapshot />
    </OwnerProgressBoundary>
  );
}
