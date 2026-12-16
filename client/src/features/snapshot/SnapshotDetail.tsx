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
import { projectDay, type SnapshotDto } from '@ravifi/shared';
import { DayRule, MissingPhoto, Photo, StatList } from '../../ui';
import { formatCalendarDateLong, projectDayLabel } from '../../lib/format';
import { renderMarkdown } from '../../lib/markdown';
import { useViewer } from '../../lib/viewer';
import { filledMetrics } from '../timeline/snapshotMetrics';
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
      <div className={styles.media}>
        {snapshot.photo === null ? (
          <MissingPhoto
            className={styles.missing}
            label="No photo. This entry came from an import."
          />
        ) : (
          <Photo
            className={styles.photo}
            src={snapshot.photo.url}
            width={snapshot.photo.width}
            height={snapshot.photo.height}
            alt={`Progress photo from ${dayLabel}, ${dateLabel}`}
            loading="eager"
          />
        )}
      </div>

      <div className={styles.text}>
        <header className={styles.heading}>
          <h1 className={styles.day}>{dayLabel}</h1>
          <p className={styles.date}>{dateLabel}</p>
          <DayRule days={project.durationDays} marks={[projectDay(snapshot.date, project)]} />
        </header>

        <section className={styles.section} aria-labelledby={`${snapshot.id}-measurements`}>
          <h2 className={styles.sectionTitle} id={`${snapshot.id}-measurements`}>
            Measurements
          </h2>
          {stats.length === 0 ? (
            <p className={styles.nothing}>
              Nothing was measured on this day. A photo and a date are a complete entry.
            </p>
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

        {actions === undefined ? null : <div className={styles.actions}>{actions}</div>}
      </div>
    </article>
  );
}
