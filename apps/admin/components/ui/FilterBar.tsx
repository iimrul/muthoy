// The filter row: ONE row, directly above the content it scopes.
//
// A GET form, so every filtered view is a URL that can be bookmarked, shared
// and re-read by a test. These are the building blocks for a page that needs
// more than `FilterForm` in components/PageParts.tsx offers (which is built
// from the same pieces and stays the first choice):
//
//   <FilterBar label={t('Filter pharmacies')}>
//     <FilterField label={t('Status')}>
//       <select name="status" defaultValue={status}>…</select>
//     </FilterField>
//     <FilterActions t={t} />
//   </FilterBar>
//
// `page` is deliberately NOT carried forward by the form: changing a filter
// lands on page one.

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ENGLISH, type Translate } from '../../i18n/translate';
import Icon from './Icon';

interface FilterBarProps {
  children: ReactNode;
  /** What is being filtered, for a screen reader: "Filter pharmacies". */
  label?: string;
  /** Extra hidden fields, so one filter does not drop another. */
  hidden?: Readonly<Record<string, string>>;
}

export function FilterBar({ children, label, hidden = {} }: FilterBarProps) {
  return (
    <form method="get" className="admin-filter" aria-label={label}>
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
    </form>
  );
}

interface FilterFieldProps {
  /** The visible label, already translated. */
  label: ReactNode;
  /** Exactly one control: an <input> or a <select>. */
  children: ReactNode;
  /** Takes more room: for the search box. */
  wide?: boolean;
}

/** A labelled control. The <label> wraps the control, so no id is needed. */
export function FilterField({ label, children, wide = false }: FilterFieldProps) {
  return (
    <label className="admin-field" data-wide={wide ? 'on' : undefined}>
      <span className="admin-field-label">{label}</span>
      {children}
    </label>
  );
}

/**
 * Where "Clear" goes for a form with hidden fields: every filter dropped, the
 * hidden fields kept. A hidden field holds what the filters work INSIDE (the
 * chosen report, the page size), so clearing the filters must not lose it.
 */
export function clearHrefKeeping(hidden: Readonly<Record<string, string>>): string {
  const kept = new URLSearchParams(Object.entries(hidden)).toString();
  return kept === '' ? '?' : '?' + kept;
}

interface FilterActionsProps {
  t?: Translate;
  /** Where "Clear" goes. `?` drops every filter and keeps the page. */
  clearHref?: string;
}

/**
 * Apply and Clear. Clear is a LINK, so it empties the URL rather than
 * submitting an empty form (which would leave the old values in the browser's
 * own memory of the form).
 */
export function FilterActions({ t = ENGLISH, clearHref = '?' }: FilterActionsProps) {
  return (
    <div className="admin-filter-actions">
      <button type="submit" className="admin-button" data-variant="primary">
        <Icon name="filter" size={16} />
        {t('Apply')}
      </button>
      <Link href={clearHref} className="admin-button" data-variant="ghost">
        {t('Clear')}
      </Link>
    </div>
  );
}

export interface LinkTab {
  href: string;
  /** Already translated. */
  label: string;
  isCurrent: boolean;
  /** A small count after the label, already formatted. */
  count?: string;
}

interface LinkTabsProps {
  tabs: readonly LinkTab[];
  /** What the tabs switch between, for a screen reader. */
  label: string;
}

/**
 * A row of pill links for a filter with a handful of fixed choices (All /
 * Trial / Paid …). Links, not buttons: each choice is a URL.
 */
export function LinkTabs({ tabs, label }: LinkTabsProps) {
  return (
    <div className="admin-tabs" role="group" aria-label={label}>
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          className="admin-tab"
          aria-current={tab.isCurrent ? 'true' : undefined}
        >
          {tab.label}
          {tab.count === undefined ? null : <span className="admin-tab-count">{tab.count}</span>}
        </Link>
      ))}
    </div>
  );
}
