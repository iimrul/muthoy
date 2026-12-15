// Batch 3 §8 — a chart and the SAME NUMBERS as a table, in one region.
//
// A Server Component: it renders the heading, the takeaway, the figures and
// the suppression note in the initial HTML, and only the drawn chart arrives
// with JavaScript.
//
// WHY THE TABLE IS NOT OPTIONAL. The founder cannot read code and reads
// figures; a chart is a shape, and a shape is not a number. The table is also
// what makes the region usable by a screen reader and legible before any
// JavaScript runs, so the chart is an addition to the page rather than the
// page's only content. `aria-hidden` on the drawn chart keeps a reader from
// meeting the same series twice.
//
// 2026-12-08 redesign: the table now sits behind a closed "Show numbers"
// disclosure (a <details>), so thirty rows no longer push the page down. It
// is STILL IN THE INITIAL HTML, open or closed — tests, search and a screen
// reader find it there — and one plain sentence (the `takeaway`) says what the
// chart shows for the reader who never opens it.
//
// A SUPPRESSED BUCKET IS AN EM DASH IN THE TABLE AND A GAP IN THE CHART.
// Those are the two right answers for the two media: a table cell can say
// "withheld", and a line cannot, so plotting a gap as zero would draw a cliff
// that is not in the data.
//
// THE DOM ID COMES FROM `heading`, WHICH STAYS ENGLISH. Tests find a panel by
// `aria-labelledby="chart-…"`, and a Bengali heading has no Latin letters to
// build an id from, so two such panels would collide. Pass the translated
// words as `displayHeading`; keep `heading` English and unique on the page.

import type { ReactNode } from 'react';
import { ENGLISH, translatorLocale, type Translate } from '../../i18n/translate';
import { moneyWithholdingReason } from '../../lib/adminSuppression';
import { EMPTY_VALUE } from '../../lib/adminViews';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import type { IconName } from '../ui/Icon';
import { isPresent } from '../ui/present';
import ChartLoader, { type ChartKind } from './ChartLoader';
import type { ChartPoint } from './PlatformCharts';
import RankedBars from './RankedBars';
import SegmentedBar from './SegmentedBar';

/**
 * ROUND 5 FINDINGS 2 AND 3 — THE MONEY REASON BELONGS TO MONEY ONLY.
 *
 * Round 4 gave this panel the shared money explanation and I applied it to
 * every chart, so a COUNT chart gated by k said "immutable snapshots" -- the
 * revision policy does not govern counts, and a five-shop control publishes
 * its count under that same policy. Meanwhile the money TABLE CELL below kept
 * the floor sentence, so this file managed to be wrong in both directions at
 * once.
 *
 * `isMoney` already distinguishes them, for CLAUDE.md rule 6's font. It is the
 * same distinction.
 */
const withheldExplanationFor = (isMoney: boolean) => (floorReason: string) =>
  isMoney ? moneyWithholdingReason(floorReason) : floorReason;

/**
 * `trend` and `distribution` are drawn in the browser by Recharts.
 * `share` (one whole split into parts) and `ranked` (largest first) are drawn
 * on the server with HTML and CSS: no client code at all.
 */
export type ChartPanelKind = ChartKind | 'share' | 'ranked';

interface ChartPanelProps {
  /** ENGLISH, unique on the page: the DOM id is built from its Latin letters. */
  heading: string;
  /** The heading as shown, when it is translated or friendlier than `heading`. */
  displayHeading?: string;
  /** What the series is, in words. Rendered under the heading. */
  description: string;
  /** ONE plain sentence saying what the chart shows. Already translated. */
  takeaway?: ReactNode;
  kind: ChartPanelKind;
  points: readonly ChartPoint[];
  /** The column heading for the value, and the chart's series name. */
  valueLabel: string;
  /** The column heading for the labels. "Period" unless the page says otherwise. */
  periodLabel?: string;
  /** True when the values are money, so they render in DM Mono (rule 6). */
  isMoney?: boolean;
  /** What the empty state says when there is nothing to plot at all. */
  emptyMessage: string;
  /** How many buckets k-anonymity withheld. Stated, never hidden. */
  withheld?: number;
  /**
   * A plain sentence for the withheld buckets of a COUNT chart, already
   * translated, shown instead of the built-in English one. It is ignored for a
   * money chart: money has its own fixed reason (see above), and a page must
   * not be able to replace it.
   */
  withheldNote?: string;
  /** Renders the value cell. Defaults to the plain number. */
  format?: (value: number) => string;
  /**
   * Counts: no fractional steps on the axis. On by default for a chart that is
   * not money and has no custom `format`.
   */
  wholeNumbers?: boolean;
  /** A tinted icon square before the heading. */
  icon?: IconName;
  /** The page's translator. Without it the panel's own words are English. */
  t?: Translate;
}

export default function ChartPanel({
  heading,
  displayHeading,
  description,
  takeaway,
  kind,
  points,
  valueLabel,
  periodLabel,
  isMoney = false,
  emptyMessage,
  withheld = 0,
  withheldNote,
  format,
  wholeNumbers,
  icon,
  t = ENGLISH,
}: ChartPanelProps) {
  const headingId = 'chart-' + heading.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const shownHeading = displayHeading ?? heading;
  const withheldExplanation = withheldExplanationFor(isMoney);
  const hasPlottable = points.some((point) => point.value !== null);
  const render = format ?? ((value: number) => String(value));
  const hiddenLabel = t('Hidden for privacy');
  // A COUNT chart's built-in withheld sentence below is English fine print. In
  // a Bengali page it is marked as English so a screen reader pronounces it
  // correctly.
  const englishMark = translatorLocale(t) === 'bn' ? 'en' : undefined;
  // 2026-12-15 (founder): a MONEY chart's withheld reason is a dictionary
  // sentence (REVISABLE_WITHHOLDING), so it is said in the page's language. The
  // reason itself is still the fixed one above, never the page's: only the
  // words follow the translator, and in English they are exactly as before.
  const sayWithheld = (floorReason: string): string =>
    isMoney ? t(withheldExplanation(floorReason)) : withheldExplanation(floorReason);
  // Two whole sentences, never one glued together: a MONEY chart says it
  // through `t` once publication is revision-safe, and a glued sentence can
  // never match a dictionary key. Their Bengali is in i18n/bn/common.ts, and
  // lib/netSalesProvenance.test.tsx reads them from this file to check it.
  const withheldFloor =
    withheld === 1
      ? 'Fewer than five pharmacies contributed to it.'
      : 'Fewer than five pharmacies contributed to them.';
  const isCountAxis = wholeNumbers ?? (!isMoney && format === undefined);
  // The value as text, for the tooltip and the legends. Formatted HERE, on the
  // server: a function cannot cross into a client component.
  const shownPoints = points.map((point) => ({
    ...point,
    display: point.value === null ? undefined : (point.display ?? render(point.value)),
  }));

  return (
    <Card id={headingId} title={shownHeading} description={description} icon={icon}>
      {isPresent(takeaway) ? <p className="admin-chart-takeaway">{takeaway}</p> : null}

      {points.length === 0 ? (
        <p role="status" className="admin-chart-empty">
          {emptyMessage}
        </p>
      ) : (
        <>
          {kind === 'share' ? (
            // Not hidden: the bar carries its own accessible name listing
            // every part, and its legend is the hidden twin of that name.
            <SegmentedBar
              label={shownHeading}
              parts={shownPoints}
              isMoney={isMoney}
              hiddenLabel={hiddenLabel}
            />
          ) : kind === 'ranked' ? (
            // Not hidden either: it is a real ordered list of names and values.
            <RankedBars
              label={shownHeading}
              items={shownPoints}
              isMoney={isMoney}
              hiddenLabel={hiddenLabel}
            />
          ) : hasPlottable ? (
            // Hidden from assistive technology: the table below carries the
            // same series, and announcing both reads every figure twice.
            <div className="admin-chart-figure" aria-hidden="true">
              <ChartLoader
                kind={kind}
                points={shownPoints}
                valueLabel={valueLabel}
                isMoney={isMoney}
                wholeNumbers={isCountAxis}
                hiddenLabel={hiddenLabel}
              />
            </div>
          ) : (
            <p role="status" className="admin-chart-empty">
              {t('Nothing to draw yet: every value in this period is hidden.')}
            </p>
          )}

          {withheld > 0 ? (
            withheldNote !== undefined && !isMoney ? (
              <p className="admin-chart-note">{withheldNote}</p>
            ) : isMoney ? (
              <p className="admin-chart-note">
                {withheld === 1
                  ? t('1 bucket was withheld.')
                  : t('{count} buckets were withheld.', { count: withheld })}{' '}
                {sayWithheld(withheldFloor)}
              </p>
            ) : (
              <p className="admin-chart-note" lang={englishMark}>
                {withheld} {withheld === 1 ? 'bucket was' : 'buckets were'} withheld.{' '}
                {withheldExplanation(withheldFloor)}
              </p>
            )
          ) : null}

          <Disclosure summary={t('Show numbers')} variant="plain">
            <div
              className="admin-table-scroll admin-chart-table"
              role="region"
              aria-label={shownHeading}
              tabIndex={0}
            >
              <table>
                <caption className="sr-only">
                  {shownHeading}. {description}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{periodLabel ?? t('Period')}</th>
                    <th scope="col" className="admin-num">
                      {valueLabel}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {points.map((point) => (
                    <tr key={point.label}>
                      <th scope="row" className="admin-chart-period">
                        {point.label}
                      </th>
                      <td
                        // CLAUDE.md rule 6: money in the DM Mono variable, every
                        // other number in Plus Jakarta Sans. Never a font string.
                        className={isMoney ? 'admin-num font-mono tabular-nums' : 'admin-num font-sans tabular-nums'}
                      >
                        {point.value === null ? (
                          <span
                            title={sayWithheld(
                              'Withheld: fewer than five pharmacies contributed.',
                            )}
                          >
                            {EMPTY_VALUE}
                          </span>
                        ) : (
                          (point.display ?? render(point.value))
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Disclosure>
        </>
      )}
    </Card>
  );
}
