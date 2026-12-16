/**
 * `/snapshots/new` — creating a snapshot (`functional/03-snapshots.md`).
 *
 * The route resolves the owner's snapshot list through the shared progress boundary and hands it to
 * the one snapshot form; every rule about photos, dates, blanks and saving lives there.
 */

import type { ReactElement } from 'react';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { useViewer } from '../../lib/viewer';
import { OwnerProgressBoundary } from '../timeline/OwnerProgressBoundary';
import { SnapshotForm } from './SnapshotForm';
import { SnapshotHeader } from './SnapshotHeader';

function NewSnapshot(): ReactElement {
  const { snapshots } = useViewer();

  return (
    <>
      <SnapshotHeader title="New snapshot">
        <p>
          A photo and a date make a snapshot. Everything else is what you tested that day.
        </p>
      </SnapshotHeader>
      <SnapshotForm snapshots={snapshots} existing={null} />
    </>
  );
}

export default function NewSnapshotRoute(): ReactElement {
  useDocumentTitle('New snapshot');

  return (
    <OwnerProgressBoundary label="Loading your journal">
      <NewSnapshot />
    </OwnerProgressBoundary>
  );
}
