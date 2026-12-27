import Link from 'next/link';
import ErrorNotice from '../../components/ErrorNotice';
import { FilterForm, Pager } from '../../components/PageParts';
import { ChangeHistory, LifecycleNotice } from '../../components/billing/SubscriptionNotes';
import SubscriptionSummary from '../../components/billing/SubscriptionSummary';
import SubscriptionTable from '../../components/billing/SubscriptionTable';
import Callout from '../../components/ui/Callout';
import Card from '../../components/ui/Card';
import Disclosure from '../../components/ui/Disclosure';
import EmptyState from '../../components/ui/EmptyState';
import Icon from '../../components/ui/Icon';
import PageHero from '../../components/ui/PageHero';
import { formatNumber } from '@muthoy/utils';
import type { Translate } from '../../i18n/translate';
import { auditHistory } from '../../lib/adminAuditStore';
import { requireAdminPermission } from '../../lib/adminAuthz';
import { needsAttention } from '../../lib/adminBillingPresentation';
import { parseListQuery } from '../../lib/adminFilters';
import { getTranslator } from '../../lib/adminLocale';
import { subscriptionsOverview, type SubscriptionsOverview } from '../../lib/adminPlatformQueries';
import { formatClockTime, knownOrHumanized } from '../../lib/adminPresentation';
import { upcomingExpirations } from '../../lib/adminSubscriptionViews';
import { billingCycleLabel, statusLabel, SUBSCRIPTION_STATUSES, tierLabel } from '../../lib/adminViews';
import { toDisplayMessage } from '../../lib/errors';

// Batch 3 §8.3 — Subscriptions.
//
// "Billed amount" is the plan_offerings price for the tier and cycle. It is NOT
// income, a run rate or a charged total, and must not be described as any of
// those (the ledger's interim safety boundary 1). lib/adminLabels.test.ts
// enforces it.
//
// THE NEXT BILLING DATE CARRIES ITS BASIS. A bare date invites the reader to
// assume a charge; for a trial it is the day access stops unless something is
// paid, and for a grace period it is the day access stops outright. So the
// column prints the date AND which field it came from, and a canceled or
// expired row prints an em dash rather than a past `paid_through` that would
// read as an upcoming charge.
//
// RENEWAL HISTORY IS VERIFIED ORDERS ONLY. A created or pending order is a
// renewal somebody started. Counting one would show a pharmacy renewing on a
// day it did not pay.
//
// §8.3(i) — NO LIFECYCLE OVERRIDE EXISTS, AND NONE IS MOCKED UP. Trial
// extension and status override are rendered as a notice with gate E10, not as
// a disabled button: a greyed-out control says "this exists and you may not use
// it", and the truth is that the design was withdrawn. §8.3(ii)'s entitlement
// refresh was removed from the panel entirely in this same batch (E11).
//
// 2026-12-14 redesign: the hero, the lifted summary (components/billing/
// SubscriptionSummary.tsx), the table (SubscriptionTable.tsx) and the two
// notes (SubscriptionNotes.tsx) are look only. The gate, the query, the
// filters, the clock reading and the audit filter below are unchanged.

export const dynamic = 'force-dynamic';

/** §8.3's "upcoming expirations" horizon, the same seven days §8.1 alerts on. */
const UPCOMING_DAYS = 7;

/**
 * The audit actions that are a change to a subscription or its payments.
 *
 * ROUND 14 FINDING 8. These were the PLURAL namespaces only, and the writers
 * emit singular ones too -- `subscription.extend`,
 * `subscription.reconcile_limits`, `payment.expire_stale_order` -- so the real
 * actions were invisible here and the page said nothing had been recorded.
 *
 * Both forms are listed rather than one being renamed, because an action name
 * already written to a durable log cannot be renamed retroactively: a stored
 * `subscription.extend` row has to stay findable.
 */
const SUBSCRIPTION_AUDIT_PREFIXES = [
  'subscriptions.',
  'subscription.',
  'payments.',
  'payment.',
  'accounts.',
  'account.',
] as const;

/**
 * ROUND 14 FINDING 7: the five statuses `billing_subscriptions.status`
 * allows, not the six entitlement ones. `trialing` is not among them -- a
 * trial lives in the entitlement snapshot, which is the only record holding
 * its end date -- so offering it here returned zero rows and zero total.
 */
function statusOptions(t: Translate) {
  return [
    { value: '', label: t('Any status') },
    ...SUBSCRIPTION_STATUSES.map((status) => ({ value: status, label: t(statusLabel(status)) })),
  ];
}

type Result =
  | { ok: true; data: SubscriptionsOverview; nowMs: number }
  | { ok: false; message: string };

async function loadSubscriptions(
  query: Parameters<typeof subscriptionsOverview>[0],
): Promise<Result> {
  try {
    // ONE clock reading, used for the "bills within seven days" summary and
    // every "ends in N days" on the page. The read itself takes no instant:
    // every figure it returns is a stored value or a count, so there is
    // nothing in it for a clock to change.
    const now = new Date();
    return { ok: true, data: await subscriptionsOverview(query), nowMs: now.getTime() };
  } catch (error: unknown) {
    console.error('[admin] subscriptions failed to load:', error);
    return { ok: false, message: toDisplayMessage(error) };
  }
}

/** The params to carry forward in pager links, as plain strings. */
function carriedParams(raw: Record<string, string | string[] | undefined>): Record<string, string> {
  const carried: Record<string, string> = {};
  for (const key of ['status', 'plan', 'cycle', 'pageSize']) {
    const value = raw[key];
    const first = typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined;
    if (first !== undefined && first.length > 0) carried[key] = first;
  }
  return carried;
}

interface SubscriptionsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function SubscriptionsPage({ searchParams }: SubscriptionsPageProps) {
  let session: Awaited<ReturnType<typeof requireAdminPermission>>;
  try {
    session = await requireAdminPermission('subscriptions.read');
  } catch (error: unknown) {
    console.error('[admin] subscriptions denied:', error);
    const { t } = await getTranslator();
    return <ErrorNotice message={toDisplayMessage(error)} t={t} />;
  }

  const { locale, t } = await getTranslator();
  // English fine print on a Bengali page is marked as English.
  const fine = locale === 'bn' ? 'en' : undefined;
  const hero = (
    <PageHero
      eyebrow={t('Business')}
      title={t('Subscriptions')}
      lead={t('Who is on a trial, who pays, and whose plan ends soon.')}
    />
  );

  const raw = await searchParams;
  const parsed = parseListQuery(raw);
  if (!parsed.ok) {
    // A filter that does not parse is reported WITH the reason, and the page
    // still renders its form so the operator can correct it. Nothing is read.
    return (
      <>
        {hero}
        <div className="admin-stack">
          <Card title={t('That filter could not be used')} icon="filter" tone="attention">
            <Callout tone="problem" role="alert" title={t('Nothing was loaded. Change the filter and try again.')}>
              <span lang={fine}>{parsed.message}</span>
            </Callout>
            <FilterForm
              t={t}
              title={t('Filter subscriptions')}
              selects={[{ name: 'status', label: t('Status'), value: '', options: statusOptions(t) }]}
            />
          </Card>
          <LifecycleNotice fineLang={fine} t={t} />
        </div>
      </>
    );
  }

  const query = parsed.query;
  const result = await loadSubscriptions(query);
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

  const { rows, meta, undatedVerifiedOrders, cycles, tiers } = result.data;
  const upcoming = upcomingExpirations(rows, result.nowMs, UPCOMING_DAYS);
  const upcomingIds = new Set(upcoming.map((row) => row.id));
  const attentionCount = rows.filter((row) => needsAttention(row, upcomingIds)).length;
  const hasFilter =
    (query.status ?? '').length > 0
    || (query.plan ?? '').length > 0
    || (query.cycle ?? '').length > 0;
  // Visibility only: each linked page runs its own server gate. A link the
  // reader cannot follow is not offered.
  const canOpenAccounts = session.permissions.includes('accounts.read');
  const canOpenPayments = session.permissions.includes('payments.read');
  const canOpenBilling = session.permissions.includes('revenue.read');

  // §8.3's change history. The actions are matched by PREFIX against the
  // recorded action name, so a new subscription action is included the day it
  // is added rather than the day somebody remembers to list it here.
  // ROUND 11 FINDING 5: the DURABLE log.
  const history = await auditHistory({ actionPrefixes: SUBSCRIPTION_AUDIT_PREFIXES });
  const changes = history.entries.filter((entry) =>
    SUBSCRIPTION_AUDIT_PREFIXES.some((prefix) => entry.action.startsWith(prefix)),
  );

  const emptyMessage = meta.isPastEnd
    ? t('That page is past the end of the list. There are {count} subscriptions in total.', {
        count: formatNumber(meta.total),
      })
    : hasFilter
      ? t('No subscription matches these filters.')
      : t('No subscription has been created yet.');

  return (
    <>
      <PageHero
        eyebrow={t('Business')}
        title={t('Subscriptions')}
        lead={t('Who is on a trial, who pays, and whose plan ends soon.')}
        meta={
          <span className="admin-hero-chip">
            <Icon name="clock" size={14} />
            {t('Updated {time}', { time: formatClockTime(result.nowMs) })}
          </span>
        }
        actions={
          canOpenPayments ? (
            <Link href="/payments" prefetch={false} className="admin-button">
              <Icon name="receipt" size={18} />
              {t('Payment orders')}
            </Link>
          ) : undefined
        }
      />
      <div className="admin-stack">
        <SubscriptionSummary
          rows={rows}
          total={meta.total}
          hasFilter={hasFilter}
          attentionCount={attentionCount}
          soonDays={UPCOMING_DAYS}
          nowMs={result.nowMs}
          t={t}
        />

        {undatedVerifiedOrders > 0 ? (
          <Callout tone="attention" title={t('Some paid orders have no payment time')}>
            <p>
              {t('{count} paid orders have no confirmation time, so they are not in the renewal counts.', {
                count: formatNumber(undatedVerifiedOrders),
              })}
            </p>
            {canOpenBilling ? (
              <p className="mt-1">
                <Link href="/revenue" className="admin-link">
                  {t('See them under billing exceptions')}
                  <Icon name="arrow-right" size={16} />
                </Link>
              </p>
            ) : null}
          </Callout>
        ) : null}

        <Card
          id="subscription-list"
          title={t('All subscriptions')}
          description={t('Soonest date first. Rows that need attention are marked.')}
          icon="subscriptions"
          flush
        >
          <FilterForm
            t={t}
            title={t('Filter subscriptions')}
            selects={[
              { name: 'status', label: t('Status'), value: query.status ?? '', options: statusOptions(t) },
              {
                name: 'plan',
                label: t('Plan'),
                value: query.plan ?? '',
                options: [
                  { value: '', label: t('Any plan') },
                  ...tiers.map((tier) => ({ value: tier, label: t(knownOrHumanized(tier, tierLabel(tier))) })),
                ],
              },
              {
                name: 'cycle',
                label: t('Billing period'),
                value: query.cycle ?? '',
                options: [
                  { value: '', label: t('Any period') },
                  ...cycles.map((cycle) => ({
                    value: cycle,
                    label: t(knownOrHumanized(cycle, billingCycleLabel(cycle))),
                  })),
                ],
              },
            ]}
          />

          {rows.length === 0 ? (
            <EmptyState
              illustration={hasFilter ? 'search' : 'empty'}
              message={emptyMessage}
              action={
                hasFilter || meta.isPastEnd ? (
                  <Link href="/subscriptions" className="admin-button" data-variant="secondary">
                    {t('Show all subscriptions')}
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <>
              <SubscriptionTable
                rows={rows}
                upcomingIds={upcomingIds}
                nowMs={result.nowMs}
                canOpenAccounts={canOpenAccounts}
                t={t}
              />
              {/* The pager's total is EXACT and carries the same filters as the
                  rows. The ordering by next billing date is applied within the
                  page, because that date is a different column per status and no
                  single SQL order expresses it — stated, not hidden. */}
              <Pager meta={meta} params={carriedParams(raw)} noun={t('subscriptions')} t={t} />
            </>
          )}

          <div className="px-5 pb-5 pt-3">
            <Disclosure summary={t('What counts here?')}>
              <p lang={fine}>
                Read-only. The billed amount is the plan price for that tier and cycle. It is not a charged
                total, not a collected sum, and not a figure to read as income.
              </p>
              <p lang={fine} className="mt-2">
                {formatNumber(upcoming.length)} of the {formatNumber(rows.length)} on this page{' '}
                {upcoming.length === 1 ? 'bills' : 'bill'} within {UPCOMING_DAYS} days. The list is sorted by
                next billing date within each page; the filters are applied in the query, so every count is
                the real count.
              </p>
            </Disclosure>
          </div>
        </Card>

        <LifecycleNotice fineLang={fine} t={t} />

        <ChangeHistory entries={changes} unavailable={history.unavailable} fineLang={fine} t={t} />
      </div>
    </>
  );
}
