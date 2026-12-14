// Table furniture for a page that lays its own <table> out by hand. For a
// plain list of rows, `DataTable` (components/DataTable.tsx) is built from the
// same pieces and is the first choice.
//
//   <TableShell label={t('Pharmacies')}>
//     <thead><tr><th scope="col">{t('Pharmacy')}</th><th scope="col" className="admin-num">…</th></tr></thead>
//     <tbody>
//       <tr><td><PrimaryCell title={row.name} sub={row.district} href={'/shops/' + row.id} /></td>…</tr>
//     </tbody>
//   </TableShell>
//
// The shell scrolls sideways on a narrow screen instead of squeezing the
// columns, keeps the header row in view while the body scrolls, and is
// focusable so a keyboard can scroll it. Classes for cells:
//   `admin-num`   a numeric column: right-aligned, tabular digits (th and td)
//   `font-mono`   add it on a money cell (CLAUDE.md rule 6)

import Link from 'next/link';
import type { ReactNode } from 'react';
import { isPresent } from './present';

interface TableShellProps {
  /** What the table lists, for a screen reader. Already translated. */
  label: string;
  /** <thead> and <tbody>. Every <th> needs a `scope`. */
  children: ReactNode;
}

export function TableShell({ label, children }: TableShellProps) {
  return (
    <div className="admin-table-scroll" role="region" aria-label={label} tabIndex={0}>
      <table className="admin-table">{children}</table>
    </div>
  );
}

interface PrimaryCellProps {
  /** The row's name: a pharmacy, an account, a person. */
  title: ReactNode;
  /** A quieter second line: a district, a phone, an id. */
  sub?: ReactNode;
  /** Makes the title a link to the row's own page. */
  href?: string;
}

/** The first cell of a row: a strong name with an optional quiet line under it. */
export function PrimaryCell({ title, sub, href }: PrimaryCellProps) {
  return (
    <>
      {href === undefined ? (
        <span className="admin-cell-primary">{title}</span>
      ) : (
        <Link href={href} className="admin-cell-primary">
          {title}
        </Link>
      )}
      {isPresent(sub) ? <span className="admin-cell-sub">{sub}</span> : null}
    </>
  );
}
