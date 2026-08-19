/**
 * `/snapshots/new` — creating a snapshot (`functional/03-snapshots.md`).
 *
 * The route resolves the owner's project and snapshot list through the shared progress boundary
 * and hands both to the one snapshot form; every rule about photos, dates, blanks and saving lives
 * there. The starting date is decided by `initialSnapshotDate`, so "today, unless today is outside
 * the project" is written once.
 */

import type { ReactElement } from 'react';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { useViewer } from '../../lib/viewer';
import { OwnerProgressBoundary } from '../timeline/OwnerProgressBoundary';
import { SnapshotForm } from './SnapshotForm';
import { SnapshotHeader } from './SnapshotHeader';

function NewSnapshot(): ReactElement {
  const { project, snapshots } = useViewer();

  return (
    <>
      <SnapshotHeader title="New snapshot">
        <p>
          A photo and a date make a snapshot. Every measurement below them is optional, so record
          what you actually tested today.
        </p>
      </SnapshotHeader>
      <SnapshotForm project={project} snapshots={snapshots} existing={null} />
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
