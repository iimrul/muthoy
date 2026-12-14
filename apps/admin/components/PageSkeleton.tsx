// Batch 3 §8 — the loading state every route shares.
//
// A LABELLED status, not a bare spinner. Next renders this while the page's
// server component awaits its query, and what a reader needs in that moment is
// which region is pending — a spinner says only that something is happening,
// and on a page that is about to come back empty it is indistinguishable from
// a page that already has.
//
// `role="status"` with `aria-live="polite"` announces it once without
// interrupting whatever the reader was on, and the shimmer shapes are
// `aria-hidden` so what is announced is the sentence rather than a row of
// empty boxes.
//
// 2026-12-08 redesign: the SAME SHAPE as a loaded page — the green hero with
// the sentence where the title will be, then white shapes lifted over its
// edge — so nothing jumps when the real page arrives.
//
// TWO LANGUAGES WITHOUT A COOKIE READ. This component stays synchronous and
// reads nothing from the request, so it prints the sentence in both languages
// and app/globals.css shows the one that matches <html lang> (`admin-only-en`,
// `admin-only-bn`). The hidden one is `display: none`: not shown, not read out.
//
// THE SHAPE FOLLOWS THE PAGE. `variant` picks which outline is drawn under the
// hero — a list (the default), the dashboard, one record, or a short form — so
// the loading page has the proportions of the page that replaces it. Every
// shape is decoration: the announcement is the one sentence in the hero.

import { createTranslator } from '../i18n/translate';

/** Which page outline to draw. `list` is what every list route uses. */
export type PageSkeletonVariant = 'list' | 'dashboard' | 'detail' | 'form';

interface PageSkeletonProps {
  /** What is loading, in words: "the pharmacy list", "the audit log". */
  label: string;
  /** The outline under the hero. A list unless the page says otherwise. */
  variant?: PageSkeletonVariant;
}

const TILE_KEYS = ['first', 'second', 'third', 'fourth'] as const;
const ROW_KEYS = ['first', 'second', 'third', 'fourth'] as const;
const DASHBOARD_TILE_KEYS = ['second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'] as const;
const CHART_KEYS = ['first', 'second'] as const;
const FIELD_KEYS = ['first', 'second'] as const;

function Bar({ size }: { size?: 'short' | 'figure' | 'wide' }) {
  return <div className="admin-skeleton-line admin-shimmer" data-size={size} />;
}

/** A row of figures, then one table. */
function ListShape() {
  return (
    <>
      <div className="admin-tiles">
        {TILE_KEYS.map((key) => (
          <div key={key} className="admin-skeleton-tile">
            <Bar size="short" />
            <Bar size="figure" />
          </div>
        ))}
      </div>
      <div className="admin-skeleton-block">
        <Bar size="short" />
        {ROW_KEYS.map((key) => (
          <Bar key={key} size="wide" />
        ))}
      </div>
    </>
  );
}

/** One wide tile and its neighbours, the checklist, two charts, a table. */
function DashboardShape() {
  return (
    <>
      <div className="admin-tiles" data-layout="lead">
        <div className="admin-skeleton-tile" data-size="tall" data-featured="on">
          <Bar size="short" />
          <Bar size="figure" />
          <Bar />
        </div>
        {DASHBOARD_TILE_KEYS.map((key) => (
          <div key={key} className="admin-skeleton-tile" data-size="tall">
            <Bar size="short" />
            <Bar size="figure" />
            <Bar />
          </div>
        ))}
      </div>
      <div className="admin-skeleton-block">
        <Bar size="short" />
        {ROW_KEYS.map((key) => (
          <Bar key={key} size="wide" />
        ))}
      </div>
      <div className="admin-columns" data-split="1-1">
        {CHART_KEYS.map((key) => (
          <div key={key} className="admin-skeleton-block" data-size="chart">
            <Bar size="short" />
            <Bar />
            <div className="admin-skeleton-fill admin-shimmer" />
          </div>
        ))}
      </div>
      <div className="admin-skeleton-block" data-size="short">
        <Bar size="short" />
        <Bar size="wide" />
        <Bar size="wide" />
      </div>
    </>
  );
}

/** One record: its facts beside its actions, then its history. */
function DetailShape() {
  return (
    <>
      <div className="admin-columns" data-split="2-1">
        <div className="admin-skeleton-block">
          <Bar size="short" />
          {ROW_KEYS.map((key) => (
            <Bar key={key} size="wide" />
          ))}
        </div>
        <div className="admin-skeleton-block">
          <Bar size="short" />
          <Bar size="figure" />
          <Bar />
        </div>
      </div>
      <div className="admin-skeleton-block" data-size="short">
        <Bar size="short" />
        <Bar size="wide" />
        <Bar size="wide" />
      </div>
    </>
  );
}

/** A short form: two fields and a button. */
function FormShape() {
  return (
    <div className="admin-skeleton-block" data-size="short">
      {FIELD_KEYS.map((key) => (
        <div key={key} className="admin-skeleton-field admin-shimmer" />
      ))}
      <div className="admin-skeleton-field admin-shimmer" />
    </div>
  );
}

export default function PageSkeleton({ label, variant = 'list' }: PageSkeletonProps) {
  const bengali = createTranslator('bn');

  return (
    <>
      <div className="admin-hero" data-lift="on">
        <div className="admin-hero-text">
          <div aria-hidden="true" className="admin-skeleton-line admin-shimmer" data-size="short" />
          <p role="status" aria-live="polite" className="admin-hero-title">
            <span className="admin-only-en" lang="en">
              Loading {label}…
            </span>
            <span className="admin-only-bn" lang="bn">
              {bengali('Loading {label}…', { label: bengali(label) })}
            </span>
          </p>
          <div aria-hidden="true" className="admin-skeleton-line admin-shimmer" />
        </div>
      </div>
      <div aria-hidden="true" className="admin-stack">
        {variant === 'dashboard' ? (
          <DashboardShape />
        ) : variant === 'detail' ? (
          <DetailShape />
        ) : variant === 'form' ? (
          <FormShape />
        ) : (
          <ListShape />
        )}
      </div>
    </>
  );
}
