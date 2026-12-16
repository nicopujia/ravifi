/**
 * The entries Timeline and Compare leave out, listed under the charts that use their numbers.
 *
 * Those two views hold photographs only, so this is the one place an entry without a photo can be
 * opened from, and through its own page edited or deleted. It starts closed: the charts are what
 * the page is for. It is the same for both viewers, because the detail pages it links to are.
 */

import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { parseDateString, sortNewestFirst, toEpochDay, type SnapshotDto } from '@ravifi/shared';
import { ChevronDownIcon, VisuallyHidden } from '../../ui';
import { formatDateTick } from '../../lib/format';
import { useViewer } from '../../lib/viewer';
import { snapshotDetailPath } from '../timeline/paths';
import { hasPhoto } from '../timeline/photoEntries';
import { METRIC_LABELS, filledMetrics } from '../timeline/snapshotMetrics';
import styles from './EntriesWithoutPhoto.module.css';

/** Newest year first, and newest first inside each year. */
function groupByYear(snapshots: readonly SnapshotDto[]): [year: string, entries: SnapshotDto[]][] {
  const years = new Map<string, SnapshotDto[]>();
  for (const snapshot of snapshots) {
    const year = String(parseDateString(snapshot.date)?.year ?? '');
    const entries = years.get(year);
    if (entries === undefined) years.set(year, [snapshot]);
    else entries.push(snapshot);
  }
  return [...years];
}

/** The values on one line. A weight says what it is with its unit; every other value is named. */
function valuesText(snapshot: SnapshotDto): string {
  return filledMetrics(snapshot)
    .map(({ label, value }) => (label === METRIC_LABELS.weightKg ? value : `${label} ${value}`))
    .join(' · ');
}

export function EntriesWithoutPhoto(): ReactElement | null {
  const viewer = useViewer();
  const { snapshots } = viewer;

  const entries = useMemo(
    () => sortNewestFirst(snapshots).filter((snapshot) => !hasPhoto(snapshot)),
    [snapshots],
  );

  if (entries.length === 0) return null;

  return (
    <details className={styles.section}>
      <summary className={styles.summary}>
        <h2 className={styles.title}>
          {entries.length === 1
            ? '1 entry without a photo'
            : `${String(entries.length)} entries without a photo`}
        </h2>
        <ChevronDownIcon size={18} className={styles.chevron} />
      </summary>

      {groupByYear(entries).map(([year, days]) => (
        <section className={styles.year} key={year}>
          <h3 className={styles.yearTitle}>{year}</h3>
          <ul className={styles.days}>
            {days.map((snapshot) => (
              <li key={snapshot.id}>
                <Link className={styles.day} to={snapshotDetailPath(viewer, snapshot.date)}>
                  <span className={styles.date}>
                    {formatDateTick(toEpochDay(snapshot.date), 'day')}
                    <VisuallyHidden> {year}</VisuallyHidden>
                  </span>{' '}
                  <span className={styles.values}>{valuesText(snapshot)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </details>
  );
}
