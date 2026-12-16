/**
 * Geometry tests for the chart primitive.
 *
 * These cover the arithmetic the eye cannot check by squinting at an SVG: the
 * reversed run-time scale, the fact that a gap in the observations is one
 * straight segment rather than an invented value, the sparse calendar
 * ticks of a few weeks or many years, and the two shapes of "nothing to draw".
 */

import { describe, expect, it } from 'vitest';
import { fromEpochDay, toEpochDay } from '@ravifi/shared';
import {
  CHART_MAX_HEIGHT,
  CHART_MIN_HEIGHT,
  buildLinePath,
  chartHeight,
  chooseDateTicks,
  chooseYTicks,
  computeYDomain,
  estimateTextWidth,
  hasPoints,
  makeYScale,
  markerRadius,
  niceStep,
  roundTo,
  scaleLinear,
  separateLabelRows,
  type ChartPointInput,
} from './geometry';

function point(x: number, y: number): ChartPointInput {
  return { x, y, date: '2026-01-01', valueLabel: String(y) };
}

describe('scaleLinear', () => {
  it('maps the domain ends onto the range ends', () => {
    const scale = scaleLinear(1, 1000, 40, 340);
    expect(scale(1)).toBe(40);
    expect(scale(1000)).toBe(340);
    expect(roundTo(scale(500.5))).toBe(190);
  });

  it('places a degenerate domain in the middle of the range instead of dividing by zero', () => {
    const scale = scaleLinear(5, 5, 0, 100);
    expect(scale(5)).toBe(50);
    expect(scale(9)).toBe(50);
  });

  it('extrapolates outside the domain rather than clamping', () => {
    const scale = scaleLinear(0, 10, 0, 100);
    expect(scale(12)).toBe(120);
    expect(scale(-1)).toBe(-10);
  });
});

describe('makeYScale', () => {
  const top = 20;
  const bottom = 200;

  it('puts the largest value at the top when the axis is not inverted', () => {
    const scale = makeYScale(70, 90, top, bottom, false);
    expect(scale(90)).toBe(top);
    expect(scale(70)).toBe(bottom);
    expect(scale(80)).toBe(110);
  });

  it('inverted, puts the smallest value at the top so a faster time reads higher', () => {
    const fast = 240;
    const slow = 300;
    const scale = makeYScale(fast, slow, top, bottom, true);
    expect(scale(fast)).toBe(top);
    expect(scale(slow)).toBe(bottom);
    // A faster 1 km time is always drawn above a slower one.
    expect(scale(250)).toBeLessThan(scale(290));
  });

  it('is a mirror of the upright scale for the same domain', () => {
    const upright = makeYScale(0, 10, top, bottom, false);
    const inverted = makeYScale(0, 10, top, bottom, true);
    for (const value of [0, 2.5, 5, 7.5, 10]) {
      expect(roundTo(upright(value) + inverted(value))).toBe(top + bottom);
    }
  });
});

describe('computeYDomain', () => {
  it('returns null when no series has an observation', () => {
    expect(computeYDomain([])).toBeNull();
    expect(computeYDomain([{ points: [] }, { points: [] }])).toBeNull();
  });

  it('pads the observed range so points never sit on the frame', () => {
    const domain = computeYDomain([{ points: [point(1, 80), point(9, 90)] }]);
    expect(domain).not.toBeNull();
    expect(domain?.singleValue).toBeNull();
    expect(domain?.min).toBeLessThan(80);
    expect(domain?.max).toBeGreaterThan(90);
  });

  it('spans every series on a chart, not just the first', () => {
    const domain = computeYDomain([
      { points: [point(1, 5), point(2, 6)] },
      { points: [point(1, 1), point(2, 20)] },
    ]);
    expect(domain?.min).toBeLessThan(1);
    expect(domain?.max).toBeGreaterThan(20);
  });

  it('treats a tested zero as a real observation', () => {
    const domain = computeYDomain([{ points: [point(1, 0), point(4, 6)] }]);
    expect(domain?.min).toBeLessThan(0);
    expect(domain?.max).toBeGreaterThan(6);
  });

  it('widens around a single distinct value and reports it', () => {
    const domain = computeYDomain([{ points: [point(12, 82.4)] }]);
    expect(domain?.singleValue).toBe(82.4);
    expect(domain?.min).toBeLessThan(82.4);
    expect(domain?.max).toBeGreaterThan(82.4);
  });

  it('reports a single distinct value even when several snapshots repeat it', () => {
    const domain = computeYDomain([{ points: [point(1, 12), point(30, 12), point(90, 12)] }]);
    expect(domain?.singleValue).toBe(12);
  });
});

describe('chooseYTicks', () => {
  it('labels exactly the observed value when every point is identical', () => {
    const domain = computeYDomain([{ points: [point(12, 82.4)] }]);
    expect(domain).not.toBeNull();
    expect(chooseYTicks(domain!)).toEqual([82.4]);
  });

  it('stays inside the domain and uses round steps', () => {
    const domain = computeYDomain([{ points: [point(1, 0), point(20, 12)] }]);
    const ticks = chooseYTicks(domain!, 4);
    expect(ticks.length).toBeGreaterThan(1);
    for (const tick of ticks) {
      expect(tick).toBeGreaterThanOrEqual(domain!.min);
      expect(tick).toBeLessThanOrEqual(domain!.max);
    }
    expect(ticks).toContain(0);
  });

  it('never chooses a half step, so a whole-repetition axis has no fractional tick', () => {
    const domain = computeYDomain([{ points: [point(1, 0), point(2, 25)] }]);
    for (const tick of chooseYTicks(domain!, 4)) {
      expect(Number.isInteger(tick)).toBe(true);
    }
  });
});

describe('chooseDateTicks', () => {
  /** The ticks between two dates, written as dates. */
  function between(from: string, to: string, maxTicks = 5): { unit: string; dates: string[] } {
    const { ticks, unit } = chooseDateTicks([toEpochDay(from), toEpochDay(to)], maxTicks);
    return { unit, dates: ticks.map((tick) => fromEpochDay(tick)) };
  }

  it('divides several years at the first of January', () => {
    expect(between('2022-11-20', '2026-09-26')).toEqual({
      unit: 'year',
      dates: ['2023-01-01', '2024-01-01', '2025-01-01', '2026-01-01'],
    });
  });

  it('divides a year and a half at round months', () => {
    expect(between('2025-03-10', '2026-09-26')).toEqual({
      unit: 'month',
      dates: ['2025-07-01', '2026-01-01', '2026-07-01'],
    });
  });

  it('divides a few weeks in whole days from the first one', () => {
    expect(between('2026-08-24', '2026-09-26')).toEqual({
      unit: 'day',
      dates: ['2026-08-24', '2026-08-31', '2026-09-07', '2026-09-14', '2026-09-21'],
    });
  });

  it('labels both days of a two-day axis', () => {
    expect(between('2026-12-31', '2027-01-01').dates).toEqual(['2026-12-31', '2027-01-01']);
  });

  it('keeps every axis between two ticks and the limit, inside its domain', () => {
    const min = toEpochDay('2023-02-17');
    for (let span = 1; span < 40_000; span = Math.ceil(span * 1.07)) {
      for (const limit of [3, 4, 5, 6]) {
        const { ticks } = chooseDateTicks([min, min + span], limit);
        expect(ticks.length, `${String(span)} days`).toBeGreaterThanOrEqual(2);
        expect(ticks.length, `${String(span)} days`).toBeLessThanOrEqual(limit);
        expect(ticks[0]).toBeGreaterThanOrEqual(min);
        expect(ticks[ticks.length - 1]).toBeLessThanOrEqual(min + span);
      }
    }
  });

  it('survives the ends of the calendar', () => {
    expect(between('0001-01-01', '9999-12-31').dates.length).toBeGreaterThanOrEqual(2);
  });

  it('degrades to a single tick when the axis has no span', () => {
    expect(between('2026-08-24', '2026-08-24').dates).toEqual(['2026-08-24']);
  });
});

describe('markerRadius', () => {
  it('shrinks the markers only when each point has a few pixels', () => {
    expect(markerRadius(300, 5)).toBe(4);
    expect(markerRadius(300, 160)).toBe(2);
    expect(markerRadius(300, 0)).toBe(4);
  });
});

describe('niceStep', () => {
  it('rounds up to 1, 2, 5 or 10 times a power of ten', () => {
    expect(niceStep(0.7)).toBe(1);
    expect(niceStep(1.2)).toBe(2);
    expect(niceStep(3)).toBe(5);
    expect(niceStep(7)).toBe(10);
    expect(niceStep(249.75)).toBe(500);
  });

  it('never returns zero or a negative step', () => {
    expect(niceStep(0)).toBe(1);
    expect(niceStep(-4)).toBe(1);
    expect(niceStep(Number.NaN)).toBe(1);
  });
});

describe('buildLinePath', () => {
  it('joins consecutive observations directly, inventing nothing for the gap', () => {
    // Two observations years apart with nothing between them are one straight segment.
    const path = buildLinePath([
      { cx: 10, cy: 100 },
      { cx: 300, cy: 40 },
    ]);
    expect(path).toBe('M 10 100 L 300 40');
  });

  it('keeps every observed point in order for a non-contiguous series', () => {
    const path = buildLinePath([
      { cx: 10, cy: 100 },
      { cx: 12.345, cy: 99.987 },
      { cx: 280, cy: 20 },
    ]);
    expect(path).toBe('M 10 100 L 12.35 99.99 L 280 20');
    expect(path.split('L').length - 1).toBe(2);
  });

  it('draws no trend line for a single observation', () => {
    expect(buildLinePath([{ cx: 40, cy: 40 }])).toBe('');
  });

  it('draws nothing at all for an empty series', () => {
    expect(buildLinePath([])).toBe('');
  });
});

describe('hasPoints', () => {
  it('is false only when every series is empty', () => {
    expect(hasPoints([])).toBe(false);
    expect(hasPoints([{ points: [] }, { points: [] }])).toBe(false);
    expect(hasPoints([{ points: [] }, { points: [point(1, 0)] }])).toBe(true);
  });
});

describe('separateLabelRows', () => {
  it('ends when two lines finish on the same value, whatever the rounding', () => {
    // At this height `y + gap - y` rounds to less than `gap`, which once looped forever.
    const y = 138.933078906185;
    const gap = 15.6;
    expect(y + gap - y).toBeLessThan(gap);
    expect(separateLabelRows([y, y], gap)).toEqual([y, y + gap]);
  });

  it('leaves labels alone when they are already clear of each other', () => {
    expect(separateLabelRows([10, 40, 80], 14)).toEqual([10, 40, 80]);
  });

  it('pushes a colliding label down so two series never print on the same row', () => {
    expect(separateLabelRows([40, 44], 14)).toEqual([40, 54]);
  });

  it('separates labels that land on exactly the same value', () => {
    expect(separateLabelRows([40, 40, 40], 12)).toEqual([40, 52, 64]);
  });

  it('keeps a hole for a series with nothing to label', () => {
    expect(separateLabelRows([null, 40, 42], 10)).toEqual([null, 40, 50]);
  });
});

describe('chartHeight', () => {
  it('never collapses and never becomes a slab', () => {
    expect(chartHeight(320)).toBe(CHART_MIN_HEIGHT);
    expect(chartHeight(2000)).toBe(CHART_MAX_HEIGHT);
    expect(chartHeight(0)).toBe(CHART_MIN_HEIGHT);
    const middle = chartHeight(500);
    expect(middle).toBeGreaterThanOrEqual(CHART_MIN_HEIGHT);
    expect(middle).toBeLessThanOrEqual(CHART_MAX_HEIGHT);
  });
});

describe('estimateTextWidth', () => {
  it('grows with the text and with the font size', () => {
    expect(estimateTextWidth('4:30', 12)).toBeLessThan(estimateTextWidth('Pistol squats', 12));
    expect(estimateTextWidth('4:30', 12)).toBeLessThan(estimateTextWidth('4:30', 20));
    expect(estimateTextWidth('', 12)).toBe(0);
  });
});
