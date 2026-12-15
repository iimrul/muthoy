import Link from 'next/link';
import { formatMoney, formatNumber } from '@muthoy/utils';
import { pharmacyName } from '../components/accounts/OwnerPharmacyList';
import ChartPanel from '../components/charts/ChartPanel';
import Sparkline from '../components/charts/Sparkline';
import DashboardChecks from '../components/DashboardChecks';
import ErrorNotice from '../components/ErrorNotice';
import { EmptyState, MetricTile } from '../components/PageParts';
import NetSalesCard from '../components/NetSalesCard';
import Callout from '../components/ui/Callout';
import Card from '../components/ui/Card';
import Disclosure from '../components/ui/Disclosure';
import Icon from '../components/ui/Icon';
import MoneySentence from '../components/ui/MoneySentence';
import PageHero from '../components/ui/PageHero';
import PlanBadge from '../components/ui/PlanBadge';
import StatusBadge from '../components/ui/StatusBadge';
import { PrimaryCell, TableShell } from '../components/ui/Table';
import { requireAdminPermission } from '../lib/adminAuthz';
import { summarizeSeries } from '../lib/adminChartGeometry';
import {
  dashboardAlerts,
  distinctShopCount,
  subscriptionDistribution,
  TREND_DAYS,
} from '../lib/adminDashboard';
import { getTranslator } from '../lib/adminLocale';
import {
  accountsEverPaid,
  currentSubscriptionPerAccount,
  entitlementCounts,
  isActiveSubscriptionNow,
  monthlyRecurringRevenue,
  requireMetric,
} from '../lib/adminMetrics';
import { dashboardOverview, type DashboardOverview } from '../lib/adminPlatformQueries';
import {
  formatClockTime,
  formatHumanDate,
  formatShortDay,
  knownOrHumanized,
  statusSeries,
} from '../lib/adminPresentation';
import {
  PUBLICATION_IS_REVISION_SAFE,
  REVISABLE_WITHHOLDING,
  suppressSeriesBelowK,
  withheldSide,
  type DaySides,
} from '../lib/adminSuppression';
import {
  EMPTY_VALUE,
  countOwners,
  countShopsWithoutOwner,
  formatCount,
  isAdminGrantCycle,
  statusLabel,
} from '../lib/adminViews';
import { toDisplayMessage } from '../lib/errors';
import type { PlatformStats } from '../lib/platformStats';
import { getPlatformStats } from '../lib/queries';

// Batch 3 §8.1 — the Dashboard.
//
// NINE METRICS AND FIVE COMPUTED ALERT CLASSES. Every one is derived from rows
// that were read; §8 forbids a hardcoded statistic, and a KPI card is where a
// placeholder would last longest, because a plausible number looks exactly
// like a real one.
//
// ONE INSTANT FOR ALL OF IT. lib/adminPlatformQueries.ts reads the seven
// sources in parallel and lib/adminDashboard.ts applies every predicate to the
// same `nowMs`, so an alert cannot count a subscription the card above it
// excluded. React's purity rule also refuses `Date.now()` in a render body —
// and reading the clock in the loader is the more honest reading anyway.
//
// THE RUN RATE IS ABSENT WITHOUT `revenue.read`, AND THE PAGE IS STILL RIGHT.
// The effective permission set decides, not the environment role, so a
// narrowed account sees the narrowed page. Every other figure is a count or a
// pharmacy-sales figure and needs no money permission.
//
// THE TWO SERIES ARE TREATED DIFFERENTLY ON PURPOSE. Registrations are
// registration metadata, which §8.10 permits unsuppressed. The activity series
// is an aggregate derived from `sales`, so every one of its points goes
// through §8.5's k floor — a day on which one pharmacy traded is that
// pharmacy's day.

export const dynamic = 'force-dynamic';

type DashboardResult =
  | { ok: true; overview: DashboardOverview; stats: PlatformStats; nowMs: number }
  | { ok: false; message: string };

/**
 * The fetch is what can throw, so only the fetch sits in try/catch. React
 * renders JSX lazily, so a catch wrapped around JSX would never fire.
 */
async function loadDashboard(): Promise<DashboardResult> {
  try {
    // ONE clock reading, passed to both reads, so the Dhaka day the trend is
    // built on is the same day the sales total is windowed on.
    const now = new Date();
    const [overview, stats] = await Promise.all([dashboardOverview(now), getPlatformStats(now)]);
    return { ok: true, overview, stats, nowMs: now.getTime() };
  } catch (error: unknown) {
    console.error('[admin] dashboard failed to load:', error);
    return { ok: false, message: toDisplayMessage(error) };
  }
}

// 2026-12-08 REDESIGN — THE REFERENCE PAGE. Every figure, rule and sentence
// above is unchanged; what changed is where the reader meets them:
//
//   - the page opens with the green hero, and the tiles are lifted over it;
//   - each tile shows ONE short plain sentence, and the exact counting rule
//     that used to sit under the figure is behind "What counts here?", word
//     for word, chosen by the same booleans as before;
//   - the five alerts are a checklist with a plain sentence each, and their
//     technical sentences are together behind one disclosure
//     (components/DashboardChecks.tsx draws that card);
//   - the chart tables are behind "Show numbers" (still in the HTML);
//   - every visible word goes through `t`, so the page reads in Bengali too.
//
// A PLAIN SENTENCE NEVER CARRIES A REASON OF ITS OWN. Where a figure is
// withheld, the short sentence is a constant picked by the page's existing
// boolean and by nothing else, so it cannot move with the protected data.

export default async function DashboardPage() {
  // W4-06: authorization FIRST, server-side, before any query runs. A denial
  // must not reach the reads, so this cannot move below the fetch.
  let permissions: readonly string[];
  try {
    const session = await requireAdminPermission('shops.read');
    permissions = session.permissions;
  } catch (error: unknown) {
    console.error('[admin] dashboard denied:', error);
    // The language is read only AFTER the refusal, and only for the words.
    const { t } = await getTranslator();
    return (
      <>
        <PageHero eyebrow={t('Overview')} title={t('Dashboard')} />
        <div className="admin-stack">
          <ErrorNotice message={toDisplayMessage(error)} t={t} />
        </div>
      </>
    );
  }

  const { locale, t } = await getTranslator();
  const result = await loadDashboard();

  if (!result.ok) {
    return (
      <>
        <PageHero eyebrow={t('Overview')} title={t('Dashboard')} />
        <div className="admin-stack">
          <ErrorNotice message={result.message} t={t} />
        </div>
      </>
    );
  }

  const { overview, stats, nowMs } = result;
  // Exact counting rules and other fine print stay English. In a Bengali page
  // they are marked as English, so a screen reader pronounces them correctly.
  const fine = locale === 'bn' ? 'en' : undefined;
  const { shops, subscriptions, entitlements, orders, events, offerings } = overview;

  // E11 / Decision 5. The counts come from `entitlementVerdicts` — the
  // server's own `b4_effective_tier` answer — and not from `entitlements`,
  // which is the snapshot's unverified claim. No `nowMs` is passed because
  // there is no date left here to judge; the server consumed them all at the
  // same instant this page's other figures were taken.
  const counts = entitlementCounts(overview.entitlementVerdicts);
  // Migration 42: an admin grant is honoured like a paid plan, so it is in the
  // entitled count, but nothing was paid for it. The tile says how many.
  const grantedNow = currentSubscriptionPerAccount(subscriptions).filter(
    (subscription) => isAdminGrantCycle(subscription.billingCycle) && isActiveSubscriptionNow(subscription, nowMs),
  ).length;

  // GATE 5 FINDING 11. These counted the literal status, so a row left at
  // `active` with `paid_through` in the past was reported as active for ever,
  // and an expired trial went on being counted as a trial.
  //
  // Both now use §5.1c's accepted definitions. The ACTIVE count stays on the
  // subscription rows, with the canonical time conditions applied, because a
  // subscription row and the entitlement derived from it can legitimately
  // disagree and showing both is the point. The TRIAL count comes from the
  // entitlement snapshots, because `trial_ends_at` exists nowhere else — a
  // `billing_subscriptions` row has no column saying when its trial ends, so
  // counting `status === 'trialing'` could never have expired.
  const activeSubscriptions = subscriptions.filter((subscription) =>
    isActiveSubscriptionNow(subscription, nowMs),
  ).length;
  const trialSubscriptions = counts.trialing;

  const today = overview.activeByDay[overview.activeByDay.length - 1];
  const activeToday = today === undefined ? 0 : distinctShopCount(today);

  // ROUND 11 FINDING 1 / ROUND 12 FINDING 2 — THE DASHBOARD'S OWN k FLOOR,
  // PER SIDE.
  //
  // Round 11: this page applied no floor at all, and published ৳80.00 plus
  // gross ৳100.00 and refunds ৳20.00 for a single contributing pharmacy while
  // Analytics withheld that same bucket.
  //
  // Round 12: the floor I added was gated on the UNION of the two sides, which
  // is the per-value mistake Gate 5 finding 4 already found once. One pharmacy
  // selling ৳100 and four others refunding ৳10 each is five NET contributors
  // and ONE seller, so the union cleared the floor and the page published
  // "Pharmacies active today: 1", gross ৳100.00 and refunds ৳40.00.
  //
  // So EVERY NON-EMPTY SIDE must clear the floor on its own, and the four
  // outputs stand or fall together:
  //
  //   - the net headline;
  //   - the composition, which carries gross and refunds. Any two of
  //     {gross, refunds, net} give the third, so releasing the composition
  //     while withholding the headline discloses the headline, and releasing
  //     the headline beside a withheld side discloses that side;
  //   - today's ACTIVE PHARMACY COUNT, which is the number of SELLERS. "1"
  //     beside any of the above names the pharmacy.
  //
  // FOUNDER DECISION 3, 2026-10-30 OVERTURNED THE SENTENCE THAT USED TO BE
  // HERE. It read: "An EMPTY side is not withheld: 'no pharmacy refunded
  // today' is a fact about nobody, and there is no individual behind it to
  // protect." That was wrong, and the reviewer said why: when ten pharmacies
  // sold and none refunded, the figure tells a reader that every one of those
  // ten refunded nothing, and the set of zero-refunders is fully identified
  // because it is all of them.
  //
  // This page also kept its own inline copy of the rule, which is how round 14
  // finding 2 happened. It now asks the shared predicate, and the predicate
  // answers the caption as well as the gate, so the two cannot disagree.
  const todaySides: DaySides = {
    day: stats.day.businessDate,
    saleShopIds: stats.saleContributorShopIds,
    refundShopIds: stats.refundContributorShopIds,
  };
  const withheld = withheldSide(todaySides);
  const saleSideWithheld = withheld === 'sale';
  // FOUNDER DECISION 2: today's figure is the MOST revisable one in the panel --
  // the day is not even over. It is withheld whatever the floors say.
  const netTodayWithheld = withheld !== null || !PUBLICATION_IS_REVISION_SAFE;
  /**
   * WHICH SIDE actually failed, because round 1B finding 7 caught the caption
   * telling the truth's opposite: ten pharmacies sold and two refunded, and the
   * panel said "fewer than five pharmacies recorded a sale". The sale side had
   * ten. Naming the wrong side is worse than naming no side, because an
   * operator acts on it -- and the activity chart beside it was already
   * publishing the ten.
   */
  /**
   * ROUND 3 FINDING 2 — THE REASON ITSELF WAS AN ORACLE.
   *
   * I had it backwards: the floor-specific sentence was used whenever a floor
   * failed, and the revision sentence only when none did. So the caption
   * CHANGED from "fewer than five pharmacies recorded a refund" to "immutable
   * snapshots" at the moment the fifth pharmacy refunded. With five sole-sale
   * pharmacies whose grosses a reader remembers, that transition identifies
   * every one of those refunds -- while every numeric cell on the page stayed
   * blank. A withholding explanation that varies with the protected data is
   * not an explanation, it is a readout.
   *
   * So the revision policy, which does not depend on today's refunds at all,
   * answers whenever it is in force. The floor sentences are reachable only
   * when publication is revision-safe, and then they carry no information the
   * published figure does not already carry.
   */
  const withheldReason = !PUBLICATION_IS_REVISION_SAFE
    ? REVISABLE_WITHHOLDING
    : saleSideWithheld
      ? 'Withheld: fewer than five pharmacies recorded a sale on this business date.'
      : 'Withheld: fewer than five pharmacies recorded a refund on this business date.';

  /**
   * The COUNT's own verdict: the SALE floor, and nothing else.
   *
   * ROUND 3 FINDINGS 2 AND 4, which turned out to be the same defect in two
   * places. Round 11 finding 1 withheld this count under the money verdict,
   * and the reason was sound at the time: a count of 1 beside a PUBLISHED
   * amount names the pharmacy whose takings it was. Two things changed. The
   * amount is no longer published at all, so there is nothing for the count to
   * sit beside; and gating it on the money verdict meant it could never
   * display, while the activity report beside it published the same
   * pharmacies.
   *
   * Worse, it carried the oracle: the count's explanation named the REFUND
   * side, so the sentence moved when the fifth pharmacy refunded. A count of
   * sellers has nothing to do with the refund floor.
   *
   * What governs this count is whether publishing "N pharmacies traded"
   * identifies anyone, and that is exactly the sale floor. So it says so, and
   * its sentence cannot move with refund activity because it does not read it.
   */
  const countWithheld = saleSideWithheld;
  const countWithheldReason =
    'Withheld: fewer than five pharmacies recorded a sale on this business date.';

  const alerts = dashboardAlerts({ shops, subscriptions, entitlements, orders, events }, nowMs);

  // The run rate is computed only where it will be shown: a figure nobody is
  // allowed to see should not be derived either.
  const mayReadMoney = permissions.includes('revenue.read');
  const runRate = mayReadMoney
    ? monthlyRecurringRevenue({ subscriptions, offerings, nowMs })
    : null;

  const registrationPoints = overview.registeredByDay.map((bucket) => ({
    label: formatShortDay(bucket.day, t),
    value: distinctShopCount(bucket),
  }));
  // Registration metadata, unsuppressed (see the header), so its total may be
  // said out loud.
  const registrationSummary = summarizeSeries(registrationPoints.map((point) => point.value));

  // The whole series through the shared gate in one call, then read twice.
  // No counter is incremented during render: React's immutability rule
  // forbids it, and a reassignment inside a map is how a "withheld" figure
  // ends up one behind the series it describes.
  const gatedActivity = suppressSeriesBelowK(
    overview.activeByDay.map((bucket) => ({
      value: distinctShopCount(bucket),
      contributingShopIds: bucket.shopIds,
    })),
  );
  const activityPoints = gatedActivity.map((gated, index) => ({
    label: formatShortDay(overview.activeByDay[index]?.day ?? '', t),
    value: gated.suppressed ? null : gated.value,
  }));
  const withheldActivityDays = gatedActivity.filter((gated) => gated.suppressed).length;
  // THE ACTIVITY TAKEAWAY IS A CONSTANT WHILE ANY DAY IS WITHHELD. A sentence
  // computed from a partly hidden series would be a second, looser publication
  // of it, so that case gets one fixed sentence: the rule itself, which is the
  // same whether one day is hidden or all thirty (a day nobody sold on is
  // hidden too, so that it cannot be told from a day one pharmacy sold on).
  // With no day withheld every value is already in the table, so naming the
  // busiest one adds nothing a reader could not see.
  const activitySummary = summarizeSeries(activityPoints.map((point) => point.value));
  const busiestDay =
    withheldActivityDays === 0 && activitySummary.peakIndex !== null && (activitySummary.peak ?? 0) > 0
      ? activityPoints[activitySummary.peakIndex]
      : undefined;
  const activityTakeaway =
    withheldActivityDays > 0
      ? t('Days when fewer than 5 pharmacies sold are hidden for privacy.')
      : busiestDay === undefined || busiestDay.value === null
        ? undefined
        : t('Busiest day: {count} pharmacies sold on {date}.', {
            count: formatNumber(busiestDay.value),
            date: busiestDay.label,
          });

  // A status is shown by its human name and keeps its own colour everywhere.
  const distribution = subscriptionDistribution(subscriptions).map((bucket) => ({
    label: t(knownOrHumanized(bucket.key, statusLabel(bucket.key))),
    value: bucket.count,
    series: statusSeries(bucket.key),
  }));
  const subscriptionTotal = summarizeSeries(distribution.map((bucket) => bucket.value)).total;

  // 2026-12-15, founder: an owner with several pharmacies is ONE owner. The
  // owners are the distinct owner accounts among the pharmacies counted in the
  // first tile, from the same rows: no extra read. Shown only when there is one,
  // and a link to the owner list only for a reader who may open it. A count,
  // not money: never in the money face.
  const ownerCount = countOwners(shops);
  const ownerWords =
    ownerCount === 1
      ? t('These pharmacies belong to 1 owner.')
      : t('These pharmacies belong to {count} owners.', { count: formatNumber(ownerCount) });
  // The owners leave out every pharmacy no owner account is linked to yet, so
  // "2 owners" alone would read as covering all of them. When some are left
  // out, a second line under the owner line says how many: never inside its
  // link, because the owner list does not hold them. With no owner at all
  // there is no owner line for it to qualify, and nothing is shown.
  const shopsWithoutOwner = countShopsWithoutOwner(shops);
  const withoutOwnerWords =
    shopsWithoutOwner === 0
      ? undefined
      : shopsWithoutOwner === 1
        ? t('1 pharmacy has no owner account yet.')
        : t('{count} pharmacies have no owner account yet.', { count: formatNumber(shopsWithoutOwner) });

  // Newest first, and only what the registration metadata holds.
  const recent = [...shops]
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .slice(0, 10);

  const days = TREND_DAYS;
  const updatedAt = formatClockTime(nowMs);
  const todayText = formatHumanDate(overview.businessDate, t);

  return (
    <>
      <PageHero
        eyebrow={t('Overview')}
        title={t('Dashboard')}
        lead={t('All pharmacies together — today, {date}.', { date: todayText })}
        meta={
          <span className="admin-hero-chip">
            <Icon name="clock" size={14} />
            {t('Updated {time}', { time: updatedAt })}
          </span>
        }
        actions={
          // A link to this same page: a page that reads the database on every
          // request is fetched again when it is followed, so the figures and
          // the "Updated" time are new. It also works without JavaScript.
          <Link href="/" prefetch={false} className="admin-button" data-variant="ghost">
            <Icon name="refresh" size={18} />
            {t('Refresh')}
          </Link>
        }
      />

      <div className="admin-stack">
        <div className="admin-group">
          <div className="admin-tiles" data-layout="lead">
            <MetricTile
              metric={requireMetric('registered_pharmacies')}
              value={formatNumber(shops.length)}
              icon="store"
              featured
              note={t('Deleted pharmacies are not counted.')}
              after={
                <div className="admin-spark-row">
                  <Sparkline values={registrationPoints.map((point) => point.value)} width={220} height={48} />
                  <span className="admin-spark-caption">
                    {t('{count} new in the last {days} days', {
                      count: formatNumber(registrationSummary.total),
                      days,
                    })}
                  </span>
                </div>
              }
              // Below the tile's own link, so the owner list can have a link of
              // its own (lifted above the stretched tile link).
              footer={
                ownerCount === 0 ? null : (
                  <div className="grid gap-1">
                    <p className="m-0 text-small font-semibold text-richBlack">
                      {permissions.includes('accounts.read') ? (
                        <Link href="/accounts" className="admin-link relative z-[1]">
                          <Icon name="users" size={16} />
                          {ownerWords}
                        </Link>
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          <Icon name="users" size={16} />
                          {ownerWords}
                        </span>
                      )}
                    </p>
                    {withoutOwnerWords === undefined ? null : (
                      <p className="m-0 text-small text-midGray">{withoutOwnerWords}</p>
                    )}
                  </div>
                )
              }
              details={<span lang={fine}>Excluding deleted shops.</span>}
              href="/pharmacies"
              t={t}
            />
            <MetricTile
              metric={requireMetric('active_pharmacies_today')}
              // Round 11 finding 1: withheld under the same verdict as the net
              // figure. A count of 1 beside a withheld amount names the pharmacy
              // whose takings were withheld.
              //
              // ROUND 3 FINDING 4: on the FLOOR verdict only. A count is not a
              // financial aggregate, and gating it on the revision policy as well
              // meant it could never display at all -- while the activity report
              // beside it published the same ten pharmacies. That is
              // over-withholding, which this batch has been caught by before.
              value={countWithheld ? EMPTY_VALUE : formatCount(activeToday)}
              icon="trend-up"
              tone={countWithheld ? 'neutral' : undefined}
              isHidden={countWithheld}
              // A CONSTANT either way, chosen by the same boolean as the value.
              note={
                countWithheld
                  ? t('Shown once 5 or more pharmacies have sold today.')
                  : t('Pharmacies that sold something today.')
              }
              details={
                <span lang={fine}>
                  {countWithheld
                    ? countWithheldReason
                    : 'Distinct pharmacies that recorded a sale on this business date.'}
                </span>
              }
              href="/analytics"
              t={t}
            />
            <MetricTile
              metric={requireMetric('active_subscriptions')}
              value={formatCount(activeSubscriptions)}
              icon="subscriptions"
              note={t('Subscriptions that are running right now.')}
              details={
                <span lang={fine}>
                  Active rows whose paid or grace period is still running. Entitlement is counted
                  separately below.
                </span>
              }
              href="/subscriptions"
              t={t}
            />
            <MetricTile
              metric={requireMetric('trial_subscriptions')}
              value={formatCount(trialSubscriptions)}
              icon="clock"
              tone="info"
              note={t('Accounts on the free trial right now.')}
              details={
                <span lang={fine}>
                  The canonical trialing branch, read from the entitlement snapshots — the only
                  record that holds a trial&apos;s end date.
                </span>
              }
              href="/subscriptions"
              t={t}
            />
            <MetricTile
              metric={requireMetric('accounts_ever_paid')}
              value={formatCount(accountsEverPaid(orders))}
              icon="wallet"
              note={t('Paid at least once. They may not be paying now.')}
              details={
                <span lang={fine}>
                  At least one verified payment order, ever. A past payment, not current access.
                </span>
              }
              href="/payments"
              t={t}
            />
            <MetricTile
              metric={requireMetric('currently_paid_entitlements')}
              value={formatCount(counts.currentlyPaid)}
              icon="shield"
              note={
                grantedNow > 0
                  ? t('Paid-plan features are on. {count} were given free by an admin.', {
                      count: formatCount(grantedNow),
                    })
                  : t('Counted once per owner, however many pharmacies they have.')
              }
              details={
                <span lang={fine}>
                  {'What a device would honour right now. '
                    + formatCount(counts.trialing)
                    + ' trialing, '
                    + formatCount(counts.entitled)
                    + ' entitled in total.'
                    + (grantedNow > 0 ? ' ' + formatCount(grantedNow) + ' by admin grant, unpaid.' : '')}
                </span>
              }
              href="/subscriptions"
              t={t}
            />
            {runRate === null ? null : (
              <MetricTile
                metric={requireMetric('mrr')}
                value={formatMoney(runRate.totalPaisa)}
                icon="coins"
                note={t('What Muthoy expects to earn each month from subscriptions.')}
                details={
                  <span lang={fine}>
                    {formatCount(runRate.countedSubscriptions)
                      + ' priced subscriptions. Muthoy’s own money, not a pharmacy’s takings.'}
                  </span>
                }
                href="/revenue"
                t={t}
              />
            )}
            {/* §6i: the net figure goes through NetSalesCard, which owns both the
                caption and the formatting and verifies the amount's provenance.
                This used to be a StatCard taking a free-form label and a
                caller-formatted string, which is how Gate 5 round 9 rendered gross
                under this very caption — once by laundering the value through an
                identity-shaped call, and once by assigning over the field with a
                property name built as `'net' + 'SalesToday'`. Neither is
                expressible here: there is no caption prop and no value string. */}
            <NetSalesCard
              metricId="pharmacy_sales_net_today"
              amount={stats.netSalesToday}
              withheld={netTodayWithheld}
              // Round 11 finding 1: the composition is WITHHELD with the figure.
              // Gross less refunds IS the net figure, so publishing the two sides
              // under a withheld headline discloses exactly what the floor exists
              // to withhold.
              composition={
                netTodayWithheld
                  // ROUND 3 FINDING 7: the same oracle as the note above. The
                  // composition line blamed too few refunders while the revision
                  // policy was the actual reason, so it moved with the protected
                  // data. One reason, shared with the note.
                  // 2026-12-15: the same sentences, in the reader's language.
                  ? t('All shops · {date} (Asia/Dhaka) · {reason}', {
                    date: stats.day.businessDate,
                    reason: t(withheldReason),
                  })
                  : stats.refundsToday === null
                    // Unreachable: refunds are unread only while the policy
                    // withholds, and that withholds this line too. Stated rather
                    // than cast, because the type is the thing keeping it true.
                    ? t('All shops · {date} (Asia/Dhaka) · {reason}', {
                      date: stats.day.businessDate,
                      reason: t(withheldReason),
                    })
                    // Rule 6: `t` fills the date only, so the two amounts go
                    // into their own named places in the money face.
                    : (
                      <MoneySentence
                        sentence={t('All shops · {date} (Asia/Dhaka) · gross {gross} less refunds {refunds}', {
                          date: stats.day.businessDate,
                        })}
                        amounts={{
                          gross: formatMoney(stats.grossSalesToday),
                          refunds: formatMoney(stats.refundsToday),
                        }}
                      />
                    )
              }
              // LOOK ONLY, from here down. Each sentence is a constant picked by
              // the one boolean the card is already given: it names no side and
              // no count, so it cannot move with the protected data.
              icon="receipt"
              hiddenText={t('Hidden for privacy')}
              lead={
                netTodayWithheld
                  ? t('Not shown yet, to protect the privacy of each pharmacy.')
                  : t('What the pharmacies sold today, after refunds.')
              }
              detailsSummary={t('What counts here?')}
              t={t}
            />
          </div>

          <div className="admin-footnote">
            <p>
              <Icon name="info" size={16} />
              <span>
                {t('Pharmacy sales are what the pharmacies sold, after refunds. They are not the income of Muthoy.')}
                {mayReadMoney
                  ? ''
                  : ' ' + t('Your account is not allowed to see the subscription income of Muthoy.')}
              </span>
            </p>
            <Disclosure summary={t('Technical details')} variant="plain">
              <span lang={fine}>
                Pharmacy takings, net of refunds, on the Dhaka business date — both sides windowed
                the same way. This is what the pharmacies sold, not Muthoy&apos;s own income.
                {mayReadMoney
                  ? ''
                  : ' The subscription run rate is not shown, because this account does not hold the permission for it.'}
              </span>
            </Disclosure>
          </div>
        </div>

        {shops.length === 0 ? (
          // A fresh platform: no demo data ships, so every figure above is a
          // real zero. Say so, and say what will change it.
          <Callout tone="info" title={t('No pharmacy has joined yet')}>
            {t('The numbers on this page will fill in when the first pharmacy registers in the app.')}
          </Callout>
        ) : null}

        <DashboardChecks alerts={alerts} fineLang={fine} t={t} />

        <div className="admin-columns" data-split="1-1">
          <ChartPanel
            heading={'Registrations, last ' + TREND_DAYS + ' days'}
            displayHeading={t('New pharmacies, last {days} days', { days })}
            description={t('How many pharmacies joined each day.')}
            takeaway={
              registrationSummary.total === 1
                ? t('1 new pharmacy in the last {days} days.', { days })
                : registrationSummary.total > 0
                ? t('{count} new pharmacies in the last {days} days.', {
                    count: formatNumber(registrationSummary.total),
                    days,
                  })
                : t('No new pharmacy in the last {days} days.', { days })
            }
            // Small whole daily counts read as spikes on a smooth curve:
            // columns say "this many that day" (2026-12-14 review).
            kind="distribution"
            points={registrationPoints}
            valueLabel={t('New pharmacies')}
            periodLabel={t('Date')}
            emptyMessage={t('No pharmacy has joined yet. This chart will start to fill when the first one registers.')}
            icon="store"
            t={t}
          />
          <ChartPanel
            heading={'Pharmacies active, last ' + TREND_DAYS + ' days'}
            displayHeading={t('Pharmacies selling each day, last {days} days', { days })}
            description={t('How many pharmacies sold something each day.')}
            takeaway={activityTakeaway}
            kind="trend"
            points={activityPoints}
            valueLabel={t('Pharmacies selling')}
            periodLabel={t('Date')}
            withheld={withheldActivityDays}
            withheldNote={
              // How many, and nothing else: the reason is the fixed sentence
              // above the chart.
              withheldActivityDays === 1
                ? t('1 day is hidden.')
                : t('{count} days are hidden.', { count: formatCount(withheldActivityDays) })
            }
            emptyMessage={t('No pharmacy has recorded a sale yet.')}
            icon="trend-up"
            t={t}
          />
        </div>

        <ChartPanel
          heading="Subscriptions by status"
          displayHeading={t('Subscriptions by status')}
          description={t('How many subscriptions are in each state.')}
          takeaway={
            subscriptionTotal === 1
              ? t('1 subscription in total.')
              : subscriptionTotal > 0
              ? t('{count} subscriptions in total.', { count: formatNumber(subscriptionTotal) })
              : t('No subscription has been created yet.')
          }
          kind="share"
          points={distribution}
          valueLabel={t('Subscriptions')}
          periodLabel={t('Status')}
          emptyMessage={t('No subscription has been created yet.')}
          icon="subscriptions"
          t={t}
        />

        <Card
          id="recent"
          title={t('Newest pharmacies')}
          description={t('The most recently registered pharmacies.')}
          icon="pharmacies"
          flush={recent.length > 0}
          action={
            <Link href="/pharmacies" className="admin-link">
              {t('All pharmacies')}
              <Icon name="arrow-right" size={16} />
            </Link>
          }
        >
          {recent.length === 0 ? (
            <EmptyState
              message={t('No pharmacy has registered yet, so there is nothing recent to show.')}
            />
          ) : (
            <TableShell label={t('Newest pharmacies')}>
              <thead>
                <tr>
                  <th scope="col">{t('Pharmacy')}</th>
                  <th scope="col">{t('Plan')}</th>
                  <th scope="col">{t('Billing')}</th>
                  <th scope="col">{t('Registered')}</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((shop) => (
                  <tr key={shop.id}>
                    <th scope="row">
                      {/* A blank name would be an empty link: say so instead. */}
                      <PrimaryCell title={pharmacyName(shop.name, t)} href={'/shops/' + shop.id} />
                    </th>
                    <td>
                      <PlanBadge tier={shop.plan} t={t} />
                    </td>
                    {/* Whether one EXISTS, not which one: the id is the
                        drill-down's business, and the alert above is about
                        absence. */}
                    <td>
                      {shop.billingAccountId === null ? (
                        <StatusBadge label={t('Not set up')} tone="attention" />
                      ) : (
                        <StatusBadge label={t('Ready')} tone="good" />
                      )}
                    </td>
                    <td className="admin-nowrap">{formatHumanDate(shop.createdAt, t)}</td>
                  </tr>
                ))}
              </tbody>
            </TableShell>
          )}
        </Card>
      </div>
    </>
  );
}
