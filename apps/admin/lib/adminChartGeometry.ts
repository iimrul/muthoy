// Pure geometry for the server-rendered figures (Sparkline, SegmentedBar,
// Meter, RankedBars) and the marks of the client trend chart.
//
// No request, no database, no React, no import at all: every function here is
// arithmetic on its arguments, so each one is unit-tested in
// lib/adminChartGeometry.test.ts and the client chart file may import it.
//
// THE THREE RULES EVERY FUNCTION KEEPS
//   - a HIDDEN value (`null`) is never treated as zero. It is a gap in a line,
//     a dash in a legend, and it makes a "share of the whole" undrawable,
//     because the whole is then not known;
//   - a ZERO TOTAL is an answer, not an error: every ratio comes back as 0,
//     never as NaN or Infinity;
//   - nothing here invents a value. No smoothing across a gap, no minimum
//     share for a small part (the stylesheet gives a thin part a few visible
//     pixels; the number printed beside it stays the real one).

/** A figure, or `null` when it was withheld for privacy. */
export type MaybeNumber = number | null;

function isVisible(value: MaybeNumber | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Two decimals are plenty for a path, and keep the HTML short. */
function round(value: number): number {
  return Math.round(value * 100) / 100;
}

// ─────────────────────────────────────────────────────── a series, in words

export interface SeriesSummary {
  /** The sum of the visible values. Hidden values add nothing. */
  total: number;
  visibleCount: number;
  hiddenCount: number;
  /** The largest visible value and where it is; null when nothing is visible. */
  peak: number | null;
  peakIndex: number | null;
  /** The last visible value and where it is; null when nothing is visible. */
  latest: number | null;
  latestIndex: number | null;
}

/**
 * What a takeaway sentence needs from a series.
 *
 * A caller that describes a series with hidden values must not present
 * `total` as the total of the period: check `hiddenCount` first.
 */
export function summarizeSeries(values: readonly MaybeNumber[]): SeriesSummary {
  let total = 0;
  let visibleCount = 0;
  let hiddenCount = 0;
  let peak: number | null = null;
  let peakIndex: number | null = null;
  let latest: number | null = null;
  let latestIndex: number | null = null;

  values.forEach((value, index) => {
    if (!isVisible(value)) {
      hiddenCount += 1;
      return;
    }
    visibleCount += 1;
    total += value;
    // `>` keeps the EARLIEST peak when two days tie.
    if (peak === null || value > peak) {
      peak = value;
      peakIndex = index;
    }
    latest = value;
    latestIndex = index;
  });

  return { total, visibleCount, hiddenCount, peak, peakIndex, latest, latestIndex };
}

// ───────────────────────────────────────────────────── marks on a trend line

/**
 * `end`  — the last visible point: the end marker.
 * `lone` — a visible point with no visible neighbour. A line needs two points,
 *          so without its own dot this value would be invisible.
 * `none` — drawn by the line alone, or hidden.
 */
export type TrendMark = 'end' | 'lone' | 'none';

export function trendMarks(values: readonly MaybeNumber[]): TrendMark[] {
  let lastVisible = -1;
  values.forEach((value, index) => {
    if (isVisible(value)) lastVisible = index;
  });

  return values.map((value, index) => {
    if (!isVisible(value)) return 'none';
    if (index === lastVisible) return 'end';
    const hasNeighbour = isVisible(values[index - 1]) || isVisible(values[index + 1]);
    return hasNeighbour ? 'none' : 'lone';
  });
}

// ─────────────────────────────────────────────────────────────── sparkline

export interface ChartPointXY {
  x: number;
  y: number;
}

export interface SparklineBox {
  width: number;
  height: number;
  /** Room kept free on every side, so a marker is never clipped. */
  padding?: number;
}

export interface SparklineShape {
  /** One path per unbroken run of two or more visible points. */
  lines: string[];
  /** The same runs closed down to the baseline: the soft wash under a line. */
  areas: string[];
  /** Visible points with no visible neighbour (other than the end marker). */
  dots: ChartPointXY[];
  /** The last visible point; null when nothing is visible. */
  end: ChartPointXY | null;
}

const DEFAULT_SPARK_PADDING = 4;

/**
 * A small line for a tile. The baseline is zero (or the lowest value, when a
 * value is below zero), so the height of the line means something. A hidden
 * value BREAKS the line: the two sides are never joined across it.
 */
export function sparklineShape(values: readonly MaybeNumber[], box: SparklineBox): SparklineShape {
  const padding = Math.max(0, box.padding ?? DEFAULT_SPARK_PADDING);
  const innerWidth = Math.max(0, box.width - padding * 2);
  const innerHeight = Math.max(0, box.height - padding * 2);
  const baselineY = round(padding + innerHeight);

  const visible = values.filter(isVisible);
  if (visible.length === 0) return { lines: [], areas: [], dots: [], end: null };

  const low = Math.min(0, ...visible);
  const high = Math.max(...visible);
  const span = high - low;
  const step = values.length > 1 ? innerWidth / (values.length - 1) : 0;

  const place = (value: number, index: number): ChartPointXY => ({
    // A single point sits in the middle rather than at the left edge.
    x: round(values.length > 1 ? padding + index * step : padding + innerWidth / 2),
    // A flat series (every value the same as the baseline) lies ON the baseline.
    y: round(span === 0 ? baselineY : padding + innerHeight * (1 - (value - low) / span)),
  });

  const marks = trendMarks(values);
  const lines: string[] = [];
  const areas: string[] = [];
  const dots: ChartPointXY[] = [];
  let end: ChartPointXY | null = null;
  let run: ChartPointXY[] = [];

  const closeRun = (): void => {
    if (run.length >= 2) {
      const first = run[0];
      const last = run[run.length - 1];
      const d = run.map((point, at) => (at === 0 ? 'M' : 'L') + point.x + ' ' + point.y).join(' ');
      lines.push(d);
      if (first !== undefined && last !== undefined) {
        areas.push(d + ' L' + last.x + ' ' + baselineY + ' L' + first.x + ' ' + baselineY + ' Z');
      }
    }
    run = [];
  };

  values.forEach((value, index) => {
    if (!isVisible(value)) {
      closeRun();
      return;
    }
    const point = place(value, index);
    run.push(point);
    if (marks[index] === 'end') end = point;
    if (marks[index] === 'lone') dots.push(point);
  });
  closeRun();

  return { lines, areas, dots, end };
}

// ──────────────────────────────────────────────── one whole, split in parts

export interface SharePart {
  label: string;
  value: MaybeNumber;
}

export interface ShareSegment {
  index: number;
  label: string;
  /** The real value; null when hidden. */
  value: MaybeNumber;
  /** This part's share of the whole, 0 to 1. 0 when the whole is unknown or zero. */
  share: number;
  /** The share in words: "42%", "<1%", or '' when there is no share to state. */
  percent: string;
  /** What the bar uses as flex-grow: the value, never below zero. */
  weight: number;
}

export interface ShareLayout {
  /** The sum of the visible parts. */
  total: number;
  hiddenCount: number;
  /**
   * False when a part is hidden (the whole is then not known, and a bar of the
   * visible parts would claim a whole that is wrong) or when the total is zero
   * (there is nothing to split). The legend is still correct in both cases.
   */
  isDrawable: boolean;
  segments: ShareSegment[];
}

/** "42%", "<1%" for a real but tiny share, "0%" for none. Never "NaN%". */
export function formatShare(share: number): string {
  const unit = clampUnit(share);
  if (unit === 0) return '0%';
  const percent = Math.round(unit * 100);
  if (percent === 0) return '<1%';
  // A share that is not the whole never rounds up to "100%".
  if (percent === 100 && unit < 1) return '99%';
  return String(percent) + '%';
}

export function shareLayout(parts: readonly SharePart[]): ShareLayout {
  let total = 0;
  let hiddenCount = 0;
  for (const part of parts) {
    if (isVisible(part.value)) total += Math.max(0, part.value);
    else hiddenCount += 1;
  }
  const isDrawable = hiddenCount === 0 && total > 0;

  const segments = parts.map((part, index): ShareSegment => {
    const weight = isVisible(part.value) ? Math.max(0, part.value) : 0;
    const share = isDrawable ? clampUnit(weight / total) : 0;
    return {
      index,
      label: part.label,
      value: isVisible(part.value) ? part.value : null,
      share,
      percent: isDrawable ? formatShare(share) : '',
      weight,
    };
  });

  return { total, hiddenCount, isDrawable, segments };
}

// ────────────────────────────────────────────────────────────────── meter

/** How full a meter is, 0 to 1. A zero, negative or unreadable maximum is empty. */
export function meterFraction(value: MaybeNumber, max: MaybeNumber): number {
  if (!isVisible(value) || !isVisible(max) || max <= 0) return 0;
  return clampUnit(value / max);
}

/** A fraction as a CSS width, to one decimal: "42.5%". */
export function percentWidth(fraction: number): string {
  return String(Math.round(clampUnit(fraction) * 1000) / 10) + '%';
}

// ─────────────────────────────────────────────────────────── ranked bars

export interface RankedItem {
  label: string;
  value: MaybeNumber;
}

export interface RankedRow {
  /** Where the item was in the list it came from. */
  sourceIndex: number;
  label: string;
  value: MaybeNumber;
  /** Bar length against the largest visible value, 0 to 1. */
  fraction: number;
}

export interface RankedLayout {
  /** The largest visible value; 0 when nothing is visible. */
  max: number;
  rows: RankedRow[];
}

/**
 * Largest first. Ties keep the order they arrived in; hidden values go last,
 * in the order they arrived, with an empty bar. `limit` keeps the top rows.
 */
export function rankedLayout(items: readonly RankedItem[], limit?: number): RankedLayout {
  const indexed = items.map((item, sourceIndex) => ({ item, sourceIndex }));
  const visible = indexed.filter((entry) => isVisible(entry.item.value));
  const hidden = indexed.filter((entry) => !isVisible(entry.item.value));

  const sorted = [...visible].sort(
    (left, right) =>
      (right.item.value ?? 0) - (left.item.value ?? 0) || left.sourceIndex - right.sourceIndex,
  );
  const max = sorted.reduce((highest, entry) => Math.max(highest, entry.item.value ?? 0), 0);

  const rows = [...sorted, ...hidden].map(
    ({ item, sourceIndex }): RankedRow => ({
      sourceIndex,
      label: item.label,
      value: isVisible(item.value) ? item.value : null,
      fraction: meterFraction(item.value, max),
    }),
  );

  const kept = limit === undefined || !Number.isFinite(limit) ? rows : rows.slice(0, Math.max(0, Math.floor(limit)));
  return { max, rows: kept };
}
