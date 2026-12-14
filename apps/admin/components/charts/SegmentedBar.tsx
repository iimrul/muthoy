// One whole, split into its parts: a single horizontal bar and a legend that
// names every part and prints its value. Used instead of a pie or a ring.
// Server-rendered HTML and CSS: no client code, in the initial HTML.
//
//   <SegmentedBar
//     label={t('Subscriptions by status')}
//     parts={[{ label: t('Trial'), value: 3, series: 2 }, { label: t('Active'), value: 9, series: 1 }]}
//   />
//
// THE NUMBERS ARE IN THE LEGEND, not only in the widths: a thin part gets a
// few pixels so it can be seen, while the value printed beside its name stays
// the real one.
//
// A HIDDEN PART (`value: null`) is never drawn as zero. The whole is then not
// known, so the bar is not drawn at all and the legend shows the dash with a
// lock. A ZERO TOTAL draws an empty track.
//
// COLOUR FOLLOWS THE THING, NOT ITS POSITION. Pass `series` (1 to 6, the chart
// series tokens) so a status keeps its colour on every page. Without it parts
// take 1, 2, 3… in order; a seventh part and beyond are drawn in the neutral
// axis colour, because there is no seventh series colour.
//
// ACCESSIBLE NAME: the bar is one image whose name lists every part. The
// legend is its visual twin and is hidden from a screen reader, so the figures
// are read once.

import { shareLayout, type MaybeNumber } from '../../lib/adminChartGeometry';
import Icon from '../ui/Icon';

export interface SegmentedBarPart {
  /** The part's name, already translated. Never a stored key. */
  label: string;
  value: MaybeNumber;
  /** Which chart series colour, 1 to 6. */
  series?: number;
  /** The value as it should be printed. Defaults to the plain number. */
  display?: string;
}

interface SegmentedBarProps {
  /** What the whole is, already translated. Starts the accessible name. */
  label: string;
  parts: readonly SegmentedBarPart[];
  /** True when the values are money: they then use the money font. */
  isMoney?: boolean;
  /** The words for a withheld part, already translated. */
  hiddenLabel?: string;
  /** Print each part's share ("42%") after its value. On by default. */
  showShare?: boolean;
}

const SERIES_COUNT = 6;
const EMPTY_VALUE = '—';

/** A series number the stylesheet has a colour for, or 0 for the neutral one. */
function seriesOf(part: SegmentedBarPart, index: number): number {
  const wanted = part.series ?? index + 1;
  return Number.isInteger(wanted) && wanted >= 1 && wanted <= SERIES_COUNT ? wanted : 0;
}

export default function SegmentedBar({
  label,
  parts,
  isMoney = false,
  hiddenLabel = 'Hidden for privacy',
  showShare = true,
}: SegmentedBarProps) {
  const layout = shareLayout(parts);
  const rows = layout.segments.map((segment) => {
    const part = parts[segment.index];
    const shown =
      segment.value === null ? EMPTY_VALUE : (part?.display ?? String(segment.value));
    return {
      ...segment,
      shown,
      series: part === undefined ? 0 : seriesOf(part, segment.index),
      spoken: segment.label + ' ' + (segment.value === null ? hiddenLabel : shown),
    };
  });
  const name = label + ': ' + rows.map((row) => row.spoken).join(', ');

  return (
    <div className="admin-share">
      <div className="admin-share-bar" role="img" aria-label={name}>
        {layout.isDrawable ? (
          <div className="admin-share-track admin-grow-x">
            {rows
              .filter((row) => row.weight > 0)
              .map((row) => (
                <span
                  key={String(row.index) + row.label}
                  className="admin-share-seg"
                  data-series={row.series}
                  style={{ flexGrow: row.weight }}
                />
              ))}
          </div>
        ) : (
          <div className="admin-share-track" data-empty="on" />
        )}
      </div>
      <ul className="admin-share-legend" aria-hidden="true">
        {rows.map((row) => (
          <li key={String(row.index) + row.label} className="admin-share-item">
            <span className="admin-share-swatch" data-series={row.series} />
            <span className="admin-share-name">{row.label}</span>
            <span
              className={'admin-share-value tabular-nums ' + (isMoney ? 'font-mono' : 'font-sans')}
            >
              {row.value === null ? <Icon name="lock" size={14} /> : null}
              {row.shown}
            </span>
            {showShare && row.percent !== '' ? (
              <span className="admin-share-pct tabular-nums">{row.percent}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
