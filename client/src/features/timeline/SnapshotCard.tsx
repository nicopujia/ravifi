/**
 * One entry of the timeline: a photograph and the day it was taken.
 *
 * The hierarchy is the product's hierarchy and is not negotiable per card
 * (`functional/08-visual-design-and-theming.md` § Information hierarchy):
 * photograph, then calendar date, then the measurements that were actually taken. The newest entry
 * shows all of them; an older one shows only its weight, and the rest is one tap away on its own
 * page, so a wall of prints never becomes a wall of numbers.
 *
 * Only the date heading is a link, and the link's box is stretched over the whole card. A pointer
 * or a thumb can hit anywhere; a screen reader hears a short, meaningful link name instead of the
 * photo alt text and six measurements read as one sentence.
 */

import type { CSSProperties, ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { formatWeightWithUnit } from '@ravifi/shared';
import { Photo, StatList, VisuallyHidden, cx } from '../../ui';
import { formatCalendarDate, formatCalendarDateLong } from '../../lib/format';
import type { PhotoSnapshot } from './photoEntries';
import { filledMetrics } from './snapshotMetrics';
import styles from './SnapshotCard.module.css';

export interface SnapshotCardProps {
  snapshot: PhotoSnapshot;
  /** The detail route for this snapshot in the space the viewer is browsing. */
  to: string;
  /**
   * The newest photo. It is the top of the journal, so its photograph and its numbers are the
   * largest on the sheet and the word "Latest" says why. Older entries are small prints under it.
   */
  latest?: boolean;
}

export function SnapshotCard({ snapshot, to, latest = false }: SnapshotCardProps): ReactElement {
  const { date, photo, weightKg } = snapshot;
  const metrics = latest ? filledMetrics(snapshot) : [];

  return (
    <li
      className={cx(styles.entry, latest && styles.latest)}
      // Width over height: what the stylesheet needs to give a row of mixed shapes one height.
      style={{ '--print-ratio': photo.width / photo.height } as CSSProperties}
    >
      <div className={styles.media}>
        <Photo
          className={styles.photo}
          src={photo.url}
          width={photo.width}
          height={photo.height}
          alt={`Progress photo from ${formatCalendarDateLong(date)}`}
          loading={latest ? 'eager' : 'lazy'}
        />
      </div>

      <div className={styles.text}>
        <div className={styles.heading}>
          {latest ? <p className={styles.flag}>Latest</p> : null}
          <h2 className={styles.date}>
            <Link className={styles.link} to={to}>
              {formatCalendarDate(date)}
            </Link>
          </h2>
        </div>
        {latest || weightKg === null ? null : (
          <p className={styles.weight}>
            <VisuallyHidden>Weight </VisuallyHidden>
            {formatWeightWithUnit(weightKg)}
          </p>
        )}
        {metrics.length === 0 ? null : <StatList items={metrics} />}
      </div>
    </li>
  );
}
