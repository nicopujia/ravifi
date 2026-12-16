/**
 * The pure half of the charts view: everything that turns a shared `ChartDefinition` into the
 * props of the `LineChart` primitive, with no React and no DOM.
 *
 * It deliberately contains no metric knowledge. The unit, the series shapes, the reversal and every
 * value string are read off the definition that `buildChartSeries` produced, which is why a caption
 * cannot describe a chart as something its data is not.
 */

import type { ChartDefinition, ChartSeries } from '@ravifi/shared';
import type { LineChartSeries } from '../../charts';
import { formatCalendarDate } from '../../lib/format';

/** The x axis of every chart is the project day, named the same way everywhere. */
export const X_LABEL = 'Project day';

/** The first tick of that axis, which is always Day 1. */
export const X_START_LABEL = 'Day 1';

/** The restrained no-data state of a metric nobody has measured yet. */
export const CHART_EMPTY_MESSAGE = 'Nothing recorded for this metric yet.';

/** The unit of a definition, spelled out for the sentence under the heading. */
const UNIT_PHRASE: Record<string, string> = {
  kg: 'kilograms',
  reps: 'repetitions',
  'm:ss': 'minutes and seconds',
};

/**
 * The visible line under a chart's heading: its unit, and for the reversed run chart the one thing
 * a reader needs so a time is never taken for a higher-is-better score. The full sentence of
 * {@link chartCaption} names the chart for assistive technology.
 */
export function chartUnitLine(definition: ChartDefinition): string {
  const unit = UNIT_PHRASE[definition.unit] ?? definition.unit;
  const spelled = `${unit.charAt(0).toUpperCase()}${unit.slice(1)}`;
  return definition.invertY ? `${spelled}. Faster is higher.` : spelled;
}

const DASH_PHRASE: Record<ChartSeries['dash'], string> = {
  solid: 'a solid line',
  dashed: 'a dashed line',
};

const MARKER_PHRASE: Record<ChartSeries['marker'], string> = {
  circle: 'round markers',
  square: 'square markers',
};

/**
 * One plain sentence saying what the chart shows and in what unit, plus — when the chart carries
 * more than one line — how the lines are told apart without colour, plus the reversal note the run
 * chart needs so a time is never read as a higher-is-better score
 * (`functional/04-progress-views.md` § Automatic charts).
 */
export function chartCaption(definition: ChartDefinition): string {
  const unit = UNIT_PHRASE[definition.unit] ?? definition.unit;
  const sentences = [`${definition.title} by project day, in ${unit}.`];

  if (definition.series.length > 1) {
    const described = definition.series
      .map(
        (series) =>
          `${series.label} is ${DASH_PHRASE[series.dash]} with ${MARKER_PHRASE[series.marker]}`,
      )
      .join('; ');
    sentences.push(`${described}.`);
  }

  if (definition.invertY) {
    sentences.push('The vertical scale is reversed, so a faster time sits higher.');
  }

  return sentences.join(' ');
}

/**
 * The shared chart point shape mapped onto the primitive's coordinate props: project day is x,
 * the observation is y, and the date is presented in the reader's locale because it is shown to
 * a person in the tooltip, the accessible name and the hidden data table.
 */
export function toChartSeries(series: ChartSeries): LineChartSeries {
  return {
    id: series.id,
    label: series.label,
    marker: series.marker,
    dash: series.dash,
    points: series.points.map((point) => ({
      x: point.projectDay,
      y: point.value,
      date: formatCalendarDate(point.date),
      valueLabel: point.valueLabel,
    })),
  };
}
