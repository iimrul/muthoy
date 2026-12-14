// Details on demand, built on <details>: no JavaScript, works with the
// keyboard, and the content is in the page's HTML whether it is open or not
// (which is what lets a test, a search and a screen reader find it).
//
// Use it for the fine print a shopkeeper does not need at first glance:
//
//   <Disclosure summary={t('What counts here?')}>…the exact counting rule…</Disclosure>
//   <Disclosure summary={t('Technical details')}>…ids, table names…</Disclosure>
//   <Disclosure summary={t('Show numbers')}>…the table twin of a chart…</Disclosure>
//
// Technical text may stay English in Bengali mode: wrap it in <span lang="en">.

import type { ReactNode } from 'react';
import Icon from './Icon';

interface DisclosureProps {
  /** The always-visible line. Already translated. */
  summary: ReactNode;
  children: ReactNode;
  /** Open on first paint. Closed by default. */
  open?: boolean;
  /** `plain` drops the tinted box around the content (for a table). */
  variant?: 'boxed' | 'plain';
}

export default function Disclosure({
  summary,
  children,
  open = false,
  variant = 'boxed',
}: DisclosureProps) {
  return (
    <details className="admin-disclosure" data-variant={variant} open={open}>
      <summary>
        <Icon name="chevron-right" size={16} />
        <span>{summary}</span>
      </summary>
      <div className="admin-disclosure-body">{children}</div>
    </details>
  );
}
