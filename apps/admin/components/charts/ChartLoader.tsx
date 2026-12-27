'use client';

// Batch 3 §8 — the chart loader. The same treatment as the map's, for the same
// reason the map's exists: `ssr: false` is rejected inside a Server Component
// in Next 15 and 16, so the option lives in a client file that contains nothing
// else.
//
// Recharts does not NEED this — it renders to SVG and pre-renders cleanly — but
// it gets it anyway, so both visual regions on a page share one loading state
// and a reader does not meet two different kinds of blank.
//
// Props are strings, numbers and booleans only. The optional ones were added
// in the 2026-12-08 redesign; `kind`, `points` and `valueLabel` are unchanged.

import dynamic from 'next/dynamic';
import type { ChartPoint } from './PlatformCharts';

export type ChartKind = 'trend' | 'distribution';

interface ChartLoaderProps {
  kind: ChartKind;
  points: readonly ChartPoint[];
  valueLabel: string;
  /** Money values: the tooltip then uses the money font. */
  isMoney?: boolean;
  /** Counts: no fractional steps on the axis. */
  wholeNumbers?: boolean;
  /** The words shown for a withheld point, already translated. */
  hiddenLabel?: string;
}

/**
 * A calm shimmer of the chart's own height, so nothing moves when the chart
 * arrives. It carries no words: ChartPanel hides this whole region from a
 * screen reader (the table twin holds the numbers), and the heading above it
 * already says what the chart is.
 */
function ChartPlaceholder() {
  return <div className="admin-chart-placeholder admin-shimmer" />;
}

const TrendChart = dynamic(
  () => import('./PlatformCharts').then((module) => ({ default: module.TrendChart })),
  { ssr: false, loading: () => <ChartPlaceholder /> },
);

const DistributionChart = dynamic(
  () => import('./PlatformCharts').then((module) => ({ default: module.DistributionChart })),
  { ssr: false, loading: () => <ChartPlaceholder /> },
);

export default function ChartLoader({
  kind,
  points,
  valueLabel,
  isMoney,
  wholeNumbers,
  hiddenLabel,
}: ChartLoaderProps) {
  if (kind === 'trend') {
    return (
      <TrendChart
        points={points}
        valueLabel={valueLabel}
        isMoney={isMoney}
        wholeNumbers={wholeNumbers}
        hiddenLabel={hiddenLabel}
      />
    );
  }
  return (
    <DistributionChart
      points={points}
      valueLabel={valueLabel}
      isMoney={isMoney}
      wholeNumbers={wholeNumbers}
      hiddenLabel={hiddenLabel}
    />
  );
}
