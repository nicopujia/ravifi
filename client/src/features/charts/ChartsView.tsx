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
 * The caption of each chart is derived from the definition too — its unit, its series and its
 * `invertY` — so a chart cannot describe itself as something the data is not.
 */

import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { buildChartSeries, type ChartDefinition } from '@ravifi/shared';
import { LineChart } from '../../charts';
import { useViewer } from '../../lib/viewer';
import { CHART_EMPTY_MESSAGE, X_LABEL, chartCaption, toChartSeries } from './chartModel';
import styles from './ChartsView.module.css';

function ChartPanel({ definition }: { definition: ChartDefinition }): ReactElement {
  const headingId = `chart-${definition.id}`;
  const caption = chartCaption(definition);
  const series = definition.series.map(toChartSeries);

  return (
    <section className={styles.panel} aria-labelledby={headingId}>
      <h2 className={styles.panelTitle} id={headingId}>
        {definition.title}
      </h2>
      <p className={styles.panelCaption}>{caption}</p>
      <LineChart
        series={series}
        xDomain={definition.xDomain}
        xLabel={X_LABEL}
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
  const viewer = useViewer();
  const { project, snapshots } = viewer;

  const definitions = useMemo(() => buildChartSeries(snapshots, project), [snapshots, project]);

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>Charts</h1>
        <p className={styles.subtitle}>
          Every measurement of {project.name} against project day, from Day 1 to Day{' '}
          {project.durationDays}. Only days with a value produce a point.
        </p>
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
    </section>
  );
}
