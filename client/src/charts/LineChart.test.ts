/**
 * Geometry tests for the chart primitive.
 *
 * These cover the arithmetic the eye cannot check by squinting at an SVG: the
 * reversed run-time scale, the fact that a gap in the observations is one
 * straight segment rather than an invented value, the sparse ticks of a
 * 1000-day project, and the two shapes of "nothing to draw".
 */

import { describe, expect, it } from 'vitest';
import {
  CHART_MAX_HEIGHT,
  CHART_MIN_HEIGHT,
  buildLinePath,
  chartHeight,
  chooseXTicks,
  chooseYTicks,
  computeYDomain,
  estimateTextWidth,
  hasPoints,
  makeYScale,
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

describe('chooseXTicks', () => {
  it('labels both ends of a 1000 day project with sparse round days between', () => {
    expect(chooseXTicks([1, 1000], 5)).toEqual([1, 250, 500, 750, 1000]);
  });

  it('always spans the whole project, however narrow the observed slice', () => {
    const ticks = chooseXTicks([1, 1000], 5);
    expect(ticks[0]).toBe(1);
    expect(ticks[ticks.length - 1]).toBe(1000);
  });

  it('uses whole days for a short project and never repeats an end label', () => {
    const ticks = chooseXTicks([1, 10], 5);
    expect(ticks[0]).toBe(1);
    expect(ticks[ticks.length - 1]).toBe(10);
    for (const tick of ticks) expect(Number.isInteger(tick)).toBe(true);
    expect(new Set(ticks).size).toBe(ticks.length);
    expect([...ticks].sort((a, b) => a - b)).toEqual(ticks);
  });

  it('drops an interior tick that would collide with an end label', () => {
    const ticks = chooseXTicks([1, 100], 5);
    expect(ticks[0]).toBe(1);
    expect(ticks[ticks.length - 1]).toBe(100);
    expect(ticks).not.toContain(100 - 1);
  });

  it('degrades to a single tick when the project has no span', () => {
    expect(chooseXTicks([1, 1], 5)).toEqual([1]);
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

  it('offers the half step only where fractional ticks are wanted', () => {
    expect(niceStep(249.75, true)).toBe(250);
    expect(niceStep(249.75, false)).toBe(500);
  });

  it('never returns zero or a negative step', () => {
    expect(niceStep(0)).toBe(1);
    expect(niceStep(-4)).toBe(1);
    expect(niceStep(Number.NaN)).toBe(1);
  });
});

describe('buildLinePath', () => {
  it('joins consecutive observations directly, inventing nothing for the gap', () => {
    // Day 3 and day 900 with nothing between them is one straight segment.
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
