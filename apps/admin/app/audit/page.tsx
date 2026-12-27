import Link from 'next/link';
import AuditSourceNotice from '../../components/AuditSourceNotice';
import ChartPanel from '../../components/charts/ChartPanel';
import ErrorNotice from '../../components/ErrorNotice';
import { FilterForm, Pager } from '../../components/PageParts';
import AuditEntryTable from '../../components/support/AuditEntryTable';
import ShopAuditCard, { type ShopAuditView } from '../../components/support/ShopAuditCard';
import Callout from '../../components/ui/Callout';
import Card from '../../components/ui/Card';
import Disclosure from '../../components/ui/Disclosure';
import EmptyState from '../../components/ui/EmptyState';
import Icon from '../../components/ui/Icon';
import PageHero from '../../components/ui/PageHero';
import {
  auditFamilyWord,
  auditOutcomeCounts,
  auditOutcomeSeries,
  auditOutcomeWord,
} from '../../lib/adminAuditPresentation';
import { auditHistory, AUDIT_READ_LIMIT } from '../../lib/adminAuditStore';
import {
  auditActionNamespaces,
  auditActors,
  AUDIT_OUTCOMES,
  filterAuditEntries,
  sliceAuditEntries,
} from '../../lib/adminAuditViews';
import { requireAnyAdminPermission } from '../../lib/adminAuthz';
import {
  dhakaDayAfterIso,
  dhakaDayStartIso,
  pageMeta,
  parseListQuery,
  rangeSpec,
} from '../../lib/adminFilters';
import { getTranslator } from '../../lib/adminLocale';
import { shopAuditPage } from '../../lib/adminPlatformQueries';
import { formatCount, isUuid } from '../../lib/adminViews';
import { toDisplayMessage } from '../../lib/errors';

// Batch 3 §8.9 — Audit Logs, in TWO views, because Volume 5 requires both and
// they have different subjects.
//
// (a) THE PLATFORM ADMIN AUDIT. Who did what in this panel: actor, action,
//     target, outcome, timestamp and the redacted context — with failed and
//     DENIED operations included, which is the half that matters most. Filters
//     on actor, action, outcome and date, plus free text and paging.
//
// (b) THE PER-SHOP `audit_logs` VIEW. One pharmacy's own internal history,
//     gated on `shop_audit.read` (super_admin and support only, per Volume 5's
//     "support/debugging use only"), scoped to one validated shop id,
//     read-only and newest first. §3.5 revokes every privilege on that table
//     from `service_role` and grants back SELECT alone, so read-only is
//     enforced by the database rather than by this page.
//
// THIS VIEW IS NOT THE DURABLE RECORD, AND SAYS SO. The Postgres audit table
// ships in migration 35 and is NOT applied to any hosted project, so (a) reads
// this instance's ring buffer. The record of account is the structured stderr
// line. Claiming otherwise would be the one thing an audit page must not do.

export const dynamic = 'force-dynamic';

/**
 * The export URL, carrying the filters this view is showing.
 *
 * Round 11 finding 6. Built from the raw params rather than from the parsed
 * query so the file matches the SCREEN: a param the page ignored must not
 * silently widen the download.
 */
function auditExportHref(raw: Record<string, string | string[] | undefined>): string {
  const params = new URLSearchParams();
  const carry: readonly [string, string][] = [
    ['actor', 'district'],
    ['outcome', 'status'],
    ['action', 'action'],
    ['from', 'from'],
    ['to', 'to'],
    ['search', 'search'],
  ];
  for (const [exportKey, pageKey] of carry) {
    const value = firstParam(raw, pageKey);
    if (value.length > 0) params.set(exportKey, value);
  }
  const query = params.toString();
  return '/api/audit/export' + (query.length > 0 ? '?' + query : '');
}

/** The params to carry forward in pager links, as plain strings. */
function carriedParams(raw: Record<string, string | string[] | undefined>): Record<string, string> {
  const carried: Record<string, string> = {};
  for (const key of ['search', 'district', 'status', 'action', 'from', 'to', 'pageSize', 'shop']) {
    const value = raw[key];
    const first = typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined;
    if (first !== undefined && first.length > 0) carried[key] = first;
  }
  return carried;
}

function firstParam(raw: Record<string, string | string[] | undefined>, key: string): string {
  const value = raw[key];
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[0] ?? '';
  return '';
}

type ShopAuditResult = ShopAuditView;

/**
 * The per-shop view, read only when a shop id was actually asked for.
 *
 * The permission is checked BEFORE the id is validated and before any read, so
 * a caller without `shop_audit.read` cannot learn whether a shop id is
 * well-formed — let alone whether it exists — from the shape of the refusal.
 */
async function loadShopAudit(
  shopParam: string,
  permissions: readonly string[],
  query: Parameters<typeof shopAuditPage>[1],
): Promise<ShopAuditResult> {
  if (shopParam.length === 0) return { state: 'absent' };
  if (!permissions.includes('shop_audit.read')) return { state: 'forbidden' };
  if (!isUuid(shopParam)) return { state: 'invalid' };

  try {
    return { state: 'ok', page: await shopAuditPage(shopParam, query), shopId: shopParam };
  } catch (error: unknown) {
    console.error('[admin] shop audit failed to load:', error);
    return { state: 'failed', message: toDisplayMessage(error) };
  }
}

interface AuditPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AuditPage({ searchParams }: AuditPageProps) {
  // ROUND 13 FINDING 7: EITHER permission admits the session, and each
  // SECTION is then gated on its own.
  //
  // This required `audit.read` before anything else, and `support` does not
  // hold it -- it holds `shop_audit.read`, for ONE pharmacy's log. So the role
  // the §4.2 matrix grants the per-shop view could never reach it: a real
  // Support session asking for `/audit?shop=<uuid>` was refused outright and
  // issued zero reads. Not a widening: a caller holding neither is still
  // refused, and the platform table below still requires `audit.read`.
  let permissions: readonly string[];
  try {
    const session = await requireAnyAdminPermission(['audit.read', 'shop_audit.read']);
    permissions = session.permissions;
  } catch (error: unknown) {
    console.error('[admin] audit denied:', error);
    const { t } = await getTranslator();
    return <ErrorNotice message={toDisplayMessage(error)} t={t} />;
  }
  const mayReadPlatformAudit = permissions.includes('audit.read');
  const { locale, t } = await getTranslator();
  const fine = locale === 'bn' ? 'en' : undefined;
  // The page's ONE clock: every "2 hr ago" on it is measured from here.
  const now = new Date();
  const hero = (
    <PageHero
      eyebrow={t('Control')}
      title={t('Activity log')}
      lead={t('Who did what in this panel, newest first. Refused and failed tries are kept too.')}
    />
  );

  const raw = await searchParams;
  // The shared schema bounds `page`, `pageSize`, `search`, `action` and the
  // date range. `action` is its own field because action names are dotted
  // namespaces and the `plan` field this used to borrow rejects a dot — which
  // made every generated option except `login` unusable (Gate 5 finding 6).
  // The actor and outcome filters ride on the schema's spare bounded text
  // fields; both carry values that came from the entries themselves and are
  // matched EXACTLY, so neither reaches a query or a pattern — the platform
  // view is in memory.
  const parsed = parseListQuery(raw);
  if (!parsed.ok) {
    return (
      <>
        {hero}
        <div className="admin-stack">
          <Callout tone="problem" role="alert" title={t('These filters could not be used.')}>
            <p lang={fine}>{parsed.message}</p>
          </Callout>
          <Card title={t('Filters')}>
            <FilterForm
              t={t}
              search={{ value: '', label: t('Search'), placeholder: t('Name, action or target') }}
            />
          </Card>
        </div>
      </>
    );
  }

  const query = parsed.query;
  // ROUND 11 FINDING 5: the DURABLE log, with the in-process ring only as a
  // clearly-stated fallback. This page used to read the ring and nothing else,
  // so the history it showed was whatever this process had done since it
  // started -- a different answer on every instance, and none after a restart.
  const actorFilter = firstParam(raw, 'district');
  const outcomeFilter = firstParam(raw, 'status');
  // Its OWN schema field, because action names carry dots (Gate 5 finding 6).
  const actionFilter = query.action ?? '';

  // ROUND 12 FINDING 6: the filters go into the QUERY, so the 500-row bound
  // applies to the MATCHES. Filtering a bounded sample made an actor whose
  // last activity was older than the most recent 500 entries look as though
  // it had none. The free-text search stays in memory and is stated as
  // searching the loaded page.
  // NOT READ AT ALL without `audit.read`. Round 13 finding 7 opened this page
  // to `shop_audit.read` as well, and reading the platform log and then hiding
  // it would hand every row to a role that may not have them -- the refusal
  // has to come before the query, not before the render.
  const history = !mayReadPlatformAudit
    ? { entries: [], durable: true, unavailable: null }
    : await auditHistory({
    filter: {
      actor: actorFilter,
      action: actionFilter,
      outcome: outcomeFilter,
      fromIso: query.from === undefined ? undefined : dhakaDayStartIso(query.from),
      toExclusiveIso:
        query.to === undefined ? undefined : dhakaDayAfterIso(query.to),
    },
  });
  const entries = history.entries;

  const matched = filterAuditEntries(entries, {
    actor: actorFilter,
    action: actionFilter,
    outcome: outcomeFilter,
    from: query.from,
    to: query.to,
    search: query.search,
  });

  const range = rangeSpec(query);
  const slice = sliceAuditEntries(matched, range.from, range.to);
  const meta = pageMeta(range, slice.total);
  const hasFilter =
    actorFilter.length > 0
    || actionFilter.length > 0
    || outcomeFilter.length > 0
    || (query.search ?? '').length > 0
    || query.from !== undefined
    || query.to !== undefined;

  const shopParam = firstParam(raw, 'shop');
  const shopAudit = await loadShopAudit(shopParam, permissions, query);

  const outcomePoints = auditOutcomeCounts(matched).map((entry) => ({
    label: auditOutcomeWord(entry.outcome, t).text,
    value: entry.count,
    series: auditOutcomeSeries(entry.outcome),
  }));
  const refusedOrFailed = matched.filter((entry) => entry.outcome !== 'success').length;

  return (
    <>
      {permissions.includes('audit.export') ? (
        <PageHero
          eyebrow={t('Control')}
          title={t('Activity log')}
          lead={t('Who did what in this panel, newest first. Refused and failed tries are kept too.')}
          actions={
            <a href={auditExportHref(raw)} className="admin-button">
              <Icon name="download" size={18} />
              {t('Download as CSV')}
            </a>
          }
          meta={
            <span className="admin-hero-chip">
              <Icon name="shield" size={14} />
              {t('Downloads are recorded in this log too.')}
            </span>
          }
        />
      ) : (
        hero
      )}
      <div className="admin-stack">
        {!mayReadPlatformAudit ? (
          <Callout tone="info" role="status" title={t('Your role can open one pharmacy’s log only.')}>
            <Disclosure summary={t('Technical details')} variant="plain">
              <p lang={fine}>
                Your admin role holds the per-pharmacy audit view below, not the platform-wide admin audit.
                Nothing platform-wide was read for this page.
              </p>
            </Disclosure>
          </Callout>
        ) : (
          <>
            {/* ROUND 11 FINDING 5: which SOURCE answered, stated either way.
                The page reads the durable table first, so the warning appears
                only when that read failed -- and then it appears, rather than
                the volatile view passing itself off as the history. */}
            <Card
              id="activity"
              icon="audit"
              title={t('Recorded actions')}
              description={t('Sign-ins, refusals and every change an admin made.')}
              flush={slice.entries.length > 0}
            >
              <div className={slice.entries.length > 0 ? 'grid gap-4 px-5 pb-4 sm:px-6' : 'grid gap-4'}>
                <AuditSourceNotice unavailable={history.unavailable} t={t} />
                {history.unavailable === null ? (
                  <p lang={fine} className="admin-field-hint">
                    Up to {AUDIT_READ_LIMIT} entries are read, newest first.
                  </p>
                ) : (
                  <p lang={fine} className="admin-field-hint">
                    <strong>This view is not the record.</strong> The durable record is the structured line written
                    to stderr, kept by the host platform&apos;s log retention.
                  </p>
                )}
                <FilterForm
                  t={t}
                  title={t('Filter the activity log')}
                  search={{
                    value: query.search ?? '',
                    label: t('Search'),
                    placeholder: t('Name, action or target'),
                  }}
                  selects={[
                    {
                      // Carried on `district` because that is the shared
                      // schema's spare bounded text field. Labelled "Who" for
                      // the operator; the mapping is stated here rather than
                      // by adding a field to a schema four other pages parse.
                      name: 'district',
                      label: t('Who'),
                      value: actorFilter,
                      options: [
                        { value: '', label: t('Any actor') },
                        ...auditActors(entries).map((actor) => ({ value: actor, label: actor })),
                      ],
                    },
                    {
                      name: 'action',
                      label: t('What happened'),
                      value: actionFilter,
                      options: [
                        { value: '', label: t('Any action') },
                        ...auditActionNamespaces(entries).map((namespace) => ({
                          value: namespace,
                          label: auditFamilyWord(namespace, t).text,
                        })),
                      ],
                    },
                    {
                      name: 'status',
                      label: t('Result'),
                      value: outcomeFilter,
                      options: [
                        { value: '', label: t('Any outcome') },
                        ...AUDIT_OUTCOMES.map((outcome) => ({
                          value: outcome,
                          label: auditOutcomeWord(outcome, t).text,
                        })),
                      ],
                    },
                  ]}
                  range={{ from: query.from ?? '', to: query.to ?? '' }}
                />
              </div>
              {slice.entries.length === 0 ? (
                hasFilter ? (
                  <EmptyState
                    illustration="search"
                    message={t('Nothing recorded matches these filters.')}
                    action={
                      <Link href="/audit" className="admin-button" data-variant="secondary">
                        {t('Show everything')}
                      </Link>
                    }
                  >
                    <Disclosure summary={t('Technical details')} variant="plain">
                      <p lang={fine}>
                        No recorded action matches these filters. {formatCount(entries.length)} entries are held by
                        this instance in total.
                      </p>
                    </Disclosure>
                  </EmptyState>
                ) : (
                  <EmptyState
                    illustration="clear"
                    message={t('Nothing has been recorded yet. Sign-ins and changes will appear here.')}
                  >
                    <Disclosure summary={t('Technical details')} variant="plain">
                      <p lang={fine}>This instance has recorded no admin action yet.</p>
                    </Disclosure>
                  </EmptyState>
                )
              ) : (
                <>
                  <AuditEntryTable entries={slice.entries} now={now} fineLang={fine} t={t} />
                  <Pager meta={meta} params={carriedParams(raw)} noun={t('entries')} t={t} />
                </>
              )}
            </Card>

            {matched.length > 0 ? (
              <ChartPanel
                heading="How the recorded actions ended"
                displayHeading={t('How the recorded actions ended')}
                description={t('Every action that matches the filters, split by its result.')}
                takeaway={
                  refusedOrFailed === 0
                    ? t('Every action shown here went through.')
                    : t('{count} of {total} were refused or failed. Check the ones you do not recognise.', {
                        count: formatCount(refusedOrFailed),
                        total: formatCount(matched.length),
                      })
                }
                kind="share"
                points={outcomePoints}
                valueLabel={t('Actions')}
                periodLabel={t('Result')}
                emptyMessage={t('Nothing has been recorded yet. Sign-ins and changes will appear here.')}
                icon="chart"
                t={t}
              />
            ) : null}
          </>
        )}

        <ShopAuditCard
          view={shopAudit}
          shopParam={shopParam}
          pagerParams={carriedParams(raw)}
          now={now}
          fineLang={fine}
          t={t}
        />
      </div>
    </>
  );
}
