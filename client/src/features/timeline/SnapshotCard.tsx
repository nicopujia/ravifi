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
import { Card, MissingPhoto, Photo, StatList, cx } from '../../ui';
import { formatCalendarDateLong, projectDayLabel } from '../../lib/format';
import { filledMetrics } from './snapshotMetrics';
import styles from './SnapshotCard.module.css';

export interface SnapshotCardProps {
  snapshot: SnapshotDto;
  project: ProjectDto;
  /** The detail route for this snapshot in the space the viewer is browsing. */
  to: string;
  /**
   * The newest snapshot. It is the top of the journal, so it carries the strongest emphasis the
   * quiet character allows: an accent edge, a larger day line, and the word "Latest" in text so
   * the distinction survives without colour.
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
    <Card as="li" emphasis={latest ? 'primary' : 'normal'}>
      <div className={cx(styles.body, latest && styles.bodyLatest)}>
        <div className={styles.media}>
          {photo === null ? (
            <MissingPhoto />
          ) : (
            <Photo
              src={photo.url}
              width={photo.width}
              height={photo.height}
              alt={`Progress photo from ${dateLabel}`}
              loading={latest ? 'eager' : 'lazy'}
            />
          )}
        </div>

        <div className={styles.text}>
          {latest ? <p className={styles.flag}>Latest</p> : null}
          <h2 className={styles.day}>
            <Link className={styles.link} to={to}>
              {dayLabel}
            </Link>
          </h2>
          <p className={styles.date}>{dateLabel}</p>
          {metrics.length === 0 ? null : (
            <div className={styles.metrics}>
              <StatList items={metrics} dense />
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
