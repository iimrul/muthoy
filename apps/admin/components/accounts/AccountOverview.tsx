// The first two questions on one owner account, answered from what the page
// already loaded (no read of its own):
//   1. "What can this owner use right now?" — the plan and status ON RECORD
//      (the entitlement snapshot the shop's phone also reads), in plain words
//      with a badge. The plan belongs to the owner's account and covers every
//      one of the owner's pharmacies, so the question is about the owner;
//   2. "Until when?" — a timeline drawn on the server: today, the trial end or
//      the paid-until date, and the end of the 7 days of extra time.
// It states dates; it does not re-derive the entitlement verdict (that rule
// lives in the database, lib/adminViews.ts explains why).

import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import KeyValueList from '../ui/KeyValueList';
import PlanBadge from '../ui/PlanBadge';
import StatusBadge from '../ui/StatusBadge';
import type { Translate } from '../../i18n/translate';
import { calendarDaysFrom, toMs, type PeriodSegment } from '../../lib/adminAccountsPresentation';
import { formatHumanDate } from '../../lib/adminPresentation';
import {
  formatCount,
  type AccountSummary,
  type EntitlementRow,
  type SubscriptionRow,
} from '../../lib/adminViews';
import PeriodBar, { type PeriodLegendItem } from './PeriodBar';

interface AccountOverviewProps {
  account: AccountSummary;
  entitlement: EntitlementRow | null;
  /** Newest first; the first one supplies the start of the paid period. */
  subscriptions: readonly SubscriptionRow[];
  nowMs: number;
  fineLang: string | undefined;
  t: Translate;
}

/** One plain sentence per status on record. Unknown keys get the "not set up" line. */
function statusSentence(status: string, t: Translate): string {
  switch (status) {
    case 'active':
      return t('The paid plan is on.');
    case 'trialing':
      return t('The free trial is running.');
    case 'past_due':
      return t('The payment is late. The plan is still on for now.');
    case 'grace':
      return t('The paid days are over. The extra time is running.');
    case 'canceled':
      return t('The plan was cancelled.');
    case 'expired':
      return t('The plan has ended.');
    default:
      return t('No plan has been set up for this owner yet.');
  }
}

/** "12 days left", "ends today", "ended 3 days ago" — a date fact in words. */
export function daysLeftSentence(days: number | null, t: Translate): string | null {
  if (days === null) return null;
  if (days > 1) return t('{count} days left.', { count: days });
  if (days === 1) return t('Ends tomorrow.');
  if (days === 0) return t('Ends today.');
  return t('Ended {count} days ago.', { count: -days });
}

function NowCard({ account, entitlement, fineLang, t }: AccountOverviewProps) {
  return (
    <Card
      icon="shield"
      title={t('What can this owner use right now?')}
      action={<StatusBadge status={account.status} t={t} />}
    >
      <div className="grid gap-4">
        <p className="m-0 flex flex-wrap items-center gap-3 text-body text-richBlack">
          <PlanBadge tier={account.tier} t={t} />
          <span>{statusSentence(account.status, t)}</span>
        </p>
        <KeyValueList
          items={[
            { id: 'shops', label: t('Pharmacies'), value: formatCount(account.shopCount) },
            { id: 'people', label: t('People using it'), value: formatCount(account.activeMemberCount) },
            {
              id: 'checked',
              label: t('Last checked by the shop’s phone'),
              value: formatHumanDate(entitlement?.verifiedAt ?? null, t),
            },
            { id: 'joined', label: t('Account opened'), value: formatHumanDate(account.createdAt, t) },
          ]}
        />
        <Disclosure summary={t('What counts here?')}>
          <p className="m-0" lang={fineLang}>
            Plan and status come from the entitlement snapshot the device also reads.
          </p>
        </Disclosure>
      </div>
    </Card>
  );
}

interface PeriodFacts {
  segments: PeriodSegment[];
  legend: PeriodLegendItem[];
  endMs: number;
  endLabel: string;
}

/** The segments and legend of the "Until when?" bar, or null when no date is on record. */
function periodFacts(props: AccountOverviewProps): PeriodFacts | null {
  const { entitlement, subscriptions, nowMs, t } = props;
  if (entitlement === null) return null;
  const today: PeriodLegendItem = { id: 'today', kind: 'today', label: t('Today'), value: formatHumanDate(new Date(nowMs).toISOString(), t) };

  if (entitlement.status === 'trialing') {
    const trialEnd = toMs(entitlement.trialEndsAt);
    if (trialEnd === null) return null;
    return {
      segments: [{ id: 'trial', kind: 'trial', fromMs: Math.min(nowMs, toMs(props.account.createdAt) ?? nowMs), toMs: trialEnd }],
      legend: [today, { id: 'trial', kind: 'trial', label: t('Free trial ends'), value: formatHumanDate(entitlement.trialEndsAt, t) }],
      endMs: trialEnd,
      endLabel: t('Free trial ends'),
    };
  }

  const paid = toMs(entitlement.paidThrough);
  if (paid === null) return null;
  const extra = toMs(entitlement.graceEndsAt);
  const started = toMs(subscriptions[0]?.startsAt) ?? Math.min(nowMs, paid);
  const segments: PeriodSegment[] = [{ id: 'paid', kind: 'new', fromMs: Math.min(started, paid), toMs: paid }];
  const legend: PeriodLegendItem[] = [today, { id: 'paid', kind: 'new', label: t('Paid until'), value: formatHumanDate(entitlement.paidThrough, t) }];
  if (extra !== null && extra >= paid) {
    segments.push({ id: 'extra', kind: 'extra', fromMs: paid, toMs: extra });
    legend.push({ id: 'extra', kind: 'extra', label: t('Extra time until'), value: formatHumanDate(entitlement.graceEndsAt, t) });
  }
  return { segments, legend, endMs: paid, endLabel: t('Paid until') };
}

function UntilCard(props: AccountOverviewProps) {
  const { nowMs, t } = props;
  const facts = periodFacts(props);
  const daysLeft = facts === null ? null : daysLeftSentence(calendarDaysFrom(nowMs, facts.endMs), t);

  return (
    <Card icon="calendar" title={t('Until when?')}>
      {facts === null ? (
        <p className="m-0 text-body text-midGray">{t('No end date is recorded for this owner yet.')}</p>
      ) : (
        <div className="grid gap-4">
          {daysLeft === null ? null : (
            <div>
              <p className="m-0 text-small text-midGray">{facts.endLabel}</p>
              <p className="m-0 font-sans text-2xl font-semibold tabular-nums text-richBlack">{daysLeft}</p>
            </div>
          )}
          <PeriodBar
            nowMs={nowMs}
            segments={facts.segments}
            summary={facts.legend.map((item) => item.label + ': ' + item.value).join('. ')}
            legend={facts.legend}
          />
          <p className="m-0 text-small text-midGray">
            {t('Extra time is the 7 days after the paid days end.')}
          </p>
        </div>
      )}
    </Card>
  );
}

export default function AccountOverview(props: AccountOverviewProps) {
  return (
    <div className="admin-columns" data-split="1-1">
      <NowCard {...props} />
      <UntilCard {...props} />
    </div>
  );
}
