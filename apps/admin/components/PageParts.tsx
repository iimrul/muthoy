// Batch 3 §8 — the shared page furniture: a pager, a filter form, an empty
// state, and a metric tile that cannot render a money figure without its §5.2
// label.
//
// All Server Components. None holds state, because none needs to: the filter
// form is a GET form and the pager is a set of links, so every filtered view
// has a URL that can be bookmarked, shared with the founder, and re-read by a
// test. A client-side filter would have been less code and would have made
// "the page showing 123" impossible to reproduce.
//
// 2026-12-08 redesign: the same four components, the same props, a new look.
// Every addition is an OPTIONAL prop. `t` is the page's translator; without it
// a component prints the English copy the tests pin.

import Link from 'next/link';
import type { ReactNode } from 'react';
import { formatNumber } from '@muthoy/utils';
import { canonicalTranslator, ENGLISH, translatorLocale, type Translate } from '../i18n/translate';
import type { PageMeta } from '../lib/adminFilters';
import type { Metric } from '../lib/adminMetrics';
import type { Tone } from '../lib/adminPresentation';
import Disclosure from './ui/Disclosure';
import UiEmptyState, { type EmptyIllustration } from './ui/EmptyState';
import { clearHrefKeeping, FilterActions, FilterBar, FilterField } from './ui/FilterBar';
import Icon, { type IconName } from './ui/Icon';
import { isPresent } from './ui/present';

// ───────────────────────────────────────────────────────────────── the pager

interface PagerProps {
  meta: PageMeta;
  /** The current search params, so paging preserves every filter. */
  params: Readonly<Record<string, string>>;
  /** What the rows are, for the count sentence. Pass it already translated. */
  noun: string;
  t?: Translate;
}

function hrefWithPage(params: Readonly<Record<string, string>>, page: number): string {
  const next = new URLSearchParams(params);
  next.set('page', String(page));
  return '?' + next.toString();
}

/**
 * Previous and next, with the exact total.
 *
 * Links rather than buttons: paging is navigation, and a link is what a
 * keyboard, a middle click and a screen reader all already understand. A step
 * that does not exist is a greyed-out word, not a link that goes nowhere.
 */
export function Pager({ meta, params, noun, t = ENGLISH }: PagerProps) {
  if (meta.total === 0) return null;

  const first = meta.from + 1;
  const last = Math.min(meta.from + meta.pageSize, meta.total);

  return (
    <nav aria-label={t('Pagination')} className="admin-pager">
      {/* The EXACT count, never an estimate: an operator reads this figure. */}
      <p className="tabular-nums">
        {t('Showing {first}–{last} of {total} {noun}', {
          first: formatNumber(first),
          last: formatNumber(last),
          total: formatNumber(meta.total),
          noun,
        })}
      </p>
      <span className="admin-pager-steps">
        {meta.isFirstPage ? (
          <span aria-disabled="true">
            <Icon name="chevron-left" size={16} />
            {t('Previous')}
          </span>
        ) : (
          <Link href={hrefWithPage(params, meta.page - 1)} rel="prev">
            <Icon name="chevron-left" size={16} />
            {t('Previous')}
          </Link>
        )}
        <span className="tabular-nums">
          {t('Page {page} of {pages}', {
            page: formatNumber(meta.page),
            pages: formatNumber(Math.max(1, meta.pageCount)),
          })}
        </span>
        {meta.isLastPage ? (
          <span aria-disabled="true">
            {t('Next')}
            <Icon name="chevron-right" size={16} />
          </span>
        ) : (
          <Link href={hrefWithPage(params, meta.page + 1)} rel="next">
            {t('Next')}
            <Icon name="chevron-right" size={16} />
          </Link>
        )}
      </span>
    </nav>
  );
}

// ──────────────────────────────────────────────────────────── the filter form

export interface SelectFilter {
  name: string;
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
}

interface FilterFormProps {
  /** Rendered as a labelled text input when present. */
  search?: { value: string; label: string; placeholder: string };
  selects?: readonly SelectFilter[];
  /** A from/to Dhaka day range. */
  range?: { from: string; to: string };
  /** Extra hidden fields, so one filter does not drop another. */
  hidden?: Readonly<Record<string, string>>;
  /** What is being filtered, for a screen reader. Already translated. */
  title?: string;
  t?: Translate;
}

/**
 * A GET form. Submitting it puts every filter in the URL.
 *
 * `page` is deliberately NOT carried forward: changing a filter should land on
 * page one, because page nine of the old filter is almost never page nine of
 * the new one, and an operator would see an empty page and read it as "no
 * matches".
 *
 * One row, directly above the content it scopes. A page that needs a control
 * this form does not offer builds its own row from components/ui/FilterBar.
 */
export function FilterForm({
  search,
  selects = [],
  range,
  hidden = {},
  title,
  t = ENGLISH,
}: FilterFormProps) {
  return (
    <FilterBar label={title ?? t('Filters')} hidden={hidden}>
      {search === undefined ? null : (
        <FilterField label={search.label} wide>
          <input
            type="search"
            name="search"
            defaultValue={search.value}
            placeholder={search.placeholder}
            maxLength={120}
          />
        </FilterField>
      )}

      {selects.map((select) => (
        <FilterField key={select.name} label={select.label}>
          <select name={select.name} defaultValue={select.value}>
            {select.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </FilterField>
      ))}

      {range === undefined ? null : (
        <>
          <FilterField label={t('From')}>
            <input type="date" name="from" defaultValue={range.from} />
          </FilterField>
          <FilterField label={t('To')}>
            <input type="date" name="to" defaultValue={range.to} />
          </FilterField>
        </>
      )}

      {/* Apply, and a Clear that is a LINK, so it empties the URL rather than
          submitting an empty form — which would leave the old values in the
          browser's own cache of the form. */}
      <FilterActions t={t} clearHref={clearHrefKeeping(hidden)} />
    </FilterBar>
  );
}

// ──────────────────────────────────────────────────────────── the empty state

interface EmptyStateProps {
  /** What is absent, and WHY — never a bare "no results". */
  message: string;
  children?: ReactNode;
  /** An optional short headline above the sentence. */
  title?: string;
  /** Which drawing; `none` for a small empty spot inside a busy card. */
  illustration?: EmptyIllustration;
  /** The next step: usually one link or button. */
  action?: ReactNode;
}

/**
 * `role="status"`, so a screen reader is told the list came back empty.
 *
 * The message always says why. "No pharmacies" after a search means something
 * different from "no pharmacies" on a fresh platform, and only one of those is
 * a reason to go looking for a bug.
 */
export function EmptyState({ message, children, title, illustration, action }: EmptyStateProps) {
  return (
    <UiEmptyState message={message} title={title} illustration={illustration} action={action}>
      {children}
    </UiEmptyState>
  );
}

// ─────────────────────────────────────────────────────────── the metric tile

interface MetricTileProps {
  /** The §5.2 manifest entry. A money figure reaches a page only through one. */
  metric: Metric;
  /** Already formatted. The em dash for a suppressed or unavailable figure. */
  value: string;
  /** An optional short second line: what the figure is NOT, where that matters. */
  note?: string;
  href?: string;
  /** A small picture of what is being counted, in a tinted square. */
  icon?: IconName;
  /** The colour of that square. Green unless the figure needs attention. */
  tone?: Tone;
  /** The exact counting rule, tucked behind "What counts here?". */
  details?: ReactNode;
  /** The one headline figure of a page: larger, and two columns wide. */
  featured?: boolean;
  /**
   * The figure is withheld for privacy. Adds a lock and one fixed phrase under
   * the dash the page already passes as `value`. The phrase never says WHY:
   * the reason stays the page's own sentence, chosen by the page's own rule.
   */
  isHidden?: boolean;
  /** A meter or a sparkline. It comes AFTER the figure, never before it. */
  after?: ReactNode;
  /**
   * A line drawn below the tile's own link, for a link of its own. It cannot
   * go in `after`: that is inside the tile's <a>, an <a> inside an <a> is
   * invalid HTML, and the browser would split the two so the page could not
   * hydrate. Give a link here `relative z-[1]` to lift it above the stretched
   * tile link, the way the disclosure below is lifted.
   */
  footer?: ReactNode;
  t?: Translate;
}

/**
 * A metric, labelled from the manifest.
 *
 * The label is NEVER a string passed in. §5.2 exists because a bare number with
 * a hand-written caption is exactly how a pharmacy's takings get labelled
 * "revenue", and a component that accepted a caption would reopen that. The
 * Bengali caption is the dictionary's translation of the manifest label, looked
 * up through the genuine translator, so `t` cannot carry a caption in either.
 *
 * The figure is the element right after the caption and its text is the final
 * server number: no count-up, no per-digit spans, Latin digits in both
 * languages.
 *
 * CLAUDE.md rule 6: a paisa figure renders in the DM Mono variable and
 * everything else in Plus Jakarta Sans, decided from the metric's own `unit`
 * rather than from a flag a caller could get wrong.
 */
export function MetricTile({
  metric,
  value,
  note,
  href,
  icon,
  tone,
  details,
  featured = false,
  isHidden = false,
  after,
  footer,
  t,
}: MetricTileProps) {
  const isMoney = metric.unit === 'paisa';
  const translate = canonicalTranslator(t);
  const isBengali = translatorLocale(t) === 'bn';
  const hasIcon = icon !== undefined;

  const body = (
    <>
      {icon === undefined ? null : (
        <span className="admin-icon-square" data-tone={tone}>
          <Icon name={icon} />
        </span>
      )}
      {isBengali ? (
        <p className="admin-metric-caption text-sm text-midGray">{translate(metric.label)}</p>
      ) : (
        <p className="admin-metric-caption text-sm text-midGray">{metric.label}</p>
      )}
      <p className={'admin-metric-value tabular-nums ' + (isMoney ? 'font-mono' : 'font-sans')}>
        {value}
      </p>
      {isHidden ? (
        <p className="admin-metric-hidden">
          <Icon name="lock" size={16} />
          {translate('Hidden for privacy')}
        </p>
      ) : null}
      {isPresent(after) ? <div className="admin-metric-after">{after}</div> : null}
      {note === undefined ? null : <p className="admin-metric-note">{note}</p>}
      {href === undefined ? null : (
        <Icon name="arrow-right" size={16} className="admin-metric-arrow" />
      )}
    </>
  );

  return (
    <div className="admin-metric" data-featured={featured ? 'on' : undefined}>
      {href === undefined ? (
        <div className="admin-metric-main" data-icon={hasIcon ? 'on' : undefined}>
          {body}
        </div>
      ) : (
        // The whole tile is the link's target (a stretched ::after), while the
        // disclosure below stays a separate control above it.
        <Link
          href={href}
          className="admin-metric-main"
          data-icon={hasIcon ? 'on' : undefined}
          data-linked="on"
        >
          {body}
        </Link>
      )}
      {isPresent(footer) ? footer : null}
      {isPresent(details) ? (
        <Disclosure summary={translate('What counts here?')} variant="plain">
          {details}
        </Disclosure>
      ) : null}
    </div>
  );
}
