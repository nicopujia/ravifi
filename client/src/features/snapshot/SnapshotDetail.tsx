/**
 * One snapshot, as it is read (`functional/03-snapshots.md` § Viewing, editing, and deleting).
 *
 * The order is the product's information hierarchy, and the JSX order IS that order: the
 * photograph first, then the project day and the calendar date, then the measurements that were
 * actually taken, then the notes and the secondary actions
 * (`functional/04-progress-views.md` § Snapshot detail, `functional/08` § Information hierarchy).
 *
 * It is written once for both viewers. The project comes from the {@link useViewer} context, so a
 * public profile renders exactly this component, and owner-only actions arrive as the `actions`
 * node from an owner-scoped route — a public route has none to pass
 * (`architecture/06-client-architecture.md` § Reused view components).
 */

import { useMemo } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { SnapshotDto } from '@ravifi/shared';
import { EmptyState, MissingPhoto, Photo, StatList } from '../../ui';
import { formatCalendarDateLong, projectDayLabel } from '../../lib/format';
import { renderMarkdown } from '../../lib/markdown';
import { useViewer } from '../../lib/viewer';
import { filledMetrics } from '../timeline/snapshotMetrics';
import { SnapshotHeader } from './SnapshotHeader';
import styles from './SnapshotDetail.module.css';

export interface SnapshotDetailProps {
  snapshot: SnapshotDto;
  /** Owner-only controls. A public route passes nothing, and there is nothing to pass. */
  actions?: ReactNode;
}

export function SnapshotDetail({ snapshot, actions }: SnapshotDetailProps): ReactElement {
  const { project } = useViewer();
  const dayLabel = projectDayLabel(snapshot.date, project);
  const dateLabel = formatCalendarDateLong(snapshot.date);

  // The labels, the order and every formatted value come from the one shared helper, so the
  // detail view can never disagree with a timeline card or a comparison side.
  const stats = filledMetrics(snapshot);
  const notesHtml = useMemo(
    () => (snapshot.notesMarkdown === null ? null : renderMarkdown(snapshot.notesMarkdown)),
    [snapshot.notesMarkdown],
  );

  return (
    <article className={styles.detail}>
      <div className={styles.photo}>
        {snapshot.photo === null ? (
          <MissingPhoto label="No photo — this entry came from an import" />
        ) : (
          <Photo
            src={snapshot.photo.url}
            width={snapshot.photo.width}
            height={snapshot.photo.height}
            alt={`Progress photo from ${dayLabel}, ${dateLabel}`}
            loading="eager"
          />
        )}
      </div>

      <SnapshotHeader title={dayLabel} actions={actions}>
        <p>{dateLabel}</p>
      </SnapshotHeader>

      <section className={styles.section} aria-labelledby={`${snapshot.id}-measurements`}>
        <h2 className={styles.sectionTitle} id={`${snapshot.id}-measurements`}>
          Measurements
        </h2>
        {stats.length === 0 ? (
          <EmptyState title="Nothing was measured on this day">
            <p>This snapshot is a photo and a date. That is a complete entry.</p>
          </EmptyState>
        ) : (
          <StatList items={stats} />
        )}
      </section>

      {notesHtml === null ? null : (
        <section className={styles.section} aria-labelledby={`${snapshot.id}-notes`}>
          <h2 className={styles.sectionTitle} id={`${snapshot.id}-notes`}>
            Notes
          </h2>
          {/* The string was produced by lib/markdown.ts, the client's only sanitizer. */}
          <div className={styles.notes} dangerouslySetInnerHTML={{ __html: notesHtml }} />
        </section>
      )}
    </article>
  );
}
