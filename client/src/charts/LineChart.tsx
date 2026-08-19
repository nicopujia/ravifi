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
 *   colour at all (`functional/08-visual-design-and-theming.md` § Legibility);
 * - every point is reachable and readable by pointer, touch AND keyboard, with
 *   the tooltip saying exactly what the accessible name says; and
 * - every chart also publishes its points as a visually hidden table, so a
 *   screen-reader user and a copy-paste user get the exact numbers.
 */

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { VisuallyHidden } from '../ui';
import {
  CHART_FALLBACK_WIDTH,
  buildLinePath,
  chartHeight,
  chooseXTicks,
  chooseYTicks,
  clamp,
  computeYDomain,
  estimateTextWidth,
  separateLabelRows,
  hasPoints,
  makeYScale,
  roundTo,
  scaleLinear,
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
  /** Day 1 through the project duration. Never fitted to the data. */
  xDomain: [number, number];
  xLabel: string;
  yLabel: string;
  yFormat(value: number): string;
  /** Reverses the vertical scale so a lower value reads higher (run times). */
  invertY?: boolean;
  emptyMessage: string;
  /** Names the chart for assistive technology and captions the data table. */
  caption: string;
}

/** Marker radius, hit radius and stroke widths, in pixels. */
const MARKER_RADIUS = 4;
const HIT_RADIUS = 14;
const LINE_WIDTH = 2;
const HALO_RADIUS = 8;
const DASH_PATTERN = '7 5';
const TICK_LENGTH = 4;

interface PlottedPoint {
  key: string;
  seriesIndex: number;
  seriesLabel: string;
  marker: 'circle' | 'square';
  cx: number;
  cy: number;
  x: number;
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
    xLabel,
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

    const yTicks = chooseYTicks(yDomain, 4);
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
      const left = clamp(fontSize * 1.6 + widestTick + fontSize * 0.6, 0, width * 0.45);
      const right = width - clamp(seriesLabelWidth * 0.55 + fontSize, fontSize, width * 0.24);
      const top = Math.round(lineHeight * 0.9);
      const bottom = height - Math.round(lineHeight * 2.4);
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

    const xTickTarget = clamp(Math.floor(plot.width / (fontSize * 4.5)), 2, 6);
    const xTicks = chooseXTicks(xDomain, Math.max(3, xTickTarget));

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
          x: point.x,
          date: point.date,
          valueLabel: point.valueLabel,
          accessibleName: `${prefix}${xLabel} ${point.x}, ${point.date}, ${point.valueLabel}`,
          tooltipLines: [`${prefix}${xLabel} ${point.x}, ${point.date}`, point.valueLabel],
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

    // Inline end-of-line labels are one of the three non-colour channels that
    // tell two series apart, so they must never land on top of each other.
    const labelRows = separateLabelRows(
      paths.map((path) =>
        path.endLabel === null
          ? null
          : clamp(path.endLabel.cy - fontSize * 0.7, plot.top + fontSize * 0.8, plot.bottom),
      ),
      fontSize * 1.2,
    );
    const labelledPaths = paths.map((path, index) => ({
      ...path,
      labelY: labelRows[index] ?? null,
    }));

    return {
      yDomain,
      yTicks,
      yTickLabels,
      plot,
      xTicks,
      xScale,
      yScale,
      paths: labelledPaths,
      flat,
      lineHeight,
    };
  }, [series, xDomain, xLabel, yFormat, invertY, width, height, fontSize]);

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

  if (!drawable || model === null) {
    return (
      <div className={styles.root} ref={containerRef}>
        <p className={styles.empty}>{emptyMessage}</p>
      </div>
    );
  }

  const { plot, yTicks, yTickLabels, xTicks, xScale, yScale, paths, flat, lineHeight } = model;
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

        {/* Axes. */}
        <g className={styles.axis} strokeWidth={1} aria-hidden="true">
          <line x1={plot.left} x2={plot.right} y1={plot.bottom} y2={plot.bottom} />
          {xTicks.map((tick) => {
            const x = roundTo(xScale(tick));
            return (
              <line
                key={`xtick-${tick}`}
                x1={x}
                x2={x}
                y1={plot.bottom}
                y2={plot.bottom + TICK_LENGTH}
              />
            );
          })}
        </g>

        <g className={styles.axisText} aria-hidden="true">
          {yTicks.map((tick, index) => (
            <text
              key={`ylabel-${tick}`}
              x={plot.left - fontSize * 0.5}
              y={roundTo(yScale(tick) + fontSize * 0.35)}
              textAnchor="end"
            >
              {yTickLabels[index]}
            </text>
          ))}
          {xTicks.map((tick, index) => (
            <text
              key={`xlabel-${tick}`}
              x={roundTo(xScale(tick))}
              y={roundTo(plot.bottom + TICK_LENGTH + fontSize * 1.1)}
              textAnchor={index === 0 ? 'start' : index === xTicks.length - 1 ? 'end' : 'middle'}
            >
              {tick}
            </text>
          ))}
        </g>

        {/* Axis titles: the unit is always named, so a reversed time axis can
            never be mistaken for a higher-is-better score. */}
        <g className={styles.axisTitle} aria-hidden="true">
          <text
            x={roundTo((plot.left + plot.right) / 2)}
            y={roundTo(height - fontSize * 0.3)}
            textAnchor="middle"
          >
            {xLabel}
          </text>
          <text
            transform={`translate(${roundTo(fontSize * 0.9)} ${roundTo(
              (plot.top + plot.bottom) / 2,
            )}) rotate(-90)`}
            textAnchor="middle"
          >
            {yLabel}
          </text>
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

        {/* Inline end-of-line labels: the third non-colour channel. */}
        <g aria-hidden="true">
          {paths.map((path, index) => {
            if (path.endLabel === null || path.labelY === null) return null;
            const estimated = estimateTextWidth(path.label, fontSize);
            const wouldOverflow = path.endLabel.cx + fontSize * 0.7 + estimated > width;
            return (
              <text
                key={`endlabel-${path.id}`}
                className={classNames(styles.seriesLabel, seriesToneClass(index))}
                x={roundTo(path.endLabel.cx + (wouldOverflow ? -fontSize * 0.7 : fontSize * 0.7))}
                y={roundTo(path.labelY)}
                textAnchor={wouldOverflow ? 'end' : 'start'}
              >
                {path.label}
              </text>
            );
          })}
        </g>

        {/* Points, focusable in DOM order. */}
        {flat.map((point, index) => {
          const active = inspectedIndex === index;
          return (
            <g
              key={point.key}
              ref={(node) => {
                pointRefs.current[index] = node;
              }}
              className={styles.point}
              tabIndex={index === rovingIndex ? 0 : -1}
              role="img"
              aria-label={point.accessibleName}
              onKeyDown={(event) => moveFocus(event, index)}
              onFocus={() => {
                setActiveIndex(index);
                setFocusedIndex(index);
              }}
              onBlur={() => setFocusedIndex((current) => (current === index ? null : current))}
              onPointerEnter={() => setHoverIndex(index)}
              onPointerLeave={() =>
                setHoverIndex((current) => (current === index ? null : current))
              }
              onPointerDown={() => {
                setActiveIndex(index);
                setHoverIndex(index);
                pointRefs.current[index]?.focus();
              }}
            >
              <circle
                className={styles.hitArea}
                cx={roundTo(point.cx)}
                cy={roundTo(point.cy)}
                r={HIT_RADIUS}
              />
              {active ? (
                <circle
                  className={styles.halo}
                  cx={roundTo(point.cx)}
                  cy={roundTo(point.cy)}
                  r={HALO_RADIUS}
                  strokeWidth={LINE_WIDTH}
                />
              ) : null}
              {point.marker === 'square' ? (
                <rect
                  className={styles.marker}
                  x={roundTo(point.cx - MARKER_RADIUS)}
                  y={roundTo(point.cy - MARKER_RADIUS)}
                  width={MARKER_RADIUS * 2}
                  height={MARKER_RADIUS * 2}
                  strokeWidth={LINE_WIDTH * 0.75}
                />
              ) : (
                <circle
                  className={styles.marker}
                  cx={roundTo(point.cx)}
                  cy={roundTo(point.cy)}
                  r={MARKER_RADIUS}
                  strokeWidth={LINE_WIDTH * 0.75}
                />
              )}
            </g>
          );
        })}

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
              <th scope="col">{xLabel}</th>
              <th scope="col">Date</th>
              <th scope="col">{yLabel}</th>
            </tr>
          </thead>
          <tbody>
            {flat.map((point) => (
              <tr key={`row-${point.key}`}>
                {series.length > 1 ? <td>{point.seriesLabel}</td> : null}
                <td>{point.x}</td>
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
 * accessible name, wrapped onto two lines, and it is `aria-hidden` because the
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
        strokeWidth={1}
      />
      <text
        className={styles.tooltipText}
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
