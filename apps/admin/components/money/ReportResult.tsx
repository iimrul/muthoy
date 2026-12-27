// One built report: its chart (when it has one), its table and its download
// links. Synchronous server component; the page hands over the rows and the
// headings exactly as `reportTextRows` / `reportTextColumns` produced them.
//
// WHAT CHANGED IS ONLY THE LOOK. The cells are the cells of the download;
// stored keys ("past_due", "monthly", "2026-09") are shown in words, and a
// withheld cell keeps the em dash and the very same `title` it always had:
// the money reason only for a money column, the count reason otherwise
// (round 5 finding 3). Money columns stay in DM Mono (round 6 finding 3), and
// their headings stay the English manifest wording, marked as English.

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Translate } from '../../i18n/translate';
import { formatMonthLabel, numericColumnIndexes } from '../../lib/adminIncomePresentation';
import { formatHumanDate, humanizeKey, knownOrHumanized } from '../../lib/adminPresentation';
import { moneyWithholdingReason } from '../../lib/adminSuppression';
import { EMPTY_VALUE, formatCount, statusLabel } from '../../lib/adminViews';
import Card from '../ui/Card';
import EmptyState from '../ui/EmptyState';
import Icon from '../ui/Icon';
import { TableShell } from '../ui/Table';
import ReportChart from './ReportChart';

interface ReportResultProps {
  reportId: string;
  /** The friendly name of the report, already translated. */
  title: string;
  /** The builder's caption: range, filters and how much was withheld. */
  subtitle: string;
  columns: readonly string[];
  rows: readonly (readonly string[])[];
  moneyColumns: readonly number[];
  /** The download links, or null when this role may not export. */
  downloads: { csv: string; pdf: string | null } | null;
  /** Shown instead of a PDF link when the PDF export is off or unknown. */
  pdfNote: string | null;
  /** The PDF's own limitation, shown only when the PDF link is. */
  pdfLimit: string | null;
  fineLang: 'en' | undefined;
  t: Translate;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}/;

/** A stored key or date in words. Names, numbers and anything unknown are left as they are. */
function cellInWords(heading: string, cell: string, t: Translate): string {
  switch (heading) {
    case 'Plan':
    case 'Tier':
    case 'Billing cycle':
      return t(humanizeKey(cell));
    case 'Status':
    case 'Commercial status':
      return t(knownOrHumanized(cell, statusLabel(cell)));
    case 'Month':
      return formatMonthLabel(cell, t);
    case 'Day':
    case 'Registered':
      return ISO_DAY.test(cell) ? formatHumanDate(cell, t) : cell;
    default:
      return cell;
  }
}

function Downloads({ downloads, t }: Pick<ReportResultProps, 'downloads' | 't'>): ReactNode {
  if (downloads === null) return null;
  return (
    <span className="flex flex-wrap gap-2">
      <Link href={downloads.csv} prefetch={false} className="admin-button" data-variant="secondary">
        <Icon name="download" size={18} />
        {t('Download CSV')}
      </Link>
      {downloads.pdf === null ? null : (
        <Link href={downloads.pdf} prefetch={false} className="admin-button" data-variant="secondary">
          <Icon name="download" size={18} />
          {t('Download PDF')}
        </Link>
      )}
    </span>
  );
}

export default function ReportResult({
  reportId,
  title,
  subtitle,
  columns,
  rows,
  moneyColumns,
  downloads,
  pdfNote,
  pdfLimit,
  fineLang,
  t,
}: ReportResultProps) {
  const numeric = numericColumnIndexes(rows);

  return (
    <>
      <ReportChart reportId={reportId} rows={rows} t={t} />
      <Card
        id="report-table"
        icon="list"
        title={title}
        description={<span lang={fineLang}>{subtitle}</span>}
        action={<Downloads downloads={downloads} t={t} />}
        flush={rows.length > 0}
      >
        {rows.length === 0 ? (
          <EmptyState
            illustration="search"
            message={t('This report has no rows in the chosen range. That is the data, not a filter error.')}
          />
        ) : (
          <TableShell label={title}>
            <caption className="sr-only">
              {title}. <span lang={fineLang}>{subtitle}</span>
            </caption>
            <thead>
              <tr>
                {columns.map((column, index) => (
                  <th
                    key={column}
                    scope="col"
                    className={numeric.includes(index) || moneyColumns.includes(index) ? 'admin-num' : undefined}
                    lang={moneyColumns.includes(index) ? fineLang : undefined}
                  >
                    {moneyColumns.includes(index) ? column : t(column)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                // The first cell is the bucket key, unique per row in an
                // aggregate — but a registration report legitimately repeats
                // a date, so the index is part of the key.
                <tr key={(row[0] ?? '') + ':' + rowIndex}>
                  {row.map((cell, cellIndex) => {
                    const isMoneyColumn = moneyColumns.includes(cellIndex);
                    const isNumber = isMoneyColumn || numeric.includes(cellIndex);
                    return (
                      <td
                        key={cellIndex}
                        className={
                          (isNumber ? 'admin-num ' : '')
                          + (isMoneyColumn ? 'font-mono tabular-nums' : 'admin-nowrap')
                        }
                      >
                        {/* An EMPTY cell is a withheld bucket: the em dash here
                            and an empty cell in the export. */}
                        {cell.length === 0 && cellIndex > 0 ? (
                          <span
                            title={
                              isMoneyColumn
                                ? moneyWithholdingReason('Withheld: fewer than five contributors.')
                                : 'Withheld: fewer than five contributors.'
                            }
                          >
                            {EMPTY_VALUE}
                          </span>
                        ) : (
                          cellInWords(columns[cellIndex] ?? '', cell, t)
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
        <div className="grid gap-1 px-5 py-4 text-sm text-midGray">
          <p>
            {rows.length === 0
              ? t('Nothing to show for these filters.')
              : rows.length === 1
                ? t('1 row. The download holds exactly this row.')
                : t('{count} rows. The download holds exactly these rows.', { count: formatCount(rows.length) })}
          </p>
          {downloads === null ? <p>{t('Your role may view this report but may not export it.')}</p> : null}
          {pdfNote === null ? null : <p>{pdfNote}</p>}
          {pdfLimit === null ? null : <p lang={fineLang}>{pdfLimit}</p>}
        </div>
      </Card>
    </>
  );
}
