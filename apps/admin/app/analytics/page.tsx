import Link from 'next/link';
import { ADMIN_MAX_RANGE_DAYS } from '@muthoy/validation';
import ChartPanel from '../../components/charts/ChartPanel';
import Meter from '../../components/charts/Meter';
import InsightFigure from '../../components/insight/InsightFigure';
import NetSalesTrend from '../../components/NetSalesTrend';
import { EMPTY_VALUE, formatCount, tierLabel } from '../../lib/adminViews';
import ErrorNotice from '../../components/ErrorNotice';
import { EmptyState, FilterForm, MetricTile } from '../../components/PageParts';
import Callout from '../../components/ui/Callout';
import Card from '../../components/ui/Card';
import Disclosure from '../../components/ui/Disclosure';
import Icon from '../../components/ui/Icon';
import PageHero from '../../components/ui/PageHero';
import type { Translate } from '../../i18n/translate';
import { requireAdminPermission } from '../../lib/adminAuthz';
import { parseListQuery } from '../../lib/adminFilters';
import {
  peakWhenNothingHidden,
  planSeries,
  totalWhenNothingHidden,
} from '../../lib/adminInsight';
import { getTranslator } from '../../lib/adminLocale';
import { requireMetric } from '../../lib/adminMetrics';
import { analyticsOverview, type AnalyticsOverview } from '../../lib/adminPlatformQueries';
import { formatHumanDate, knownOrHumanized } from '../../lib/adminPresentation';
import { featureState } from '../../lib/adminSettings';
import {
  PUBLICATION_IS_REVISION_SAFE,
  daysReleasable,
  SUPPRESSION_K,
  suppressBelowK,
} from '../../lib/adminSuppression';
import { toDisplayMessage } from '../../lib/errors';

// Batch 3 §8.5 — Analytics.
//
// EVERY SERIES POINT GOES THROUGH `suppressBelowK`, in one place: `toPoints`
// below. A floor applied in four charts is a floor forgotten in one, and the one
// it is forgotten in is the one that identifies a pharmacy.
//
// The conversion TILE is the one figure that is not a series, so it calls the
// same gate directly rather than through `toPoints`. It was forgotten exactly
// as the paragraph above predicts, and the delta review caught it: a single
// trialed account published "100.0%" and "1 of 1".
//
// THE FLOOR IS ON DISTINCT CONTRIBUTING SHOPS, not on the value and not on the
// row count. A hundred sales rows from one pharmacy is still one pharmacy, and
// "the day's takings in Banani" over a single shop IS that shop's takings
// wearing an aggregate's label. That is why `analyticsOverview` hands this page
// the shop ids rather than finished totals — a reader that returned numbers
// would have thrown away the only thing the floor can be applied to.
//
// SUPPRESSED MEANS ABSENT, NOT ZERO. A withheld point is an em dash in the
// table and absent from the line; plotting it as zero would draw a cliff that is
// not in the data. ChartPanel states how many were withheld.
//
// NO CUSTOMER, NO SALE LINE AND NO MEDICINE is read or rendered anywhere here.

export const dynamic = 'force-dynamic';

/**
 * One series, gated. The ONLY path from a bucket to a chart on this page.
 *
 * `withheld` is returned alongside, because an operator seeing a gap needs to
 * know whether there was no data or whether it is being withheld — different
 * facts about the product, and only one of them is a reason to investigate.
 */
function toPoints<T>(
  buckets: readonly T[],
  labelOf: (bucket: T) => string,
  valueOf: (bucket: T) => number,
  shopsOf: (bucket: T) => readonly string[],
): { points: { label: string; value: number | null }[]; withheld: number } {
  let withheld = 0;
  const points = buckets.map((bucket) => {
    const gated = suppressBelowK({
      value: valueOf(bucket),
      contributingShopIds: shopsOf(bucket),
    });
    if (gated.suppressed) withheld += 1;
    return { label: labelOf(bucket), value: gated.suppressed ? null : gated.value };
  });
  return { points, withheld };
}

type AnalyticsResult = { ok: true; data: AnalyticsOverview } | { ok: false; message: string };

async function loadAnalytics(from: string, to: string): Promise<AnalyticsResult> {
  try {
    return {
      ok: true,
      data: await analyticsOverview({
        ...(from.length > 0 ? { from } : {}),
        ...(to.length > 0 ? { to } : {}),
      }),
    };
  } catch (error: unknown) {
    console.error('[admin] analytics failed to load:', error);
    return { ok: false, message: toDisplayMessage(error) };
  }
}

interface AnalyticsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** "1 day is hidden." / "3 days are hidden." — how many, never why. */
function hiddenNote(
  count: number,
  unit: 'day' | 'month' | 'plan',
  t: Translate,
): string {
  if (unit === 'day') {
    return count === 1 ? t('1 day is hidden.') : t('{count} days are hidden.', { count: formatCount(count) });
  }
  if (unit === 'month') {
    return count === 1
      ? t('1 month is hidden.')
      : t('{count} months are hidden.', { count: formatCount(count) });
  }
  return count === 1 ? t('1 plan is hidden.') : t('{count} plans are hidden.', { count: formatCount(count) });
}

export default async function AnalyticsPage({ searchParams }: AnalyticsPageProps) {
  try {
    await requireAdminPermission('analytics.read');
  } catch (error: unknown) {
    console.error('[admin] analytics denied:', error);
    const { t } = await getTranslator();
    return <ErrorNotice message={toDisplayMessage(error)} t={t} />;
  }

  const { locale, t } = await getTranslator();
  // Exact counting rules stay English fine print, marked for a screen reader.
  const fine = locale === 'bn' ? 'en' : undefined;
  const heroWords = {
    eyebrow: t('Insight'),
    title: t('Analytics'),
    lead: t('Are pharmacies using Muthoy more or less? Pick a period to compare.'),
  };
  const hero = <PageHero {...heroWords} />;

  const flag = await featureState('flag.analytics_enabled');
  if (flag === 'disabled') {
    return (
      <>
        {hero}
        <div className="admin-stack">
          <EmptyState
            illustration="chart"
            title={t('Analytics is switched off')}
            message={t('Analytics is switched off in Settings. Nothing is hidden by this page itself.')}
            action={
              <Link href="/settings" className="admin-button" data-variant="secondary">
                {t('Open Settings')}
              </Link>
            }
          />
        </div>
      </>
    );
  }
  if (flag === 'unknown') {
    return (
      <>
        {hero}
        <div className="admin-stack">
          <ErrorNotice
            message={'The settings store could not be read, so analytics was not loaded. Analytics has not been switched off.'}
            t={t}
          />
        </div>
      </>
    );
  }

  const params = await searchParams;

  // GATE 5 FINDING 7. `from` and `to` previously went straight from the search
  // params into the query, and the 400-day cap existed only as text on the
  // page. So a reversed range, a malformed date or a ten-year span all reached
  // the business queries — the cap was a promise rather than a rule.
  //
  // `parseListQuery` runs the SHARED schema, whose `rangeIsSane` refine
  // enforces both `from <= to` and the 400-day bound, and a malformed range is
  // reported WITH its reason rather than thrown: a stale bookmark is not a
  // server fault.
  const parsedRange = parseListQuery(params);
  if (!parsedRange.ok) {
    return (
      <>
        {hero}
        <div className="admin-stack">
          <Callout tone="problem" role="alert" title={t('These dates cannot be used')}>
            <p>{t('Choose a start date before the end date, at most {days} days apart.', { days: ADMIN_MAX_RANGE_DAYS })}</p>
            <p lang={fine}>
              {parsedRange.message} Nothing was queried. The range is capped at{' '}
              {ADMIN_MAX_RANGE_DAYS} days.
            </p>
          </Callout>
          <Card title={t('Period')} icon="calendar">
            <FilterForm range={{ from: '', to: '' }} t={t} />
          </Card>
        </div>
      </>
    );
  }

  const from = parsedRange.query.from ?? '';
  const to = parsedRange.query.to ?? '';

  const result = await loadAnalytics(from, to);
  if (!result.ok) {
    return (
      <>
        {hero}
        <div className="admin-stack">
          <ErrorNotice message={result.message} t={t} />
        </div>
      </>
    );
  }

  const {
    activeByDay,
    registeredByDay,
    pharmacySalesByMonth: allPharmacySalesByMonth,
    shopsByPlan,
    conversion,
    subscriptionsStartedByMonth,
    cancellationsByMonth,
  } = result.data;

  /**
   * ROUND 4 FINDING 2 — A MONTH LABEL IS A DISCLOSURE TOO.
   *
   * Round 3 stopped the report emitting a row for a month that exists only
   * because something was refunded in it. This page kept emitting the month,
   * in BOTH regions: the net series showed `2026-10 —` and the sales-volume
   * series showed it independently, so fixing only the money chart would have
   * left the same refund readable one panel over. A month that appears for the
   * first time when a refund arrives announces that refund whatever its cell
   * says.
   *
   * `saleCount === 0` is exactly that month: the reader seeds its buckets from
   * sales AND refunds, and the count is sale rows only.
   */
  const pharmacySalesByMonth = allPharmacySalesByMonth.filter(
    (bucket) => bucket.saleCount > 0,
  );

  const distinct = (ids: readonly string[]) => new Set(ids).size;

  // Day labels are read by a person ("10 Sep 2026"); the year stays because a
  // range may span more than one. Month labels stay `2026-09`, the form the
  // pharmacy-sales chart beside them prints (its labels are not this page's).
  const active = toPoints(
    activeByDay,
    (bucket) => formatHumanDate(bucket.day, t),
    (bucket) => distinct(bucket.shopIds),
    (bucket) => bucket.shopIds,
  );
  const registered = toPoints(
    registeredByDay,
    (bucket) => formatHumanDate(bucket.day, t),
    (bucket) => distinct(bucket.shopIds),
    (bucket) => bucket.shopIds,
  );
  // §8.5's growth and cancellation series. Suppressed on the ACCOUNTS behind
  // each month, for the same reason every other bucket is: a month built from
  // one account is that account's month.
  const growth = toPoints(
    subscriptionsStartedByMonth,
    (bucket) => bucket.month,
    (bucket) => distinct(bucket.accountIds),
    (bucket) => bucket.accountIds,
  );
  const cancellations = toPoints(
    cancellationsByMonth,
    (bucket) => bucket.month,
    (bucket) => distinct(bucket.accountIds),
    (bucket) => bucket.accountIds,
  );
  // Gated on the SELLING shops, not on every contributor to the net total.
  // One selling shop beside four refund-only shops is one shop's sale count.
  const volume = toPoints(
    pharmacySalesByMonth,
    (bucket) => bucket.month,
    (bucket) => bucket.saleCount,
    (bucket) => bucket.saleShopIds,
  );

  // §8.5's conversion, through the same floor as every series on this page.
  // The unit here is the billing ACCOUNT, as it is for growth and
  // cancellations: the figure describes accounts, so accounts are what the
  // floor counts.
  const conversionGate = suppressBelowK({
    value: conversion.ratio,
    contributingShopIds: conversion.accountIds,
  });

  // §6i ROUND 11: this page no longer holds the net series' POINTS at all.
  //
  // Round 10 moved the conversion into `netChartPoints`, a sink taking opaque
  // amounts, which closed the numeric selector the reviewer had used. Round 11
  // then showed the sink stopped one step short of the output, because it
  // handed back a plain array and this page owned it from there:
  //
  //   points: netChartPoints(salesBuckets).map((point) => ({
  //     ...point, value: point.value === null ? null : 230,
  //   })),
  //
  // plotted 230.00 under the canonical caption. A lying `format` prop and a
  // swapped heading worked for the same reason -- the page held the formatter
  // and the words too.
  //
  // So the page hands the BUCKETS to `NetSalesTrend` and nothing else. It
  // cannot pass a number, a formatter or a caption, because that component has
  // no prop for any of them.
  const salesBuckets = pharmacySalesByMonth.map((bucket) => {
    const gated = suppressBelowK({
      value: bucket.totalPaisa,
      contributingShopIds: bucket.shopIds,
    });
    // ROUND 14 FINDING 3: the DAY rule too. Round 13 put downward composition
    // in the report builder only, so this page published 420.00 for a month
    // the report withheld -- and the Dashboard's 500.00 day minus that 420.00
    // was still the withheld 80.00. One predicate, every output.
    return {
      label: bucket.month,
      amount: bucket.totalPaisa,
      // FOUNDER DECISION 2: a net month that could still move is not published.
      suppressed: gated.suppressed
        || !daysReleasable(bucket.days)
        || !PUBLICATION_IS_REVISION_SAFE,
    };
  });
  const plans = toPoints(
    shopsByPlan,
    (bucket) => t(knownOrHumanized(bucket.plan, tierLabel(bucket.plan))),
    (bucket) => distinct(bucket.shopIds),
    (bucket) => bucket.shopIds,
  );
  // The colour of each plan, by the plan's own key (same order as `plans`).
  const planPoints = plans.points.map((point, index) => ({
    ...point,
    series: planSeries(shopsByPlan[index]?.plan ?? ''),
  }));

  // THE TAKEAWAYS AND TOTALS. While ANY bucket of a series is withheld, the
  // sentence above its chart is ONE fixed sentence (the rule itself) and no
  // total or peak is computed: a sum over a series with a gap would publish
  // the gap. Only a fully visible series is summed, and then every value is
  // already in its table.
  const values = (points: readonly { value: number | null }[]) => points.map((point) => point.value);
  const newPharmacies = totalWhenNothingHidden(values(registered.points));
  const subscriptionsStarted = totalWhenNothingHidden(values(growth.points));
  const salesRecorded = totalWhenNothingHidden(values(volume.points));
  const cancellationsTotal = totalWhenNothingHidden(values(cancellations.points));
  const pharmaciesOnPlans = totalWhenNothingHidden(values(plans.points));
  const busiestDay = peakWhenNothingHidden(values(active.points));
  const busiestMonth = peakWhenNothingHidden(values(volume.points));

  const periodText =
    from.length > 0 && to.length > 0
      ? t('{from} to {to}', { from: formatHumanDate(from, t), to: formatHumanDate(to, t) })
      : from.length > 0
        ? t('From {date}', { date: formatHumanDate(from, t) })
        : to.length > 0
          ? t('Until {date}', { date: formatHumanDate(to, t) })
          : t('All time');

  const conversionPublished = conversion.ratio !== null && !conversionGate.suppressed;
  const hiddenText = t('Hidden for privacy');

  return (
    <>
      <PageHero
        {...heroWords}
        meta={
          <span className="admin-hero-chip">
            <Icon name="calendar" size={14} />
            {periodText}
          </span>
        }
      />

      <div className="admin-stack">
        <div className="admin-group">
          <div className="admin-tiles" data-layout="lead">
            {/* §8.5's TRIAL-TO-PAID CONVERSION (Gate 5 finding 8), which was
                absent from this page and from the billing page the acceptance
                record also claimed it on. NULL rather than 0% when nobody was
                ever granted a trial: "0% converted" reads as a failure, and "no
                trials granted yet" is the truth.

                GATE 5 DELTA FINDING 2: both the percentage AND the numerator /
                denominator note are behind the floor. The note was the worse
                leak of the two — "1 of 1 accounts granted a trial later held a
                verified payment" states one account's payment activity
                outright, while the percentage at least needs the denominator to
                decode. The short plain note is a CONSTANT chosen by the same
                two booleans; the exact sentence moved, word for word, into
                "What counts here?". */}
            <MetricTile
              metric={requireMetric('trial_to_paid_conversion')}
              value={
                conversion.ratio === null || conversionGate.suppressed
                  ? EMPTY_VALUE
                  : (conversion.ratio * 100).toFixed(1) + '%'
              }
              icon="trend-up"
              featured
              isHidden={conversion.ratio !== null && conversionGate.suppressed}
              note={
                conversion.ratio === null
                  ? t('No trial has been granted yet, so there is nothing to compare.')
                  : conversionGate.suppressed
                    ? t('Too few trials so far to show this safely.')
                    : t('{count} of {total} trial accounts went on to pay.', {
                        count: formatCount(conversion.numerator),
                        total: formatCount(conversion.denominator),
                      })
              }
              after={
                conversionPublished ? (
                  <Meter
                    value={conversion.numerator}
                    max={conversion.denominator}
                    label={t('{count} of {total} trial accounts went on to pay.', {
                      count: formatCount(conversion.numerator),
                      total: formatCount(conversion.denominator),
                    })}
                  />
                ) : undefined
              }
              details={
                <span lang={fine}>
                  {conversion.ratio === null
                    ? 'No account has been granted a launch trial, so there is nothing to convert. This is not a zero.'
                    : conversionGate.suppressed
                      ? 'Withheld: fewer than '
                        + formatCount(SUPPRESSION_K)
                        + ' accounts have been granted a trial, so a conversion figure here would describe those accounts individually.'
                      : formatCount(conversion.numerator)
                        + ' of '
                        + formatCount(conversion.denominator)
                        + ' accounts granted a trial later held a verified payment.'}
                </span>
              }
              t={t}
            />
            <InsightFigure
              label={t('New pharmacies')}
              value={newPharmacies === null ? EMPTY_VALUE : formatCount(newPharmacies)}
              icon="store"
              isHidden={newPharmacies === null}
              hiddenText={hiddenText}
              note={newPharmacies === null ? t('Some days are hidden, so no total is shown.') : t('Joined in this period.')}
            />
            <InsightFigure
              label={t('Subscriptions started')}
              value={subscriptionsStarted === null ? EMPTY_VALUE : formatCount(subscriptionsStarted)}
              icon="subscriptions"
              isHidden={subscriptionsStarted === null}
              hiddenText={hiddenText}
              note={
                subscriptionsStarted === null
                  ? t('Some months are hidden, so no total is shown.')
                  : t('Started in this period.')
              }
            />
            <InsightFigure
              label={t('Sales recorded')}
              value={salesRecorded === null ? EMPTY_VALUE : formatCount(salesRecorded)}
              icon="receipt"
              isHidden={salesRecorded === null}
              hiddenText={hiddenText}
              note={
                salesRecorded === null
                  ? t('Some months are hidden, so no total is shown.')
                  : t('Sales rung up in this period. Refunds are not sales.')
              }
            />
          </div>

          <div className="admin-footnote">
            <p>
              <Icon name="lock" size={16} />
              <span>
                {t('A figure built from fewer than 5 pharmacies is hidden, because it would describe one pharmacy.')}
              </span>
            </p>
            <Disclosure summary={t('Technical details')} variant="plain">
              <span lang={fine}>
                Platform aggregates only. Any bucket built from fewer than five distinct pharmacies is
                withheld, because such a bucket is one pharmacy&rsquo;s figure wearing an aggregate&rsquo;s
                label. No customer, sale line or medicine appears here.
              </span>
            </Disclosure>
          </div>
        </div>

        <Card
          title={t('Period')}
          description={t('At most {days} days. Leave both dates empty for all time.', { days: ADMIN_MAX_RANGE_DAYS })}
          icon="calendar"
        >
          <FilterForm range={{ from, to }} t={t} />
        </Card>

        <div className="admin-columns" data-split="1-1">
          <ChartPanel
            heading={requireMetric('active_pharmacies_today').label + ', by day'}
            displayHeading={t('Pharmacies selling each day')}
            description={t('How many pharmacies sold something each day.')}
            takeaway={
              active.withheld > 0
                ? t('Days when fewer than 5 pharmacies sold are hidden for privacy.')
                : busiestDay === null
                  ? undefined
                  : t('Busiest day: {count} pharmacies sold on {date}.', {
                      count: formatCount(busiestDay.value),
                      date: active.points[busiestDay.index]?.label ?? '',
                    })
            }
            kind="trend"
            points={active.points}
            valueLabel={t('Pharmacies selling')}
            periodLabel={t('Date')}
            withheld={active.withheld}
            withheldNote={hiddenNote(active.withheld, 'day', t)}
            emptyMessage={t('No sale has been recorded in this period yet.')}
            icon="trend-up"
            t={t}
          />

          <ChartPanel
            heading={requireMetric('registered_pharmacies').label + ', by day'}
            displayHeading={t('New pharmacies each day')}
            description={t('How many pharmacies joined each day.')}
            takeaway={
              registered.withheld > 0
                ? t('Days when fewer than 5 pharmacies joined are hidden for privacy.')
                : newPharmacies === null || registered.points.length === 0
                  ? undefined
                  : t('{count} new pharmacies in this period.', { count: formatCount(newPharmacies) })
            }
            kind="distribution"
            points={registered.points}
            valueLabel={t('New pharmacies')}
            periodLabel={t('Date')}
            withheld={registered.withheld}
            withheldNote={hiddenNote(registered.withheld, 'day', t)}
            emptyMessage={t('No pharmacy joined in this period.')}
            icon="store"
            t={t}
          />
        </div>

        {/* §6i round 11: buckets in, nothing else. The heading, the series
            name, the description, the conversion and the per-point formatting
            all live inside NetSalesTrend, which resolves them from the §5.2
            manifest entry named by the ID. There is no points prop to map
            over, no format prop to falsify and no heading prop to swap.
            2026-12-15 (founder): it reads in the page's language. `t` only
            picks WHICH genuine translator speaks; a hand-written one gives the
            English words, so the page still chooses none of them. */}
        <NetSalesTrend
          metricId="pharmacy_sales_net"
          buckets={salesBuckets}
          grain="month"
          emptyMessage={t('No sale has been recorded in this range, so there is no sales series.')}
          t={t}
        />

        <ChartPanel
          heading="Pharmacy sales volume, by month"
          displayHeading={t('Pharmacy sales volume, by month')}
          description={t('How many sales the pharmacies rang up each month. A refund is not a sale.')}
          takeaway={
            volume.withheld > 0
              ? t('Months when fewer than 5 pharmacies sold are hidden for privacy.')
              : busiestMonth === null
                ? undefined
                : t('Busiest month: {count} sales in {month}.', {
                    count: formatCount(busiestMonth.value),
                    month: volume.points[busiestMonth.index]?.label ?? '',
                  })
          }
          kind="trend"
          points={volume.points}
          valueLabel={t('Sales recorded')}
          periodLabel={t('Month')}
          withheld={volume.withheld}
          withheldNote={hiddenNote(volume.withheld, 'month', t)}
          emptyMessage={t('No sale has been recorded in this period yet.')}
          icon="receipt"
          t={t}
        />

        {/* §8.5's REMAINING FIGURES (Gate 5 finding 8). All four were
            specified, none rendered, and the acceptance record claimed them. */}
        <div className="admin-columns" data-split="1-1">
          <ChartPanel
            heading="Subscription growth, by month"
            displayHeading={t('Subscription growth, by month')}
            description={t('New subscriptions that started each month. A renewal is not a new start.')}
            takeaway={
              growth.withheld > 0
                ? t('Months with fewer than 5 new accounts are hidden for privacy.')
                : subscriptionsStarted === null || growth.points.length === 0
                  ? undefined
                  : t('{count} subscriptions started in this period.', { count: formatCount(subscriptionsStarted) })
            }
            kind="distribution"
            points={growth.points}
            valueLabel={t('Subscriptions started')}
            periodLabel={t('Month')}
            withheld={growth.withheld}
            withheldNote={hiddenNote(growth.withheld, 'month', t)}
            emptyMessage={t('No subscription has started yet.')}
            icon="subscriptions"
            t={t}
          />

          <ChartPanel
            heading={requireMetric('recorded_cancellations').label + ', by month'}
            displayHeading={t('Recorded cancellations, by month')}
            description={t('Subscriptions marked as cancelled in each month.')}
            takeaway={
              cancellations.withheld > 0
                ? t('Months with fewer than 5 cancelling accounts are hidden for privacy.')
                : cancellationsTotal === null || cancellations.points.length === 0
                  ? undefined
                  : t('{count} cancellations recorded in this period.', { count: formatCount(cancellationsTotal) })
            }
            kind="distribution"
            points={cancellations.points}
            valueLabel={t('Recorded cancellations')}
            periodLabel={t('Month')}
            withheld={cancellations.withheld}
            withheldNote={hiddenNote(cancellations.withheld, 'month', t)}
            emptyMessage={t('No cancellation is recorded.')}
            icon="trend-down"
            t={t}
          />
        </div>

        <ChartPanel
          heading="Plan distribution"
          displayHeading={t('Pharmacies by plan')}
          description={t('How many pharmacies are on each plan.')}
          takeaway={
            plans.withheld > 0
              ? t('Plans with fewer than 5 pharmacies are hidden for privacy.')
              : pharmaciesOnPlans === null || plans.points.length === 0
                ? undefined
                : t('{count} pharmacies across all plans.', { count: formatCount(pharmaciesOnPlans) })
          }
          kind="share"
          points={planPoints}
          valueLabel={t('Pharmacies')}
          periodLabel={t('Plan')}
          withheld={plans.withheld}
          withheldNote={hiddenNote(plans.withheld, 'plan', t)}
          emptyMessage={t('No pharmacies have registered yet.')}
          icon="pharmacies"
          t={t}
        />

        <div className="admin-footnote">
          <p>
            <Icon name="info" size={16} />
            <span>{t('Muthoy’s own subscription income is on the billing pages, not here.')}</span>
          </p>
          <Disclosure summary={t('How each chart is counted')} variant="plain">
            <div className="admin-definitions">
              <p lang={fine}>
                <strong>Subscription growth.</strong> Subscriptions that STARTED in each month, by the
                account behind them. A renewal is not a start, so this counts new agreements rather
                than activity.
              </p>
              <p lang={fine}>
                <strong>Recorded cancellations.</strong> Subscriptions carrying a cancellation in that
                month. NOT a churn series: a renewal overwrites the same row and clears the flag, so a
                past month can only ever under-report (gate E12).
              </p>
              <p lang={fine}>
                <strong>Sales volume.</strong> How many sales were rung up, beside the money total
                above — whose own caption comes from the metric manifest. A refund is not a sale, so it
                is not counted here.
              </p>
              <p lang={fine}>
                Trial-to-paid conversion and the subscription figures are reported on the billing page,
                where the subscription family is kept together. Churn is not claimed: a renewal
                overwrites the subscription row, so a true churn trend needs an immutable
                subscription-lifecycle table (gate E12).
              </p>
            </div>
          </Disclosure>
        </div>
      </div>
    </>
  );
}
