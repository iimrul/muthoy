// The chart above a report's table. Synchronous server component.
//
// It draws ONLY what the table beside it already prints: the same text rows,
// read back as numbers. An EMPTY cell is a withheld bucket and stays null, so
// it is a gap or an empty track, never a zero. A takeaway about a series with
// anything hidden is one CONSTANT sentence; only a fully visible series gets
// a sentence computed from its values.
//
// The pharmacies' own money report is NOT drawn here: that series may be
// plotted only from its opaque amounts (components/NetSalesTrend.tsx), never
// from text. Its table stands alone. The registration list is a list of
// pharmacies, not a series, so it has no chart either.

import ChartPanel from '../charts/ChartPanel';
import type { Translate } from '../../i18n/translate';
import { summarizeSeries } from '../../lib/adminChartGeometry';
import { formatMonthLabel, planSeries, reportCellNumber } from '../../lib/adminIncomePresentation';
import { formatHumanDate, humanizeKey, knownOrHumanized } from '../../lib/adminPresentation';
import { formatCount, statusLabel } from '../../lib/adminViews';

interface ReportChartProps {
  reportId: string;
  rows: readonly (readonly string[])[];
  t: Translate;
}

function hiddenNote(count: number, t: Translate): string {
  return count === 1 ? t('1 day is hidden.') : t('{count} days are hidden.', { count: formatCount(count) });
}

function ActivityChart({ rows, t }: Omit<ReportChartProps, 'reportId'>) {
  const points = rows.map((row) => ({
    label: formatHumanDate(row[0] ?? '', t),
    value: reportCellNumber(row[1]),
  }));
  const summary = summarizeSeries(points.map((point) => point.value));
  const peakRow = summary.peakIndex === null ? undefined : points[summary.peakIndex];
  const takeaway =
    summary.hiddenCount > 0
      ? t('Days when fewer than 5 pharmacies sold are hidden for privacy.')
      : peakRow === undefined || summary.peak === null || summary.peak === 0
        ? t('No pharmacy sold in this range.')
        : t('Busiest day: {count} pharmacies sold on {date}.', {
            count: formatCount(summary.peak),
            date: peakRow.label,
          });
  return (
    <ChartPanel
      heading="Report pharmacies selling per day"
      displayHeading={t('Pharmacies selling each day')}
      description={t('How many pharmacies sold something each day.')}
      takeaway={takeaway}
      kind="distribution"
      points={points}
      valueLabel={t('Pharmacies selling')}
      periodLabel={t('Date')}
      withheld={summary.hiddenCount}
      withheldNote={hiddenNote(summary.hiddenCount, t)}
      icon="analytics"
      emptyMessage={t('This report has no days in the chosen range.')}
      t={t}
    />
  );
}

function PlanChart({ rows, t }: Omit<ReportChartProps, 'reportId'>) {
  const points = rows.map((row) => ({
    label: t(humanizeKey(row[0] ?? '')),
    value: reportCellNumber(row[1]),
    series: planSeries(row[0] ?? ''),
  }));
  const summary = summarizeSeries(points.map((point) => point.value));
  return (
    <ChartPanel
      heading="Report pharmacies by plan"
      displayHeading={t('Pharmacies by plan')}
      description={t('How the pharmacies are split across the plans.')}
      takeaway={
        summary.hiddenCount > 0
          ? t('Plans with fewer than 5 pharmacies are hidden for privacy.')
          : t('{count} pharmacies in this report.', { count: formatCount(summary.total) })
      }
      kind="share"
      points={points}
      valueLabel={t('Pharmacies')}
      periodLabel={t('Plan')}
      withheld={summary.hiddenCount}
      withheldNote={summary.hiddenCount === 1 ? t('1 plan is hidden.') : t('{count} plans are hidden.', { count: formatCount(summary.hiddenCount) })}
      icon="chart"
      emptyMessage={t('This report has no rows for these filters.')}
      t={t}
    />
  );
}

function SubscriptionChart({ rows, t }: Omit<ReportChartProps, 'reportId'>) {
  const points = rows.map((row) => ({
    label:
      t(humanizeKey(row[0] ?? ''))
      + ' · ' + t(humanizeKey(row[1] ?? ''))
      + ' · ' + t(knownOrHumanized(row[2] ?? '', statusLabel(row[2] ?? ''))),
    value: reportCellNumber(row[3]),
  }));
  const summary = summarizeSeries(points.map((point) => point.value));
  const largest = summary.peakIndex === null ? undefined : points[summary.peakIndex];
  return (
    <ChartPanel
      heading="Report subscriptions by group"
      displayHeading={t('Accounts in each group')}
      description={t('Each group is one plan, one billing cycle and one state.')}
      takeaway={
        summary.hiddenCount > 0
          ? t('Groups with fewer than 5 accounts are hidden for privacy.')
          : largest === undefined || summary.peak === null
            ? undefined
            : t('Largest group: {group}, with {count} accounts.', {
                group: largest.label,
                count: formatCount(summary.peak),
              })
      }
      kind="ranked"
      points={points}
      valueLabel={t('Accounts')}
      periodLabel={t('Group')}
      withheld={summary.hiddenCount}
      withheldNote={summary.hiddenCount === 1 ? t('1 group is hidden.') : t('{count} groups are hidden.', { count: formatCount(summary.hiddenCount) })}
      icon="subscriptions"
      emptyMessage={t('This report has no rows for these filters.')}
      t={t}
    />
  );
}

function CollectedChart({ rows, t }: Omit<ReportChartProps, 'reportId'>) {
  const points = rows.map((row) => ({
    label: formatMonthLabel(row[0] ?? '', t),
    value: reportCellNumber(row[1]),
  }));
  const summary = summarizeSeries(points.map((point) => point.value));
  const best = summary.peakIndex === null ? undefined : points[summary.peakIndex];
  return (
    <ChartPanel
      heading="Report subscription money per month"
      displayHeading={t('Subscription money received each month')}
      description={t('Subscription money received each month, in taka.')}
      takeaway={
        summary.hiddenCount > 0 || best === undefined
          ? undefined
          : t('Best month: {month}.', { month: best.label })
      }
      kind="trend"
      points={points}
      valueLabel={t('Taka received')}
      periodLabel={t('Month')}
      isMoney
      withheld={summary.hiddenCount}
      icon="wallet"
      emptyMessage={t('No payment was completed in this range.')}
      format={(value) => value.toFixed(2)}
      t={t}
    />
  );
}

export default function ReportChart({ reportId, rows, t }: ReportChartProps) {
  if (rows.length === 0) return null;
  switch (reportId) {
    case 'activity_summary':
      return <ActivityChart rows={rows} t={t} />;
    case 'plan_distribution':
      return <PlanChart rows={rows} t={t} />;
    case 'subscriptions':
      return <SubscriptionChart rows={rows} t={t} />;
    case 'subscription_revenue_and_renewals':
      return <CollectedChart rows={rows} t={t} />;
    default:
      return null;
  }
}
