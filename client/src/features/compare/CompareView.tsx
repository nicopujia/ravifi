/**
 * Side-by-side comparison, written once for both viewers
 * (`functional/04-progress-views.md` § Side-by-side comparison).
 *
 * Five rules are load-bearing here:
 *
 * 1. The two photos stay side by side **including on mobile**. The grid is two columns at every
 *    width; labels, selectors and delta rows reflow inside their column instead of stacking the
 *    photos (`architecture/11-visual-system.md` § Layout mechanism).
 * 2. The chronologically earlier selection is always the left column. That ordering is
 *    `orderComparisonSides` from `@ravifi/shared`, so a selector that picks "backwards" simply
 *    swaps the columns rather than inverting every delta.
 * 3. Deltas come from `computeDeltas`. An entry exists only when BOTH sides measured that metric;
 *    a blank never becomes a zero. This view performs no arithmetic of its own.
 * 4. The values sit in one table under the photos: the earlier value under the earlier photo, the
 *    later value under the later one, and the change between them. A metric measured on only one
 *    side keeps its row and says "Not tested" on the other, because blank is not zero.
 * 5. Every delta is readable without color: the sign is a character in the text, and the run
 *    delta additionally says "faster" or "slower", because a lower time is an improvement and the
 *    minus sign alone reads as a loss.
 */

import { useMemo, useState } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import {
  computeDeltas,
  orderComparisonSides,
  projectDay,
  sortOldestFirst,
  type Delta,
  type ProjectDto,
  type SnapshotDto,
} from '@ravifi/shared';
import {
  Banner,
  ChevronDownIcon,
  DayRule,
  EmptyState,
  MissingPhoto,
  Photo,
  VisuallyHidden,
  cx,
} from '../../ui';
import { formatCalendarDate, formatCalendarDateLong, projectDayLabel, projectDayShort } from '../../lib/format';
import { useIsOwner, useViewer } from '../../lib/viewer';
import {
  METRIC_LABELS,
  deltaDirectionText,
  deltaValueText,
  filledMetrics,
} from '../timeline/snapshotMetrics';
import styles from './CompareView.module.css';

interface Selection {
  a: string;
  b: string;
}

interface SideProps {
  role: 'earlier' | 'later';
  snapshot: SnapshotDto;
  project: ProjectDto;
  options: SnapshotDto[];
  onSelect(snapshotId: string): void;
}

const SIDE_COPY = {
  earlier: { title: 'Earlier', label: 'Earlier snapshot' },
  later: { title: 'Later', label: 'Later snapshot' },
} as const;

function ComparisonSide({ role, snapshot, project, options, onSelect }: SideProps): ReactElement {
  const copy = SIDE_COPY[role];
  const controlId = `compare-${role}`;
  const dateLabel = formatCalendarDateLong(snapshot.date);
  const photo = snapshot.photo;

  return (
    <div className={styles.side}>
      <div className={styles.media}>
        {photo === null ? (
          <MissingPhoto className={styles.photo} />
        ) : (
          <Photo
            className={styles.photo}
            src={photo.url}
            width={photo.width}
            height={photo.height}
            alt={`${copy.title} progress photo, from ${dateLabel}`}
          />
        )}
      </div>

      {/* The caption IS the picker: the native select lies transparent over the day and the date,
          so the whole block opens the list and nothing is written twice or cut off. */}
      <div className={styles.picker}>
        <div className={styles.caption}>
          {/* The side is named in words, so which snapshot is selected where never depends on a
              highlight color (functional/08 § Legibility and accessibility). */}
          <p className={styles.sideRole}>{copy.title}</p>
          <h2 className={styles.day}>{projectDayLabel(snapshot.date, project)}</h2>
          <p className={styles.date}>{dateLabel}</p>
        </div>
        <ChevronDownIcon size={18} className={styles.chevron} />
        <label htmlFor={controlId}>
          <VisuallyHidden>{copy.label}</VisuallyHidden>
        </label>
        <select
          id={controlId}
          className={styles.select}
          value={snapshot.id}
          onChange={(event) => {
            onSelect(event.currentTarget.value);
          }}
        >
          {options.map((option) => (
            <option key={option.id} value={option.id}>
              {`${projectDayShort(option.date, project)} · ${formatCalendarDate(option.date)}`}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

interface ComparisonRow {
  label: string;
  earlier: string | undefined;
  later: string | undefined;
  delta: Delta | undefined;
}

/** Every metric at least one side measured, in the fixed metric order. */
function comparisonRows(
  earlier: SnapshotDto,
  later: SnapshotDto,
  deltas: readonly Delta[],
): ComparisonRow[] {
  const left = new Map(filledMetrics(earlier).map((item) => [item.label, item.value]));
  const right = new Map(filledMetrics(later).map((item) => [item.label, item.value]));
  return Object.entries(METRIC_LABELS)
    .filter(([, label]) => left.has(label) || right.has(label))
    .map(([metric, label]) => ({
      label,
      earlier: left.get(label),
      later: right.get(label),
      delta: deltas.find((delta) => delta.metric === metric),
    }));
}

function ValueCell({ value, side }: { value: string | undefined; side: string | undefined }): ReactElement {
  return (
    <td role="cell" className={cx(styles.value, side, value === undefined && styles.untested)}>
      {value ?? 'Not tested'}
    </td>
  );
}

function ComparisonTableRow({ row }: { row: ComparisonRow }): ReactElement {
  const { delta } = row;
  const direction = delta === undefined ? null : deltaDirectionText(delta);

  return (
    <tr role="row" className={styles.row}>
      <th role="rowheader" scope="row" className={styles.metric}>
        {row.label}
      </th>
      <ValueCell value={row.earlier} side={styles.earlierValue} />
      <td role="cell" className={styles.change}>
        {delta === undefined ? (
          <VisuallyHidden>No change to report</VisuallyHidden>
        ) : (
          <>
            <span className={styles.magnitude}>{deltaValueText(delta)}</span>{' '}
            {/* The run direction is visible text because a smaller number is the better result; for
                the other metrics the sign character already carries the direction on screen. */}
            {delta.metric === 'runSeconds' ? (
              <span className={styles.direction}>{direction}</span>
            ) : (
              <VisuallyHidden>{direction}</VisuallyHidden>
            )}
          </>
        )}
      </td>
      <ValueCell value={row.later} side={styles.laterValue} />
    </tr>
  );
}

/**
 * The shape both photo frames share: the taller of the two photos. Equal frames keep the two bodies
 * at a comparable size, and each photo is still shown whole inside its frame.
 */
function sharedRatio(earlier: SnapshotDto, later: SnapshotDto): CSSProperties {
  const shapes = [earlier.photo, later.photo].filter((photo) => photo !== null);
  const tallest = shapes.reduce<{ width: number; height: number }>(
    (best, photo) => (photo.width / photo.height < best.width / best.height ? photo : best),
    shapes[0] ?? { width: 3, height: 4 },
  );
  return {
    '--compare-ratio': `${String(tallest.width)} / ${String(tallest.height)}`,
  } as CSSProperties;
}

export function CompareView(): ReactElement {
  const viewer = useViewer();
  const isOwner = useIsOwner();
  const { project, snapshots } = viewer;

  const ordered = useMemo(() => sortOldestFirst(snapshots), [snapshots]);
  const [selection, setSelection] = useState<Selection | null>(null);

  const oldest = ordered[0];
  const newest = ordered[ordered.length - 1];

  // The selection is derived, never synchronised by an effect: a deleted or re-dated snapshot
  // falls back to the earliest and latest of whatever the cache now holds.
  const resolve = (id: string | undefined): SnapshotDto | undefined =>
    id === undefined ? undefined : ordered.find((snapshot) => snapshot.id === id);

  const first = resolve(selection?.a) ?? oldest;
  const second = resolve(selection?.b) ?? newest;

  if (oldest === undefined || newest === undefined || first === undefined || second === undefined) {
    return (
      <section className={styles.page}>
        <h1 className={styles.title}>Compare</h1>
        <EmptyState title="Nothing to compare yet" frames={2}>
          <p>
            {isOwner
              ? 'Comparison needs snapshots to compare. Once this journal holds two, the earliest and the latest open here side by side.'
              : 'This journal holds no snapshots, so there is nothing to compare.'}
          </p>
        </EmptyState>
      </section>
    );
  }

  const { earlier, later } = orderComparisonSides(first, second);
  const deltas = computeDeltas(earlier, later);
  const singleSnapshot = ordered.length === 1;
  const sameSnapshot = earlier.id === later.id;

  const rows = comparisonRows(earlier, later, deltas);

  return (
    <section className={styles.page} style={sharedRatio(earlier, later)}>
      <h1 className={styles.title}>Compare</h1>

      {singleSnapshot ? (
        <Banner kind="info" title="Only one snapshot so far">
          <p>
            {isOwner
              ? 'It is shown on both sides. Add a second snapshot to see real change between two days.'
              : 'It is shown on both sides. A meaningful comparison needs a second snapshot.'}
          </p>
        </Banner>
      ) : null}

      <div className={styles.comparison}>
        <div className={styles.sides}>
          <ComparisonSide
            role="earlier"
            snapshot={earlier}
            project={project}
            options={ordered}
            onSelect={(id) => {
              setSelection({ a: id, b: later.id });
            }}
          />
          <ComparisonSide
            role="later"
            snapshot={later}
            project={project}
            options={ordered}
            onSelect={(id) => {
              setSelection({ a: earlier.id, b: id });
            }}
          />
        </div>

        <section className={styles.changes} aria-labelledby="compare-changes">
          <div className={styles.changesHead}>
            <h2 className={styles.changesTitle} id="compare-changes">
              Change
            </h2>
            <p className={styles.changesRange}>
              {projectDayShort(earlier.date, project)} to {projectDayShort(later.date, project)}
            </p>
            <div className={styles.rule}>
              <DayRule
                days={project.durationDays}
                marks={[projectDay(earlier.date, project), projectDay(later.date, project)]}
                span
              />
            </div>
          </div>

          {sameSnapshot && !singleSnapshot ? (
            <p className={styles.note}>
              The same snapshot is selected on both sides, so every change below is zero.
            </p>
          ) : null}

          {rows.length === 0 ? null : (
            // The rows are laid out as grids, which makes some browsers forget they are a table, so
            // the table roles are stated outright.
            <table role="table" className={styles.table}>
              <thead role="rowgroup" className={styles.tableHead}>
                <tr role="row">
                  <th role="columnheader" scope="col">
                    Measurement
                  </th>
                  <th role="columnheader" scope="col">
                    Earlier
                  </th>
                  <th role="columnheader" scope="col">
                    Difference
                  </th>
                  <th role="columnheader" scope="col">
                    Later
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {rows.map((row) => (
                  <ComparisonTableRow key={row.label} row={row} />
                ))}
              </tbody>
            </table>
          )}

          {deltas.length === 0 ? (
            <p className={styles.note}>
              No measurement is filled on both snapshots, so there is no change to report. A blank
              measurement is never counted as zero.
            </p>
          ) : null}
        </section>
      </div>
    </section>
  );
}
