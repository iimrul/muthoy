// One horizontal track for an account's time: the free trial, the paid days,
// the new days a grant would add, the 7 days of extra time, and a line for
// today. Drawn with plain HTML (no chart library), so the server renders it.
//
// It is ALSO used by the client preview (GrantPlanPreview.tsx), so it takes
// finished strings only and imports nothing but the pure layout helper. The
// bar itself is a named image; the legend under it says every date in words,
// so colour never carries a fact on its own.

import { layoutPeriod, type PeriodKind, type PeriodSegment } from '../../lib/adminAccountsPresentation';

// Whole class names, written out, so Tailwind keeps every one of them. Each
// fill keeps at least 3:1 against the empty track in both themes (paid ramp-4
// 5.7/6.0, new series-1 3.1/4.7, trial series-2 3.4/3.4, extra warning
// 5.9/8.3), and SEGMENT_GAP draws a 2px surface line where one ends, so two
// neighbours never meet edge to edge (2026-12-14).
const KIND_CLASS: Readonly<Record<PeriodKind, string>> = {
  trial: 'bg-series-2',
  paid: 'bg-ramp-4',
  new: 'bg-series-1',
  extra: 'bg-warning',
};
const SEGMENT_GAP = 'shadow-[inset_-2px_0_0_rgb(var(--admin-surface))]';
// Today: an ink line with a 1px surface edge each side, so it stands out on the
// empty track (ink) and on every fill (the surface edge) in both themes.
const TODAY_CLASS = 'bg-richBlack';

export interface PeriodLegendItem {
  id: string;
  kind: PeriodKind | 'today';
  label: string;
  value: string;
}

interface PeriodBarProps {
  nowMs: number;
  segments: readonly PeriodSegment[];
  /** The same facts as one sentence: the bar's accessible name. */
  summary: string;
  legend: readonly PeriodLegendItem[];
}

export default function PeriodBar({ nowMs, segments, summary, legend }: PeriodBarProps) {
  const layout = layoutPeriod(nowMs, segments);

  return (
    <div className="grid gap-3">
      <div role="img" aria-label={summary} className="relative h-7 w-full overflow-hidden rounded-md bg-grid">
        <div className="admin-grow-x absolute inset-0">
          {layout.segments.map((segment) => (
            <span
              key={segment.id}
              className={'absolute inset-y-0 ' + SEGMENT_GAP + ' ' + KIND_CLASS[segment.kind]}
              style={{ left: segment.left + '%', width: segment.width + '%' }}
            />
          ))}
        </div>
        <span
          className={'absolute inset-y-0 w-0.5 shadow-[0_0_0_1px_rgb(var(--admin-surface))] ' + TODAY_CLASS}
          style={{ left: 'calc(' + layout.todayLeft + '% - ' + (layout.todayLeft >= 100 ? '2px' : '0px') + ')' }}
        />
      </div>
      <ul className="m-0 grid list-none gap-x-6 gap-y-2 p-0 sm:grid-cols-2" aria-hidden="true">
        {legend.map((item) => (
          <li key={item.id} className="flex min-w-0 items-center gap-2 text-small">
            <span
              className={
                'inline-block h-3 w-3 shrink-0 rounded-sm '
                + (item.kind === 'today' ? TODAY_CLASS : KIND_CLASS[item.kind])
              }
            />
            <span className="min-w-0 text-midGray">{item.label}</span>
            <span className="ml-auto whitespace-nowrap font-sans font-semibold tabular-nums text-richBlack">
              {item.value}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
