import type { ReactNode } from 'react';

// W4-07 — the key/value block both drill-downs use. Presentational only.
// A money row declares isMoney and the value cell carries font-mono.
//
// 2026-12-08 redesign: a white card of label/value pairs that flows into as
// many columns as fit. Inside another card it loses its own frame (see
// `admin-kv` in app/globals.css), so there is never a card inside a card.

export interface DetailItem {
  label: string;
  value: ReactNode;
  isMoney?: boolean;
}

interface DetailListProps {
  items: readonly DetailItem[];
}

export default function DetailList({ items }: DetailListProps) {
  return (
    <dl className="admin-card admin-kv">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd className={item.isMoney ? 'font-mono' : undefined}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
