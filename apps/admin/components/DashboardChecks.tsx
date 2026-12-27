// The Dashboard's five checks (Batch 3 §8.1), drawn as one card.
//
// LOOK ONLY. lib/adminDashboard.ts decides what is counted, in which order and
// where each check leads; this file decides how the answers are drawn:
//
//   - a check that found nothing is still LISTED, so "0" reads as checked;
//   - each check has ONE plain sentence: what it means and what to do;
//   - the exact counting rules (`alert.detail`) are together behind one
//     disclosure, word for word, and marked as English in a Bengali page.

import Link from 'next/link';
import type { Translate } from '../i18n/translate';
import {
  BILLING_BOOTSTRAP_HOURS,
  EXPIRY_HORIZON_DAYS,
  type DashboardAlert,
  type DashboardAlertId,
} from '../lib/adminDashboard';
import { formatCount } from '../lib/adminViews';
import Card from './ui/Card';
import Disclosure from './ui/Disclosure';
import Icon, { type IconName } from './ui/Icon';
import StatusBadge from './ui/StatusBadge';

/** How each alert is drawn. The words come from `alertPlain` below. */
const ALERT_ICONS: Readonly<Record<DashboardAlertId, IconName>> = {
  subscriptions_expiring_soon: 'calendar',
  accounts_at_risk: 'wallet',
  shops_without_billing_account: 'store',
  stale_open_payment_orders: 'clock',
  rejected_provider_events: 'message',
};

/**
 * One plain sentence per alert: what it means and what to do about it. The
 * exact counting rule (`alert.detail`) stays available under the list.
 */
function alertPlain(id: DashboardAlertId, t: Translate): string {
  switch (id) {
    case 'subscriptions_expiring_soon':
      return t('Plans that end in the next {days} days. Remind these pharmacies to renew.', {
        days: EXPIRY_HORIZON_DAYS,
      });
    case 'accounts_at_risk':
      return t('Payment is late. These accounts will lose paid features soon.');
    case 'shops_without_billing_account':
      return t('Registered more than {hours} hours ago, but billing is still not set up.', {
        hours: BILLING_BOOTSTRAP_HOURS,
      });
    case 'stale_open_payment_orders':
      return t('Payments that were started but never finished, and their time has run out.');
    case 'rejected_provider_events':
      return t('Payment messages the server could not accept. Each may be a payment that was not counted.');
  }
}

function AlertRow({ alert, t }: { alert: DashboardAlert; t: Translate }) {
  const isRaised = alert.count > 0;
  return (
    // A zero alert is still LISTED — "0 stale payment orders" is a checked
    // fact, and an absent row would read as an unchecked one. Only a non-zero
    // one gets a link, because there is nothing to go and look at otherwise.
    <li className="admin-check" data-raised={isRaised ? 'on' : 'off'}>
      <span className="admin-icon-square" data-tone={isRaised ? 'attention' : 'neutral'}>
        <Icon name={ALERT_ICONS[alert.id]} />
      </span>
      <div className="admin-check-text">
        <p className="admin-check-title">{t(alert.label)}</p>
        <p className="admin-check-plain">{alertPlain(alert.id, t)}</p>
      </div>
      <div className="admin-check-side">
        <span className="admin-check-count">
          <StatusBadge label={formatCount(alert.count)} tone={isRaised ? 'attention' : 'good'} />
        </span>
        {isRaised && alert.href !== null ? (
          <Link href={alert.href} className="admin-link">
            {t('View')}
            <Icon name="arrow-right" size={16} />
          </Link>
        ) : null}
      </div>
    </li>
  );
}

interface DashboardChecksProps {
  /** Every check, raised or clear, in the order lib/adminDashboard.ts returns them. */
  alerts: readonly DashboardAlert[];
  /**
   * `'en'` in a Bengali page: the counting rules stay English, and a screen
   * reader has to be told so. `undefined` in an English page.
   */
  fineLang: 'en' | undefined;
  t: Translate;
}

export default function DashboardChecks({ alerts, fineLang, t }: DashboardChecksProps) {
  const raised = alerts.filter((alert) => alert.count > 0).length;

  return (
    <Card
      id="alerts"
      title={t('Needs your attention')}
      description={t('{count} of {total} checks need attention. A 0 means that check is clear.', {
        count: formatCount(raised),
        total: formatCount(alerts.length),
      })}
      icon="bell"
      tone={raised > 0 ? 'attention' : undefined}
      action={
        raised > 0 ? (
          <StatusBadge label={t('Needs attention')} tone="attention" />
        ) : (
          <StatusBadge label={t('All clear')} tone="good" />
        )
      }
    >
      <ul className="admin-checks">
        {alerts.map((alert) => (
          <AlertRow key={alert.id} alert={alert} t={t} />
        ))}
      </ul>
      <Disclosure summary={t('How each check is counted')}>
        <dl className="admin-definitions">
          {alerts.map((alert) => (
            <div key={alert.id}>
              <dt>{t(alert.label)}</dt>
              <dd lang={fineLang}>{alert.detail}</dd>
            </div>
          ))}
        </dl>
      </Disclosure>
    </Card>
  );
}
