/**
 * `/snapshots/:date` — the owner's view of one snapshot
 * (`functional/03-snapshots.md` § Viewing, editing, and deleting).
 *
 * The reading half is {@link SnapshotDetail}, which the public profile renders too. This route
 * adds the four owner actions — edit, change the date, replace the photo, delete — and the
 * deletion confirmation. They live here, in an owner-scoped route, so a public route cannot mount
 * them.
 *
 * A photo-less imported snapshot can be viewed, edited and deleted here like any other; its photo
 * action says "Add photo", because there is none to replace.
 */

import { useState } from 'react';
import type { ReactElement } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import type { SnapshotDto } from '@ravifi/shared';
import { Button, ConfirmDialog, LinkButton } from '../../ui';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { api } from '../../lib/api';
import { useConnectivity } from '../../lib/connectivity';
import { formatCalendarDateLong } from '../../lib/format';
import { messageForApiError } from '../../lib/messages';
import { useInvalidateProgress } from '../../lib/queries';
import { useViewer } from '../../lib/viewer';
import { OwnerProgressBoundary } from '../timeline/OwnerProgressBoundary';
import { MissingSnapshot } from './EditSnapshotRoute';
import { SnapshotDetail } from './SnapshotDetail';
import { snapshotForDate } from './form-state';

function OwnerActions({ snapshot }: { snapshot: SnapshotDto }): ReactElement {
  const navigate = useNavigate();
  const invalidateProgress = useInvalidateProgress();
  const { online } = useConnectivity();
  const [confirming, setConfirming] = useState(false);

  const remove = useMutation({
    mutationFn: () => api.del(`/api/snapshots/${encodeURIComponent(snapshot.id)}`),
    onSuccess: async () => {
      // Deletion changes every progress view, so the cache is refreshed first and the next view is
      // already correct when this route unmounts. That view is the one that listed this entry.
      await invalidateProgress();
      setConfirming(false);
      navigate(snapshot.photo === null ? '/charts' : '/timeline', { replace: true });
    },
  });

  const editPath = `/snapshots/${encodeURIComponent(snapshot.date)}/edit`;

  return (
    <>
      <LinkButton to={editPath} size="sm">
        Edit
      </LinkButton>
      <LinkButton to={`${editPath}?focus=date`} size="sm">
        Change date
      </LinkButton>
      <LinkButton to={`${editPath}?focus=photo`} size="sm">
        {snapshot.photo === null ? 'Add photo' : 'Replace photo'}
      </LinkButton>
      <Button
        variant="quiet"
        size="sm"
        onClick={() => {
          remove.reset();
          setConfirming(true);
        }}
      >
        Delete
      </Button>

      {/* Deletion is the one destructive action in this view, so it is the one place a danger
          button exists — and it exists only inside this confirmation. */}
      <ConfirmDialog
        open={confirming}
        title="Delete this snapshot?"
        body={
          <>
            <p>
              The snapshot from {formatCalendarDateLong(snapshot.date)} will be removed from your
              timeline, comparisons, charts and public profile, together with its photo and notes.
              This cannot be undone.
            </p>
            {online ? null : (
              <p>
                Ravifi cannot reach the server right now, so nothing can be deleted until the
                connection is back.
              </p>
            )}
          </>
        }
        confirmLabel="Delete snapshot"
        cancelLabel="Keep it"
        danger
        busy={remove.isPending}
        error={remove.isError ? messageForApiError(remove.error) : undefined}
        onConfirm={() => {
          remove.mutate();
        }}
        onCancel={() => {
          if (remove.isPending) return;
          setConfirming(false);
        }}
      />
    </>
  );
}

/** Sets the browser-tab title from data only the resolved snapshot knows. */
function DocumentTitle({ title }: { title: string }): null {
  useDocumentTitle(title);
  return null;
}

function OwnerSnapshot({ date }: { date: string }): ReactElement {
  const { snapshots } = useViewer();
  const snapshot = snapshotForDate(snapshots, date);

  if (snapshot === null) {
    return (
      <>
        <DocumentTitle title="Snapshot not found" />
        <MissingSnapshot date={date} />
      </>
    );
  }

  return (
    <>
      <DocumentTitle title={formatCalendarDateLong(snapshot.date)} />
      <SnapshotDetail snapshot={snapshot} actions={<OwnerActions snapshot={snapshot} />} />
    </>
  );
}

export default function SnapshotDetailRoute(): ReactElement {
  const { date = '' } = useParams();

  return (
    <OwnerProgressBoundary label="Loading this snapshot">
      <OwnerSnapshot date={date} />
    </OwnerProgressBoundary>
  );
}
