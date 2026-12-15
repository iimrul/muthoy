import Link from 'next/link';
import { formatNumber } from '@muthoy/utils';
import ErrorNotice from '../../components/ErrorNotice';
import { EmptyState, Pager } from '../../components/PageParts';
import PharmacyFilters from '../../components/pharmacies/PharmacyFilters';
import PharmacyListTable from '../../components/pharmacies/PharmacyListTable';
import Callout from '../../components/ui/Callout';
import Card from '../../components/ui/Card';
import Disclosure from '../../components/ui/Disclosure';
import Icon from '../../components/ui/Icon';
import PageHero from '../../components/ui/PageHero';
import { requireAdminPermission } from '../../lib/adminAuthz';
import { parseListQuery } from '../../lib/adminFilters';
import { getTranslator } from '../../lib/adminLocale';
import { hasListFilter } from '../../lib/adminPharmacyPresentation';
import {
  listShopDistricts,
  listShopsPage,
  type ShopListPage,
} from '../../lib/adminPlatformQueries';
import { toDisplayMessage } from '../../lib/errors';

// Batch 3 §8.2 — Pharmacy Management.
//
// SEARCH, FILTERS, SORT AND PAGING ARE ALL PUSHED INTO THE QUERY. None of it
// happens in JavaScript after the rows arrive, and that is not a performance
// preference — a filter applied after a `.range()` would page over the wrong
// set, and the pager's total would describe a different list from the one on
// screen.
//
// THE COUNT IS EXACT, and it is taken with the SAME predicate as the rows
// (lib/adminPlatformQueries.ts). An operator reads "123 pharmacies" as a fact.
//
// EVERY FILTERED VIEW HAS A URL. The form is a GET form and the pager is a set
// of links, so a view can be bookmarked, sent to the founder, and re-read by a
// test. `parseListQuery` runs the SHARED schema over the search params, and a
// malformed one is reported rather than thrown — a stale bookmark is not a
// server fault.
//
// 2026-12-14 redesign: the same reads and the same form fields, drawn as a
// directory — the filters in one card, the list in the next, plan and access
// as badges, human dates. The rows, the components and the words live in
// components/pharmacies/.

export const dynamic = 'force-dynamic';

type PharmaciesResult =
  | { ok: true; page: ShopListPage; districts: readonly string[]; nowMs: number }
  | { ok: false; message: string };

async function loadPharmacies(
  query: Parameters<typeof listShopsPage>[0],
): Promise<PharmaciesResult> {
  try {
    const nowMs = Date.now();
    const [page, districts] = await Promise.all([listShopsPage(query), listShopDistricts()]);
    return { ok: true, page, districts, nowMs };
  } catch (error: unknown) {
    console.error('[admin] the pharmacy list failed to load:', error);
    return { ok: false, message: toDisplayMessage(error) };
  }
}

const CARRIED_KEYS = ['search', 'district', 'plan', 'status', 'sort', 'pageSize', 'from', 'to'] as const;

/** The params to carry forward in pager links, as plain strings. */
function carriedParams(raw: Record<string, string | string[] | undefined>): Record<string, string> {
  const carried: Record<string, string> = {};
  for (const key of CARRIED_KEYS) {
    const value = raw[key];
    const first = typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined;
    if (first !== undefined && first.length > 0) carried[key] = first;
  }
  return carried;
}

/** The first value of a raw param, for echoing a link that did not parse. */
function rawText(raw: Record<string, string | string[] | undefined>, key: string): string {
  const value = raw[key];
  const first = typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined;
  return (first ?? '').slice(0, 120);
}

interface PharmaciesPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function PharmaciesPage({ searchParams }: PharmaciesPageProps) {
  // W4-06: authorization FIRST. The denial happens before the query, not after
  // it, so a forbidden role never reaches the service-role client.
  let permissions: readonly string[];
  try {
    const session = await requireAdminPermission('shops.read');
    permissions = session.permissions;
  } catch (error: unknown) {
    console.error('[admin] pharmacy list denied:', error);
    const { t } = await getTranslator();
    return (
      <>
        <PageHero eyebrow={t('Business')} title={t('Pharmacies')} />
        <div className="admin-stack">
          <ErrorNotice message={toDisplayMessage(error)} t={t} />
        </div>
      </>
    );
  }

  const { locale, t } = await getTranslator();
  const fine = locale === 'bn' ? 'en' : undefined;
  const hero = (lead?: string) => (
    <PageHero
      eyebrow={t('Business')}
      title={t('Pharmacies')}
      lead={lead}
      actions={
        permissions.includes('accounts.read') ? (
          <Link href="/accounts" className="admin-button" data-variant="ghost">
            <Icon name="users" size={18} />
            {t('Owners')}
          </Link>
        ) : null
      }
    />
  );

  const raw = await searchParams;
  const parsed = parseListQuery(raw);
  if (!parsed.ok) {
    // A filter that does not parse is reported, and the page still renders its
    // form — with what was typed — so the operator can correct it. No business
    // read happens on this path, so the district list is not offered here.
    return (
      <>
        {hero()}
        <div className="admin-stack">
          <Card title={t('Find a pharmacy')} icon="search">
            <Callout tone="problem" role="alert" title={t('This link has a filter that cannot be used.')}>
              {t('Change it below, or start again with no filters.')}{' '}
              <span lang={fine}>{parsed.message}</span>
            </Callout>
            <PharmacyFilters
              values={{
                search: rawText(raw, 'search'),
                district: '',
                plan: '',
                status: '',
                sort: 'registered_desc',
                from: '',
                to: '',
              }}
              districts={[]}
              t={t}
            />
          </Card>
        </div>
      </>
    );
  }

  const query = parsed.query;
  const result = await loadPharmacies(query);
  if (!result.ok) {
    return (
      <>
        {hero()}
        <div className="admin-stack">
          <ErrorNotice message={result.message} t={t} />
        </div>
      </>
    );
  }

  const { rows, meta } = result.page;
  const filtered = hasListFilter(query);
  const params = carriedParams(raw);
  const total = formatNumber(meta.total);
  const firstPageParams = new URLSearchParams(params).toString();

  return (
    <>
      {hero(t('Every pharmacy registered on Muthoy. Open one to see its plan, people and support history.'))}
      <div className="admin-stack">
        <Card
          title={t('Find a pharmacy')}
          description={t('Search by name, in Bangla or English letters, or by phone number.')}
          icon="search"
        >
          <PharmacyFilters
            values={{
              search: query.search ?? '',
              district: query.district ?? '',
              plan: query.plan ?? '',
              status: query.status ?? '',
              sort: query.sort ?? 'registered_desc',
              from: query.from ?? '',
              to: query.to ?? '',
            }}
            districts={result.districts}
            hidden={query.pageSize === undefined ? {} : { pageSize: String(query.pageSize) }}
            t={t}
          />
        </Card>

        <Card
          id="pharmacy-list"
          title={
            filtered
              ? meta.total === 1
                ? t('1 pharmacy matches')
                : t('{count} pharmacies match', { count: total })
              : meta.total === 1
                ? t('1 pharmacy in total')
                : t('{count} pharmacies in total', { count: total })
          }
          description={t('Click a row to open that pharmacy. Nothing can be changed on this page.')}
          icon="pharmacies"
          flush={rows.length > 0}
        >
          {rows.length > 0 ? (
            <>
              <PharmacyListTable
                rows={rows}
                nowMs={result.nowMs}
                mayOpenOwner={permissions.includes('accounts.read')}
                t={t}
              />
              <Pager meta={meta} params={params} noun={t('pharmacies')} t={t} />
            </>
          ) : meta.isPastEnd ? (
            <EmptyState
              illustration="search"
              message={t('Nothing on this page. The list has {count} pharmacies.', { count: total })}
              action={
                <Link href={'?' + firstPageParams} className="admin-button" data-variant="secondary">
                  {t('Go to the first page')}
                </Link>
              }
            />
          ) : filtered ? (
            <EmptyState
              illustration="search"
              message={t('No pharmacy matches your search. Try fewer filters.')}
              action={
                <Link href="?" className="admin-button" data-variant="secondary">
                  {t('Clear all filters')}
                </Link>
              }
            />
          ) : (
            <EmptyState
              message={t('No pharmacy has joined yet. One will show up here as soon as it registers.')}
            />
          )}
          <div className={rows.length > 0 ? 'px-5 pb-4' : undefined}>
            <Disclosure summary={t('What counts here?')} variant="plain">
              <p lang={fine}>
                Search covers the pharmacy name, its Latin-script name and its phone number. The
                filters are applied in the query, so every count is the real count. &quot;Last update
                received&quot; is the last change that synced from the pharmacy&apos;s phone, not the
                last time somebody opened the app.
              </p>
            </Disclosure>
          </div>
        </Card>
      </div>
    </>
  );
}
