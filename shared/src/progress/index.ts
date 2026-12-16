/**
 * Pure projections over a snapshot list: timeline ordering, comparison deltas
 * and the five automatic charts.
 *
 * Owner views and public profiles share these functions, so the compare view
 * and the chart component contain no metric-specific arithmetic
 * (`architecture/03-shared-domain-core.md` § progress/,
 * `functional/04-progress-views.md`).
 *
 * Every function is pure: no clock, no randomness, no mutation of its
 * arguments. "Not tested" is `null` and never becomes a zero; a tested `0` is
 * a real observation and produces a real delta and a real chart point.
 */

import type { SnapshotDto } from '../api/index.js';
import { compareDates, toEpochDay, type DateString } from '../calendar/index.js';
import {
  compareDecimal,
  formatRunTime,
  formatSignedDecimal,
  formatSignedDuration,
  formatSignedInteger,
  formatWeightWithUnit,
  reps,
  subtractDecimal,
  weightKg,
} from '../metrics/index.js';

/* ------------------------------------------------------------------ *
 * Ordering (`functional/04` § Timeline home)
 * ------------------------------------------------------------------ */

/**
 * Snapshots newest calendar date first. Ordering uses the snapshot **date**
 * only — never `updatedAt` or creation time. The input array is not mutated;
 * a new array is returned. Equal dates keep their input order (there is at
 * most one snapshot per date, so no tie-breaking rule is needed).
 */
export function sortNewestFirst(snapshots: SnapshotDto[]): SnapshotDto[] {
  return [...snapshots].sort((a, b) => compareDates(b.date, a.date));
}

/** Snapshots oldest calendar date first. Same rules as {@link sortNewestFirst}. */
export function sortOldestFirst(snapshots: SnapshotDto[]): SnapshotDto[] {
  return [...snapshots].sort((a, b) => compareDates(a.date, b.date));
}

/**
 * The left/right rule of `functional/04` § Side-by-side comparison: the
 * chronologically earlier snapshot is always `earlier` (rendered on the left).
 * When both sides hold the same date the argument order is returned unchanged,
 * so selecting one snapshot on both sides shows it on both sides.
 */
export function orderComparisonSides(
  a: SnapshotDto,
  b: SnapshotDto,
): { earlier: SnapshotDto; later: SnapshotDto } {
  return compareDates(a.date, b.date) <= 0 ? { earlier: a, later: b } : { earlier: b, later: a };
}

/* ------------------------------------------------------------------ *
 * Deltas (`functional/04` § Deltas)
 * ------------------------------------------------------------------ */

export type MetricKey =
  | 'weightKg'
  | 'pullUps'
  | 'pushUps'
  | 'pistolSquatsLeft'
  | 'pistolSquatsRight'
  | 'runSeconds';

export interface Delta {
  metric: MetricKey;
  /** Human noun phrase for the metric, e.g. `'Pistol squats, left'`. */
  label: string;
  /** Signed display string: `'+1.4'`, `'-2'`, `'-0:12'`, `'0'`. */
  magnitude: string;
  sign: '+' | '-' | '0';
  /**
   * Run metric only. A faster time is a *lower* number, so the word carries the
   * meaning that the sign alone would hide
   * (`functional/08-visual-design-and-theming.md` § Legibility and accessibility).
   */
  direction?: 'faster' | 'slower' | 'same';
}

export type DeltaSet = Delta[];

/** Display labels shared by deltas and chart titles. */
const METRIC_LABELS: Record<MetricKey, string> = {
  weightKg: 'Weight',
  pullUps: 'Pull-ups',
  pushUps: 'Push-ups',
  pistolSquatsLeft: 'Pistol squats, left',
  pistolSquatsRight: 'Pistol squats, right',
  runSeconds: '1 km time',
};

/** The repetition metrics, in the order deltas and charts present them. */
const REP_METRICS = [
  'pullUps',
  'pushUps',
  'pistolSquatsLeft',
  'pistolSquatsRight',
] as const satisfies readonly MetricKey[];

function signOfNumber(value: number): '+' | '-' | '0' {
  if (value > 0) return '+';
  if (value < 0) return '-';
  return '0';
}

function signOfDecimal(value: string): '+' | '-' | '0' {
  return signOfNumber(compareDecimal(value, '0'));
}

/**
 * `later - earlier` for every metric both snapshots measured, in the fixed
 * order weight, pull-ups, push-ups, left pistols, right pistols, run time.
 *
 * A metric blank on either side produces **no** entry: a blank is never
 * coerced to zero. A metric measured as `0` on both sides produces a real
 * zero delta. Weight arithmetic runs on canonical decimal text, never floats,
 * so `'82.4' -> '80.15'` is exactly `'-2.25'`. Notes are not compared.
 */
export function computeDeltas(earlier: SnapshotDto, later: SnapshotDto): DeltaSet {
  const deltas: Delta[] = [];

  const earlierWeight = earlier.weightKg;
  const laterWeight = later.weightKg;
  if (earlierWeight !== null && laterWeight !== null) {
    const difference = subtractDecimal(laterWeight, earlierWeight);
    deltas.push({
      metric: 'weightKg',
      label: METRIC_LABELS.weightKg,
      magnitude: formatSignedDecimal(difference),
      sign: signOfDecimal(difference),
    });
  }

  for (const metric of REP_METRICS) {
    const earlierValue = earlier[metric];
    const laterValue = later[metric];
    if (earlierValue === null || laterValue === null) continue;
    const difference = laterValue - earlierValue;
    deltas.push({
      metric,
      label: METRIC_LABELS[metric],
      magnitude: formatSignedInteger(difference),
      sign: signOfNumber(difference),
    });
  }

  const earlierRun = earlier.runSeconds;
  const laterRun = later.runSeconds;
  if (earlierRun !== null && laterRun !== null) {
    const difference = laterRun - earlierRun;
    deltas.push({
      metric: 'runSeconds',
      label: METRIC_LABELS.runSeconds,
      magnitude: formatSignedDuration(difference),
      sign: signOfNumber(difference),
      direction: difference < 0 ? 'faster' : difference > 0 ? 'slower' : 'same',
    });
  }

  return deltas;
}

/* ------------------------------------------------------------------ *
 * Charts (`functional/04` § Automatic charts)
 * ------------------------------------------------------------------ */

export interface ChartPoint {
  /** The date as an epoch day, so distances along the axis are real days. */
  epochDay: number;
  date: DateString;
  value: number;
  /** Display string for the exact value: `'82.4 kg'`, `'12 reps'`, `'4:30'`. */
  valueLabel: string;
}

export interface ChartSeries {
  id: string;
  label: string;
  points: ChartPoint[];
  /** Non-colour distinction for overlaid series (`functional/08` § Legibility). */
  marker: 'circle' | 'square';
  dash: 'solid' | 'dashed';
}

export interface ChartDefinition {
  id: string;
  title: string;
  yLabel: string;
  unit: string;
  /** `true` only for the run chart, where lower is better and must read higher. */
  invertY: boolean;
  series: ChartSeries[];
  /** The first and last epoch day with an observation. */
  xDomain: [number, number];
  /** Axis-tick and readout formatter for a raw value on this chart. */
  valueFormat: (value: number) => string;
}

/** Weight axis values: plain number, at most one decimal (the yLabel carries `kg`). */
function formatWeightAxisValue(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Repetition axis values are whole repetitions. */
function formatRepAxisValue(value: number): string {
  return String(Math.round(value));
}

/** Run axis values are durations, never bare seconds. */
function formatRunAxisValue(value: number): string {
  return formatRunTime(Math.round(value));
}

/** Repetition display label; a tested `0` reads as `'0 reps'`, never as blank. */
function formatRepLabel(value: number): string {
  return `${reps.format(value)} reps`;
}

/**
 * Turns the ordered snapshots into the points of one series. `extract` returns
 * `null` for a blank metric, which produces no point at all — a missing value
 * never becomes a zero point.
 */
function buildPoints(
  ordered: SnapshotDto[],
  extract: (snapshot: SnapshotDto) => { value: number; valueLabel: string } | null,
): ChartPoint[] {
  const points: ChartPoint[] = [];
  for (const snapshot of ordered) {
    const measured = extract(snapshot);
    if (measured === null) continue;
    points.push({
      epochDay: toEpochDay(snapshot.date),
      date: snapshot.date,
      value: measured.value,
      valueLabel: measured.valueLabel,
    });
  }
  return points;
}

/**
 * The first through the last observed day of one chart, over all its lines. A chart nobody has
 * measured has no days to span, and a single day spans itself.
 */
function observedDays(series: ChartSeries[]): [number, number] {
  const days = series.flatMap((entry) => entry.points.map((point) => point.epochDay));
  return days.length === 0 ? [0, 0] : [Math.min(...days), Math.max(...days)];
}

/** Reads a weight as a chart number, skipping text that is not a valid weight. */
function extractWeight(snapshot: SnapshotDto): { value: number; valueLabel: string } | null {
  const text = snapshot.weightKg;
  if (text === null) return null;
  const parsed = weightKg.parse(text);
  if (!parsed.ok) return null;
  return { value: Number(parsed.value), valueLabel: formatWeightWithUnit(parsed.value) };
}

function extractReps(
  snapshot: SnapshotDto,
  metric: (typeof REP_METRICS)[number],
): { value: number; valueLabel: string } | null {
  const value = snapshot[metric];
  if (value === null) return null;
  return { value, valueLabel: formatRepLabel(value) };
}

function extractRun(snapshot: SnapshotDto): { value: number; valueLabel: string } | null {
  const seconds = snapshot.runSeconds;
  if (seconds === null) return null;
  return { value: seconds, valueLabel: formatRunTime(seconds) };
}

/**
 * The five automatic charts of `functional/04` § Automatic charts, always in
 * this order and always all five: a metric with no observations yields a
 * definition whose series carry an empty `points` array, so the view can show
 * its own no-data state instead of guessing that a chart is missing.
 *
 * Points come from non-null values only, a tested `0` included, ordered by
 * calendar date. Each chart's x-axis spans that metric's own first through last
 * observation, so a metric measured for a month is not squeezed into the corner
 * of a metric measured for years.
 */
export function buildChartSeries(snapshots: SnapshotDto[]): ChartDefinition[] {
  const ordered = sortOldestFirst(snapshots);

  const charts: Omit<ChartDefinition, 'xDomain'>[] = [
    {
      id: 'weight',
      title: METRIC_LABELS.weightKg,
      yLabel: 'Kilograms',
      unit: 'kg',
      invertY: false,
      valueFormat: formatWeightAxisValue,
      series: [
        {
          id: 'weight',
          label: METRIC_LABELS.weightKg,
          marker: 'circle',
          dash: 'solid',
          points: buildPoints(ordered, extractWeight),
        },
      ],
    },
    {
      id: 'pull-ups',
      title: METRIC_LABELS.pullUps,
      yLabel: 'Repetitions',
      unit: 'reps',
      invertY: false,
      valueFormat: formatRepAxisValue,
      series: [
        {
          id: 'pull-ups',
          label: METRIC_LABELS.pullUps,
          marker: 'circle',
          dash: 'solid',
          points: buildPoints(ordered, (snapshot) => extractReps(snapshot, 'pullUps')),
        },
      ],
    },
    {
      id: 'push-ups',
      title: METRIC_LABELS.pushUps,
      yLabel: 'Repetitions',
      unit: 'reps',
      invertY: false,
      valueFormat: formatRepAxisValue,
      series: [
        {
          id: 'push-ups',
          label: METRIC_LABELS.pushUps,
          marker: 'circle',
          dash: 'solid',
          points: buildPoints(ordered, (snapshot) => extractReps(snapshot, 'pushUps')),
        },
      ],
    },
    {
      id: 'pistol-squats',
      title: 'Pistol squats',
      yLabel: 'Repetitions',
      unit: 'reps',
      invertY: false,
      valueFormat: formatRepAxisValue,
      series: [
        {
          id: 'pistol-left',
          label: 'Left leg',
          marker: 'circle',
          dash: 'solid',
          points: buildPoints(ordered, (snapshot) =>
            extractReps(snapshot, 'pistolSquatsLeft'),
          ),
        },
        {
          id: 'pistol-right',
          label: 'Right leg',
          marker: 'square',
          dash: 'dashed',
          points: buildPoints(ordered, (snapshot) =>
            extractReps(snapshot, 'pistolSquatsRight'),
          ),
        },
      ],
    },
    {
      id: 'run-1km',
      title: '1 km run time',
      yLabel: '1 km time',
      unit: 'm:ss',
      invertY: true,
      valueFormat: formatRunAxisValue,
      series: [
        {
          id: 'run-1km',
          label: METRIC_LABELS.runSeconds,
          marker: 'circle',
          dash: 'solid',
          points: buildPoints(ordered, extractRun),
        },
      ],
    },
  ];

  return charts.map((chart) => ({ ...chart, xDomain: observedDays(chart.series) }));
}
