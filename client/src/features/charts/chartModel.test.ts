import { describe, expect, it } from 'vitest';
import { buildChartSeries, type ProjectCalendar, type SnapshotDto } from '@ravifi/shared';
import { CHART_EMPTY_MESSAGE, chartCaption, toChartSeries } from './chartModel';

const project: ProjectCalendar = { startDate: '2026-01-01', durationDays: 1000 };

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

const definitions = buildChartSeries(
  [
    snapshot('2026-01-01', { weightKg: '82.4', pistolSquatsLeft: 3, pistolSquatsRight: 2 }),
    snapshot('2026-03-12', { weightKg: '80.15', runSeconds: 270 }),
  ],
  project,
);

function definition(id: string) {
  const found = definitions.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`no definition ${id}`);
  return found;
}

describe('chartCaption', () => {
  it('names the metric and spells out its unit', () => {
    expect(chartCaption(definition('weight'))).toBe('Weight by project day, in kilograms.');
    expect(chartCaption(definition('pull-ups'))).toBe('Pull-ups by project day, in repetitions.');
  });

  it('describes the two pistol lines by dash and marker, never by colour', () => {
    const caption = chartCaption(definition('pistol-squats'));
    expect(caption).toContain('Left leg is a solid line with round markers');
    expect(caption).toContain('Right leg is a dashed line with square markers');
    expect(caption).not.toContain('colour');
  });

  it('states the reversal of the run chart in words', () => {
    const caption = chartCaption(definition('run-1km'));
    expect(caption).toBe(
      '1 km run time by project day, in minutes and seconds. The vertical scale is reversed, so a faster time sits higher.',
    );
  });
});

describe('toChartSeries', () => {
  it('maps project day to x and the observation to y, keeping the shared value label', () => {
    const [series] = definition('weight').series;
    if (series === undefined) throw new Error('missing series');
    const mapped = toChartSeries(series);

    expect(mapped.id).toBe('weight');
    expect(mapped.marker).toBe('circle');
    expect(mapped.points.map((point) => point.x)).toEqual([1, 71]);
    expect(mapped.points.map((point) => point.y)).toEqual([82.4, 80.15]);
    expect(mapped.points.map((point) => point.valueLabel)).toEqual(['82.4 kg', '80.15 kg']);
  });

  it('produces no point for a metric that was never measured', () => {
    const [series] = definition('push-ups').series;
    if (series === undefined) throw new Error('missing series');
    expect(toChartSeries(series).points).toEqual([]);
    expect(CHART_EMPTY_MESSAGE).toBe('Nothing recorded for this metric yet.');
  });
});
