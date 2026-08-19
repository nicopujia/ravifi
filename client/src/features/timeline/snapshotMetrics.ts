/**
 * The filled measurements of a snapshot, ready for `StatList`.
 *
 * Two rules live here and nowhere else in the progress views:
 *
 * 1. A blank metric is `null` and is **omitted**. It never becomes a zero, a dash or a "not
 *    tested" row (`functional/04-progress-views.md` § Timeline home). A tested `0` is a real
 *    observation and is rendered.
 * 2. Every value string comes from a `@ravifi/shared` codec. This module chooses the label and
 *    the order; it never formats a number itself.
 *
 * Timeline cards, comparison sides and (through `features/timeline`) any other view that lists a
 * snapshot's values read the same function, so one screen can never disagree with another.
 */

import {
  formatRunTime,
  formatWeightWithUnit,
  reps,
  type Delta,
  type MetricKey,
  type SnapshotDto,
} from '@ravifi/shared';
import type { StatProps } from '../../ui';

/** The display noun for each metric, in the order every view presents them. */
export const METRIC_LABELS: Record<MetricKey, string> = {
  weightKg: 'Weight',
  pullUps: 'Pull-ups',
  pushUps: 'Push-ups',
  pistolSquatsLeft: 'Pistol squats, left',
  pistolSquatsRight: 'Pistol squats, right',
  runSeconds: '1 km time',
};

/**
 * Every measurement this snapshot actually holds, in the fixed metric order. The returned array
 * is empty when nothing was tested, which is a legitimate snapshot: a photo and a date are enough.
 */
export function filledMetrics(snapshot: SnapshotDto): StatProps[] {
  const items: StatProps[] = [];

  if (snapshot.weightKg !== null) {
    items.push({ label: METRIC_LABELS.weightKg, value: formatWeightWithUnit(snapshot.weightKg) });
  }
  if (snapshot.pullUps !== null) {
    items.push({ label: METRIC_LABELS.pullUps, value: reps.format(snapshot.pullUps) });
  }
  if (snapshot.pushUps !== null) {
    items.push({ label: METRIC_LABELS.pushUps, value: reps.format(snapshot.pushUps) });
  }
  if (snapshot.pistolSquatsLeft !== null) {
    items.push({
      label: METRIC_LABELS.pistolSquatsLeft,
      value: reps.format(snapshot.pistolSquatsLeft),
    });
  }
  if (snapshot.pistolSquatsRight !== null) {
    items.push({
      label: METRIC_LABELS.pistolSquatsRight,
      value: reps.format(snapshot.pistolSquatsRight),
    });
  }
  if (snapshot.runSeconds !== null) {
    items.push({ label: METRIC_LABELS.runSeconds, value: formatRunTime(snapshot.runSeconds) });
  }

  return items;
}

/**
 * A delta's magnitude with its unit. `computeDeltas` already produced the signed text — `'+1.4'`,
 * `'-2'`, `'-0:12'`, `'0'` — so this only appends the unit the row's label does not carry.
 */
export function deltaValueText(delta: Delta): string {
  return delta.metric === 'weightKg' ? `${delta.magnitude} kg` : delta.magnitude;
}

/**
 * The direction of a delta in words.
 *
 * For the run metric the word is mandatory and visible: a *lower* time is an improvement, so the
 * sign alone would read backwards (`functional/08-visual-design-and-theming.md` § Legibility and
 * accessibility). For the other metrics the same neutral words back the sign character up for
 * assistive technology.
 */
export function deltaDirectionText(delta: Delta): string {
  if (delta.metric === 'runSeconds') {
    if (delta.direction === 'faster') return 'faster';
    if (delta.direction === 'slower') return 'slower';
    return 'no change';
  }
  if (delta.sign === '+') return 'up';
  if (delta.sign === '-') return 'down';
  return 'no change';
}
