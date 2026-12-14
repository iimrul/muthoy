// The six reports as cards to pick from. Synchronous server component.
//
// Each card is a plain link to `/reports?reportId=…`, so choosing a report
// needs no script and no form, and the filters that do not fit the chosen
// report are never sent. The list and its order come from
// ADMIN_REPORT_DEFINITIONS; only the friendly name, the plain sentence and the
// picture are added here.

import Link from 'next/link';
import type { Translate } from '../../i18n/translate';
import { requireMetric } from '../../lib/adminMetrics';
import { ADMIN_REPORT_DEFINITIONS, type ReportDefinition } from '../../lib/adminReports';
import Card from '../ui/Card';
import Icon, { type IconName } from '../ui/Icon';

type ReportId = ReportDefinition['id'];

interface ReportWords {
  title: string;
  plain: string;
  icon: IconName;
}

/** The friendly name, one plain sentence and a picture for each report. */
export function reportWords(id: ReportId, t: Translate): ReportWords {
  switch (id) {
    case 'pharmacy_registrations':
      return { title: t('New pharmacies'), plain: t('Who registered, and when.'), icon: 'store' };
    case 'subscriptions':
      return {
        title: t('Subscriptions by plan and state'),
        plain: t('How many accounts are on each plan, cycle and state.'),
        icon: 'subscriptions',
      };
    case 'subscription_revenue_and_renewals':
      return {
        title: t(requireMetric('collected_subscription_payments_trend').label),
        plain: t('Subscription money received each month.'),
        icon: 'wallet',
      };
    case 'plan_distribution':
      return {
        title: t('Pharmacies by plan'),
        plain: t('How many pharmacies are on each plan right now.'),
        icon: 'chart',
      };
    case 'activity_summary':
      return {
        title: t('Daily activity'),
        plain: t('How many pharmacies sold, and how many joined, each day.'),
        icon: 'analytics',
      };
    case 'refund_net_pharmacy_sales':
      return {
        title: t(requireMetric('pharmacy_sales_net').label),
        plain: t('What the pharmacies sold each month, after refunds. Not Muthoy’s money.'),
        icon: 'receipt',
      };
  }
}

interface ReportPickerProps {
  /** The chosen report id from the address, or '' when none is chosen. */
  current: string;
  t: Translate;
}

export default function ReportPicker({ current, t }: ReportPickerProps) {
  return (
    <Card
      id="choose-report"
      icon="reports"
      title={t('Choose a report')}
      description={t('Every report adds pharmacies together. None shows one pharmacy’s sales, customers or medicines.')}
    >
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {ADMIN_REPORT_DEFINITIONS.map((entry) => {
          const words = reportWords(entry.id, t);
          const isCurrent = entry.id === current;
          return (
            <li key={entry.id} className="min-w-0">
              <Link
                href={'/reports?reportId=' + entry.id}
                prefetch={false}
                aria-current={isCurrent ? 'page' : undefined}
                className={
                  'admin-lift flex h-full min-h-[44px] items-start gap-3 rounded-2xl border p-4 '
                  + (isCurrent
                    ? 'border-brand-green bg-brand-softGreen'
                    : 'border-black/10 bg-white hover:border-brand-green')
                }
              >
                <span className="admin-icon-square">
                  <Icon name={words.icon} />
                </span>
                <span className="grid min-w-0 gap-1">
                  <span className="font-semibold text-richBlack">{words.title}</span>
                  <span className="text-sm text-midGray">{words.plain}</span>
                </span>
                {isCurrent ? (
                  <span className="ml-auto text-brand-deepGreen">
                    <Icon name="check" size={18} title={t('Chosen')} />
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
