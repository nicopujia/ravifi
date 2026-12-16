import { describe, expect, it } from 'vitest';

import type { SnapshotDto } from '../api/index.js';
import { toEpochDay } from '../calendar/index.js';
import {
  buildChartSeries,
  computeDeltas,
  orderComparisonSides,
  sortNewestFirst,
  sortOldestFirst,
  type ChartDefinition,
  type ChartSeries,
} from './index.js';

function snapshot(date: string, overrides: Partial<SnapshotDto> = {}): SnapshotDto {
  return {
    id: `snapshot-${date}`,
    date,
    weightKg: null,
    pullUps: null,
    pushUps: null,
    pistolSquatsLeft: null,
    pistolSquatsRight: null,
    runSeconds: null,
    notesMarkdown: null,
    photo: null,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function chart(definitions: ChartDefinition[], id: string): ChartDefinition {
  const found = definitions.find((definition) => definition.id === id);
  if (found === undefined) throw new Error(`No chart definition with id ${id}`);
  return found;
}

function series(definition: ChartDefinition, id: string): ChartSeries {
  const found = definition.series.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`No series with id ${id} on chart ${definition.id}`);
  return found;
}

describe('sortNewestFirst / sortOldestFirst', () => {
  const snapshots = [
    snapshot('2026-02-10'),
    snapshot('2026-01-05'),
    snapshot('2026-03-01'),
    snapshot('2026-01-31'),
  ];

  it('orders newest calendar date first', () => {
    expect(sortNewestFirst(snapshots).map((item) => item.date)).toEqual([
      '2026-03-01',
      '2026-02-10',
      '2026-01-31',
      '2026-01-05',
    ]);
  });

  it('orders oldest calendar date first', () => {
    expect(sortOldestFirst(snapshots).map((item) => item.date)).toEqual([
      '2026-01-05',
      '2026-01-31',
      '2026-02-10',
      '2026-03-01',
    ]);
  });

  it('returns a new array and never mutates the input', () => {
    const input = [snapshot('2026-02-10'), snapshot('2026-01-05')];
    const original = [...input];

    const newest = sortNewestFirst(input);
    const oldest = sortOldestFirst(input);

    expect(newest).not.toBe(input);
    expect(oldest).not.toBe(input);
    expect(input).toEqual(original);
    expect(input.map((item) => item.date)).toEqual(['2026-02-10', '2026-01-05']);
  });

  it('keeps the same snapshot objects, not copies', () => {
    const first = snapshot('2026-01-05');
    const second = snapshot('2026-02-10');

    expect(sortOldestFirst([second, first])[0]).toBe(first);
  });

  it('orders by snapshot date, never by updatedAt', () => {
    const stale = snapshot('2026-03-01', { updatedAt: '2020-01-01T00:00:00.000Z' });
    const fresh = snapshot('2026-01-05', { updatedAt: '2030-01-01T00:00:00.000Z' });

    expect(sortNewestFirst([fresh, stale]).map((item) => item.date)).toEqual([
      '2026-03-01',
      '2026-01-05',
    ]);
  });

  it('is stable for equal dates', () => {
    const a = snapshot('2026-01-05', { id: 'a' });
    const b = snapshot('2026-01-05', { id: 'b' });
    const c = snapshot('2026-01-05', { id: 'c' });

    expect(sortNewestFirst([a, b, c]).map((item) => item.id)).toEqual(['a', 'b', 'c']);
    expect(sortOldestFirst([a, b, c]).map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('handles empty and single-element lists', () => {
    expect(sortNewestFirst([])).toEqual([]);
    expect(sortOldestFirst([]).length).toBe(0);
    expect(sortNewestFirst([snapshot('2026-01-05')]).map((item) => item.date)).toEqual([
      '2026-01-05',
    ]);
  });
});

describe('orderComparisonSides', () => {
  it('puts the chronologically earlier snapshot on the earlier side', () => {
    const early = snapshot('2026-01-05');
    const late = snapshot('2026-04-05');

    expect(orderComparisonSides(late, early)).toEqual({ earlier: early, later: late });
    expect(orderComparisonSides(early, late)).toEqual({ earlier: early, later: late });
  });

  it('returns the argument order unchanged when both dates are equal', () => {
    const a = snapshot('2026-01-05', { id: 'a' });
    const b = snapshot('2026-01-05', { id: 'b' });

    const sides = orderComparisonSides(a, b);

    expect(sides.earlier).toBe(a);
    expect(sides.later).toBe(b);
  });

  it('shows the same snapshot on both sides when it is selected twice', () => {
    const only = snapshot('2026-01-05');
    const sides = orderComparisonSides(only, only);

    expect(sides.earlier).toBe(only);
    expect(sides.later).toBe(only);
    expect(computeDeltas(sides.earlier, sides.later)).toEqual([]);
  });
});

describe('computeDeltas', () => {
  it('emits every metric in the fixed order when both sides are complete', () => {
    const earlier = snapshot('2026-01-05', {
      weightKg: '82.4',
      pullUps: 5,
      pushUps: 30,
      pistolSquatsLeft: 2,
      pistolSquatsRight: 1,
      runSeconds: 282,
    });
    const later = snapshot('2026-04-05', {
      weightKg: '80.15',
      pullUps: 8,
      pushUps: 28,
      pistolSquatsLeft: 4,
      pistolSquatsRight: 4,
      runSeconds: 270,
    });

    expect(computeDeltas(earlier, later)).toEqual([
      { metric: 'weightKg', label: 'Weight', magnitude: '-2.25', sign: '-' },
      { metric: 'pullUps', label: 'Pull-ups', magnitude: '+3', sign: '+' },
      { metric: 'pushUps', label: 'Push-ups', magnitude: '-2', sign: '-' },
      { metric: 'pistolSquatsLeft', label: 'Pistol squats, left', magnitude: '+2', sign: '+' },
      { metric: 'pistolSquatsRight', label: 'Pistol squats, right', magnitude: '+3', sign: '+' },
      {
        metric: 'runSeconds',
        label: '1 km time',
        magnitude: '-0:12',
        sign: '-',
        direction: 'faster',
      },
    ]);
  });

  it('subtracts weight exactly, without floating point', () => {
    expect(
      computeDeltas(
        snapshot('2026-01-05', { weightKg: '82.4' }),
        snapshot('2026-04-05', { weightKg: '80.15' }),
      ),
    ).toEqual([{ metric: 'weightKg', label: 'Weight', magnitude: '-2.25', sign: '-' }]);

    // The same subtraction in binary floating point yields '-2.3000000000000114'.
    const lossy = computeDeltas(
      snapshot('2026-01-05', { weightKg: '82.4' }),
      snapshot('2026-04-05', { weightKg: '80.1' }),
    );

    expect(lossy[0]?.magnitude).toBe('-2.3');
    expect(lossy[0]?.magnitude).not.toBe(String(80.1 - 82.4));
  });

  it('emits no entry when either side is blank', () => {
    const filled = snapshot('2026-01-05', {
      weightKg: '82.4',
      pullUps: 5,
      pushUps: 30,
      pistolSquatsLeft: 2,
      pistolSquatsRight: 2,
      runSeconds: 282,
    });
    const blank = snapshot('2026-04-05');

    expect(computeDeltas(filled, blank)).toEqual([]);
    expect(computeDeltas(blank, filled)).toEqual([]);
    expect(computeDeltas(blank, blank)).toEqual([]);
  });

  it('emits only the metrics measured on both sides', () => {
    const earlier = snapshot('2026-01-05', { weightKg: '82.4', pullUps: 5, runSeconds: 282 });
    const later = snapshot('2026-04-05', { weightKg: '82.4', pushUps: 20, runSeconds: 300 });

    expect(computeDeltas(earlier, later).map((delta) => delta.metric)).toEqual([
      'weightKg',
      'runSeconds',
    ]);
  });

  it('never converts a blank into a zero delta', () => {
    const earlier = snapshot('2026-01-05', { pullUps: 5 });
    const later = snapshot('2026-04-05', { pullUps: null });

    expect(computeDeltas(earlier, later)).toEqual([]);
  });

  it('treats a tested zero on both sides as a real zero delta', () => {
    const earlier = snapshot('2026-01-05', { pullUps: 0, pistolSquatsRight: 0 });
    const later = snapshot('2026-04-05', { pullUps: 0, pistolSquatsRight: 3 });

    expect(computeDeltas(earlier, later)).toEqual([
      { metric: 'pullUps', label: 'Pull-ups', magnitude: '0', sign: '0' },
      { metric: 'pistolSquatsRight', label: 'Pistol squats, right', magnitude: '+3', sign: '+' },
    ]);
  });

  it('reports an unchanged weight as a zero delta', () => {
    expect(
      computeDeltas(
        snapshot('2026-01-05', { weightKg: '82.4' }),
        snapshot('2026-04-05', { weightKg: '82.4' }),
      ),
    ).toEqual([{ metric: 'weightKg', label: 'Weight', magnitude: '0', sign: '0' }]);
  });

  it('describes a shorter run as faster', () => {
    expect(
      computeDeltas(
        snapshot('2026-01-05', { runSeconds: 282 }),
        snapshot('2026-04-05', { runSeconds: 270 }),
      ),
    ).toEqual([
      {
        metric: 'runSeconds',
        label: '1 km time',
        magnitude: '-0:12',
        sign: '-',
        direction: 'faster',
      },
    ]);
  });

  it('describes a longer run as slower', () => {
    expect(
      computeDeltas(
        snapshot('2026-01-05', { runSeconds: 270 }),
        snapshot('2026-04-05', { runSeconds: 335 }),
      ),
    ).toEqual([
      {
        metric: 'runSeconds',
        label: '1 km time',
        magnitude: '+1:05',
        sign: '+',
        direction: 'slower',
      },
    ]);
  });

  it('describes an identical run as same', () => {
    expect(
      computeDeltas(
        snapshot('2026-01-05', { runSeconds: 270 }),
        snapshot('2026-04-05', { runSeconds: 270 }),
      ),
    ).toEqual([
      {
        metric: 'runSeconds',
        label: '1 km time',
        magnitude: '0:00',
        sign: '0',
        direction: 'same',
      },
    ]);
  });

  it('sets a direction on the run metric only', () => {
    const earlier = snapshot('2026-01-05', { weightKg: '82.4', pullUps: 5, runSeconds: 282 });
    const later = snapshot('2026-04-05', { weightKg: '80', pullUps: 6, runSeconds: 270 });

    for (const delta of computeDeltas(earlier, later)) {
      if (delta.metric === 'runSeconds') expect(delta.direction).toBe('faster');
      else expect(delta.direction).toBeUndefined();
    }
  });

  it('ignores notes', () => {
    expect(
      computeDeltas(
        snapshot('2026-01-05', { notesMarkdown: 'felt strong' }),
        snapshot('2026-04-05', { notesMarkdown: 'felt tired' }),
      ),
    ).toEqual([]);
  });

  it('does not mutate its arguments', () => {
    const earlier = snapshot('2026-01-05', { weightKg: '82.4' });
    const later = snapshot('2026-04-05', { weightKg: '80' });
    const earlierCopy = { ...earlier };
    const laterCopy = { ...later };

    computeDeltas(earlier, later);

    expect(earlier).toEqual(earlierCopy);
    expect(later).toEqual(laterCopy);
  });
});

describe('buildChartSeries', () => {
  const snapshots = [
    snapshot('2026-01-01', { weightKg: '82.4', pullUps: 0, runSeconds: 330 }),
    snapshot('2026-02-10', { weightKg: '81', pullUps: 4, pistolSquatsLeft: 1 }),
    snapshot('2026-03-22', {
      weightKg: '80.15',
      pullUps: 8,
      pistolSquatsRight: 2,
      runSeconds: 270,
    }),
  ];

  it('returns exactly five definitions in the fixed order', () => {
    expect(buildChartSeries(snapshots).map((definition) => definition.id)).toEqual([
      'weight',
      'pull-ups',
      'push-ups',
      'pistol-squats',
      'run-1km',
    ]);
  });

  it('returns all five definitions even with no snapshots at all', () => {
    const definitions = buildChartSeries([]);

    expect(definitions).toHaveLength(5);
    for (const definition of definitions) {
      for (const line of definition.series) {
        expect(line.points).toEqual([]);
      }
    }
  });

  it('gives an unmeasured metric an empty points array rather than a missing definition', () => {
    const pushUps = chart(buildChartSeries(snapshots), 'push-ups');

    expect(pushUps.series).toHaveLength(1);
    expect(series(pushUps, 'push-ups').points).toEqual([]);
  });

  it('labels units and axes per the functional spec', () => {
    const definitions = buildChartSeries(snapshots);

    expect(chart(definitions, 'weight').yLabel).toBe('Kilograms');
    expect(chart(definitions, 'weight').unit).toBe('kg');
    expect(chart(definitions, 'pull-ups').yLabel).toBe('Repetitions');
    expect(chart(definitions, 'push-ups').unit).toBe('reps');
    expect(chart(definitions, 'pistol-squats').yLabel).toBe('Repetitions');
    expect(chart(definitions, 'run-1km').yLabel).toBe('1 km time');
    expect(chart(definitions, 'run-1km').unit).toBe('m:ss');
  });

  it('inverts the vertical scale for the run chart only', () => {
    for (const definition of buildChartSeries(snapshots)) {
      expect(definition.invertY).toBe(definition.id === 'run-1km');
    }
  });

  it('spans the first through the last observation of each metric, not of the journal', () => {
    const definitions = buildChartSeries(snapshots);
    const days = (from: string, to: string) => [toEpochDay(from), toEpochDay(to)];

    expect(chart(definitions, 'weight').xDomain).toEqual(days('2026-01-01', '2026-03-22'));
    // Both lines of one chart share its axis.
    expect(chart(definitions, 'pistol-squats').xDomain).toEqual(days('2026-02-10', '2026-03-22'));
  });

  it('gives a metric measured once a one-day span and an unmeasured one an empty span', () => {
    const definitions = buildChartSeries([snapshot('2026-02-10', { pushUps: 31 })]);
    const day = toEpochDay('2026-02-10');

    expect(chart(definitions, 'push-ups').xDomain).toEqual([day, day]);
    expect(chart(definitions, 'weight').xDomain).toEqual([0, 0]);
  });

  it('plots points by calendar day, ascending, even for newest-first input', () => {
    const newestFirst = sortNewestFirst(snapshots);
    expect(newestFirst.map((item) => item.date)).toEqual([
      '2026-03-22',
      '2026-02-10',
      '2026-01-01',
    ]);

    const points = series(chart(buildChartSeries(newestFirst), 'weight'), 'weight').points;

    expect(points.map((point) => point.epochDay)).toEqual([20454, 20494, 20534]);
    expect(points.map((point) => point.date)).toEqual(['2026-01-01', '2026-02-10', '2026-03-22']);
  });

  it('does not mutate the input list', () => {
    const input = sortNewestFirst(snapshots);
    const order = input.map((item) => item.date);

    buildChartSeries(input);

    expect(input.map((item) => item.date)).toEqual(order);
  });

  it('produces weight points with display labels and plain axis values', () => {
    const weight = chart(buildChartSeries(snapshots), 'weight');
    const points = series(weight, 'weight').points;

    expect(points).toEqual([
      { epochDay: toEpochDay('2026-01-01'), date: '2026-01-01', value: 82.4, valueLabel: '82.4 kg' },
      { epochDay: toEpochDay('2026-02-10'), date: '2026-02-10', value: 81, valueLabel: '81 kg' },
      { epochDay: toEpochDay('2026-03-22'), date: '2026-03-22', value: 80.15, valueLabel: '80.15 kg' },
    ]);
    expect(weight.valueFormat(82.4)).toBe('82.4');
    expect(weight.valueFormat(80)).toBe('80');
    expect(weight.valueFormat(80.15)).toBe('80.2');
  });

  it('plots a tested zero as a real point', () => {
    const pullUps = chart(buildChartSeries(snapshots), 'pull-ups');
    const points = series(pullUps, 'pull-ups').points;

    expect(points).toEqual([
      { epochDay: toEpochDay('2026-01-01'), date: '2026-01-01', value: 0, valueLabel: '0 reps' },
      { epochDay: toEpochDay('2026-02-10'), date: '2026-02-10', value: 4, valueLabel: '4 reps' },
      { epochDay: toEpochDay('2026-03-22'), date: '2026-03-22', value: 8, valueLabel: '8 reps' },
    ]);
    expect(pullUps.valueFormat(7)).toBe('7');
  });

  it('never invents a point for a blank value', () => {
    const definitions = buildChartSeries(
      [snapshot('2026-01-01', { pullUps: null, weightKg: null })],
    );

    expect(series(chart(definitions, 'pull-ups'), 'pull-ups').points).toEqual([]);
    expect(series(chart(definitions, 'weight'), 'weight').points).toEqual([]);
  });

  it('keeps a single-point series as one visible point', () => {
    const definitions = buildChartSeries([snapshot('2026-02-10', { pushUps: 31 })]);
    const points = series(chart(definitions, 'push-ups'), 'push-ups').points;

    expect(points).toEqual([
      { epochDay: toEpochDay('2026-02-10'), date: '2026-02-10', value: 31, valueLabel: '31 reps' },
    ]);
  });

  it('splits pistol squats into two series distinguishable without colour', () => {
    const pistols = chart(buildChartSeries(snapshots), 'pistol-squats');

    expect(pistols.series.map((line) => line.id)).toEqual(['pistol-left', 'pistol-right']);

    const left = series(pistols, 'pistol-left');
    const right = series(pistols, 'pistol-right');

    expect(left.label).toBe('Left leg');
    expect(right.label).toBe('Right leg');
    expect(left.marker).toBe('circle');
    expect(right.marker).toBe('square');
    expect(left.dash).toBe('solid');
    expect(right.dash).toBe('dashed');
    expect(left.points.map((point) => point.date)).toEqual(['2026-02-10']);
    expect(right.points.map((point) => point.date)).toEqual(['2026-03-22']);
  });

  it('formats run values as durations', () => {
    const run = chart(buildChartSeries(snapshots), 'run-1km');
    const points = series(run, 'run-1km').points;

    expect(points).toEqual([
      { epochDay: toEpochDay('2026-01-01'), date: '2026-01-01', value: 330, valueLabel: '5:30' },
      { epochDay: toEpochDay('2026-03-22'), date: '2026-03-22', value: 270, valueLabel: '4:30' },
    ]);
    expect(run.valueFormat(270)).toBe('4:30');
    expect(run.valueFormat(725)).toBe('12:05');
  });

  it('plots years of history and keeps the real distance between observations', () => {
    const years = [
      snapshot('2023-03-01', { pullUps: 1 }),
      snapshot('2024-03-01', { pullUps: 2 }),
      snapshot('2026-09-26', { pullUps: 3 }),
    ];

    const points = series(chart(buildChartSeries(years), 'pull-ups'), 'pull-ups').points;
    const first = points[0]?.epochDay ?? 0;

    // 366, not 365: the first year holds 29 February 2024.
    expect(points.map((point) => point.epochDay - first)).toEqual([0, 366, 1305]);
  });
});
