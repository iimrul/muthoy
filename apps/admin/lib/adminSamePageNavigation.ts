// Which link clicks load the whole page instead of going through Next's
// client router. Pure: no DOM, so it is tested in node.
//
// Why (2026-12-14). In Next 15.5.29 a client navigation that stays on the
// same page and changes only the query (?page=2, a tab, Clear) reuses
// ("aliases") a prefetch of that page, fetches the page part on its own, and
// sometimes throws the answer away: the address and the page then never
// change. Measured in a production preview: 7 of 12 "Next" clicks on
// /pharmacies stuck for 80 s and more, while links to OTHER pages went 15 of
// 15 in half a second. A whole-page load always works, and it is what the
// filter forms (native GET) already do. Remove this, and the component that
// uses it, once a Next upgrade fixes same-page query navigation.

/**
 * The address to load as a whole page when a link with this `href` attribute
 * is clicked on the page at `current`, or null to leave the click alone.
 *
 * A whole page for: the same origin and path with another query, or the very
 * same address (a reload). Left alone: another page, another origin, a jump
 * inside the page (`#section`, and Leaflet's `href="#"` buttons), and any href
 * that does not parse.
 */
export function wholePageDestination(href: string, current: string): string | null {
  const raw = href.trim();
  if (raw === '' || raw.startsWith('#')) return null;

  let to: URL;
  let from: URL;
  try {
    from = new URL(current);
    to = new URL(raw, from);
  } catch {
    return null;
  }

  if (to.protocol !== 'http:' && to.protocol !== 'https:') return null;
  if (to.origin !== from.origin || to.pathname !== from.pathname) return null;
  // Same query and a fragment: a jump inside this page, not a new page.
  if (to.search === from.search && to.hash !== '') return null;
  return to.href;
}
