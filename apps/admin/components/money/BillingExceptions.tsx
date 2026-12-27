// The five billing checks of the subscription-income page, as a checklist.
//
// LOOK ONLY. Which checks exist, how each is counted and the exact English
// sentence for a raised one all stay in app/revenue/page.tsx; this component
// receives the finished list and draws it. Every check is always listed: a
// zero is a checked fact, and an absent row would read as an unchecked one.

import Link from 'next/link';
import type { Translate } from '../../i18n/translate';
import { formatCount } from '../../lib/adminViews';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import Icon, { type IconName } from '../ui/Icon';
import StatusBadge from '../ui/StatusBadge';

export type BillingCheckId =
  | 'verified_no_timestamp'
  | 'verified_no_subscription'
  | 'event_no_order'
  | 'rejected_event'
  | 'failed_order';

export interface BillingCheck {
  id: BillingCheckId;
  count: number;
  /** The exact English sentence for a raised check (technical fine print). */
  detail: string;
}

const CHECK_ICONS: Readonly<Record<BillingCheckId, IconName>> = {
  verified_no_timestamp: 'calendar',
  verified_no_subscription: 'wallet',
  event_no_order: 'message',
  rejected_event: 'x',
  failed_order: 'alert',
};

/** The checks about payment ORDERS, which the payments page lists row by row. */
const ON_PAYMENTS_PAGE: ReadonlySet<BillingCheckId> = new Set<BillingCheckId>([
  'verified_no_timestamp',
  'verified_no_subscription',
  'failed_order',
]);

function checkTitle(id: BillingCheckId, t: Translate): string {
  switch (id) {
    case 'verified_no_timestamp':
      return t('Paid, but with no payment date');
    case 'verified_no_subscription':
      return t('Paid, but no plan was given');
    case 'event_no_order':
      return t('Payment message with no matching payment');
    case 'rejected_event':
      return t('Payment message the server refused');
    case 'failed_order':
      return t('Failed payments');
  }
}

function checkPlain(id: BillingCheckId, t: Translate): string {
  switch (id) {
    case 'verified_no_timestamp':
      return t('Money arrived, but the date is missing, so it is left out of the monthly chart.');
    case 'verified_no_subscription':
      return t('Money arrived and no plan was switched on for it. Check these first.');
    case 'event_no_order':
      return t('The payment service sent a message about a payment Muthoy does not know.');
    case 'rejected_event':
      return t('The server did not accept a payment message, so it was not applied.');
    case 'failed_order':
      return t('Payments that were started and did not go through.');
  }
}

interface BillingExceptionsProps {
  checks: readonly BillingCheck[];
  /** The fixed English rule for every check, shown inside the disclosure. */
  rule: string;
  fineLang: 'en' | undefined;
  t: Translate;
}

export default function BillingExceptions({ checks, rule, fineLang, t }: BillingExceptionsProps) {
  const raised = checks.filter((check) => check.count > 0);

  return (
    <Card
      id="exceptions"
      icon="shield"
      tone={raised.length > 0 ? 'attention' : undefined}
      title={t('Billing checks')}
      description={t('{count} of {total} checks need attention. A 0 means that check is clear.', {
        count: formatCount(raised.length),
        total: formatCount(checks.length),
      })}
      action={
        raised.length > 0 ? (
          <StatusBadge label={t('Needs attention')} tone="attention" />
        ) : (
          <StatusBadge label={t('All clear')} tone="good" />
        )
      }
    >
      <ul className="admin-checks">
        {checks.map((check) => {
          const isRaised = check.count > 0;
          return (
            <li key={check.id} className="admin-check" data-raised={isRaised ? 'on' : 'off'}>
              <span className="admin-icon-square" data-tone={isRaised ? 'attention' : 'neutral'}>
                <Icon name={CHECK_ICONS[check.id]} />
              </span>
              <div className="admin-check-text">
                <p className="admin-check-title">{checkTitle(check.id, t)}</p>
                <p className="admin-check-plain">{checkPlain(check.id, t)}</p>
              </div>
              <div className="admin-check-side">
                <span className="admin-check-count">
                  <StatusBadge label={formatCount(check.count)} tone={isRaised ? 'attention' : 'good'} />
                </span>
                {isRaised && ON_PAYMENTS_PAGE.has(check.id) ? (
                  <Link href="/payments" className="admin-link">
                    {t('View')}
                    <Icon name="arrow-right" size={16} />
                  </Link>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <Disclosure summary={t('How each check is counted')}>
        {raised.length === 0 ? null : (
          <ul className="mb-3 grid gap-1 text-sm">
            {raised.map((check) => (
              <li key={check.id}>
                <span lang={fineLang}>{check.detail}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm" lang={fineLang}>
          {rule}
        </p>
      </Disclosure>
    </Card>
  );
}
