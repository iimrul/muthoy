// A small line that sits AFTER a figure in a tile and shows its shape over
// time. Server-rendered inline SVG: no client code, in the initial HTML.
//
//   <Sparkline values={points.map((point) => point.value)} label={t('New pharmacies, last 30 days')} />
//
// A hidden value (`null`) breaks the line. The two sides are never joined
// across it and it is never drawn as zero. A single visible point is drawn as
// its marker. With nothing visible the component renders nothing at all.
//
// It never carries numbers of its own: the figure it accompanies is the tile's
// own text, and the full series belongs in a ChartPanel's table.

import { sparklineShape, type MaybeNumber } from '../../lib/adminChartGeometry';

interface SparklineProps {
  values: readonly MaybeNumber[];
  /** What the line shows, for a screen reader. Without it the line is decoration. */
  label?: string;
  width?: number;
  height?: number;
}

const DEFAULT_WIDTH = 168;
const DEFAULT_HEIGHT = 44;
const END_RADIUS = 4;
const LONE_RADIUS = 3;

export default function Sparkline({
  values,
  label,
  width = DEFAULT_WIDTH,
  height = DEFAULT_HEIGHT,
}: SparklineProps) {
  const shape = sparklineShape(values, { width, height, padding: END_RADIUS + 2 });
  if (shape.end === null) return null;

  return (
    <svg
      className="admin-spark"
      width={width}
      height={height}
      viewBox={'0 0 ' + String(width) + ' ' + String(height)}
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      focusable="false"
    >
      {shape.areas.map((d) => (
        <path key={d} className="admin-spark-area admin-fade" d={d} />
      ))}
      {shape.lines.map((d) => (
        <path key={d} className="admin-spark-line admin-draw" pathLength={1} d={d} />
      ))}
      {shape.dots.map((dot) => (
        <circle
          key={String(dot.x) + '-' + String(dot.y)}
          className="admin-spark-mark admin-fade"
          cx={dot.x}
          cy={dot.y}
          r={LONE_RADIUS}
        />
      ))}
      <circle className="admin-spark-mark admin-fade" cx={shape.end.x} cy={shape.end.y} r={END_RADIUS} />
    </svg>
  );
}
