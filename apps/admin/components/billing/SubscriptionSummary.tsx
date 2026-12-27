// The lifted summary at the top of /subscriptions: four plain counts and one
// bar of the access statuses. Look only: it counts the rows the page already
// loaded, and says plainly when that is one page of a longer list.

import { formatNumber } from '@muthoy/utils';
import ChartPanel from '../charts/ChartPanel';
import StatCard from '../StatCard';
import Icon from '../ui/Icon';
import type { Translate } from '../../i18n/translate';
import {
  ACCESS_STATUS_ORDER,
  accessGroupCounts,
  statusCounts,
} from '../../lib/adminBillingPresentation';
import { knownOrHumanized, statusSeries } from '../../lib/adminPresentation';
import type { SubscriptionDetailRow } from '../../lib/adminSubscriptionViews';
import { statusLabel } from '../../lib/adminViews';

interface SubscriptionSummaryProps {
  rows: readonly SubscriptionDetailRow[];
  /** The exact number of subscriptions that match the filters (all pages). */
  total: number;
  hasFilter: boolean;
  /** How many rows on this page need attention (late, or ending soon). */
  attentionCount: number;
  soonDays: number;
  /** The page's one clock reading: a canceled plan still paid up is not "Ended". */
  nowMs: number;
  t: Translate;
}

function scopeSentence(shown: number, total: number, hasFilter: boolean, t: Translate): string {
  if (shown < total) {
    return t('Counted from the {count} subscriptions on this page of the list.', { count: formatNumber(shown) });
  }
  return hasFilter
    ? t('Counted from every subscription that matches these filters.')
    : t('Counted from every subscription on the platform.');
}

export default function SubscriptionSummary({ rows, total, hasFilter, attentionCount, soonDays, nowMs, t }: SubscriptionSummaryProps) {
  const groups = accessGroupCounts(rows, nowMs);
  const points = statusCounts(
    rows.map((row) => row.entitlementStatus),
    ACCESS_STATUS_ORDER,
  ).map(({ status, count }) => ({
    label: t(knownOrHumanized(status, statusLabel(status))),
    value: count,
    series: statusSeries(status),
  }));

  return (
    <>
      <div className="admin-group">
        <div className="admin-tiles">
          <StatCard label={t('On trial')} value={formatNumber(groups.trial)} hint={t('Trying Muthoy free for now.')} />
          <StatCard
            label={t('Paying')}
            value={formatNumber(groups.paying)}
            hint={
              groups.grant > 0
                ? t('Paid plan is on. Plus {count} given free by an admin.', { count: formatNumber(groups.grant) })
                : t('Paid plan is on.')
            }
          />
          <StatCard
            label={t('In extra time')}
            value={formatNumber(groups.extra)}
            hint={t('Payment is late. Paid features stay on for a short time.')}
          />
          <StatCard label={t('Ended')} value={formatNumber(groups.ended)} hint={t('No paid features now.')} />
        </div>
        <div className="admin-footnote">
          <p>
            <Icon name="info" size={16} />
            <span>
              {scopeSentence(rows.length, total, hasFilter, t)}{' '}
              {attentionCount === 0
                ? t('None of them needs attention now.')
                : t('{count} need attention: payment is late, or the plan ends within {days} days. They are marked in the list.', {
                    count: formatNumber(attentionCount),
                    days: soonDays,
                  })}
            </span>
          </p>
        </div>
      </div>

      <ChartPanel
        heading="Access status on this page"
        displayHeading={t('What these pharmacies can use now')}
        description={t('Each subscription by its access status. A status has the same colour on every page.')}
        takeaway={
          rows.length === 0
            ? undefined
            : t('{count} of {total} are paying now.', {
                count: formatNumber(groups.paying),
                total: formatNumber(rows.length),
              })
        }
        kind="share"
        points={points}
        valueLabel={t('Subscriptions')}
        periodLabel={t('Status')}
        emptyMessage={t('No subscription has been created yet.')}
        icon="subscriptions"
        t={t}
      />
    </>
  );
}
