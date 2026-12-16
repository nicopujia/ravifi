/**
 * One entry of the timeline.
 *
 * The hierarchy is the product's hierarchy and is not negotiable per card
 * (`functional/08-visual-design-and-theming.md` § Information hierarchy):
 * photograph, then project day, then calendar date, then the measurements that were actually
 * taken. `Day N of D` is therefore readable without opening anything.
 *
 * Only the day heading is a link, and the link's box is stretched over the whole card. A pointer
 * or a thumb can hit anywhere; a screen reader hears a short, meaningful link name instead of the
 * photo alt text and six measurements read as one sentence.
 */

import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import type { ProjectDto, SnapshotDto } from '@ravifi/shared';
import { MissingPhoto, Photo, StatList, cx } from '../../ui';
import { formatCalendarDateLong, projectDayLabel } from '../../lib/format';
import { filledMetrics } from './snapshotMetrics';
import styles from './SnapshotCard.module.css';

export interface SnapshotCardProps {
  snapshot: SnapshotDto;
  project: ProjectDto;
  /** The detail route for this snapshot in the space the viewer is browsing. */
  to: string;
  /**
   * The newest snapshot. It is the top of the journal, so its photograph and its numbers are the
   * largest on the sheet and the word "Latest" says why. Older entries are small prints under it.
   */
  latest?: boolean;
}

export function SnapshotCard({
  snapshot,
  project,
  to,
  latest = false,
}: SnapshotCardProps): ReactElement {
  const dayLabel = projectDayLabel(snapshot.date, project);
  const dateLabel = formatCalendarDateLong(snapshot.date);
  const metrics = filledMetrics(snapshot);
  const photo = snapshot.photo;

  return (
    <li className={cx(styles.entry, latest && styles.latest)}>
      <div className={styles.media}>
        {photo === null ? (
          <MissingPhoto className={styles.photo} />
        ) : (
          <Photo
            className={styles.photo}
            src={photo.url}
            width={photo.width}
            height={photo.height}
            alt={`Progress photo from ${dateLabel}`}
            loading={latest ? 'eager' : 'lazy'}
          />
        )}
      </div>

      <div className={styles.text}>
        <div className={styles.heading}>
          {latest ? <p className={styles.flag}>Latest</p> : null}
          <h2 className={styles.day}>
            <Link className={styles.link} to={to}>
              {dayLabel}
            </Link>
          </h2>
          <p className={styles.date}>{dateLabel}</p>
        </div>
        {metrics.length === 0 ? null : <StatList items={metrics} dense={!latest} />}
      </div>
    </li>
  );
}
