/**
 * `/snapshots/:date/edit` — editing an existing snapshot (`functional/03-snapshots.md`).
 *
 * URLs address a snapshot by its date, which is unique within a project; the id the API needs is
 * resolved from the cached list here (`architecture/06-client-architecture.md` § Route table).
 *
 * `?focus=photo` and `?focus=date` are how the detail view's "replace the photo" and "change the
 * date" actions arrive: the same form, opened with attention already on the part the owner came
 * for, rather than three different editors.
 */

import type { ReactElement } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { EmptyState, LinkButton } from '../../ui';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { formatCalendarDateLong, projectDayShort } from '../../lib/format';
import { useViewer } from '../../lib/viewer';
import { OwnerProgressBoundary } from '../timeline/OwnerProgressBoundary';
import { SnapshotForm } from './SnapshotForm';
import { SnapshotHeader } from './SnapshotHeader';
import { snapshotForDate } from './form-state';
import panel from '../../app/StatusPanel.module.css';

function parseFocus(raw: string | null): 'photo' | 'date' | null {
  return raw === 'photo' || raw === 'date' ? raw : null;
}

/** A date with nothing on it: stated plainly, with the one place worth going next. */
export function MissingSnapshot({ date }: { date: string }): ReactElement {
  return (
    <div className={panel.panel}>
      <EmptyState
        title="No snapshot on that date"
        action={
          <LinkButton to="/timeline" variant="primary">
            Go to your timeline
          </LinkButton>
        }
      >
        <p>
          Nothing is recorded for <code>{date}</code>. It may have been deleted, or the date may
          belong to another project.
        </p>
      </EmptyState>
    </div>
  );
}

function EditSnapshot({ date }: { date: string }): ReactElement {
  const { project, snapshots } = useViewer();
  const [searchParams] = useSearchParams();
  const snapshot = snapshotForDate(snapshots, date);

  if (snapshot === null) return <MissingSnapshot date={date} />;

  return (
    <>
      <SnapshotHeader title="Edit snapshot">
        <p>
          {projectDayShort(snapshot.date, project)} · {formatCalendarDateLong(snapshot.date)}
        </p>
      </SnapshotHeader>
      {/* Keyed by id: opening the snapshot that occupies another date replaces the form rather
          than pouring a second snapshot's values into the first one's state. */}
      <SnapshotForm
        key={snapshot.id}
        project={project}
        snapshots={snapshots}
        existing={snapshot}
        focus={parseFocus(searchParams.get('focus'))}
      />
    </>
  );
}

export default function EditSnapshotRoute(): ReactElement {
  const { date = '' } = useParams();
  useDocumentTitle('Edit snapshot');

  return (
    <OwnerProgressBoundary label="Loading this snapshot">
      <EditSnapshot date={date} />
    </OwnerProgressBoundary>
  );
}
