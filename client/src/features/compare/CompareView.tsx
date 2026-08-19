/**
 * Side-by-side comparison, written once for both viewers
 * (`functional/04-progress-views.md` § Side-by-side comparison).
 *
 * Four rules are load-bearing here:
 *
 * 1. The two photos stay side by side **including on mobile**. The grid is two columns at every
 *    width; labels, selectors and delta rows reflow inside their column instead of stacking the
 *    photos (`architecture/11-visual-system.md` § Layout mechanism).
 * 2. The chronologically earlier selection is always the left column. That ordering is
 *    `orderComparisonSides` from `@ravifi/shared`, so a selector that picks "backwards" simply
 *    swaps the columns rather than inverting every delta.
 * 3. Deltas come from `computeDeltas`. An entry exists only when BOTH sides measured that metric;
 *    a blank never becomes a zero. This view performs no arithmetic of its own.
 * 4. Every delta is readable without colour: the sign is a character in the text, and the run
 *    delta additionally says "faster" or "slower", because a lower time is an improvement and the
 *    minus sign alone reads as a loss.
 */

import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import {
  computeDeltas,
  orderComparisonSides,
  sortOldestFirst,
  type Delta,
  type ProjectDto,
  type SnapshotDto,
} from '@ravifi/shared';
import { Banner, EmptyState, Field, MissingPhoto, Photo, StatList, VisuallyHidden } from '../../ui';
import { formatCalendarDate, formatCalendarDateLong, projectDayLabel, projectDayShort } from '../../lib/format';
import { useIsOwner, useViewer } from '../../lib/viewer';
import { deltaDirectionText, deltaValueText, filledMetrics } from '../timeline/snapshotMetrics';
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
  earlier: { title: 'Earlier', label: 'Earlier snapshot', hint: 'Shown in this left column.' },
  later: { title: 'Later', label: 'Later snapshot', hint: 'Shown in this right column.' },
} as const;

function ComparisonSide({ role, snapshot, project, options, onSelect }: SideProps): ReactElement {
  const copy = SIDE_COPY[role];
  const controlId = `compare-${role}`;
  const dateLabel = formatCalendarDateLong(snapshot.date);
  const metrics = filledMetrics(snapshot);
  const photo = snapshot.photo;

  return (
    <div className={styles.side}>
      {/* The side is named in words, so which snapshot is selected where never depends on a
          highlight colour (functional/08 § Legibility and accessibility). */}
      <p className={styles.sideRole}>{copy.title}</p>

      <Field htmlFor={controlId} label={copy.label} hint={copy.hint}>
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
      </Field>

      <div className={styles.media}>
        {photo === null ? (
          <MissingPhoto />
        ) : (
          <Photo
            src={photo.url}
            width={photo.width}
            height={photo.height}
            alt={`${copy.title} progress photo, from ${dateLabel}`}
          />
        )}
      </div>

      <h2 className={styles.day}>{projectDayLabel(snapshot.date, project)}</h2>
      <p className={styles.date}>{dateLabel}</p>

      {metrics.length === 0 ? (
        <p className={styles.noMetrics}>No measurements were taken that day.</p>
      ) : (
        <StatList items={metrics} dense />
      )}
    </div>
  );
}

function DeltaRow({ delta }: { delta: Delta }): ReactElement {
  const direction = deltaDirectionText(delta);
  const isRun = delta.metric === 'runSeconds';

  return (
    <div className={styles.delta}>
      <dt className={styles.deltaLabel}>{delta.label}</dt>
      <dd className={styles.deltaValue}>
        <span className={styles.deltaMagnitude}>{deltaValueText(delta)}</span>{' '}
        {/* The run direction is visible text because a smaller number is the better result; for
            the other metrics the sign character already carries the direction on screen. */}
        {isRun ? (
          <span className={styles.deltaDirection}>{direction}</span>
        ) : (
          <VisuallyHidden>{direction}</VisuallyHidden>
        )}
      </dd>
    </div>
  );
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
        <EmptyState title="Nothing to compare yet">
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

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>Compare</h1>
        <p className={styles.subtitle}>
          Two snapshots of {project.name}, earlier on the left and later on the right.
        </p>
      </header>

      {singleSnapshot ? (
        <Banner kind="info" title="Only one snapshot so far">
          <p>
            {isOwner
              ? 'It is shown on both sides. Add a second snapshot to see real change between two days.'
              : 'It is shown on both sides. A meaningful comparison needs a second snapshot.'}
          </p>
        </Banner>
      ) : null}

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
        <h2 className={styles.changesTitle} id="compare-changes">
          Change
        </h2>
        <p className={styles.changesRange}>
          {projectDayShort(earlier.date, project)} to {projectDayShort(later.date, project)}
        </p>

        {sameSnapshot && !singleSnapshot ? (
          <p className={styles.note}>
            The same snapshot is selected on both sides, so every change below is zero.
          </p>
        ) : null}

        {deltas.length === 0 ? (
          <p className={styles.note}>
            No measurement is filled on both snapshots, so there is no change to report. A blank
            measurement is never counted as zero.
          </p>
        ) : (
          <dl className={styles.deltas}>
            {deltas.map((delta) => (
              <DeltaRow key={delta.metric} delta={delta} />
            ))}
          </dl>
        )}
      </section>
    </section>
  );
}
