// A ranking: one row per item, largest first, with its name, its value and a
// horizontal bar. Server-rendered HTML and CSS: no client code.
//
//   <RankedBars
//     label={t('Pharmacies by district')}
//     items={rows.map((row) => ({ label: row.district, value: row.count, display: formatNumber(row.count) }))}
//     limit={8}
//   />
//
// The list is a real ordered list, so the order and every value are read out
// as they are shown; the bars themselves are decoration. Bars are 12px thick,
// square at the baseline and rounded 4px at the data end.
//
// A HIDDEN VALUE (`null`) goes last, with the dash, a lock and no bar: it is
// never ranked and never drawn as zero. When every value is zero the bars are
// empty and the numbers still stand.

import Link from 'next/link';
import { percentWidth, rankedLayout, type MaybeNumber } from '../../lib/adminChartGeometry';
import Icon from '../ui/Icon';

export interface RankedBarsItem {
  /** The item's name, already human. Long names wrap. */
  label: string;
  value: MaybeNumber;
  /** The value as it should be printed. Defaults to the plain number. */
  display?: string;
  /** Makes the name a link to the item's own page. */
  href?: string;
}

interface RankedBarsProps {
  /** What is being ranked, already translated. Names the list. */
  label: string;
  items: readonly RankedBarsItem[];
  /** Keep only the top rows. */
  limit?: number;
  /** True when the values are money: they then use the money font. */
  isMoney?: boolean;
  /** The words for a withheld value, already translated. */
  hiddenLabel?: string;
}

const EMPTY_VALUE = '—';

export default function RankedBars({
  label,
  items,
  limit,
  isMoney = false,
  hiddenLabel = 'Hidden for privacy',
}: RankedBarsProps) {
  const layout = rankedLayout(items, limit);

  return (
    <ol className="admin-ranked" aria-label={label}>
      {layout.rows.map((row) => {
        const item = items[row.sourceIndex];
        const shown = row.value === null ? EMPTY_VALUE : (item?.display ?? String(row.value));
        return (
          <li key={String(row.sourceIndex) + row.label} className="admin-ranked-row">
            {item?.href === undefined ? (
              <span className="admin-ranked-label">{row.label}</span>
            ) : (
              <Link href={item.href} className="admin-ranked-label">
                {row.label}
              </Link>
            )}
            <span
              className={'admin-ranked-value tabular-nums ' + (isMoney ? 'font-mono' : 'font-sans')}
            >
              {row.value === null ? <Icon name="lock" size={14} title={hiddenLabel} /> : null}
              {shown}
            </span>
            <span className="admin-ranked-track" aria-hidden="true">
              {row.value === null ? null : (
                <span
                  className="admin-ranked-fill admin-grow-x"
                  style={{ width: percentWidth(row.fraction) }}
                />
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
