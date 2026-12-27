import type { ReactNode } from 'react';
import { ENGLISH, type Translate } from '../i18n/translate';
import UiEmptyState from './ui/EmptyState';
import { TableShell } from './ui/Table';

// W4-07 — one table shell for the five list pages, so the pages hold their
// queries and their labels and nothing else. Presentational only: it imports no
// server module, exactly as PharmacyTable does.
//
// A money cell must carry font-mono (CLAUDE.md rule 6), so the column declares
// isMoney and the cell gets the class here rather than each page remembering.
// lib/adminLabels.test.ts asserts no money figure renders without it.
//
// 2026-12-08 redesign: a sticky header, a hover row, right-aligned tabular
// figures. The look lives in app/globals.css (`admin-table-scroll`,
// `admin-table`, `admin-num`); a page that lays its own table out by hand gets
// the same look from components/ui/Table.tsx.

export interface DataColumn<Row> {
  heading: string;
  cell: (row: Row) => ReactNode;
  isMoney?: boolean;
  align?: 'left' | 'right';
}

interface DataTableProps<Row> {
  columns: readonly DataColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  emptyMessage: string;
  /** What the table lists, for a screen reader. Already translated. */
  label?: string;
  t?: Translate;
}

/** Right-aligned and money are separate questions: a money column may sit left. */
function cellClass<Row>(column: DataColumn<Row>): string | undefined {
  const classes = [
    column.align === 'right' ? 'admin-num' : '',
    column.isMoney ? 'font-mono' : '',
  ].filter((name) => name !== '');
  return classes.length === 0 ? undefined : classes.join(' ');
}

export default function DataTable<Row>({
  columns,
  rows,
  rowKey,
  emptyMessage,
  label,
  t = ENGLISH,
}: DataTableProps<Row>) {
  if (rows.length === 0) {
    return <UiEmptyState message={emptyMessage} illustration="none" />;
  }

  return (
    <TableShell label={label ?? t('Table results')}>
      <thead>
        <tr>
          {columns.map((column) => (
            <th
              key={column.heading}
              scope="col"
              className={column.align === 'right' ? 'admin-num' : undefined}
            >
              {column.heading}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={rowKey(row)}>
            {columns.map((column) => (
              <td key={column.heading} className={cellClass(column)}>
                {column.cell(row)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </TableShell>
  );
}
