import Link from 'next/link';
import { fromTaka } from '@muthoy/types';
import { formatMoney, formatNumber, sumNetSales } from '@muthoy/utils';
import ChartPanel from '../../components/charts/ChartPanel';
import ErrorNotice from '../../components/ErrorNotice';
import BillingExceptions, { type BillingCheck } from '../../components/money/BillingExceptions';
import IncomeWhatIfCard from '../../components/money/IncomeWhatIfCard';
import NetSalesCard from '../../components/NetSalesCard';
import { MetricTile } from '../../components/PageParts';
import Callout from '../../components/ui/Callout';
import Disclosure from '../../components/ui/Disclosure';
import Icon from '../../components/ui/Icon';
import MoneySentence, { MONEY_SLOT } from '../../components/ui/MoneySentence';
import PageHero from '../../components/ui/PageHero';
import { requireAdminPermission } from '../../lib/adminAuthz';
import { summarizeSeries } from '../../lib/adminChartGeometry';
import { formatMonthLabel, hasOnlyUnpricedPlans, planSeries } from '../../lib/adminIncomePresentation';
import { PAYMENT_STATE_ORDER, paymentStateSeries, statusCounts } from '../../lib/adminBillingPresentation';
import { getTranslator } from '../../lib/adminLocale';
import { requireMetric } from '../../lib/adminMetrics';
import {
  analyticsOverview,
  revenueOverview,
  type AnalyticsOverview,
  type RevenueOverview,
} from '../../lib/adminPlatformQueries';
import {
  PUBLICATION_IS_REVISION_SAFE,
  daysReleasable,
  moneyWithholdingReason,
  suppressTotalAcrossBuckets,
} from '../../lib/adminSuppression';
import { humanizeKey, knownOrHumanized } from '../../lib/adminPresentation';
import { formatCount, statusLabel } from '../../lib/adminViews';
import { toDisplayMessage } from '../../lib/errors';

// Batch 3 §8.4 — Revenue & Billing.
//
// THE MRR TREND IS REPORTED BLOCKED, NOT CLAIMED. Volume 5 asks for a trend
// "computed from subscriptions history", and that history does not exist: a
// renewal updates the same `billing_subscriptions` row, so past MRR is not
// recoverable. What this page shows instead is a COLLECTED SUBSCRIPTION
// PAYMENTS series from verified payment orders — real evidence, and cash
// received rather than run rate. Labelling that chart "MRR" would be exactly
// the mislabelling §5.2 exists to stop, so it carries its own metric's label
// and the blocked trend is stated beside it with its gate (E12).
//
// THE THREE MONEY FAMILIES STAY APART. Every figure here reaches the page
// through a §5.2 `Metric`, and MetricTile takes its caption from the manifest
// rather than from this file — so a subscription figure cannot be captioned as
// pharmacy sales, or the reverse.
//
// `/payments` IS STILL THE ORDER-LEVEL VIEW, linked from here. It left the top
// nav and lost no functionality.

export const dynamic = 'force-dynamic';

const RUN_RATE_TREND_BLOCKED =
  'A historical run-rate series is not shown, and is not computed. A renewal updates '
  + 'the same subscription row, so past run rate is not recoverable from current '
  + 'state — it needs an immutable subscription-lifecycle table (gate E12). The '
  + 'chart below is collected cash, which is a different figure.';

type RevenueResult =
  | { ok: true; data: RevenueOverview; pharmacy: AnalyticsOverview }
  | { ok: false; message: string };

/**
 * BOTH families, in one load.
 *
 * The pharmacy figure comes through `analyticsOverview`, which goes through the
 * same tallied reads the reports use — so this page and Analytics cannot
 * disagree about what the pharmacies sold. Fetching it here is what makes the
 * §5.2 guard meaningful on this page: a manifest that can mislabel is only
 * dangerous where two families render together, and this is that page.
 */
async function loadRevenue(): Promise<RevenueResult> {
  try {
    const [data, pharmacy] = await Promise.all([revenueOverview(), analyticsOverview()]);
    return { ok: true, data, pharmacy };
  } catch (error: unknown) {
    console.error('[admin] revenue failed to load:', error);
    return { ok: false, message: toDisplayMessage(error) };
  }
}

export default async function RevenuePage() {
  try {
    await requireAdminPermission('revenue.read');
  } catch (error: unknown) {
    console.error('[admin] revenue denied:', error);
    const { t } = await getTranslator();
    return <ErrorNotice message={toDisplayMessage(error)} t={t} />;
  }

  const { locale, t } = await getTranslator();
  // English fine print inside a Bengali page is marked as English.
  const fine = locale === 'bn' ? 'en' : undefined;
  const result = await loadRevenue();
  if (!result.ok) {
    return (
      <>
        <PageHero eyebrow={t('Business')} title={t('Revenue & billing')} />
        <div className="admin-stack">
          <ErrorNotice message={result.message} t={t} />
        </div>
      </>
    );
  }

  const {
    runRate,
    collectedByMonth,
    collectedTotalPaisa,
    orders,
    recordedCancellations,
    expiredWithoutCancellation,
  } = result.data;

  // Every state that holds an order, in lifecycle order, then any state the list
  // does not know — so the bar's parts add up to the "{count} of {total}"
  // sentence above it. The payments page counts with the same helper.
  const orderCounts = statusCounts(orders.map((order) => order.status), PAYMENT_STATE_ORDER);
  const verifiedOrders = orderCounts.find((entry) => entry.status === 'verified')?.count ?? 0;

  // §8.4's billing exceptions, ALL FIVE, all computed — never a hardcoded
  // figure, and never a silent omission.
  //
  // GATE 5 FINDING 5: this page previously checked only failed orders and
  // missing verification timestamps, so it could announce "No billing
  // exception is on record" while every exception §8.4 actually names was
  // present. The three missing classes need the webhook's own record, which is
  // why `revenueOverview` now reads `payment_provider_events`.
  const accountsWithSubscription = new Set(
    result.data.subscriptions.map((subscription) => subscription.billingAccountId),
  );
  const orderIds = new Set(orders.map((order) => order.id));

  const exceptions: { id: BillingCheck['id']; count: number; describe: (count: number) => string }[] = [
    {
      id: 'verified_no_timestamp',
      count: orders.filter((order) => order.status === 'verified' && order.verifiedAt === null)
        .length,
      describe: (count: number) =>
        formatCount(count)
        + ' order' + (count === 1 ? '' : 's')
        + ' marked verified with no verification timestamp. They are absent from the collected'
        + ' series, because an order with no date cannot be placed in a month.',
    },
    {
      id: 'verified_no_subscription',
      // Money arrived and nothing was granted for it. The worst of the five.
      count: orders.filter(
        (order) =>
          order.status === 'verified' && !accountsWithSubscription.has(order.billingAccountId),
      ).length,
      describe: (count: number) =>
        formatCount(count)
        + ' verified order' + (count === 1 ? '' : 's')
        + ' whose billing account holds no subscription at all — paid for, and nothing granted.',
    },
    {
      id: 'event_no_order',
      count: result.data.events.filter(
        (event) => event.paymentOrderId === null || !orderIds.has(event.paymentOrderId),
      ).length,
      describe: (count: number) =>
        formatCount(count)
        + ' provider event' + (count === 1 ? '' : 's')
        + ' referencing no order this platform holds — a payment signal with nothing to apply to.',
    },
    {
      id: 'rejected_event',
      count: result.data.events.filter((event) => event.processingStatus === 'rejected').length,
      describe: (count: number) =>
        formatCount(count)
        + ' provider event' + (count === 1 ? '' : 's')
        + ' the server REFUSED. Each one is a payment signal that was not applied.',
    },
    {
      id: 'failed_order',
      count: orders.filter((order) => order.status === 'failed').length,
      describe: (count: number) =>
        formatCount(count) + ' failed order' + (count === 1 ? '' : 's') + '.',
    },
  ];
  // The checklist draws every check; the exact English sentence of a raised
  // one stays as written above and moves behind "How each check is counted".
  const billingChecks: BillingCheck[] = exceptions.map((entry) => ({
    id: entry.id,
    count: entry.count,
    detail: entry.describe(entry.count),
  }));
  const BILLING_CHECK_RULE =
    'All ' + exceptions.length + ' classes are checked on every load: a verified order with no '
    + 'verification timestamp, a verified order whose account holds no subscription, a provider '
    + 'event referencing no order, an event the server rejected, and a failed order.';

  // The last twelve months of the collected series, newest last. The label is
  // the month in words; the value is unchanged.
  const recentMonths = collectedByMonth.slice(-12);
  const trend = recentMonths.map((month) => ({
    label: formatMonthLabel(month.month, t),
    value: Number(month.totalPaisa) / 100,
  }));
  // Nothing in this series is ever withheld (it is Muthoy's own money), so
  // the takeaway may name the best month.
  const trendSummary = summarizeSeries(trend.map((point) => point.value));
  const bestMonth = trendSummary.peakIndex === null ? undefined : recentMonths[trendSummary.peakIndex];

  // The monthly run rate split by plan; the largest one names the takeaway.
  const tierEntries = Object.entries(runRate.byTierPaisa);
  const tierPoints = tierEntries.map(([tier, amount]) => ({
    label: t(humanizeKey(tier)),
    value: Number(amount) / 100,
    series: planSeries(tier),
  }));
  const topTier = [...tierEntries].sort((a, b) => Number(b[1]) - Number(a[1]))[0];

  // Payment orders by state, each in the colour the payments page gives it.
  const orderPoints = orderCounts.map(({ status, count }) => ({
    label: t(knownOrHumanized(status, statusLabel(status))),
    value: count,
    series: paymentStateSeries(status),
  }));

  // W4-04, on this page because §8.4 puts it here — and kept in its own
  // section, with its own metric, because it is a DIFFERENT FAMILY. Every
  // figure above is Muthoy's own money; this one is the pharmacies'.
  //
  // k-suppressed like every other cross-pharmacy aggregate: the total derives
  // from the shops behind it, and a total built from fewer than five shops is
  // those shops' takings wearing a platform label.
  //
  // Round 11 finding 2: the UNION of every month's shops used to be the gate's
  // input. It is gone, because a union large enough to clear the floor says
  // nothing about whether each month inside the total clears it.
  // §6i: aggregated by `sumNetSales`, which verifies every part, rather than
  // by a `reduce` that coerced each month's total with `Number(...)`.
  //
  // That coercion was the hole Gate 5 round 9 walked through: it accepts
  // anything, so
  // `((_amount: number) => Number(collectedTotalPaisa))(pharmacyNetSalesPaisa)`
  // substituted collected payments into this tile with no compile error and no
  // source-guard finding. `sumNetSales` cannot be fed a collected total — its
  // parameter is `NetSales` and each element is checked — and the result stays
  // opaque all the way into the renderer.
  const pharmacyNetSales = sumNetSales(
    result.pharmacy.pharmacySalesByMonth.map((month) => month.totalPaisa),
  );
  // ROUND 11 FINDING 2 — the total is gated by COMPOSITION, not by its union.
  //
  // This gated on `pharmacyShopIds`, the union across every month, which
  // clears the floor whenever ANY month does. So an all-time total was
  // published while Analytics withheld one of its months — and the visible
  // total minus the visible months is the withheld month. The two screens
  // together disclosed exactly what the floor withheld on one of them.
  //
  // `suppressTotalAcrossBuckets` withholds the total unless every month in it
  // is releasable on its own.
  const pharmacySales = suppressTotalAcrossBuckets(
    pharmacyNetSales,
    result.pharmacy.pharmacySalesByMonth.map((month) => ({
      value: month.totalPaisa,
      // ROUND 14 FINDING 3: a month whose days are not releasable makes the
      // TOTAL unreleasable too. Declaring an empty contributor set for such a
      // month is how the composition rule already withholds a total whose
      // part is withheld -- so the day rule reaches the all-time figure
      // without a second mechanism.
      // FOUNDER DECISION 2 joins the day rule here: an empty contributor set is
      // how this page already withholds a total whose part is withheld, so a
      // revisable month declares one and the all-time figure follows.
      contributingShopIds: daysReleasable(month.days) && PUBLICATION_IS_REVISION_SAFE
        ? month.shopIds
        : [],
    })),
  );

  return (
    <>
      <PageHero
        eyebrow={t('Business')}
        title={t('Revenue & billing')}
        lead={t('The subscription income of Muthoy. What the pharmacies sell is counted apart.')}
        actions={
          <Link href="/payments" prefetch={false} className="admin-button" data-variant="ghost">
            <Icon name="receipt" size={18} />
            {t('See every payment')}
          </Link>
        }
      />
      <div className="admin-stack">
        <div className="admin-group">
          <div className="admin-tiles" data-layout="lead">
            <MetricTile
              metric={requireMetric('mrr')}
              value={formatMoney(runRate.totalPaisa)}
              icon="coins"
              featured
              note={t('What Muthoy expects to earn each month from subscriptions.')}
              details={
                <span lang={fine}>
                  {formatCount(runRate.countedSubscriptions) +
                    ' priced subscriptions' +
                    (runRate.unpricedSubscriptions > 0
                      ? ' · ' +
                        formatCount(runRate.unpricedSubscriptions) +
                        ' matched no offering and contributed nothing'
                      : '')}
                </span>
              }
              t={t}
            />
            <MetricTile
              metric={requireMetric('collected_subscription_payments')}
              value={formatMoney(collectedTotalPaisa)}
              icon="wallet"
              note={t('All subscription money received so far.')}
              details={
                <span lang={fine}>Verified payment orders, all time. Cash received, not run rate.</span>
              }
              t={t}
            />
            <MetricTile
              metric={requireMetric('recorded_cancellations')}
              value={formatCount(recordedCancellations)}
              icon="x"
              note={t('Plans that were cancelled in the last 90 days.')}
              details={
                <span lang={fine}>
                  Still visible in current state, last 90 days. A renewal clears the flag.
                </span>
              }
              t={t}
            />
            <MetricTile
              metric={requireMetric('expired_without_cancellation')}
              value={formatCount(expiredWithoutCancellation)}
              icon="clock"
              note={t('Plans that ran out without anyone cancelling.')}
              details={
                <span lang={fine}>A different event from a cancellation, so it is counted apart.</span>
              }
              t={t}
            />
          </div>
          <div className="admin-footnote">
            <p>
              <Icon name="info" size={16} />
              <span>
                {t('Pharmacy sales are what the pharmacies sold, after refunds. They are not the income of Muthoy.')}
              </span>
            </p>
          </div>
        </div>

        {runRate.unpricedSubscriptions > 0 ? (
          <Callout tone="attention" title={t('Some subscriptions have no price')}>
            {t('{count} subscriptions match no plan price, so they add nothing to the monthly figure.', {
              count: formatNumber(runRate.unpricedSubscriptions),
            })}
          </Callout>
        ) : null}

        <IncomeWhatIfCard
          monthlyPaisa={Number(runRate.totalPaisa)}
          pricedCount={runRate.countedSubscriptions}
          unpricedCount={runRate.unpricedSubscriptions}
          t={t}
        />

        <div className="admin-columns" data-split="2-1">
          <ChartPanel
            heading={requireMetric('collected_subscription_payments_trend').label}
            displayHeading={t(requireMetric('collected_subscription_payments_trend').label)}
            description={t('Subscription money received each month, in taka.')}
            takeaway={
              bestMonth === undefined
                ? undefined
                : (
                    <MoneySentence
                      sentence={t('Best month: {month}, with {amount} received.', {
                        month: formatMonthLabel(bestMonth.month, t),
                        amount: MONEY_SLOT,
                      })}
                      amount={formatMoney(bestMonth.totalPaisa)}
                    />
                  )
            }
            kind="trend"
            points={trend}
            valueLabel={t('Taka received')}
            periodLabel={t('Month')}
            isMoney
            icon="chart"
            emptyMessage={t('No payment has been completed yet, so there is nothing to draw.')}
            format={(value) => value.toFixed(2)}
            t={t}
          />
          <ChartPanel
            heading="Run rate by tier"
            displayHeading={t('Monthly income by plan')}
            description={t('Which plans the monthly figure comes from.')}
            takeaway={
              topTier === undefined
                ? undefined
                : (
                    <MoneySentence
                      sentence={t('{plan} brings in the most: {amount} a month.', {
                        plan: t(humanizeKey(topTier[0])),
                        amount: MONEY_SLOT,
                      })}
                      amount={formatMoney(topTier[1])}
                    />
                  )
            }
            kind="share"
            points={tierPoints}
            valueLabel={t('Taka a month')}
            periodLabel={t('Plan')}
            isMoney
            icon="coins"
            // Owners who pay for plans with no price are not "nobody pays".
            emptyMessage={
              hasOnlyUnpricedPlans(runRate.countedSubscriptions, runRate.unpricedSubscriptions)
                ? t('Some paid plans have no price, so there is nothing to work from.')
                : t('Nobody pays for a plan right now, so there is no split to show.')
            }
            // Display only: the value is whole paisa ÷ 100, so fromTaka gives the
            // stored amount back exactly and the legend reads like the takeaway.
            format={(value) => formatMoney(fromTaka(value))}
            t={t}
          />
        </div>

        <Callout tone="info" title={t('No month-by-month history of the monthly figure yet')}>
          {t('The chart above shows money received, which is a different figure.')}
          <Disclosure summary={t('Technical details')} variant="plain">
            <span lang={fine}>{RUN_RATE_TREND_BLOCKED}</span>
          </Disclosure>
        </Callout>

        <ChartPanel
          heading="Payment orders by status"
          displayHeading={t('Payments by state')}
          description={t('Every payment that was started, and where it stands now.')}
          takeaway={
            orders.length > 0
              ? t('{count} of {total} payments were completed.', {
                  count: formatNumber(verifiedOrders),
                  total: formatNumber(orders.length),
                })
              : t('No payment has been started yet.')
          }
          kind="share"
          points={orderPoints}
          valueLabel={t('Payments')}
          periodLabel={t('Status')}
          icon="receipt"
          emptyMessage={t('No payment has been started yet.')}
          t={t}
        />

        <BillingExceptions checks={billingChecks} rule={BILLING_CHECK_RULE} fineLang={fine} t={t} />

        <section aria-labelledby="pharmacy-sales" className="admin-group">
          <h2 id="pharmacy-sales" className="text-base font-semibold text-richBlack">
            {t('Pharmacy sales — a different kind of money')}
          </h2>
          <p className="text-sm text-midGray">
            {t('This is what the pharmacies sold. It is their money, not Muthoy’s, and it is never added to the figures above.')}
          </p>
          <div className="admin-tiles">
            {/* §6i: NetSalesCard, not MetricTile.
                `MetricTile` takes an already-formatted string, so the caller
                owned the value under this caption — and round 9 used exactly
                that to render ৳230.00 of collected payments here. This card
                takes the opaque amount instead and formats it itself, after
                verifying provenance. The suppressed case passes `withheld`
                rather than a substitute value, so k-anonymity withholds the
                figure without anything else taking its place. */}
            <NetSalesCard
              metricId="pharmacy_sales_net"
              amount={pharmacyNetSales}
              withheld={pharmacySales.suppressed}
              // The same sentences as before, now in the reader's language. The
              // withheld one is a shared constant chosen by `moneyWithholdingReason`
              // (its Bengali is in i18n/bn/common.ts and pinned by a test).
              composition={
                pharmacySales.suppressed
                  ? t(moneyWithholdingReason(
                    'Withheld: fewer than five pharmacies contributed, so the total would be those pharmacies’ own takings.',
                  ))
                  : t('{count} contributing pharmacies, all time. Their money, not Muthoy’s.', {
                    count: formatCount(pharmacySales.contributorCount),
                  })
              }
              // LOOK ONLY: a constant chosen by the same boolean as `withheld`.
              icon="store"
              hiddenText={t('Hidden for privacy')}
              lead={
                pharmacySales.suppressed
                  ? t('Not shown yet, to protect the privacy of each pharmacy.')
                  : t('What the pharmacies sold in total, after refunds.')
              }
              detailsSummary={t('What counts here?')}
              t={t}
            />
          </div>
          <Disclosure summary={t('Technical details')} variant="plain">
            <span lang={fine}>
              W4-04&rsquo;s refund-net pharmacy takings, shown here because the founder reads both
              figures in one place. It is not Muthoy&rsquo;s money and is never added to anything
              above: these are the pharmacies&rsquo; own sales, less their own refunds, both sides
              windowed on the same business date.
            </span>
          </Disclosure>
        </section>

        <div className="admin-footnote">
          <p>
            <Icon name="info" size={16} />
            <span>{t('Online payment is not switched on yet.')}</span>
          </p>
          <Disclosure summary={t('Technical details')} variant="plain">
            <span lang={fine}>
              No payment gateway is activated. Historical SSLCommerz orders stay readable and
              reconcilable; no new initiation exists, and no bKash figure is shown, because there is
              none.
            </span>
          </Disclosure>
        </div>
      </div>
    </>
  );
}
