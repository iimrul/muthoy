// Batch 3 §6i — the ONLY component that renders a refund-net pharmacy figure.
//
// WHY A SEPARATE COMPONENT, rather than a flag on StatCard or MetricTile.
//
// Gate 5 round 9 put the wrong money under a pharmacy-net caption three ways,
// through the real pages, confirmed by SSR. Two of them worked because the
// CALLER owned the pairing:
//
//   - `StatCard` took a free-form `label` and an already-formatted `value`, so
//     `((_: string) => formatMoney(stats.grossSalesToday))(formatMoney(stats.netSalesToday))`
//     handed it a gross string under a net label and nothing noticed;
//   - `Object.assign(stats, { ['net' + 'SalesToday']: stats.grossSalesToday })`
//     replaced the field itself, so even a correct call site rendered gross.
//
// A guard over the source could not see either: the first launders the value
// across a call boundary, and the second builds the property name from two
// string literals, which no name-based scan can match. Nine review rounds
// established that empirically.
//
// So the pairing is owned HERE. This component takes the amount and the metric
// and does the rest itself:
//
//   - the CAPTION comes from the §5.2 manifest entry, never from a prop. A
//     caller cannot relabel the figure, and cannot caption a different figure
//     as net. In Bengali it is that entry's dictionary sentence, looked up
//     through the GENUINE translator (`canonicalTranslator`), so a hand-written
//     function passed as `t` cannot put its own words over the figure either;
//   - the FORMATTING happens inside, after verification. A caller cannot pass
//     a formatted string at all, which is what closes reproduction C
//     structurally rather than by inspection;
//   - the METRIC is restricted to the `pharmacy_sales` family by its type, so
//     this card cannot be pointed at a subscription or count metric;
//   - the AMOUNT must be an authentic `NetSales`. The type rejects a number or
//     a string at compile time, and `isNetSales` rejects a substituted value at
//     runtime, which is what closes reproduction A — the only one no static
//     check can reach.
//
// FAIL CLOSED. An unauthenticated amount renders a visible, role="alert"
// provenance failure and NO figure. It does not fall back to zero, to an em
// dash, or to the caller's value: each of those would put a plausible number
// under the caption, which is the outcome this whole exercise exists to stop.

import type { ReactNode } from 'react';
import { formatMoney, isNetSales, netSalesAmount, type NetSales } from '@muthoy/utils';
import { canonicalTranslator, translatorLocale, type Translate } from '../i18n/translate';
import { requirePharmacySalesMetric, type NetSalesMetricId } from '../lib/adminMetrics';
import Disclosure from './ui/Disclosure';
import Icon, { type IconName } from './ui/Icon';
import { isPresent } from './ui/present';

interface NetSalesCardProps {
  /**
   * WHICH §5.2 entry to render — an ID, not the entry itself.
   *
   * GATE 5 ROUND 10. This used to take the `Metric` OBJECT, which made it an
   * indirect caption prop: a spread was enough to keep the family and replace
   * the words, and the reviewer rendered an authentic net figure under the
   * subscription caption with
   *
   *   metric={{ ...requirePharmacySalesMetric('pharmacy_sales_net_today'),
   *             label: <the subscription run-rate caption> }}
   *
   * which compiled cleanly and passed the amount check. Assigning a different
   * family's entry over a props object did the same.
   *
   * So the card now takes one of two literal IDs and RESOLVES the canonical
   * entry itself. A caller cannot supply a label, cannot edit one, and cannot
   * name a metric outside the pharmacy-takings family — the union rejects it
   * at compile time and the resolver re-checks the family at runtime.
   */
  metricId: NetSalesMetricId;
  /**
   * The amount, as produced by `netSalesPaisa` or `sumNetSales`.
   *
   * Typed `NetSales` so a gross `Paisa`, a collected total or a formatted
   * string is a COMPILE error, and verified at runtime so a value assigned
   * over the field is a RENDER failure.
   */
  /**
   * ROUND 7 FINDING 1: NULL when the amount was never produced, because the
   * refunds behind it were not read. The withheld branch below runs FIRST, so
   * a null never reaches the provenance check -- and a null that arrives
   * WITHOUT `withheld` still fails closed through it.
   */
  amount: NetSales | null;
  /**
   * Composition, for the reader who needs to know why the number moved: the
   * gross and refund sides, already formatted, plus the business date. It is
   * deliberately NOT the figure itself — nothing here can become the headline.
   *
   * A node rather than a string since 2026-12-15 (CLAUDE.md rule 6): a line
   * that carries amounts hands them over as `MoneySentence` spans, so each
   * amount is in the money face and the words and the date are not. It is
   * still placed only in the note below the figure, never as the figure.
   */
  composition?: ReactNode;
  /** Rendered instead of the amount when k-anonymity withheld it. */
  withheld?: boolean;
  // ── 2026-12-08 redesign: LOOK ONLY. The four props below add furniture
  //    around the figure so this card matches the metric tiles beside it.
  //    None of them can become the caption or the figure: the caption still
  //    comes from the manifest and the amount is still verified and formatted
  //    below. A page that passes none of them gets the card exactly as it was.
  /** A small picture in a tinted square before the caption. */
  icon?: IconName;
  /**
   * One short plain sentence under the figure, already translated. A page
   * must choose it by the SAME boolean it passes as `withheld` and by nothing
   * else, so the sentence cannot move with the protected data.
   */
  lead?: string;
  /** Shown with a lock under the dash while withheld. Already translated. */
  hiddenText?: string;
  /**
   * When given, the composition line is folded behind a closed disclosure
   * with this summary instead of sitting under the figure. It stays in the
   * page's HTML either way.
   */
  detailsSummary?: string;
  /**
   * The page's translator, for the caption and the card's own fixed sentence.
   * Only the genuine translator counts: anything else gives the English
   * manifest words. A page passing the Bengali one passes the composition in
   * Bengali too; without it, every word on the card is English.
   */
  t?: Translate;
}

/**
 * The provenance failure state.
 *
 * Visible rather than silent, and `role="alert"` so it reaches a screen reader
 * too. An operator seeing this is seeing a real defect: some code path put a
 * value into a net field that the refund-net calculation did not produce.
 */
function ProvenanceFailure({ label, translate }: { label: string; translate: Translate }) {
  return (
    <section className="rounded-card border border-error/40 bg-errorBg p-5">
      <h2 className="text-sm font-medium text-richBlack">{label}</h2>
      <p role="alert" className="mt-2 text-sm text-richBlack">
        {translate(
          'This figure is unavailable: the value reaching this card was not produced by the refund-net calculation, so it is not shown. This is a defect, not an empty state — please report it.',
        )}
      </p>
    </section>
  );
}

export default function NetSalesCard({
  metricId,
  amount,
  composition,
  withheld = false,
  icon,
  lead,
  hiddenText,
  detailsSummary,
  t,
}: NetSalesCardProps) {
  // Resolved HERE, from the manifest, so the caption cannot be supplied or
  // edited by a caller. `requirePharmacySalesMetric` throws if the id is not
  // in the manifest or is not in the pharmacy-takings family.
  const metric = requirePharmacySalesMetric(metricId);
  // The words, through the GENUINE translator behind `t` and never through `t`
  // itself: the caption is the manifest's sentence or its dictionary Bengali,
  // and nothing a caller wrote.
  const translate = canonicalTranslator(t);
  const caption = translate(metric.label);

  // The runtime half. Reproduction A reaches exactly here: the field was
  // overwritten with a gross number, the types never saw it, and this is what
  // refuses it.
  // ORDER MATTERS. `withheld` is checked before provenance: a withheld card
  // renders no figure at all, so there is nothing for an unauthentic amount to
  // become, and a policy withholding must not raise a provenance alert at the
  // operator. An amount that is absent or unauthentic while NOT withheld is
  // still the alert, which is the case this guard exists for.
  if (!withheld && !isNetSales(amount)) return <ProvenanceFailure label={caption} translate={translate} />;

  // CLAUDE.md rule 6: money in the DM Mono variable. Decided here from the
  // metric's own unit, not from a caller's flag.
  const isMoney = metric.unit === 'paisa';

  // 2026-12-08 redesign: the LOOK of a metric tile (app/globals.css), and
  // nothing else. The caption, the figure and the composition line are the
  // same three elements, in the same order, holding the same text.
  //
  // The optional furniture (icon, lock phrase, plain sentence, disclosure) is
  // placed AROUND those three, never between the caption and the figure.
  // A node now (see the prop), so an empty one (null, false, '') is no line at
  // all rather than an empty paragraph.
  const hasComposition = isPresent(composition);
  const isFolded = detailsSummary !== undefined && hasComposition;
  // The folded composition is marked English unless the page is Bengali, in
  // which case the page passed it in Bengali (see `t` above).
  const compositionLang = translatorLocale(t) === 'bn' ? undefined : 'en';

  return (
    <section className="admin-metric">
      <div className="admin-metric-main" data-icon={icon === undefined ? undefined : 'on'}>
        {icon === undefined ? null : (
          <span className="admin-icon-square" data-tone={withheld ? 'neutral' : undefined}>
            <Icon name={icon} />
          </span>
        )}
        <h2 className="admin-metric-caption text-sm text-midGray">{caption}</h2>
        <p className={'admin-metric-value ' + (isMoney ? 'font-mono' : 'font-sans')}>
          {/* `amount === null` cannot reach here unwithheld: the guard above
              returns the provenance alert for it. The check is written out
              anyway, because a cast here would be the one place a null could
              become a number. */}
          {withheld || amount === null ? '—' : formatMoney(netSalesAmount(amount))}
        </p>
        {withheld && hiddenText !== undefined ? (
          <p className="admin-metric-hidden">
            <Icon name="lock" size={16} />
            {hiddenText}
          </p>
        ) : null}
        {lead === undefined ? null : <p className="admin-metric-note">{lead}</p>}
        {!hasComposition || isFolded ? null : (
          <p className="admin-metric-note">{composition}</p>
        )}
      </div>
      {isFolded ? (
        <Disclosure summary={detailsSummary} variant="plain">
          <p className="admin-metric-note" lang={compositionLang}>
            {composition}
          </p>
        </Disclosure>
      ) : null}
    </section>
  );
}
