import Link from 'next/link';
import { randomUUID } from 'node:crypto';
import ChartPanel from '../../components/charts/ChartPanel';
import ErrorNotice from '../../components/ErrorNotice';
import { FilterForm } from '../../components/PageParts';
import SupportCaseDetail from '../../components/support/SupportCaseDetail';
import { OpenCaseForm } from '../../components/support/SupportCaseForms';
import SupportCaseList from '../../components/support/SupportCaseList';
import SupportOutcome from '../../components/support/SupportOutcome';
import SupportTiles from '../../components/support/SupportTiles';
import Callout from '../../components/ui/Callout';
import Card from '../../components/ui/Card';
import Disclosure from '../../components/ui/Disclosure';
import EmptyState from '../../components/ui/EmptyState';
import Icon from '../../components/ui/Icon';
import PageHero from '../../components/ui/PageHero';
import { auditHistory } from '../../lib/adminAuditStore';
import { requireAdminPermission } from '../../lib/adminAuthz';
import { getTranslator } from '../../lib/adminLocale';
import { outcomeNote } from '../../lib/adminOutcomes';
import {
  getSupportCaseDetail,
  listSupportCaseSummaries,
  supportCaseContext,
  type SupportCaseContext,
} from '../../lib/adminPlatformQueries';
import {
  SUPPORT_EMPTY_REASON,
  supportQueueCounts,
  type SupportCaseDetail as CaseDetail,
  type SupportCaseSummary,
} from '../../lib/adminSupport';
import {
  supportCategoryCounts,
  supportCategoryWord,
  supportListHref,
  supportStatusOptions,
} from '../../lib/adminSupportPresentation';
import { formatCount, isUuid } from '../../lib/adminViews';
import { toDisplayMessage } from '../../lib/errors';

// Batch 3 §8.7 — Support Management.
//
// THE TABLES SHIP EMPTY, so the first honest state is an empty one that says so
// rather than a blank table a reader would take for a broken query. No case and
// no note is fabricated.
//
// ONE PAGE, and the selected case is `?case=<id>` — so a case detail has a URL
// that can be bookmarked, sent to the founder, and re-read by a test. The id is
// UUID-validated before it reaches a query.
//
// WHAT A SUPPORT ADMIN STILL CANNOT DO. The role holds support.read and
// support.write and nothing else: no subscriptions.write, no shop access beyond
// reading. Every write reachable from this page lands in an admin table — a
// note is a row in admin_support_notes, not a write to a pharmacy's data.
//
// NOTES ARE APPEND-ONLY BY PRIVILEGE. The table grants insert and nothing else,
// so there is no edit control to render and no endpoint one could call. The page
// says so, because an absent button is not an explanation.
//
// 2026-12-14 redesign: a help desk a non-technical person can run. Four lifted
// counts that open the matching list, one filter row, the cases as a table
// with badges, the open case above the list, the three forms with helper text,
// and the result of a form shown at the top. The gate, the loader, every query
// and every form field are unchanged. The page's ONE clock (`now`) is handed to
// the loaders and to every relative time, so "3 days old" and "2 hr ago" agree.
// `?shop=<uuid>` fills in the pharmacy of the "Open a case" form.

export const dynamic = 'force-dynamic';

interface SupportResult {
  cases: readonly SupportCaseSummary[];
  detail: CaseDetail | null;
  /** §8.7's account and shop context for the open case (Gate 5 finding 14). */
  context: SupportCaseContext | null;
  /** Set when a `?case=` id was given but matched nothing. */
  missingCase: boolean;
}

type LoadResult = { ok: true; data: SupportResult } | { ok: false; message: string };

async function loadSupport(
  status: string,
  search: string,
  caseId: string | null,
  now: Date,
): Promise<LoadResult> {
  try {
    // §8.7's search and status filters, BOTH pushed into the query (Gate 5
    // finding 14). The escaping lives in lib/adminFilters.ts; this page never
    // builds a pattern.
    const cases = await listSupportCaseSummaries(
      {
        ...(status.length > 0 ? { status } : {}),
        ...(search.length > 0 ? { search } : {}),
      },
      now,
    );
    if (caseId === null) {
      return { ok: true, data: { cases, detail: null, context: null, missingCase: false } };
    }

    const detail = await getSupportCaseDetail(caseId, now);
    // The context is read only once a case is actually open, and only for that
    // case's own shop.
    const context = detail === null ? null : await supportCaseContext(detail.case.shopId);
    return { ok: true, data: { cases, detail, context, missingCase: detail === null } };
  } catch (error: unknown) {
    console.error('[admin] the support queue failed to load:', error);
    return { ok: false, message: toDisplayMessage(error) };
  }
}

function firstParam(value: string | string[] | undefined): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return '';
}

interface SupportPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function SupportPage({ searchParams }: SupportPageProps) {
  let canWrite = false;
  try {
    const session = await requireAdminPermission('support.read');
    canWrite = session.permissions.includes('support.write');
  } catch (error: unknown) {
    console.error('[admin] support denied:', error);
    const { t } = await getTranslator();
    return <ErrorNotice message={toDisplayMessage(error)} t={t} />;
  }

  const { locale, t } = await getTranslator();
  const fine = locale === 'bn' ? 'en' : undefined;
  const now = new Date();

  const params = await searchParams;
  const status = firstParam(params.status);
  const search = firstParam(params.search).slice(0, 120);
  const requestedCase = firstParam(params.case);
  // Validated BEFORE it reaches a query, and a malformed id is reported rather
  // than passed down to produce a database error.
  const caseId = isUuid(requestedCase) ? requestedCase : null;
  // Only ever a form default: it reaches no query on this page.
  const requestedShop = firstParam(params.shop);
  const prefillShop = isUuid(requestedShop) ? requestedShop : '';

  const notice = outcomeNote(params, {
    case_open: t('The case is open.'),
    case_update: t('The case is saved.'),
    note_add: t('The note is saved, and cannot be edited or deleted.'),
  });

  const hero = (
    <PageHero
      eyebrow={t('Help')}
      title={t('Support')}
      lead={t('Problems pharmacies asked about, and what was done.')}
      actions={
        canWrite ? (
          <a href="#open-case" className="admin-button">
            <Icon name="plus" size={18} />
            {t('Open a case')}
          </a>
        ) : null
      }
    />
  );

  const result = await loadSupport(status, search, caseId, now);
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

  const { cases, detail, context, missingCase } = result.data;

  // §8.7's CASE HISTORY (Gate 5 finding 14). Every transition and note is
  // audited, so the history IS this case's audit trail — not a second record
  // that could disagree with it. There is no transition table, and inventing
  // one would be a schema change with no authority behind it. Matched on the
  // redacted `caseId` meta key, which lib/adminAudit.ts allows only as a UUID.
  // ROUND 11 FINDING 5: the DURABLE log, so a case's transition history
  // survives a restart and is the same on every instance.
  // ROUND 12 FINDING 6: narrowed to THIS case in the query. It used to load
  // 500 platform-wide support events and then pick the case out of them, so a
  // case whose history was older than those 500 rows showed none.
  const history =
    detail === null
      ? { entries: [], durable: true, unavailable: null }
      : await auditHistory({
          actionPrefixes: ['support.'],
          filter: { target: detail.case.id },
        });
  const caseHistory = history.entries.filter(
    (entry) => String(entry.meta.caseId ?? '') === detail?.case.id,
  );
  const counts = supportQueueCounts(cases);
  const filters = { status, search };
  const isFiltered = status.length > 0 || search.length > 0;

  const listSentence = t('In this list: {total}. Still open: {open}.', {
    total: formatCount(counts.total),
    open: formatCount(counts.open),
  });
  const oldestSentence =
    counts.oldestOpenAgeDays === null
      ? null
      : counts.oldestOpenAgeDays === 1
        ? t('The oldest open case is 1 day old.')
        : t('The oldest open case is {days} days old.', { days: counts.oldestOpenAgeDays });
  const queueSentence = oldestSentence === null ? listSentence : listSentence + ' ' + oldestSentence;

  const categoryPoints = supportCategoryCounts(cases).map((entry) => ({
    label: supportCategoryWord(entry.category, t).text,
    value: entry.count,
  }));
  const topCategory = [...categoryPoints].sort((left, right) => (right.value ?? 0) - (left.value ?? 0))[0];

  return (
    <>
      {hero}
      <div className="admin-stack">
        <SupportOutcome notice={notice} t={t} />

        {requestedCase.length > 0 && caseId === null ? (
          <Callout tone="problem" role="alert" title={t('That is not a valid case id.')}>
            {t('Pick the case again from the list below.')}
          </Callout>
        ) : null}
        {missingCase ? (
          <Callout tone="problem" role="alert" title={t('No support case with that id exists.')}>
            {t('Pick the case again from the list below.')}
          </Callout>
        ) : null}

        <SupportTiles byStatus={counts.byStatus} isFiltered={isFiltered} t={t} />

        {detail === null ? null : (
          <SupportCaseDetail
            detail={detail}
            context={context}
            history={{ entries: caseHistory, unavailable: history.unavailable }}
            canWrite={canWrite}
            noteRequestId={randomUUID()}
            listHref={supportListHref(filters) + '#cases'}
            now={now}
            fineLang={fine}
            t={t}
          />
        )}

        <Card id="cases" icon="list" title={t('Cases')} description={queueSentence} flush={cases.length > 0}>
          <div className={cases.length > 0 ? 'px-5 pb-4 sm:px-6' : 'mb-4'}>
          <FilterForm
            t={t}
            title={t('Filter the cases')}
            search={{ value: search, label: t('Search cases'), placeholder: t('Words in the problem line') }}
            selects={[
              {
                name: 'status',
                label: t('Status'),
                value: status,
                options: [{ value: '', label: t('Any status') }, ...supportStatusOptions(t)],
              },
            ]}
          />
          </div>
          {cases.length === 0 ? (
            isFiltered ? (
              <EmptyState
                illustration="search"
                message={t('No case matches these filters.')}
                action={
                  <Link href="/support" className="admin-button" data-variant="secondary">
                    {t('Show all cases')}
                  </Link>
                }
              >
                <Disclosure summary={t('Technical details')} variant="plain">
                  <p lang={fine}>
                    No case matches these filters. The filters are applied in the query, so this is the real count.
                  </p>
                </Disclosure>
              </EmptyState>
            ) : (
              <EmptyState
                illustration="clear"
                title={t('No support case yet')}
                message={t('When a pharmacy asks for help, open a case here so nothing is forgotten.')}
                action={
                  canWrite ? (
                    <a href="#open-case" className="admin-button" data-variant="primary">
                      <Icon name="plus" size={18} />
                      {t('Open a case')}
                    </a>
                  ) : undefined
                }
              >
                <Disclosure summary={t('Technical details')} variant="plain">
                  <p lang={fine}>{SUPPORT_EMPTY_REASON}</p>
                </Disclosure>
              </EmptyState>
            )
          ) : (
            <SupportCaseList
              cases={cases}
              filters={filters}
              selectedId={detail?.case.id ?? null}
              now={now}
              fineLang={fine}
              t={t}
            />
          )}
        </Card>

        {counts.total > 0 && topCategory !== undefined ? (
          <ChartPanel
            heading="Cases by kind of problem"
            displayHeading={t('Cases by kind of problem')}
            description={t('What the cases in this list are about.')}
            takeaway={t('Most cases are about: {kind}.', { kind: topCategory.label })}
            kind="ranked"
            points={categoryPoints}
            valueLabel={t('Cases')}
            periodLabel={t('Kind of problem')}
            emptyMessage={t('No case yet.')}
            icon="chart"
            t={t}
          />
        ) : null}

        {canWrite ? (
          <Card
            id="open-case"
            icon="plus"
            tone="good"
            title={t('Open a case')}
            description={t('Every case is about one pharmacy. Write down what it needs, then follow it here.')}
          >
            <OpenCaseForm requestId={randomUUID()} shopId={prefillShop} t={t} />
          </Card>
        ) : null}
      </div>
    </>
  );
}
