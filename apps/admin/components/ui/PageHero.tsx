// The green band every page opens with: a small eyebrow, the page's ONE h1,
// one plain sentence, and optionally a row of facts and a few actions.
//
// It must be a DIRECT CHILD of <main> (return it first, inside a fragment):
// that is what lets it run edge to edge and join the layout's green strip
// without a seam. The block that follows it is lifted over its bottom edge.
//
// Render it in every state of a page — normal, empty, refused, failed — so
// nothing jumps when the state changes. `loading.tsx` shows the same shape
// through PageSkeleton.

import Link from 'next/link';
import type { ReactNode } from 'react';
import Icon from './Icon';
import { isPresent } from './present';

interface PageHeroProps {
  /** The page's h1. Plain words, at most about eight. */
  title: ReactNode;
  /** A short label above the title: the section, or what kind of page it is. */
  eyebrow?: ReactNode;
  /** One plain sentence under the title. */
  lead?: ReactNode;
  /** A row of small facts under the lead: badges, a date, a count. */
  meta?: ReactNode;
  /** Buttons or links, placed at the right on wide screens. */
  actions?: ReactNode;
  /** A link back to the list this page was opened from. */
  back?: { href: string; label: string };
  /**
   * False only when nothing follows the hero that should overlap it. The
   * default lifts the next block over the hero's bottom edge.
   */
  lift?: boolean;
}

export default function PageHero({
  title,
  eyebrow,
  lead,
  meta,
  actions,
  back,
  lift = true,
}: PageHeroProps) {
  return (
    <header className="admin-hero" data-lift={lift ? 'on' : 'off'}>
      <div className="admin-hero-text">
        {back === undefined ? null : (
          <Link href={back.href} className="admin-hero-back">
            <Icon name="chevron-left" size={16} />
            {back.label}
          </Link>
        )}
        {isPresent(eyebrow) ? <p className="admin-eyebrow admin-hero-eyebrow">{eyebrow}</p> : null}
        <h1 className="admin-hero-title">{title}</h1>
        {isPresent(lead) ? <p className="admin-hero-lead">{lead}</p> : null}
        {isPresent(meta) ? <div className="admin-hero-meta">{meta}</div> : null}
      </div>
      {isPresent(actions) ? <div className="admin-hero-actions">{actions}</div> : null}
    </header>
  );
}
