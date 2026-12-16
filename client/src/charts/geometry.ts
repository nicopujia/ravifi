/**
 * Pure geometry for the bespoke SVG line chart.
 *
 * Everything here is arithmetic on numbers: no React, no DOM, no metric
 * knowledge, no unit strings. The chart component owns rendering, this module
 * owns scales, domains, ticks and paths, and `LineChart.test.ts` tests it
 * directly (`architecture/11-visual-system.md` § Chart primitive).
 *
 * Coordinates are CSS pixels inside the SVG `viewBox`, so 1 unit is 1 device
 * independent pixel and text keeps its real size at every container width.
 */

import { formatDateString, fromEpochDay, parseDateString, toEpochDay } from '@ravifi/shared';

/** One plotted observation, exactly as {@link LineChartSeries} carries it. */
export interface ChartPointInput {
  /** Calendar day, as a count of days since 1970-01-01. */
  x: number;
  /** Raw metric value in the chart's own unit. */
  y: number;
  /** Display ready calendar date; the chart never parses or formats it. */
  date: string;
  /** Display ready value, e.g. `'82.4 kg'`, `'12 reps'`, `'4:30'`. */
  valueLabel: string;
}

export interface SeriesLike {
  points: readonly ChartPointInput[];
}

/** A point already projected into SVG coordinates. */
export interface PlottedPoint {
  cx: number;
  cy: number;
}

/** The drawable rectangle inside the axis gutters. */
export interface PlotBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

/* ------------------------------------------------------------------ *
 * Sizing
 * ------------------------------------------------------------------ */

export const CHART_MIN_HEIGHT = 220;
export const CHART_MAX_HEIGHT = 360;
export const CHART_HEIGHT_RATIO = 0.62;
/** Used only until the container has been measured once. */
export const CHART_FALLBACK_WIDTH = 360;

/**
 * The chart is sized by its container: a phone gets the minimum comfortable
 * height, a wide desktop column stops growing at {@link CHART_MAX_HEIGHT} so a
 * chart never becomes a full-screen slab.
 */
export function chartHeight(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return CHART_MIN_HEIGHT;
  return Math.round(clamp(width * CHART_HEIGHT_RATIO, CHART_MIN_HEIGHT, CHART_MAX_HEIGHT));
}

export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/** Rounds to two decimals so path data stays short and stable across renders. */
export function roundTo(value: number, places = 2): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/**
 * A width estimate for an SVG `<text>` run, in pixels. It only has to be close:
 * it decides whether an inline label flips to the other side of its anchor and
 * how wide the y gutter is, never what the reader is told.
 */
export function estimateTextWidth(text: string, fontSize: number): number {
  return text.length * fontSize * 0.58;
}

/* ------------------------------------------------------------------ *
 * Scales
 * ------------------------------------------------------------------ */

/**
 * Maps `[domainMin, domainMax]` onto `[rangeMin, rangeMax]`. A degenerate
 * domain (a single distinct value) maps everything to the middle of the range
 * rather than dividing by zero.
 */
export function scaleLinear(
  domainMin: number,
  domainMax: number,
  rangeMin: number,
  rangeMax: number,
): (value: number) => number {
  const span = domainMax - domainMin;
  if (span === 0) {
    const middle = (rangeMin + rangeMax) / 2;
    return () => middle;
  }
  const factor = (rangeMax - rangeMin) / span;
  return (value: number) => rangeMin + (value - domainMin) * factor;
}

/**
 * The vertical scale. Normally the smallest value sits at the bottom of the
 * plot; with `invertY` the smallest value sits at the **top**, which is how a
 * lower (faster) 1 km time reads as higher on the run chart
 * (`functional/04-progress-views.md` § Automatic charts).
 */
export function makeYScale(
  domainMin: number,
  domainMax: number,
  top: number,
  bottom: number,
  invertY = false,
): (value: number) => number {
  return invertY
    ? scaleLinear(domainMin, domainMax, top, bottom)
    : scaleLinear(domainMin, domainMax, bottom, top);
}

/* ------------------------------------------------------------------ *
 * Domains
 * ------------------------------------------------------------------ */

export interface YDomain {
  min: number;
  max: number;
  /** The value itself when every observation is identical, otherwise `null`. */
  singleValue: number | null;
}

/** Padding applied to the observed value range, as a fraction of its span. */
const Y_PADDING_FRACTION = 0.08;

/**
 * The vertical domain of every series combined, padded so points never touch
 * the frame. Returns `null` when there is nothing observed at all — the caller
 * shows its no-data state instead of an empty pair of axes.
 *
 * When every observation is the same number the domain is widened around it
 * and `singleValue` is set, so the chart draws one honest tick instead of
 * inventing a spread the data does not have.
 */
export function computeYDomain(series: readonly SeriesLike[]): YDomain | null {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let seen = false;

  for (const entry of series) {
    for (const point of entry.points) {
      if (!Number.isFinite(point.y)) continue;
      seen = true;
      if (point.y < min) min = point.y;
      if (point.y > max) max = point.y;
    }
  }

  if (!seen) return null;

  if (min === max) {
    const half = Math.max(Math.abs(min) * 0.1, 1);
    return { min: min - half, max: max + half, singleValue: min };
  }

  const padding = (max - min) * Y_PADDING_FRACTION;
  return { min: min - padding, max: max + padding, singleValue: null };
}

/* ------------------------------------------------------------------ *
 * Ticks
 * ------------------------------------------------------------------ */

/** Tolerance for the floating point comparisons that bound a tick run. */
const EPSILON = 1e-9;

/**
 * Rounds a rough step up to a readable one: 1, 2, 5 or 10 times a power of ten.
 *
 * There is no 2.5 multiple: a 2.5 step on a whole-repetition chart would print a tick labelled as a
 * repetition count nobody performed.
 */
export function niceStep(rough: number): number {
  if (!Number.isFinite(rough) || rough <= 0) return 1;
  const exponent = Math.floor(Math.log10(rough));
  const magnitude = 10 ** exponent;
  const normalised = rough / magnitude;
  for (const candidate of [1, 2, 5, 10]) {
    if (normalised <= candidate + EPSILON) return candidate * magnitude;
  }
  return 10 * magnitude;
}

/**
 * Vertical ticks: sparse, round numbers inside the padded domain. A domain
 * built from a single distinct value yields exactly that value.
 */
export function chooseYTicks(domain: YDomain, target = 4): number[] {
  if (domain.singleValue !== null) return [domain.singleValue];
  const span = domain.max - domain.min;
  if (span <= 0) return [domain.min];
  const step = niceStep(span / Math.max(1, target));
  const ticks: number[] = [];
  const first = Math.ceil(domain.min / step - EPSILON) * step;
  for (let value = first; value <= domain.max + EPSILON; value += step) {
    ticks.push(roundTo(value, 6));
  }
  return ticks.length > 0 ? ticks : [domain.min, domain.max];
}

/** What a horizontal tick stands for, which decides how it is written. */
export type DateTickUnit = 'year' | 'month' | 'day';

export interface DateTicks {
  /** Epoch days, ascending, all inside the domain. */
  ticks: number[];
  unit: DateTickUnit;
}

/** The steps a short axis is divided into, in days. */
const DAY_STEPS = [1, 2, 4, 7, 14, 28];
/** The steps a longer axis is divided into, in months. Past a year they keep doubling. */
const MONTH_STEPS = [1, 2, 3, 6, 12];

/** The last month a `YYYY-MM-DD` date can name, counted from year 0. */
const LAST_MONTH = 9999 * 12 + 11;

/** The first day of every `step`-th month inside the domain, counted from January. */
function monthTicks(min: number, max: number, step: number): number[] {
  const start = parseDateString(fromEpochDay(min));
  if (start === null) return [];
  const ticks: number[] = [];
  const firstWhole = start.year * 12 + start.month - (start.day === 1 ? 1 : 0);
  for (let month = Math.ceil(firstWhole / step) * step; month <= LAST_MONTH; month += step) {
    const day = toEpochDay(
      formatDateString({ year: Math.floor(month / 12), month: (month % 12) + 1, day: 1 }),
    );
    if (day > max) break;
    ticks.push(day);
  }
  return ticks;
}

/**
 * Horizontal ticks over calendar days: the finest readable division that needs at most `maxTicks`
 * labels. A long axis is divided where a reader expects it, on the first day of a month, a quarter
 * or a year, so the ticks do not have to land on the ends of the domain.
 */
export function chooseDateTicks(domain: readonly [number, number], maxTicks = 5): DateTicks {
  const [min, max] = domain;
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return { ticks: [min], unit: 'day' };
  }
  // Every step is at most about twice the previous one, so an axis that needed four ticks or more
  // still gets two from the next step.
  const limit = Math.max(3, maxTicks);

  for (const step of DAY_STEPS) {
    if ((max - min) / step >= limit) continue;
    const ticks: number[] = [];
    for (let day = min; day <= max; day += step) ticks.push(day);
    return { ticks, unit: 'day' };
  }

  for (let index = 0; ; index += 1) {
    const step = MONTH_STEPS[index] ?? 12 * 2 ** (index - MONTH_STEPS.length + 1);
    const ticks = monthTicks(min, max, step);
    if (ticks.length <= limit) return { ticks, unit: step >= 12 ? 'year' : 'month' };
  }
}

/**
 * How large a point is drawn. Markers shrink when the axis gives each point only a few pixels, so
 * years of entries read as a line with points on it rather than as one thick band.
 */
export function markerRadius(plotWidth: number, pointCount: number): number {
  return plotWidth / Math.max(1, pointCount) < 12 ? 2 : 4;
}

/* ------------------------------------------------------------------ *
 * Paths
 * ------------------------------------------------------------------ */

/**
 * The trend line: straight segments between **consecutive observed points**.
 *
 * Nothing is interpolated for the days in between and no segment is invented
 * for a gap, so observations two years apart get one long
 * segment, which is exactly what was measured. A single point gets no line at
 * all — a lone observation is not a trend
 * (`functional/04-progress-views.md` § Automatic charts).
 */
export function buildLinePath(points: readonly PlottedPoint[]): string {
  if (points.length < 2) return '';
  return points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${roundTo(point.cx)} ${roundTo(point.cy)}`)
    .join(' ');
}

/**
 * Nudges inline end-of-line labels apart so two series whose last observations
 * are close (or identical) never print one label on top of the other. Labels
 * keep their input order and are only ever pushed **down**, so a label stays
 * next to its own line. `null` entries are series with nothing to label.
 */
export function separateLabelRows(
  ys: readonly (number | null)[],
  minGap: number,
): (number | null)[] {
  const placed: number[] = [];
  return ys.map((y) => {
    if (y === null) return null;
    let candidate = y;
    let collided = true;
    while (collided) {
      collided = false;
      for (const other of placed) {
        // The tolerance is what ends the loop: `other + minGap - other` can round to just under
        // `minGap`, and the label would then be moved to the same place forever.
        if (Math.abs(candidate - other) < minGap - EPSILON) {
          candidate = other + minGap;
          collided = true;
        }
      }
    }
    placed.push(candidate);
    return candidate;
  });
}

/** `true` when at least one series has at least one observation to draw. */
export function hasPoints(series: readonly SeriesLike[]): boolean {
  return series.some((entry) => entry.points.length > 0);
}
