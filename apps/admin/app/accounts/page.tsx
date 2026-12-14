import Link from 'next/link';
import { daysLeftSentence } from '../../components/accounts/AccountOverview';
import ChartPanel from '../../components/charts/ChartPanel';
import ErrorNotice from '../../components/ErrorNotice';
import StatCard from '../../components/StatCard';
import Card from '../../components/ui/Card';
import EmptyState from '../../components/ui/EmptyState';
import { FilterActions, FilterBar, FilterField, LinkTabs } from '../../components/ui/FilterBar';
import Icon from '../../components/ui/Icon';
import PageHero from '../../components/ui/PageHero';
import PlanBadge from '../../components/ui/PlanBadge';
import StatusBadge from '../../components/ui/StatusBadge';
import { PrimaryCell, TableShell } from '../../components/ui/Table';
import type { Translate } from '../../i18n/translate';
import {
  ENDING_SOON_DAYS,
  calendarDaysFrom,
  countListViews,
  filterAccountList,
  readListSearch,
  readListView,
  toMs,
  type AccountListView,
} from '../../lib/adminAccountsPresentation';
import { requireAdminPermission } from '../../lib/adminAuthz';
import { getTranslator } from '../../lib/adminLocale';
import { formatHumanDate } from '../../lib/adminPresentation';
import { listAccountSummaries } from '../../lib/adminQueries';
import { EMPTY_VALUE, formatCount, type AccountSummary } from '../../lib/adminViews';
import { toDisplayMessage } from '../../lib/errors';

// Read on every request: a newly registered account must appear without a
// redeploy.
export const dynamic = 'force-dynamic';

// Not in the navigation on purpose (the role matrix pins eleven entries): this
// page is reached from Pharmacies and Subscriptions, and links back to them.

interface AccountsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** The view and search as a query string, so a tab keeps the search and the other way round. */
function listHref(view: AccountListView, search: string): string {
  const query = new URLSearchParams();
  if (view !== 'all') query.set('view', view);
  if (search !== '') query.set('q', search);
  const text = query.toString();
  return text === '' ? '?' : '?' + text;
}

/** The whole list and the page's ONE clock, read together (no Date.now() in a render). */
async function loadAccounts(): Promise<{ accounts: AccountSummary[]; nowMs: number }> {
  const accounts = await listAccountSummaries();
  return { accounts, nowMs: Date.now() };
}

function AccountsTable({ rows, nowMs, mayWrite, t }: {
  rows: readonly AccountSummary[];
  nowMs: number;
  mayWrite: boolean;
  t: Translate;
}) {
  return (
    <TableShell label={t('Owner accounts')}>
      <thead>
        <tr>
          <th scope="col">{t('Owner’s main shop')}</th>
          <th scope="col">{t('Plan')}</th>
          <th scope="col">{t('Status')}</th>
          <th scope="col">{t('Works until')}</th>
          <th scope="col">{t('Joined')}</th>
          {mayWrite ? <th scope="col"><span className="sr-only">{t('Actions')}</span></th> : null}
        </tr>
      </thead>
      <tbody>
        {rows.map((account) => {
          const left = daysLeftSentence(calendarDaysFrom(nowMs, toMs(account.accessEndsAt)), t);
          return (
            <tr key={account.id}>
              <th scope="row">
                <PrimaryCell
                  title={account.primaryShopName === EMPTY_VALUE ? t('Account without a shop name') : account.primaryShopName}
                  sub={t('Shops: {shops} · People: {people}', {
                    shops: formatCount(account.shopCount),
                    people: formatCount(account.activeMemberCount),
                  })}
                  href={`/accounts/${account.id}`}
                />
              </th>
              <td><PlanBadge tier={account.tier} t={t} /></td>
              <td><StatusBadge status={account.status} t={t} /></td>
              <td className="admin-nowrap">
                {formatHumanDate(account.accessEndsAt, t)}
                {left === null ? null : <span className="admin-cell-sub">{left}</span>}
              </td>
              <td className="admin-nowrap">{formatHumanDate(account.createdAt, t)}</td>
              {mayWrite ? (
                <td className="admin-nowrap">
                  <Link href={`/accounts/${account.id}#give-plan`} className="admin-link">
                    {t('Give or extend plan')}
                    <Icon name="arrow-right" size={16} />
                  </Link>
                </td>
              ) : null}
            </tr>
          );
        })}
      </tbody>
    </TableShell>
  );
}

export default async function AccountsPage({ searchParams }: AccountsPageProps) {
  // Authorization FIRST, server-side, before any query runs.
  let session;
  try {
    session = await requireAdminPermission('accounts.read');
  } catch (error: unknown) {
    console.error('[admin] accounts denied:', error);
    const { t } = await getTranslator();
    return <ErrorNotice message={toDisplayMessage(error)} t={t} />;
  }

  const { t } = await getTranslator();
  const hero = (
    <PageHero
      eyebrow={t('Business')}
      title={t('Owner accounts and plans')}
      lead={t('One line for each shop owner. Open one to see their plan or give more days.')}
      back={{ href: '/pharmacies', label: t('Pharmacies') }}
      actions={
        <Link href="/subscriptions" className="admin-button" data-variant="ghost">
          <Icon name="subscriptions" size={18} />
          {t('Subscriptions')}
        </Link>
      }
    />
  );

  let loaded: { accounts: AccountSummary[]; nowMs: number };
  try {
    loaded = await loadAccounts();
  } catch (error: unknown) {
    console.error('[admin] accounts failed to load:', error);
    return (
      <>
        {hero}
        <div className="admin-stack">
          <ErrorNotice message={toDisplayMessage(error)} t={t} />
        </div>
      </>
    );
  }
  const { accounts, nowMs } = loaded;
  const raw = await searchParams;
  const view = readListView(raw.view);
  const search = readListSearch(raw.q);
  const counts = countListViews(accounts, nowMs);
  const rows = filterAccountList(accounts, view, search, nowMs);
  const paid = counts.pro + counts.ultra;
  const mayWrite = session.permissions.includes('subscriptions.write');

  if (accounts.length === 0) {
    return (
      <>
        {hero}
        <div className="admin-stack">
          <EmptyState
            message={t('No owner has an account yet. One appears as soon as a pharmacy registers.')}
            action={<Link href="/pharmacies" className="admin-button" data-variant="secondary">{t('Pharmacies')}</Link>}
          />
        </div>
      </>
    );
  }

  const tabs: { view: AccountListView; label: string }[] = [
    { view: 'all', label: t('All') },
    { view: 'ending', label: t('Ending soon') },
    { view: 'free', label: t('Free') },
    { view: 'pro', label: t('Pro') },
    { view: 'ultra', label: t('Ultra') },
  ];

  return (
    <>
      {hero}
      <div className="admin-stack">
        <div className="admin-tiles">
          <StatCard label={t('Owner accounts')} value={formatCount(counts.all)} hint={t('One for each owner.')} />
          <StatCard label={t('On a paid plan')} value={formatCount(paid)} hint={t('Pro or Ultra.')} />
          <StatCard label={t('On the free plan')} value={formatCount(counts.free)} hint={t('No paid plan right now.')} />
          <StatCard
            label={t('Ending soon')}
            value={formatCount(counts.ending)}
            hint={t('Last day within {days} days.', { days: ENDING_SOON_DAYS })}
          />
        </div>
        <ChartPanel
          heading="Owner accounts by plan"
          displayHeading={t('Plans across all owners')}
          description={t('Each owner’s plan on record.')}
          takeaway={t('{paid} of {total} owners are on a paid plan.', { paid, total: counts.all })}
          kind="share"
          points={[
            { label: t('Free'), value: counts.free, series: 0 },
            { label: t('Pro'), value: counts.pro, series: 1 },
            { label: t('Ultra'), value: counts.ultra, series: 4 },
          ]}
          valueLabel={t('Owner accounts')}
          periodLabel={t('Plan')}
          emptyMessage={t('No owner has an account yet.')}
          icon="chart"
          t={t}
        />
        <Card
          title={t('All owner accounts')}
          description={t('Showing {shown} of {total} accounts.', { shown: rows.length, total: counts.all })}
          flush
        >
          <div className="grid gap-3 px-5 pb-4 sm:px-6">
            <LinkTabs
              label={t('Show accounts')}
              tabs={tabs.map((tab) => ({
                href: listHref(tab.view, search),
                label: tab.label,
                isCurrent: tab.view === view,
                count: formatCount(counts[tab.view]),
              }))}
            />
            <FilterBar label={t('Search owner accounts')} hidden={view === 'all' ? {} : { view }}>
              <FilterField label={t('Search')} wide>
                <input type="search" name="q" defaultValue={search} maxLength={120} placeholder={t('Main shop name')} />
              </FilterField>
              <FilterActions t={t} clearHref={listHref(view, '')} />
            </FilterBar>
          </div>
          {rows.length === 0 ? (
            <EmptyState
              illustration="search"
              message={t('No account matches this view.')}
              action={<Link href="?" className="admin-button" data-variant="secondary">{t('Show all')}</Link>}
            />
          ) : (
            <AccountsTable rows={rows} nowMs={nowMs} mayWrite={mayWrite} t={t} />
          )}
        </Card>
      </div>
    </>
  );
}
