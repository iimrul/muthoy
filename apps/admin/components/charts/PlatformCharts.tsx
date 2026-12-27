'use client';

// Batch 3 §8 — the Recharts components. The ONLY file in the panel that touches
// Recharts, reached solely through ChartLoader's dynamic import.
//
// WHAT THEY RECEIVE: a label and a number per point, already aggregated and
// already k-suppressed, plus a few finished words. A suppressed point arrives
// as `null` and STAYS IN THE SERIES as a gap: its date keeps its place on the
// axis, the line stops before it and starts again after it, and nothing is
// ever drawn at zero for it — a gap drawn as zero is a cliff that is not in
// the data. How many were withheld is stated by the panel beside the chart.
//
// NEVER A ROW, NEVER A CLIENT, NEVER A CREDENTIAL. The props below are strings,
// numbers and booleans, and `serviceRoleExposure.test.ts` asserts that no
// client component's props type carries a raw row. Human words (the series
// name, the "hidden" phrase) arrive already translated: this file never
// imports the dictionary.
//
// 2026-12-08 redesign (design spec section 5):
//   - trend: a 2px line over a 10% wash, solid hairline grid, an end marker
//     with a surface ring, a marker for a point that stands alone, a crosshair
//     and ONE tooltip (value first, label after);
//   - bars: at most 24px thick, 4px rounded at the data end, square at the
//     baseline, one tooltip per bar;
//   - whole-number series never get fractional axis steps;
//   - every colour is a theme variable, so day and night both work;
//   - the entrance animation is Recharts' own `auto` mode, which stays off for
//     a reader who asked for reduced motion.
// The chart is `aria-hidden` in ChartPanel (the table twin carries the
// numbers), so Recharts' keyboard layer is switched off: nothing focusable may
// sit inside a hidden region.

import type { ReactElement, ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { trendMarks, type TrendMark } from '../../lib/adminChartGeometry';

/** One point. `null` means the bucket was withheld for k-anonymity. */
export interface ChartPoint {
  label: string;
  value: number | null;
  /** The value as the tooltip should print it. Defaults to the plain number. */
  display?: string;
  /** Which chart series colour (1 to 6). Read by SegmentedBar only. */
  series?: number;
}

export interface ChartProps {
  points: readonly ChartPoint[];
  /** What the values are, for the tooltip and the series name. */
  valueLabel: string;
  /** True when the values are money: the tooltip then uses the money font. */
  isMoney?: boolean;
  /** True when the values are counts: no fractional steps on the axis. */
  wholeNumbers?: boolean;
  /** The words shown for a withheld point, already translated. */
  hiddenLabel?: string;
}

const AXIS_TEXT = { fontSize: 12, fill: 'rgb(var(--admin-muted))' };
const AXIS_LINE = { stroke: 'rgb(var(--admin-axis))' };
const SERIES_COLOR = 'rgb(var(--admin-series1))';
const GRID_COLOR = 'rgb(var(--admin-grid))';
const SURFACE_COLOR = 'rgb(var(--admin-surface))';
const HOVER_BAND = { fill: 'rgb(var(--admin-soft))' };
const CROSSHAIR = { stroke: 'rgb(var(--admin-axis))', strokeWidth: 1 };
const CHART_HEIGHT = 260;
const CHART_MARGIN = { top: 12, right: 16, bottom: 4, left: 0 };
const TOOLTIP_WRAPPER = { outline: 'none', zIndex: 5 };
const ACTIVE_MARK = { r: 5, fill: SERIES_COLOR, stroke: SURFACE_COLOR, strokeWidth: 2 };
const WASH_OPACITY = 0.1;
const LINE_WIDTH = 2;
const END_MARK_RADIUS = 4.5;
const LONE_MARK_RADIUS = 3.5;
const MARK_RING_WIDTH = 2;
const MAX_BAR_THICKNESS = 24;
const BAR_CORNERS: [number, number, number, number] = [4, 4, 0, 0];
const ENTRANCE_MS = 700;
const EMPTY_VALUE = '—';

/** What Recharts is handed per point. Strings and numbers only. */
interface ChartDatum {
  label: string;
  value: number | null;
  display: string;
  mark: TrendMark;
}

function isChartDatum(candidate: unknown): candidate is ChartDatum {
  if (typeof candidate !== 'object' || candidate === null) return false;
  const record = candidate as Record<string, unknown>;
  return typeof record.label === 'string' && typeof record.display === 'string' && 'value' in record;
}

/**
 * Every point keeps its place, hidden ones included: `value` stays `null`, so
 * the axis still shows the date and the line has a real gap there.
 */
function toData(points: readonly ChartPoint[]): ChartDatum[] {
  const marks = trendMarks(points.map((point) => point.value));
  return points.map((point, index) => ({
    label: point.label,
    value: point.value,
    display: point.value === null ? EMPTY_VALUE : (point.display ?? String(point.value)),
    mark: marks[index] ?? 'none',
  }));
}

/** Axis numbers with Indian grouping and Latin digits: 1,25,000. */
function formatAxisValue(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? value.toLocaleString('en-IN', { maximumFractionDigits: 2 })
    : String(value);
}

interface TipState {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: unknown }>;
}

interface TipWords {
  valueLabel: string;
  isMoney: boolean;
  hiddenLabel: string | undefined;
}

/**
 * The one tooltip: the value leads, what it is and when follow. A withheld
 * point says so in words and shows the dash, never a zero. Nothing here is
 * information the table twin does not also carry.
 */
function renderTip(tip: TipState, words: TipWords): ReactNode {
  if (tip.active !== true) return null;
  const datum = tip.payload?.[0]?.payload;
  if (!isChartDatum(datum)) return null;

  return (
    <div className="admin-chart-tip">
      <p className={'admin-chart-tip-value tabular-nums ' + (words.isMoney ? 'font-mono' : 'font-sans')}>
        {datum.display}
      </p>
      {datum.value === null && words.hiddenLabel !== undefined ? (
        <p className="admin-chart-tip-note">{words.hiddenLabel}</p>
      ) : null}
      <p className="admin-chart-tip-label">
        {words.valueLabel} · {datum.label}
      </p>
    </div>
  );
}

interface MarkProps {
  cx?: number;
  cy?: number;
  index?: number;
  payload?: unknown;
}

/**
 * The end marker, and a marker for any point that stands alone between two
 * gaps (a line needs two points, so without this a single published day would
 * be invisible). Every other point is drawn by the line itself.
 */
function renderMark({ cx, cy, index, payload }: MarkProps): ReactElement {
  const key = 'mark-' + String(index ?? 0);
  if (
    !isChartDatum(payload)
    || payload.mark === 'none'
    || payload.value === null
    || typeof cx !== 'number'
    || typeof cy !== 'number'
  ) {
    return <g key={key} />;
  }
  return (
    <circle
      key={key}
      cx={cx}
      cy={cy}
      r={payload.mark === 'end' ? END_MARK_RADIUS : LONE_MARK_RADIUS}
      fill={SERIES_COLOR}
      stroke={SURFACE_COLOR}
      strokeWidth={MARK_RING_WIDTH}
    />
  );
}

export function TrendChart({
  points,
  valueLabel,
  isMoney = false,
  wholeNumbers = false,
  hiddenLabel,
}: ChartProps) {
  const data = toData(points);
  const words: TipWords = { valueLabel, isMoney, hiddenLabel };

  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <AreaChart data={data} margin={CHART_MARGIN} accessibilityLayer={false}>
        <CartesianGrid stroke={GRID_COLOR} vertical={false} />
        <XAxis
          dataKey="label"
          tick={AXIS_TEXT}
          tickLine={false}
          axisLine={AXIS_LINE}
          tickMargin={8}
          minTickGap={28}
          interval="preserveStartEnd"
        />
        <YAxis
          tick={AXIS_TEXT}
          tickLine={false}
          axisLine={false}
          tickMargin={4}
          width="auto"
          allowDecimals={!wholeNumbers}
          tickFormatter={formatAxisValue}
        />
        {/* `filterNull` is off so a withheld day still answers the pointer: the
            tooltip then says it is hidden instead of silently skipping it. */}
        <Tooltip
          cursor={CROSSHAIR}
          filterNull={false}
          wrapperStyle={TOOLTIP_WRAPPER}
          content={(tip) => renderTip(tip, words)}
        />
        <Area
          type="monotone"
          dataKey="value"
          name={valueLabel}
          stroke={SERIES_COLOR}
          strokeWidth={LINE_WIDTH}
          fill={SERIES_COLOR}
          fillOpacity={WASH_OPACITY}
          // NEVER join across a withheld point.
          connectNulls={false}
          dot={renderMark}
          activeDot={ACTIVE_MARK}
          isAnimationActive="auto"
          animationDuration={ENTRANCE_MS}
          animationEasing="ease-out"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function DistributionChart({
  points,
  valueLabel,
  isMoney = false,
  wholeNumbers = true,
  hiddenLabel,
}: ChartProps) {
  const data = toData(points);
  const words: TipWords = { valueLabel, isMoney, hiddenLabel };

  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <BarChart data={data} margin={CHART_MARGIN} accessibilityLayer={false}>
        <CartesianGrid stroke={GRID_COLOR} vertical={false} />
        <XAxis
          dataKey="label"
          tick={AXIS_TEXT}
          tickLine={false}
          axisLine={AXIS_LINE}
          tickMargin={8}
          minTickGap={8}
        />
        <YAxis
          tick={AXIS_TEXT}
          tickLine={false}
          axisLine={false}
          tickMargin={4}
          width="auto"
          allowDecimals={!wholeNumbers}
          tickFormatter={formatAxisValue}
        />
        <Tooltip
          cursor={HOVER_BAND}
          filterNull={false}
          wrapperStyle={TOOLTIP_WRAPPER}
          content={(tip) => renderTip(tip, words)}
        />
        <Bar
          dataKey="value"
          name={valueLabel}
          fill={SERIES_COLOR}
          maxBarSize={MAX_BAR_THICKNESS}
          radius={BAR_CORNERS}
          isAnimationActive="auto"
          animationDuration={ENTRANCE_MS}
          animationEasing="ease-out"
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
