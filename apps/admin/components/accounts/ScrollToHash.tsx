'use client';

// Opens a page at the part its address names, when that part streams in
// behind the page's loading screen.
//
// "+N more pharmacies" on the owner list links to /accounts/<id>#pharmacies.
// Next.js looks for #pharmacies while the loading screen is still up, finds
// nothing and gives the jump up for good, so the owner page opened at its top
// (2026-12-15). Rendered INSIDE the part it names, this runs as soon as React
// puts that part on the page (after a link click, before the browser paints
// it) and jumps there: at once, never a smooth glide (so nothing slides for a
// reader who asked for reduced motion), and without moving the keyboard
// focus. The heading's scroll-margin-top
// (app/globals.css) keeps it clear of the window's top edge.
//
// It is handed a plain id and imports only React: no lib/, i18n/ or server
// module, and it reads nothing but the address.

import { useLayoutEffect } from 'react';

/** The little of `window` this needs, so a test can hand in its own. */
export interface HashView {
  location: { hash: string };
  document: {
    getElementById(id: string): { scrollIntoView(options?: ScrollIntoViewOptions): void } | null;
  };
}

/** Jumps to the element `targetId` when the address names it. True when it jumped. */
export function scrollToHashTarget(targetId: string, view: HashView): boolean {
  if (view.location.hash !== '#' + targetId) return false;
  const target = view.document.getElementById(targetId);
  if (target === null) return false;
  target.scrollIntoView({ block: 'start', behavior: 'instant' });
  return true;
}

export default function ScrollToHash({ targetId }: { targetId: string }) {
  useLayoutEffect(() => {
    scrollToHashTarget(targetId, window);
  }, [targetId]);
  return null;
}
