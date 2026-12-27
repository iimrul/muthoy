// A set of labelled facts as a <dl>: the label small and quiet, the value
// below it. Columns fit themselves to the space, so the same list works in a
// narrow side card and across a full-width one.
//
// CLAUDE.md rule 6: a money value declares `isMoney` and is set in the DM Mono
// variable (`font-mono`); every other value stays in the text face.

import type { ReactNode } from 'react';

export interface KeyValueItem {
  /** Unique within the list; used as the React key. */
  id: string;
  label: ReactNode;
  value: ReactNode;
  isMoney?: boolean;
  /** Takes a whole row: for a long value such as an address or a note. */
  wide?: boolean;
}

interface KeyValueListProps {
  items: readonly KeyValueItem[];
  /** Force one column (a narrow card). Otherwise columns are automatic. */
  columns?: 1 | 'auto';
}

export default function KeyValueList({ items, columns = 'auto' }: KeyValueListProps) {
  return (
    <dl className="admin-kv" data-columns={columns === 1 ? '1' : undefined}>
      {items.map((item) => (
        <div key={item.id} data-wide={item.wide ? 'on' : undefined}>
          <dt>{item.label}</dt>
          <dd className={item.isMoney ? 'font-mono' : undefined}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
