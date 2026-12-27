import Link from 'next/link';
import { adminReportExportQuerySchema } from '@muthoy/validation';
import ErrorNotice from '../../components/ErrorNotice';
import ReportPicker, { reportWords } from '../../components/money/ReportPicker';
import ReportResult from '../../components/money/ReportResult';
import { FilterForm } from '../../components/PageParts';
import Callout from '../../components/ui/Callout';
import Card from '../../components/ui/Card';
import Disclosure from '../../components/ui/Disclosure';
import Icon from '../../components/ui/Icon';
import PageHero from '../../components/ui/PageHero';
import type { Translate } from '../../i18n/translate';
import { requireAdminPermission } from '../../lib/adminAuthz';
import { getTranslator } from '../../lib/adminLocale';
import { knownOrHumanized } from '../../lib/adminPresentation';
import { PDF_LATIN1_NOTICE } from '../../lib/adminPdf';
import { platformReportData } from '../../lib/adminPlatformQueries';
import {
  AdminReportFilterError,
  ReportCompletenessError,
  buildReport,
  moneyColumnIndexes,
  reportDefinition,
  reportTextColumns,
  reportTextRows,
  type ReportDefinition,
  type ReportTable,
} from '../../lib/adminReports';
import { featureState } from '../../lib/adminSettings';
import {
  COMMERCIAL_STATUSES,
  SUBSCRIPTION_STATUSES,
  statusLabel,
} from '../../lib/adminViews';
import { toDisplayMessage } from '../../lib/errors';

// Batch 3 §8.10 — Reports.
//
// The six reports, with a date range and a status filter. The TABLE on screen
// and the exported file are built by the same `buildReport`, so what a reader
// checks here is what the download contains — a separate render for the screen
// would be a second definition of the report.
//
// EVERY AGGREGATE HAS ALREADY PASSED `suppressBelowK` by the time it reaches
// this page: lib/adminReports.ts applies the floor while it builds, so there is
// no path from a row to this table that skips it. A withheld bucket arrives as
// an empty cell and renders as an em dash, and the caption says how many.
//
// THE COMPLETENESS REFUSAL IS SHOWN, NOT SWALLOWED. If the read could not be
// proved complete the page says so and offers no download — a partial export is
// worse than none, because a missing row looks exactly like a real absence.

export const dynamic = 'force-dynamic';

function firstParam(value: string | string[] | undefined): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return '';
}

/** One plain sentence about which dates a report can take. */
function periodHint(definition: ReportDefinition, t: Translate): string {
  switch (definition.period) {
    case 'month':
      return t('This report counts whole months. Start on the 1st and end on the last day of a month.');
    case 'snapshot':
      return t('This report shows things as they are today, so it takes no dates.');
    default:
      return t('Pick the days to include, or leave the dates empty.');
  }
}

type ReportResult =
  | { ok: true; table: ReportTable }
  | { ok: false; message: string; incomplete: boolean; unsupportedFilter?: boolean };

async function loadReport(
  raw: Record<string, string | string[] | undefined>,
): Promise<ReportResult | null> {
  const parsed = adminReportExportQuerySchema.safeParse({
    reportId: firstParam(raw.reportId) || undefined,
    // The screen always builds the CSV shape; `format` matters only to the
    // download, and the table is identical either way.
    format: 'csv',
    from: firstParam(raw.from) || undefined,
    to: firstParam(raw.to) || undefined,
    status: firstParam(raw.status) || undefined,
  });

  // No report chosen yet, or a filter that does not parse. Both render the
  // chooser rather than an error, because neither is a fault.
  if (!parsed.success) return null;

  try {
    return { ok: true, table: await buildReport(parsed.data, platformReportData) };
  } catch (error: unknown) {
    if (error instanceof ReportCompletenessError) {
      console.error('[admin] report refused as incomplete:', error.message);
      return { ok: false, incomplete: true, message: error.message };
    }
    // GATE 5 FINDING 9: a filter this report cannot apply is REFUSED with its
    // reason, not reported as a server failure. The operator asked for
    // something coherent; the answer is that this report cannot answer it.
    if (error instanceof AdminReportFilterError) {
      return { ok: false, incomplete: false, unsupportedFilter: true, message: error.message };
    }
    console.error('[admin] report failed to build:', error);
    return { ok: false, incomplete: false, message: toDisplayMessage(error) };
  }
}

/** The export link, carrying the same filters the table was built from. */
function exportHref(
  reportId: string,
  format: 'csv' | 'pdf',
  raw: Record<string, string | string[] | undefined>,
): string {
  const params = new URLSearchParams({ reportId, format });
  for (const key of ['from', 'to', 'status'] as const) {
    const value = firstParam(raw[key]);
    if (value.length > 0) params.set(key, value);
  }
  return '/api/reports/export?' + params.toString();
}

interface ReportsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ReportsPage({ searchParams }: ReportsPageProps) {
  let canExport = false;
  try {
    const session = await requireAdminPermission('reports.read');
    canExport = session.permissions.includes('reports.export');
  } catch (error: unknown) {
    console.error('[admin] reports denied:', error);
    const { t } = await getTranslator();
    return <ErrorNotice message={toDisplayMessage(error)} t={t} />;
  }

  const { locale, t } = await getTranslator();
  // English fine print inside a Bengali page is marked as English.
  const fine = locale === 'bn' ? 'en' : undefined;

  const params = await searchParams;
  const reportId = firstParam(params.reportId);
  const [result, pdfFlag] = await Promise.all([
    loadReport(params),
    featureState('flag.reports_pdf_enabled'),
  ]);

  // Whether this report has a money column at all, decided from §5.2's
  // manifest rather than from the column's position or its heading's words.
  const definition = reportDefinition(reportId);
  // ROUND 6 FINDING 3: BY COLUMN, not by report. This was
  // `reportMetric(definition) !== null`, and every column after the key then
  // rendered in DM Mono -- so the billing report's "Verified payments" COUNT
  // came out in the money font, which CLAUDE.md rule 6 forbids outright. The
  // definition already marks an amount with the `(BDT)` heading suffix.
  const moneyColumns = definition === undefined ? [] : moneyColumnIndexes(definition);

  // ROUND 12 FINDING 4: the cells are opaque until HERE. `reportTextRows`
  // verifies every refund-net cell and is the only thing that turns one into
  // text, so this page, the CSV and the PDF all cross the same boundary.
  // Indexing `result.table.rows` for display is a type error now.
  // ROUND 12 FINDING 4 / ROUND 14 FINDINGS 1-2: both the cells and the
  // HEADINGS come from what the module minted, not from the table's public
  // fields. A heading is what makes a figure a money figure to a reader, so it
  // has to cross the same boundary the figure does.
  const textRows = result !== null && result.ok ? reportTextRows(result.table) : [];
  const textColumns = result !== null && result.ok ? reportTextColumns(result.table) : [];

  const statusOptions =
    definition === undefined || definition.statusFilter === null
      ? []
      : [
          {
            name: 'status',
            label: t('Status'),
            value: firstParam(params.status),
            // Round 13 finding 8: the real values, and the family the report's
            // `statusFilter` names. A report that cannot apply a status is
            // not offered one, so it is never refused for it.
            options: [
              { value: '', label: t('Any status') },
              ...(definition.statusFilter === 'subscription'
                ? SUBSCRIPTION_STATUSES
                : COMMERCIAL_STATUSES
              ).map((status) => ({ value: status, label: t(knownOrHumanized(status, statusLabel(status))) })),
            ],
          },
        ];
  const withoutFilters = '/reports?reportId=' + encodeURIComponent(reportId);
  const pdfEnabled = canExport && pdfFlag === 'enabled';

  return (
    <>
      <PageHero
        eyebrow={t('Insight')}
        title={t('Reports')}
        lead={t('Pick a report, check it here, then download it.')}
      />
      <div className="admin-stack">
        <ReportPicker current={reportId} t={t} />

        {definition === undefined ? (
          reportId === '' ? null : (
            <Callout tone="attention" title={t('That report does not exist')}>
              {t('Choose one of the reports above.')}
            </Callout>
          )
        ) : (
          <Card
            id="report-filters"
            icon="filter"
            title={t('Narrow it down')}
            description={periodHint(definition, t)}
          >
            <FilterForm
              t={t}
              title={t('Report filters')}
              hidden={{ reportId: definition.id }}
              selects={statusOptions}
              range={
                definition.period === 'snapshot'
                  ? undefined
                  : { from: firstParam(params.from), to: firstParam(params.to) }
              }
            />
          </Card>
        )}

        {result === null ? (
          definition === undefined ? null : (
            // The filters did not parse (for example the start is after the
            // end). Not a fault, but not a silent return to the chooser either.
            <Callout tone="attention" title={t('These dates could not be used')}>
              {t('The start date must be on or before the end date. Fix the dates and try again.')}{' '}
              <Link href={withoutFilters} prefetch={false} className="admin-link">
                {t('Show the report without filters')}
              </Link>
            </Callout>
          )
        ) : !result.ok ? (
          result.unsupportedFilter === true ? (
            // GATE 5 FINDING 9: refused with its reason, not as a server fault.
            <Callout tone="attention" title={t('This report cannot use these filters')}>
              <span lang={fine}>{result.message}</span>{' '}
              <Link href={withoutFilters} prefetch={false} className="admin-link">
                {t('Show the report without filters')}
              </Link>
            </Callout>
          ) : (
            <>
              <ErrorNotice
                message={
                  result.incomplete
                    ? 'This report was NOT produced, because the read could not be proved complete. ' +
                      result.message
                    : result.message
                }
                t={t}
              />
              {result.incomplete ? (
                <Callout tone="info">
                  {t('No download is offered for an incomplete read. Narrow the date range and try again.')}
                </Callout>
              ) : null}
            </>
          )
        ) : (
          <ReportResult
            reportId={result.table.reportId}
            title={reportWords(result.table.reportId, t).title}
            subtitle={result.table.subtitle}
            columns={textColumns}
            rows={textRows}
            moneyColumns={moneyColumns}
            downloads={
              canExport
                ? {
                    csv: exportHref(result.table.reportId, 'csv', params),
                    pdf: pdfFlag === 'enabled' ? exportHref(result.table.reportId, 'pdf', params) : null,
                  }
                : null
            }
            pdfNote={
              !canExport || pdfFlag === 'enabled'
                ? null
                : pdfFlag === 'disabled'
                  ? t('PDF download is switched off in Settings. The CSV download still works.')
                  : t('PDF download is unavailable: the settings could not be read. The CSV download still works.')
            }
            pdfLimit={pdfEnabled ? PDF_LATIN1_NOTICE : null}
            fineLang={fine}
            t={t}
          />
        )}

        <div className="admin-footnote">
          <p>
            <Icon name="lock" size={16} />
            <span>{t('Small groups are hidden in every report, to protect each pharmacy.')}</span>
          </p>
          <Disclosure summary={t('Technical details')} variant="plain">
            <span lang={fine}>
              Platform aggregates and registration metadata. No per-pharmacy financial export is
              produced, and no row carries a sale, a customer or a medicine. Every aggregate has
              passed the k-anonymity floor before it reaches this page; a withheld bucket is an em
              dash here and an empty cell in the export.
            </span>
          </Disclosure>
        </div>
      </div>
    </>
  );
}
