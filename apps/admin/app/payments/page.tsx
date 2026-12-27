import ErrorNotice from '../../components/ErrorNotice';
import ActionButton from '../../components/ActionButton';
import { PaymentOrdersTable, PaymentStateMeanings, stateWord } from '../../components/billing/PaymentOrders';
import ChartPanel from '../../components/charts/ChartPanel';
import StatCard from '../../components/StatCard';
import Callout from '../../components/ui/Callout';
import Card from '../../components/ui/Card';
import Disclosure from '../../components/ui/Disclosure';
import EmptyState from '../../components/ui/EmptyState';
import OutcomeBanner from '../../components/ui/OutcomeBanner';
import PageHero from '../../components/ui/PageHero';
import { formatNumber } from '@muthoy/utils';
import { requireAdminPermission } from '../../lib/adminAuthz';
import { PAYMENT_STATE_ORDER, paymentStateSeries, statusCounts } from '../../lib/adminBillingPresentation';
import { getTranslator } from '../../lib/adminLocale';
import { OUTCOME_SENTENCES, outcomeNote } from '../../lib/adminOutcomes';
import { ADMIN_FORM_PATHS } from '../../lib/adminFormPaths';
import { listPaymentOrderSummaries } from '../../lib/adminQueries';
import { type PaymentOrderSummary } from '../../lib/adminViews';
import { toDisplayMessage } from '../../lib/errors';

export const dynamic = 'force-dynamic';

// "Order amount" is what the payment order was created for. Not revenue, not a
// settled total: an order can be created, expired or failed and still show here.
//
// 2026-12-14 redesign: hero, counts, the state bar and the table's look
// (components/billing/PaymentOrders.tsx) are presentation only. The gate, the
// loader, the outcome reader and the permission-dependent "Stale order" column
// (with its unchanged form) are as before.

const EXPIRED_SUCCESS = 'Payment order marked expired.';

interface PaymentsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function PaymentsPage({ searchParams }: PaymentsPageProps) {
  let session;
  try {
    session = await requireAdminPermission('payments.read');
  } catch (error: unknown) {
    console.error('[admin] payments denied:', error);
    const { t } = await getTranslator();
    return <ErrorNotice message={toDisplayMessage(error)} t={t} />;
  }

  const { locale, t } = await getTranslator();
  const fine = locale === 'bn' ? 'en' : undefined;
  const canOpenSubscriptions = session.permissions.includes('subscriptions.read');
  const canOpenAccounts = session.permissions.includes('accounts.read');
  const hero = (
    <PageHero
      eyebrow={t('Business')}
      title={t('Payment orders')}
      lead={t('Every payment a pharmacy started, newest first.')}
      back={canOpenSubscriptions ? { href: '/subscriptions', label: t('Subscriptions') } : { href: '/', label: t('Dashboard') }}
    />
  );

  let orders: PaymentOrderSummary[];
  try {
    orders = await listPaymentOrderSummaries();
  } catch (error: unknown) {
    console.error('[admin] payments failed to load:', error);
    return (
      <>
        {hero}
        <div className="admin-stack">
          <ErrorNotice message={toDisplayMessage(error)} t={t} />
        </div>
      </>
    );
  }

  // §8.9d, through the one shared reader: `done`, `failed` and the third
  // outcome, applied-but-unrecorded, which must never read as a plain failure.
  const note = outcomeNote(await searchParams, {
    expire: EXPIRED_SUCCESS,
  });

  // isStaleOpen was decided in the query layer, with the instant the rows
  // were read at: a Server Component must be pure, so no clock is read during
  // render. The action re-checks staleness in its own UPDATE guard.
  // Batch 3 §4.3: the EFFECTIVE set, not the role.
  const staleColumn = session.permissions.includes('support.write')
    ? {
        heading: t('Stale order'),
        cell: (row: PaymentOrderSummary) =>
          row.isStaleOpen ? (
            <ActionButton
              action={ADMIN_FORM_PATHS.expireOrder}
              fieldName="orderId"
              fieldValue={row.id}
              label={t('Mark expired')}
              hint={t('Closes this order. It was never paid.')}
            />
          ) : (
            '—'
          ),
      }
    : null;

  const counts = statusCounts(orders.map((order) => order.status), PAYMENT_STATE_ORDER);
  const countOf = (status: string): number => counts.find((entry) => entry.status === status)?.count ?? 0;
  const paid = countOf('verified');
  const open = countOf('created') + countOf('pending');
  // Every stored state lands in one tile, so the three add up to All orders.
  const closed = countOf('failed') + countOf('canceled') + countOf('expired');
  const staleCount = orders.filter((order) => order.isStaleOpen).length;
  const points = counts.map(({ status, count }) => ({
    label: stateWord(status, t),
    value: count,
    series: paymentStateSeries(status),
  }));

  return (
    <>
      {hero}
      <div className="admin-stack">
        {note === null ? null : note === OUTCOME_SENTENCES.failed ? (
          <OutcomeBanner tone="problem" title={t('That did not work')}>
            {t(note)}
          </OutcomeBanner>
        ) : note === OUTCOME_SENTENCES.applied_unrecorded ? (
          <OutcomeBanner tone="problem" title={t('Done, but not written to the log')}>
            {t(note)}
          </OutcomeBanner>
        ) : (
          <OutcomeBanner tone="success" title={t(EXPIRED_SUCCESS)} />
        )}

        <div className="admin-tiles">
          <StatCard label={t('All orders')} value={formatNumber(orders.length)} hint={t('Every order ever started.')} />
          <StatCard label={t('Paid')} value={formatNumber(paid)} hint={t('The payment company confirmed these.')} />
          <StatCard
            label={t('Still open')}
            value={formatNumber(open)}
            hint={
              staleCount > 0
                ? t('{count} of them ran out of time.', { count: formatNumber(staleCount) })
                : t('Started, not finished yet.')
            }
          />
          <StatCard label={t('Not paid')} value={formatNumber(closed)} hint={t('Failed, cancelled, or closed after the time ran out.')} />
        </div>

        <Callout tone="attention" icon="lock" title={t('Online payment is switched off')}>
          <p>{t('No payment company is connected, so no pharmacy can pay online now. The orders here are old records.')}</p>
          <div className="mt-2">
            <Disclosure summary={t('Technical details')} variant="plain">
              <span lang={fine}>
                New subscription payments are retired (W4-10): no provider is active, so no new order can be
                created. These are historical records and any callback still in flight for them is still
                settled by the webhook.
              </span>
            </Disclosure>
          </div>
        </Callout>

        {orders.length === 0 ? (
          <EmptyState message={t('No payment order has been created yet.')} />
        ) : (
          <div className="admin-columns" data-split="2-1">
            <ChartPanel
              heading="Payment orders by state"
              displayHeading={t('Where the orders stand')}
              description={t('Each order by its state. A state has the same colour on every page.')}
              takeaway={t('{count} of {total} orders were paid.', {
                count: formatNumber(paid),
                total: formatNumber(orders.length),
              })}
              kind="share"
              points={points}
              valueLabel={t('Payment orders')}
              periodLabel={t('Status')}
              emptyMessage={t('No payment order has been created yet.')}
              icon="receipt"
              t={t}
            />
            <Card title={t('What each state means')} icon="info">
              <PaymentStateMeanings t={t} />
            </Card>
          </div>
        )}

        {orders.length === 0 ? null : (
          <Card
            id="payment-orders"
            title={t('All payment orders')}
            description={t('Newest first. The amount is what the order was for, not money received.')}
            icon="receipt"
            flush
          >
            <PaymentOrdersTable
              orders={orders}
              staleColumn={staleColumn}
              canOpenAccounts={canOpenAccounts}
              fineLang={fine}
              t={t}
            />
            <div className="px-5 pb-5 pt-3">
              <Disclosure summary={t('What counts here?')}>
                <p lang={fine}>
                  Read-only, newest first. Every order ever created, including expired and failed ones — the
                  amount is what the order was for, not a settled total.
                </p>
              </Disclosure>
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
