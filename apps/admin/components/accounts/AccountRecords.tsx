// The records behind one owner account, from what the page already loaded:
// the shops on it, the plan history (as a timeline, newest first), the people
// with access (counted by role, never listed by id), and the ids for whoever
// needs them, behind "Technical details". A synchronous server component.

import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import EmptyState from '../ui/EmptyState';
import KeyValueList from '../ui/KeyValueList';
import PlanBadge from '../ui/PlanBadge';
import StatusBadge from '../ui/StatusBadge';
import { PrimaryCell, TableShell } from '../ui/Table';
import Timeline from '../ui/Timeline';
import type { Translate } from '../../i18n/translate';
import { formatHumanDate, knownOrHumanized, statusTone } from '../../lib/adminPresentation';
import {
  billingCycleLabel,
  formatCount,
  isAdminGrantCycle,
  statusLabel,
  tierLabel,
  type MembershipRow,
  type ShopRow,
  type SubscriptionRow,
} from '../../lib/adminViews';

interface AccountRecordsProps {
  accountId: string;
  primaryShopId: string;
  shops: readonly ShopRow[];
  subscriptions: readonly SubscriptionRow[];
  memberships: readonly MembershipRow[];
  fineLang: string | undefined;
  t: Translate;
}

function ShopsCard({ shops, t }: AccountRecordsProps) {
  if (shops.length === 0) {
    return (
      <Card icon="store" title={t('Shops on this account')}>
        <EmptyState message={t('No shop is linked to this owner.')} />
      </Card>
    );
  }
  return (
    <Card icon="store" title={t('Shops on this account')} flush>
      <TableShell label={t('Shops on this account')}>
        <thead>
          <tr>
            <th scope="col">{t('Pharmacy')}</th>
            <th scope="col">{t('Plan')}</th>
            <th scope="col">{t('Shop access')}</th>
            <th scope="col">{t('Registered')}</th>
          </tr>
        </thead>
        <tbody>
          {shops.map((shop) => (
            <tr key={shop.id}>
              <th scope="row">
                <PrimaryCell title={shop.name} sub={shop.phone} href={`/shops/${shop.id}`} />
              </th>
              <td><PlanBadge tier={shop.plan} t={t} /></td>
              <td><StatusBadge status={shop.commercialStatus} t={t} /></td>
              <td className="admin-nowrap">{formatHumanDate(shop.createdAt, t)}</td>
            </tr>
          ))}
        </tbody>
      </TableShell>
    </Card>
  );
}

function historyTitle(row: SubscriptionRow, t: Translate): string {
  const plan = t(tierLabel(row.tier));
  return isAdminGrantCycle(row.billingCycle) || row.provider === 'admin_grant'
    ? t('{plan}, given by an admin', { plan })
    : t('{plan}, paid online', { plan });
}

function HistoryCard({ subscriptions, fineLang, t }: AccountRecordsProps) {
  return (
    <Card icon="clock" title={t('Plan history')} description={t('Newest first.')}>
      {subscriptions.length === 0 ? (
        <EmptyState message={t('No paid plan has ever been given or bought.')} />
      ) : (
        <div className="grid gap-4">
          <Timeline
            label={t('Plan history')}
            items={subscriptions.map((row) => ({
              id: row.id,
              title: historyTitle(row, t),
              time: t('From {date}', { date: formatHumanDate(row.startsAt, t) }),
              tone: statusTone(row.status),
              body: (
                <span className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={row.status} t={t} />
                  <span>{t('Paid until {date}', { date: formatHumanDate(row.paidThrough, t) })}</span>
                  {row.graceEndsAt === null ? null : (
                    <span>{t('Extra time until {date}', { date: formatHumanDate(row.graceEndsAt, t) })}</span>
                  )}
                </span>
              ),
            }))}
          />
          <Disclosure summary={t('Technical details')}>
            <ul className="m-0 grid gap-1 p-0 text-small">
              {subscriptions.map((row) => (
                <li key={row.id} className="list-none"><span lang={fineLang}>
                  <code>{row.id}</code> · {knownOrHumanized(row.status, statusLabel(row.status))} ·{' '}
                  {billingCycleLabel(row.billingCycle)} · {row.provider}</span>
                </li>
              ))}
            </ul>
          </Disclosure>
        </div>
      )}
    </Card>
  );
}

function PeopleCard({ memberships, fineLang, t }: AccountRecordsProps) {
  const active = memberships.filter((row) => row.isActive);
  const countOf = (role: string) => active.filter((row) => row.role === role).length;
  const known = countOf('owner') + countOf('manager') + countOf('staff');

  return (
    <Card icon="users" title={t('People with access')}>
      {memberships.length === 0 ? (
        <EmptyState message={t('Nobody has access yet.')} />
      ) : (
        <div className="grid gap-4">
          <KeyValueList
            items={[
              { id: 'owner', label: t('Owner'), value: formatCount(countOf('owner')) },
              { id: 'manager', label: t('Manager'), value: formatCount(countOf('manager')) },
              { id: 'staff', label: t('Staff'), value: formatCount(countOf('staff')) },
              { id: 'paused', label: t('Paused'), value: formatCount(memberships.length - active.length) },
              ...(active.length > known
                ? [{ id: 'other', label: t('Other roles'), value: formatCount(active.length - known) }]
                : []),
            ]}
          />
          <Disclosure summary={t('Technical details')}>
            <ul className="m-0 grid gap-1 p-0 text-small">
              {memberships.map((row) => (
                <li key={row.id} className="list-none"><span lang={fineLang}>
                  <code>{row.id}</code> · {row.role} · {row.isActive ? 'active' : 'inactive'} · since{' '}
                  {formatHumanDate(row.createdAt)}</span>
                </li>
              ))}
            </ul>
          </Disclosure>
        </div>
      )}
    </Card>
  );
}

export default function AccountRecords(props: AccountRecordsProps) {
  const { accountId, primaryShopId, fineLang, t } = props;
  return (
    <>
      <ShopsCard {...props} />
      <div className="admin-columns" data-split="2-1">
        <HistoryCard {...props} />
        <PeopleCard {...props} />
      </div>
      <Disclosure summary={t('Technical details')}>
        <KeyValueList
          columns={1}
          items={[
            { id: 'account', label: t('Account ID'), value: <span lang={fineLang}><code>{accountId}</code></span> },
            { id: 'shop', label: t('Main shop ID'), value: <span lang={fineLang}><code>{primaryShopId}</code></span> },
          ]}
        />
      </Disclosure>
    </>
  );
}
