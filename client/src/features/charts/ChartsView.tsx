/**
 * The charts view, written once for both viewers
 * (`functional/04-progress-views.md` § Automatic charts).
 *
 * The five charts — weight, pull-ups, push-ups, pistol squats (left and right as two labelled
 * lines on one chart), 1 km time — come from `buildChartSeries` in `@ravifi/shared`, in its order,
 * always all five. There is no chart builder, no metric picker, no range selector and no
 * aggregation, and this file contains no metric arithmetic: the x domain, the axis label, the
 * reversal of the run scale and every value string arrive on the definition.
 *
 * Above each chart stands the number a person came for: the most recent value of every line, with
 * the day it was measured. With two lines, the same row is the legend. The caption of each chart is
 * derived from the definition too, so a chart cannot describe itself as something the data is not.
 *
 * The charts use every entry, with or without a photo. The ones without are listed underneath,
 * because no other view shows them.
 */

import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { buildChartSeries, type ChartDefinition } from '@ravifi/shared';
import { LineChart, SeriesKey } from '../../charts';
import { formatDateTick } from '../../lib/format';
import { useViewer } from '../../lib/viewer';
import {
  CHART_EMPTY_MESSAGE,
  chartCaption,
  chartUnitLine,
  toChartSeries,
} from './chartModel';
import { EntriesWithoutPhoto } from './EntriesWithoutPhoto';
import styles from './ChartsView.module.css';

function ChartPanel({ definition }: { definition: ChartDefinition }): ReactElement {
  const headingId = `chart-${definition.id}`;
  const caption = chartCaption(definition);
  const series = definition.series.map(toChartSeries);

  const isPair = series.length > 1;

  return (
    <section className={styles.panel} aria-labelledby={headingId}>
      <div className={styles.panelHead}>
        <div>
          <h2 className={styles.panelTitle} id={headingId}>
            {definition.title}
          </h2>
          <p className={styles.panelUnit}>{chartUnitLine(definition)}</p>
        </div>
        <ul className={styles.latest}>
          {series.map((entry, index) => {
            const last = entry.points[entry.points.length - 1];
            if (last === undefined) return null;
            return (
              <li className={styles.latestItem} key={entry.id}>
                <p className={styles.latestValue}>{last.valueLabel}</p>
                <p className={styles.latestDay}>
                  {isPair ? (
                    <>
                      <SeriesKey index={index} marker={entry.marker} dash={entry.dash} />
                      {entry.label}
                    </>
                  ) : (
                    `on ${last.date}`
                  )}
                </p>
              </li>
            );
          })}
        </ul>
      </div>
      <LineChart
        series={series}
        xDomain={definition.xDomain}
        xFormat={formatDateTick}
        yLabel={definition.yLabel}
        yFormat={definition.valueFormat}
        invertY={definition.invertY}
        emptyMessage={CHART_EMPTY_MESSAGE}
        caption={caption}
      />
    </section>
  );
}

export function ChartsView(): ReactElement {
  const { snapshots } = useViewer();

  const definitions = useMemo(() => buildChartSeries(snapshots), [snapshots]);

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>Charts</h1>
        <p className={styles.subtitle}>Only days with a value have a point.</p>
      </header>

      {/* All five, always. `functional/04` § Automatic charts describes the view as "one
          automatically generated line chart for each numeric category" and gives the no-data case
          to the METRIC — "a metric with no points displays a restrained no-data state" — not to
          the page; a view-level empty state is prescribed for Compare and deliberately not for
          Charts. An empty journal is simply five charts each saying nothing is recorded yet, the
          same thing a journal of value-less snapshots already showed. */}
      <div className={styles.charts}>
        {definitions.map((definition) => (
          <ChartPanel key={definition.id} definition={definition} />
        ))}
      </div>

      <EntriesWithoutPhoto />
    </section>
  );
}
