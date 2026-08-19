/**
 * `/u/:username/day/:date` — one snapshot of a shared journal.
 *
 * It renders {@link SnapshotDetail}, the same reading view the owner opens: the photo in its
 * aspect-ratio box (or the clear no-photo state of an imported entry), the project day, the
 * calendar date, every filled measurement and the rendered Markdown notes.
 *
 * The `actions` slot is not passed, so edit, change date, replace photo and delete are absent
 * from the tree rather than hidden in it (`functional/06-public-experience-and-pwa.md`
 * § Public-profile content).
 *
 * The date comes from the URL, so it is matched against the snapshots this profile actually
 * published; a date the journal does not contain is an ordinary "nothing on that day" state
 * inside an available journal, not the unavailable page.
 */

import type { ReactElement } from 'react';
import { useParams } from 'react-router-dom';
import { EmptyState, LinkButton } from '../../ui';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { formatCalendarDateLong } from '../../lib/format';
import { useViewer } from '../../lib/viewer';
import { SnapshotDetail } from '../snapshot/SnapshotDetail';
import { snapshotForDate } from '../snapshot/form-state';
import { PublicProfileBoundary } from './PublicProfileBoundary';
import panel from '../../app/StatusPanel.module.css';

function MissingSnapshot({ date, profilePath }: { date: string; profilePath: string }): ReactElement {
  return (
    <div className={panel.panel}>
      <EmptyState
        title="No snapshot on that date"
        action={
          <LinkButton to={profilePath} variant="primary">
            Back to this journal
          </LinkButton>
        }
      >
        <p>
          This journal has nothing recorded for <code>{date}</code>. The timeline lists every day
          it does have.
        </p>
      </EmptyState>
    </div>
  );
}

/** Inside the boundary, so the snapshot is resolved from the profile the viewer context holds. */
function PublicSnapshotBody({
  date,
  profilePath,
}: {
  date: string;
  profilePath: string;
}): ReactElement {
  const { snapshots } = useViewer();
  const snapshot = snapshotForDate(snapshots, date);

  if (snapshot === null) return <MissingSnapshot date={date} profilePath={profilePath} />;
  return <SnapshotDetail snapshot={snapshot} />;
}

export default function PublicSnapshotRoute(): ReactElement {
  const { username = '', date = '' } = useParams();
  const profilePath = `/u/${encodeURIComponent(username)}`;

  // The calendar date is readable straight from the URL, so the tab is named before the profile
  // has loaded and stays correct on every branch below.
  useDocumentTitle(
    username.trim() === ''
      ? 'Snapshot'
      : `${formatCalendarDateLong(date)} · ${username}`,
  );

  return (
    <PublicProfileBoundary label="Loading this snapshot">
      <PublicSnapshotBody date={date} profilePath={profilePath} />
    </PublicProfileBoundary>
  );
}
