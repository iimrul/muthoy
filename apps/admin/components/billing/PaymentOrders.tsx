// The blocks of /payments (app/payments/page.tsx): the orders table, and what
// each state means. Look only: the rows, their order, `isStaleOpen` and the
// permission-dependent "Stale order" column are decided by the page.

import { formatMoney, formatNumber } from '@muthoy/utils';
import type { ReactNode } from 'react';
import PlanBadge from '../ui/PlanBadge';
import StatusBadge from '../ui/StatusBadge';
import { PrimaryCell, TableShell } from '../ui/Table';
import type { Translate } from '../../i18n/translate';
import { PAYMENT_STATE_ORDER, paymentStateMeaning } from '../../lib/adminBillingPresentation';
import { formatHumanDateTime, knownOrHumanized } from '../../lib/adminPresentation';
import { billingCycleLabel, EMPTY_VALUE, statusLabel, type PaymentOrderSummary } from '../../lib/adminViews';

type FineLang = 'en' | undefined;

/** The plain meaning of every state, as a list of term and sentence. */
export function PaymentStateMeanings({ t }: { t: Translate }) {
  return (
    <dl className="admin-definitions">
      {PAYMENT_STATE_ORDER.map((state) => (
        <div key={state}>
          <dt>
            <StatusBadge status={state} t={t} />
          </dt>
          <dd>{t(paymentStateMeaning(state))}</dd>
        </div>
      ))}
    </dl>
  );
}

function ProviderCell({ row, fineLang, t }: { row: PaymentOrderSummary; fineLang: FineLang; t: Translate }) {
  return (
    <>
      <span className="admin-cell-primary font-normal">
        {row.eventCount === 1
          ? t('1 message')
          : t('{count} messages', { count: formatNumber(row.eventCount) })}
      </span>
      {row.latestEventStatus === null ? null : (
        <span className="admin-cell-sub mt-1 flex flex-wrap items-center gap-1">
          {t('Latest:')} <StatusBadge status={row.latestEventStatus} t={t} />
        </span>
      )}
      <span className="admin-cell-sub" lang={fineLang}>
        {row.provider}
        {row.failureCode === null ? null : ' · ' + row.failureCode}
      </span>
    </>
  );
}

interface PaymentOrdersTableProps {
  orders: readonly PaymentOrderSummary[];
  /** The permission-dependent last column, or null when the reader lacks it. */
  staleColumn: { heading: string; cell: (row: PaymentOrderSummary) => ReactNode } | null;
  canOpenAccounts: boolean;
  fineLang: FineLang;
  t: Translate;
}

export function PaymentOrdersTable({ orders, staleColumn, canOpenAccounts, fineLang, t }: PaymentOrdersTableProps) {
  return (
    <TableShell label={t('Payment orders')}>
      <thead>
        <tr>
          <th scope="col">{t('Account')}</th>
          <th scope="col">{t('Plan')}</th>
          <th scope="col" className="admin-num">{t('Order amount')}</th>
          <th scope="col">{t('Status')}</th>
          <th scope="col">{t('Provider messages')}</th>
          <th scope="col">{t('Created')}</th>
          {staleColumn === null ? null : <th scope="col">{staleColumn.heading}</th>}
        </tr>
      </thead>
      <tbody>
        {orders.map((row) => (
          <tr key={row.id} className={row.isStaleOpen ? 'bg-warningBg' : undefined}>
            <th scope="row">
              <PrimaryCell
                title={row.accountLabel}
                href={canOpenAccounts ? '/accounts/' + row.billingAccountId : undefined}
              />
            </th>
            <td>
              <PlanBadge tier={row.tier} t={t} />
              <span className="admin-cell-sub">{t(knownOrHumanized(row.billingCycle, billingCycleLabel(row.billingCycle)))}</span>
            </td>
            <td className="admin-num font-mono">{formatMoney(row.amountPaisa)}</td>
            <td>
              <StatusBadge status={row.status} t={t} />
              <span className="admin-cell-sub max-w-[16rem]">{t(paymentStateMeaning(row.status))}</span>
              {row.isStaleOpen ? (
                <span className="mt-1 block">
                  <StatusBadge label={t('Time ran out')} tone="attention" icon="clock" />
                </span>
              ) : null}
            </td>
            <td>
              <ProviderCell row={row} fineLang={fineLang} t={t} />
            </td>
            <td className="admin-nowrap">{formatHumanDateTime(row.createdAt, t)}</td>
            {staleColumn === null ? null : <td>{staleColumn.cell(row)}</td>}
          </tr>
        ))}
      </tbody>
    </TableShell>
  );
}

/** "verified" -> the translated word, for the chart's labels. */
export function stateWord(status: string, t: Translate): string {
  return status === '' ? EMPTY_VALUE : t(knownOrHumanized(status, statusLabel(status)));
}
