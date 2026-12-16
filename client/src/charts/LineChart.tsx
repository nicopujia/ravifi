/**
 * The one chart primitive of the product: bespoke, resolution independent SVG.
 *
 * It knows about points, scales and pixels and nothing else. Which metric this
 * is, what its unit means, whether more is better and how a value reads as
 * text all arrive as props from `buildChartSeries` in `@ravifi/shared`
 * (`architecture/11-visual-system.md` § Chart primitive).
 *
 * Three things here are functional requirements rather than polish:
 *
 * - series are distinguished by marker SHAPE, dash STYLE and an inline
 *   end-of-line LABEL, so the two pistol-squat lines stay readable with no
 *   color at all (`functional/08-visual-design-and-theming.md` § Legibility);
 * - every point is reachable and readable by pointer, touch AND keyboard. A
 *   pointer anywhere over the plot picks the nearest point, so nobody has to
 *   hit a small dot, and the tooltip says what the accessible name says; and
 * - every chart also publishes its points as a visually hidden table, so a
 *   screen-reader user and a copy-paste user get the exact numbers.
 */

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { VisuallyHidden } from '../ui';
import {
  CHART_FALLBACK_WIDTH,
  buildLinePath,
  chartHeight,
  chooseDateTicks,
  chooseYTicks,
  clamp,
  computeYDomain,
  estimateTextWidth,
  separateLabelRows,
  hasPoints,
  makeYScale,
  markerRadius,
  roundTo,
  scaleLinear,
  type DateTickUnit,
  type PlotBox,
} from './geometry';
import styles from './LineChart.module.css';

export interface LineChartSeries {
  id: string;
  label: string;
  points: { x: number; y: number; date: string; valueLabel: string }[];
  marker: 'circle' | 'square';
  dash: 'solid' | 'dashed';
}

export interface LineChartProps {
  series: LineChartSeries[];
  /** The first through the last day on the axis, as days since 1970-01-01. */
  xDomain: [number, number];
  /** The text of one horizontal tick. */
  xFormat(epochDay: number, unit: DateTickUnit): string;
  yLabel: string;
  yFormat(value: number): string;
  /** Reverses the vertical scale so a lower value reads higher (run times). */
  invertY?: boolean;
  emptyMessage: string;
  /** Names the chart for assistive technology and captions the data table. */
  caption: string;
}

/** Ring and stroke widths and the halo radius, in pixels. */
const RING_WIDTH = 2;
const LINE_WIDTH = 2;
const HALO_RADIUS = 9;
const DASH_PATTERN = '6 5';

interface PlottedPoint {
  key: string;
  seriesIndex: number;
  seriesLabel: string;
  marker: 'circle' | 'square';
  cx: number;
  cy: number;
  date: string;
  valueLabel: string;
  /** Identical to the tooltip text, joined into one sentence. */
  accessibleName: string;
  tooltipLines: [string, string];
}

export function LineChart(props: LineChartProps): React.ReactElement {
  const {
    series,
    xDomain,
    xFormat,
    yLabel,
    yFormat,
    invertY = false,
    emptyMessage,
    caption,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointRefs = useRef<(SVGGElement | null)[]>([]);

  const [width, setWidth] = useState(CHART_FALLBACK_WIDTH);
  const [fontSize, setFontSize] = useState(12);
  const [activeIndex, setActiveIndex] = useState(0);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const drawable = hasPoints(series);

  // The chart is sized by its container, and the tick font size is read from
  // the tokens rather than assumed, so gutters fit the text a user actually
  // sees at their root font size.
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || !drawable) return;

    const read = (): void => {
      const measured = Math.round(container.getBoundingClientRect().width);
      if (measured > 0) setWidth(measured);
      const svg = svgRef.current;
      if (svg) {
        const parsed = Number.parseFloat(window.getComputedStyle(svg).fontSize);
        if (Number.isFinite(parsed) && parsed > 0) setFontSize(parsed);
      }
    };

    read();
    const observer = new ResizeObserver(read);
    observer.observe(container);
    return () => observer.disconnect();
  }, [drawable]);

  const height = chartHeight(width);

  const model = useMemo(() => {
    const yDomain = computeYDomain(series);
    if (yDomain === null) return null;

    // Repetitions and seconds are whole numbers, so a tick at 9.5 would be printed as a second "10".
    const candidates = chooseYTicks(yDomain, 4);
    const wholeNumbers = series.every((entry) =>
      entry.points.every((point) => Number.isInteger(point.y)),
    );
    const wholeTicks = candidates.filter((tick) => Number.isInteger(tick));
    const yTicks = wholeNumbers && wholeTicks.length > 0 ? wholeTicks : candidates;
    const yTickLabels = yTicks.map((tick) => yFormat(tick));
    const widestTick = yTickLabels.reduce(
      (widest, label) => Math.max(widest, estimateTextWidth(label, fontSize)),
      0,
    );

    const lineHeight = fontSize * 1.35;
    const seriesLabelWidth = series.reduce(
      (widest, entry) => Math.max(widest, estimateTextWidth(entry.label, fontSize)),
      0,
    );

    const plot: PlotBox = (() => {
      const left = clamp(widestTick + fontSize * 0.8, 0, width * 0.45);
      const right =
        width - (series.length > 1 ? clamp(seriesLabelWidth * 0.55, 0, width * 0.2) : RING_WIDTH * 2);
      const top = Math.round(lineHeight * 0.7);
      const bottom = height - Math.round(lineHeight * 1.5);
      return {
        left,
        right,
        top,
        bottom,
        width: Math.max(1, right - left),
        height: Math.max(1, bottom - top),
      };
    })();

    const xScale = scaleLinear(xDomain[0], xDomain[1], plot.left, plot.right);
    const yScale = makeYScale(yDomain.min, yDomain.max, plot.top, plot.bottom, invertY);

    const { ticks, unit } = chooseDateTicks(
      xDomain,
      clamp(Math.floor(plot.width / (fontSize * 6.5)), 3, 6),
    );
    // A label is centered under its tick unless that would push it past an edge of the chart.
    const xTicks = ticks.map((tick) => {
      const label = xFormat(tick, unit);
      const half = estimateTextWidth(label, fontSize) / 2;
      return { tick, label, x: clamp(xScale(tick), half, width - half) };
    });

    const longest = Math.max(...series.map((entry) => entry.points.length));
    const radius = markerRadius(plot.width, longest);

    const flat: PlottedPoint[] = [];
    const paths = series.map((entry, seriesIndex) => {
      const plotted = entry.points.map((point) => ({
        cx: xScale(point.x),
        cy: yScale(point.y),
      }));

      entry.points.forEach((point, pointIndex) => {
        const coordinate = plotted[pointIndex];
        if (coordinate === undefined) return;
        const prefix = series.length > 1 ? `${entry.label}: ` : '';
        flat.push({
          key: `${entry.id}-${point.x}-${pointIndex}`,
          seriesIndex,
          seriesLabel: entry.label,
          marker: entry.marker,
          cx: coordinate.cx,
          cy: coordinate.cy,
          date: point.date,
          valueLabel: point.valueLabel,
          accessibleName: `${prefix}${point.date}, ${point.valueLabel}`,
          tooltipLines: [`${prefix}${point.valueLabel}`, point.date],
        });
      });

      const last = plotted[plotted.length - 1];
      return {
        id: entry.id,
        label: entry.label,
        dash: entry.dash,
        d: buildLinePath(plotted),
        endLabel: last === undefined ? null : { cx: last.cx, cy: last.cy },
      };
    });

    // Inline end-of-line labels are one of the three non-color channels that
    // tell two series apart, so they must never land on top of each other. They
    // are placed from the top down, so the higher line always has the higher label.
    // A lone series has no label: the heading above the chart already names it.
    const fromTop = paths
      .map((path, index) => ({ index, cy: path.endLabel?.cy ?? null }))
      .sort((a, b) => (a.cy ?? 0) - (b.cy ?? 0));
    const separated = separateLabelRows(
      fromTop.map(({ cy }) =>
        cy === null || series.length < 2
          ? null
          : clamp(cy + fontSize * 0.1, plot.top + fontSize * 0.8, plot.bottom),
      ),
      fontSize * 1.3,
    );
    const labelRows = new Map(fromTop.map(({ index }, row) => [index, separated[row] ?? null]));
    const labeledPaths = paths.map((path, index) => ({
      ...path,
      labelY: labelRows.get(index) ?? null,
    }));

    return {
      yDomain,
      yTicks,
      yTickLabels,
      plot,
      xTicks,
      yScale,
      radius,
      paths: labeledPaths,
      flat,
      lineHeight,
    };
  }, [series, xDomain, xFormat, yFormat, invertY, width, height, fontSize]);

  const pointCount = model === null ? 0 : model.flat.length;

  const moveFocus = useCallback(
    (event: React.KeyboardEvent<SVGGElement>, index: number) => {
      let next = index;
      switch (event.key) {
        case 'ArrowRight':
          next = Math.min(index + 1, pointCount - 1);
          break;
        case 'ArrowLeft':
          next = Math.max(index - 1, 0);
          break;
        case 'Home':
          next = 0;
          break;
        case 'End':
          next = pointCount - 1;
          break;
        default:
          return;
      }
      event.preventDefault();
      setActiveIndex(next);
      pointRefs.current[next]?.focus();
    },
    [pointCount],
  );

  /** The point nearest to a pointer, weighing the day first: readers aim at a day, not at a dot. */
  function nearestIndex(event: React.PointerEvent<SVGSVGElement>): number | null {
    if (model === null) return null;
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    let best: number | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    model.flat.forEach((point, index) => {
      const distance = Math.abs(point.cx - x) * 4 + Math.abs(point.cy - y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    });
    return best;
  }

  if (!drawable || model === null) {
    return (
      <div className={styles.root} ref={containerRef}>
        <p className={styles.empty}>{emptyMessage}</p>
      </div>
    );
  }

  const { plot, yTicks, yTickLabels, xTicks, yScale, radius, paths, flat, lineHeight } = model;
  const inspectedIndex = hoverIndex ?? focusedIndex;
  const inspected = inspectedIndex === null ? undefined : flat[inspectedIndex];
  const rovingIndex = Math.min(activeIndex, Math.max(0, pointCount - 1));

  return (
    <div className={styles.root} ref={containerRef}>
      <svg
        ref={svgRef}
        className={styles.svg}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        width="100%"
        height={height}
        role="group"
        aria-label={caption}
        onPointerMove={(event) => setHoverIndex(nearestIndex(event))}
        onPointerLeave={() => setHoverIndex(null)}
        onPointerDown={(event) => {
          const nearest = nearestIndex(event);
          if (nearest === null) return;
          setHoverIndex(nearest);
          pointRefs.current[nearest]?.focus();
        }}
        // A mouse press on the plot would otherwise move focus off the point just picked.
        onMouseDown={(event) => event.preventDefault()}
      >
        {/* Horizontal grid, one quiet line per vertical tick. */}
        <g className={styles.grid} strokeWidth={1} aria-hidden="true">
          {yTicks.map((tick) => {
            const y = roundTo(yScale(tick));
            return (
              <line key={`grid-${tick}`} x1={plot.left} x2={plot.right} y1={y} y2={y} />
            );
          })}
        </g>

        {/* The horizontal axis, and the hairline under the inspected day. */}
        <g className={styles.axis} strokeWidth={1} aria-hidden="true">
          <line x1={plot.left} x2={plot.right} y1={plot.bottom} y2={plot.bottom} />
          {inspected === undefined ? null : (
            <line
              x1={roundTo(inspected.cx)}
              x2={roundTo(inspected.cx)}
              y1={plot.top}
              y2={plot.bottom}
            />
          )}
        </g>

        <g className={styles.axisText} aria-hidden="true">
          {yTicks.map((tick, index) => (
            <text
              key={`ylabel-${tick}`}
              x={plot.left - fontSize * 0.8}
              y={roundTo(yScale(tick) + fontSize * 0.35)}
              textAnchor="end"
            >
              {yTickLabels[index]}
            </text>
          ))}
          {xTicks.map(({ tick, label, x }) => (
            <text
              key={`xlabel-${tick}`}
              x={roundTo(x)}
              y={roundTo(plot.bottom + fontSize * 1.45)}
              textAnchor="middle"
            >
              {label}
            </text>
          ))}
        </g>

        {/* Trend lines. A one-point series has no path at all. */}
        {paths.map((path, index) =>
          path.d === '' ? null : (
            <path
              key={`line-${path.id}`}
              className={classNames(styles.line, seriesToneClass(index))}
              d={path.d}
              strokeWidth={LINE_WIDTH}
              strokeDasharray={path.dash === 'dashed' ? DASH_PATTERN : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            />
          ),
        )}

        {/* Inline end-of-line labels: the third non-color channel. The words wear text color; the
            line and the marker beside them carry the hue. */}
        <g aria-hidden="true">
          {paths.map((path) => {
            if (path.endLabel === null || path.labelY === null) return null;
            const estimated = estimateTextWidth(path.label, fontSize);
            const wouldOverflow = path.endLabel.cx + fontSize + estimated > width;
            return (
              <text
                key={`endlabel-${path.id}`}
                className={styles.seriesLabel}
                x={roundTo(path.endLabel.cx + (wouldOverflow ? -fontSize : fontSize))}
                y={roundTo(path.labelY)}
                textAnchor={wouldOverflow ? 'end' : 'start'}
              >
                {path.label}
              </text>
            );
          })}
        </g>

        {/* Points, focusable in DOM order. The pointer is handled by the whole plot above. */}
        {flat.map((point, index) => (
          <g
            key={point.key}
            ref={(node) => {
              pointRefs.current[index] = node;
            }}
            className={classNames(styles.point, seriesToneClass(point.seriesIndex))}
            tabIndex={index === rovingIndex ? 0 : -1}
            role="img"
            aria-label={point.accessibleName}
            onKeyDown={(event) => moveFocus(event, index)}
            onFocus={() => {
              setActiveIndex(index);
              setFocusedIndex(index);
            }}
            onBlur={() => setFocusedIndex((current) => (current === index ? null : current))}
          >
            {inspectedIndex === index ? (
              <circle
                className={styles.halo}
                cx={roundTo(point.cx)}
                cy={roundTo(point.cy)}
                r={HALO_RADIUS}
                strokeWidth={LINE_WIDTH}
              />
            ) : null}
            <Marker shape={point.marker} cx={point.cx} cy={point.cy} radius={radius} />
          </g>
        ))}

        {inspected === undefined ? null : (
          <Tooltip
            lines={inspected.tooltipLines}
            anchorX={inspected.cx}
            anchorY={inspected.cy}
            width={width}
            height={height}
            fontSize={fontSize}
            lineHeight={lineHeight}
          />
        )}
      </svg>

      <VisuallyHidden>
        <table>
          <caption>{caption}</caption>
          <thead>
            <tr>
              {series.length > 1 ? <th scope="col">Series</th> : null}
              <th scope="col">Date</th>
              <th scope="col">{yLabel}</th>
            </tr>
          </thead>
          <tbody>
            {flat.map((point) => (
              <tr key={`row-${point.key}`}>
                {series.length > 1 ? <td>{point.seriesLabel}</td> : null}
                <td>{point.date}</td>
                <td>{point.valueLabel}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </VisuallyHidden>
    </div>
  );
}

/** A dot or a square, ringed in page color so overlapping points never merge into a blob. */
function Marker(props: {
  shape: 'circle' | 'square';
  cx: number;
  cy: number;
  radius: number;
}): React.ReactElement {
  const { shape, cx, cy, radius } = props;
  // The ring is drawn over the marker's edge, so a small marker needs a thinner one.
  const ring = Math.min(RING_WIDTH, radius / 2);
  return shape === 'square' ? (
    <rect
      className={styles.marker}
      x={roundTo(cx - radius)}
      y={roundTo(cy - radius)}
      width={radius * 2}
      height={radius * 2}
      strokeWidth={ring}
    />
  ) : (
    <circle
      className={styles.marker}
      cx={roundTo(cx)}
      cy={roundTo(cy)}
      r={radius}
      strokeWidth={ring}
    />
  );
}

/** How a line looks, drawn small beside its name: the same dash, marker and tone as the chart. */
export function SeriesKey(props: {
  index: number;
  marker: 'circle' | 'square';
  dash: 'solid' | 'dashed';
}): React.ReactElement {
  return (
    <svg className={styles.key} width={32} height={12} viewBox="0 0 32 12" aria-hidden="true">
      <g className={seriesToneClass(props.index)}>
        <line
          className={styles.line}
          x1={1}
          x2={31}
          y1={6}
          y2={6}
          strokeWidth={LINE_WIDTH}
          strokeDasharray={props.dash === 'dashed' ? DASH_PATTERN : undefined}
        />
        <Marker shape={props.marker} cx={16} cy={6} radius={4} />
      </g>
    </svg>
  );
}

/** Two chart tones is all the product ever needs; more series would alternate. */
function seriesToneClass(index: number): string | undefined {
  return index % 2 === 0 ? styles.toneA : styles.toneB;
}

function classNames(...values: (string | undefined)[]): string {
  return values.filter((value): value is string => value !== undefined && value !== '').join(' ');
}

interface TooltipProps {
  lines: [string, string];
  anchorX: number;
  anchorY: number;
  width: number;
  height: number;
  fontSize: number;
  lineHeight: number;
}

/**
 * The visual half of point inspection. It says the same words as the point's
 * accessible name on two lines, the value first, and it is `aria-hidden` because the
 * point itself already carries that text.
 */
function Tooltip(props: TooltipProps): React.ReactElement {
  const { lines, anchorX, anchorY, width, height, fontSize, lineHeight } = props;
  const padding = fontSize * 0.6;
  const boxWidth =
    Math.max(estimateTextWidth(lines[0], fontSize), estimateTextWidth(lines[1], fontSize)) +
    padding * 2;
  const boxHeight = lineHeight * 2 + padding * 1.4;

  const left = clamp(anchorX - boxWidth / 2, 2, Math.max(2, width - boxWidth - 2));
  const above = anchorY - HALO_RADIUS - 4 - boxHeight;
  const below = anchorY + HALO_RADIUS + 4;
  const top = above >= 2 ? above : clamp(below, 2, Math.max(2, height - boxHeight - 2));

  return (
    <g className={styles.tooltip} aria-hidden="true">
      <rect
        className={styles.tooltipBox}
        x={roundTo(left)}
        y={roundTo(top)}
        width={roundTo(boxWidth)}
        height={roundTo(boxHeight)}
      />
      <text
        className={styles.tooltipValue}
        x={roundTo(left + padding)}
        y={roundTo(top + padding * 0.7 + fontSize)}
      >
        {lines[0]}
      </text>
      <text
        className={styles.tooltipText}
        x={roundTo(left + padding)}
        y={roundTo(top + padding * 0.7 + fontSize + lineHeight)}
      >
        {lines[1]}
      </text>
    </g>
  );
}
