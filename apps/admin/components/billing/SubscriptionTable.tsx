// The subscriptions table (app/subscriptions/page.tsx). Look only: the rows,
// their order and every value come from lib/adminPlatformQueries.ts
// `subscriptionsOverview`; this file decides how a reader meets them.
//
// Every relative time ("ends in 3 days") is computed from the page's ONE clock
// reading (`nowMs`), never from a second one, so the table and the summary
// above it cannot disagree.

import { formatMoney, formatNumber } from '@muthoy/utils';
import Meter from '../charts/Meter';
import PlanBadge from '../ui/PlanBadge';
import StatusBadge from '../ui/StatusBadge';
import { PrimaryCell, TableShell } from '../ui/Table';
import type { Translate } from '../../i18n/translate';
import { needsAttention, timeLeft, timeLeftMeter, type TimeLeft } from '../../lib/adminBillingPresentation';
import { formatHumanDate, knownOrHumanized } from '../../lib/adminPresentation';
import { nextBillingBasisLabel, type SubscriptionDetailRow } from '../../lib/adminSubscriptionViews';
import { billingCycleLabel, EMPTY_VALUE } from '../../lib/adminViews';

/** Within this many days a running plan is drawn as "needs attention". */
const SOON_DAYS = 7;

interface SubscriptionTableProps {
  rows: readonly SubscriptionDetailRow[];
  /** Ids of the rows whose date falls within the "upcoming" horizon. */
  upcomingIds: ReadonlySet<string>;
  nowMs: number;
  /** Whether the reader may open an account page; otherwise the name is plain text. */
  canOpenAccounts: boolean;
  t: Translate;
}

function timeLeftWords(left: TimeLeft, t: Translate): string {
  if (left.kind === 'ends') {
    if (left.days === 0) return t('Ends within a day');
    return left.days === 1 ? t('Ends in 1 day') : t('Ends in {count} days', { count: formatNumber(left.days) });
  }
  if (left.kind === 'ended') {
    if (left.days === 0) return t('Ended within the last day');
    return left.days === 1 ? t('Ended 1 day ago') : t('Ended {count} days ago', { count: formatNumber(left.days) });
  }
  return EMPTY_VALUE;
}

function TimeLeftCell({ row, nowMs, isFlagged, t }: { row: SubscriptionDetailRow; nowMs: number; isFlagged: boolean; t: Translate }) {
  const left = timeLeft(row, nowMs);
  const meter = timeLeftMeter(row, left);
  const words = timeLeftWords(left, t);

  return (
    <div className="flex min-w-[10rem] flex-col gap-1.5">
      <span className="font-medium">{words}</span>
      {meter === null ? null : (
        <Meter
          value={meter.value}
          max={meter.max}
          label={t('{left} of {total} days left in this cycle', {
            left: formatNumber(meter.value),
            total: formatNumber(meter.max),
          })}
          tone={left.days <= SOON_DAYS ? 'attention' : 'good'}
        />
      )}
      {isFlagged ? <StatusBadge label={t('Needs attention')} tone="attention" /> : null}
    </div>
  );
}

function NextBillingCell({ row, t }: { row: SubscriptionDetailRow; t: Translate }) {
  const extra: string[] = [];
  if (row.nextBilling.basis !== 'paid_through' && row.paidThrough.length > 0) {
    extra.push(t('Paid through {date}', { date: formatHumanDate(row.paidThrough, t) }));
  }
  if (row.nextBilling.basis !== 'grace_ends_at' && row.graceEndsAt !== null) {
    extra.push(t('Extra time until {date}', { date: formatHumanDate(row.graceEndsAt, t) }));
  }

  return (
    <>
      <span className="admin-cell-primary admin-nowrap font-normal">
        {row.nextBilling.on === null ? EMPTY_VALUE : formatHumanDate(row.nextBilling.on, t)}
      </span>
      <span className="admin-cell-sub">{t(nextBillingBasisLabel(row.nextBilling.basis))}</span>
      {extra.map((line) => (
        <span key={line} className="admin-cell-sub admin-nowrap">
          {line}
        </span>
      ))}
    </>
  );
}

function SubscriptionRow({ row, upcomingIds, nowMs, canOpenAccounts, t }: Omit<SubscriptionTableProps, 'rows'> & { row: SubscriptionDetailRow }) {
  const isFlagged = needsAttention(row, upcomingIds);
  const accessDiffers = row.entitlementStatus !== row.status;

  return (
    <tr data-attention={isFlagged ? 'on' : undefined} className={isFlagged ? 'bg-warningBg' : undefined}>
      <th scope="row">
        <PrimaryCell
          title={row.accountLabel}
          href={canOpenAccounts ? '/accounts/' + row.billingAccountId : undefined}
          sub={t('Started {date}', { date: formatHumanDate(row.startsAt, t) })}
        />
      </th>
      <td>
        <PlanBadge tier={row.tier} t={t} />
        <span className="admin-cell-sub">{t(knownOrHumanized(row.billingCycle, billingCycleLabel(row.billingCycle)))}</span>
      </td>
      <td>
        <StatusBadge status={row.status} t={t} />
        {accessDiffers ? (
          <span className="admin-cell-sub mt-1 flex flex-wrap items-center gap-1">
            {t('Access now:')} <StatusBadge status={row.entitlementStatus} t={t} />
          </span>
        ) : null}
      </td>
      <td>
        <TimeLeftCell row={row} nowMs={nowMs} isFlagged={isFlagged} t={t} />
      </td>
      <td>
        <NextBillingCell row={row} t={t} />
      </td>
      <td className="admin-num font-mono">
        {row.billedAmountPaisa === null ? (
          <span className="font-sans">{t('No charge')}</span>
        ) : (
          formatMoney(row.billedAmountPaisa)
        )}
      </td>
      <td className="admin-num">
        {row.latestRenewal === null ? (
          EMPTY_VALUE
        ) : (
          <>
            <span className="admin-cell-primary font-normal">{formatNumber(row.renewalCount)}</span>
            <span className="admin-cell-sub admin-nowrap">
              {t('latest {date}', { date: formatHumanDate(row.latestRenewal.verifiedAt, t) })}
            </span>
          </>
        )}
      </td>
    </tr>
  );
}

export default function SubscriptionTable({ rows, upcomingIds, nowMs, canOpenAccounts, t }: SubscriptionTableProps) {
  return (
    <TableShell label={t('Subscriptions')}>
      <thead>
        <tr>
          <th scope="col">{t('Account')}</th>
          <th scope="col">{t('Plan')}</th>
          <th scope="col">{t('Status')}</th>
          <th scope="col">{t('Time left')}</th>
          <th scope="col">{t('Next billing')}</th>
          <th scope="col" className="admin-num">{t('Billed amount')}</th>
          <th scope="col" className="admin-num">{t('Renewals')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <SubscriptionRow
            key={row.id}
            row={row}
            upcomingIds={upcomingIds}
            nowMs={nowMs}
            canOpenAccounts={canOpenAccounts}
            t={t}
          />
        ))}
      </tbody>
    </TableShell>
  );
}
