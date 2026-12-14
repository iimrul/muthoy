'use client';

// The eleven destinations, grouped, each with a line icon and its word.
//
// WHY THIS IS A CLIENT COMPONENT. The layout is not rendered again when a
// reader moves from one page to another, so only the browser knows which page
// is open NOW. This reads the address (`usePathname`) to mark the current
// entry with `aria-current="page"`, and closes the small-screen menu after a
// choice. That is all it does.
//
// WHAT IT IS GIVEN. Strings only: an address, a translated word and an icon
// name per link, already filtered on the server by this session's effective
// permissions. It decides nothing about access and imports no server module.
//
// Without JavaScript every link still works, and the menu around it (a
// <details> in the layout) still opens and closes.

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import Icon, { type IconName } from './ui/Icon';

export interface NavigationLink {
  href: string;
  /** Already translated. */
  label: string;
  icon: IconName;
  /** Other address prefixes this entry stays highlighted for. */
  alsoCurrentFor: readonly string[];
}

export interface NavigationGroup {
  id: string;
  /** Already translated. Null for the first group, which has no caption. */
  title: string | null;
  links: readonly NavigationLink[];
}

interface AdminNavigationProps {
  /** The accessible name of the <nav>, already translated. */
  label: string;
  groups: readonly NavigationGroup[];
}

function isUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(prefix + '/');
}

/** The dashboard is current only on `/` itself; every other entry owns its subtree. */
function isCurrent(pathname: string, link: NavigationLink): boolean {
  if (link.href === '/') return pathname === '/';
  return isUnder(pathname, link.href) || link.alsoCurrentFor.some((prefix) => isUnder(pathname, prefix));
}

export default function AdminNavigation({ label, groups }: AdminNavigationProps) {
  const pathname = usePathname();
  const navigation = useRef<HTMLElement>(null);

  // The small-screen menu is a <details> around this <nav>. Escape and a press
  // anywhere outside close it, the way a menu is expected to behave. In the
  // sidebar there is no <details>, and this effect does nothing.
  useEffect(() => {
    const menu = navigation.current?.closest('details');
    if (menu === null || menu === undefined) return undefined;

    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || !menu.open) return;
      menu.open = false;
      menu.querySelector('summary')?.focus();
    };
    const closeOnOutsidePress = (event: PointerEvent): void => {
      if (menu.open && event.target instanceof Node && !menu.contains(event.target)) {
        menu.open = false;
      }
    };

    document.addEventListener('keydown', closeOnEscape);
    document.addEventListener('pointerdown', closeOnOutsidePress);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.removeEventListener('pointerdown', closeOnOutsidePress);
    };
  }, []);

  // The layout stays mounted across a navigation, so an open menu would stay
  // open over the new page. Close it as soon as a destination is chosen.
  const closeMenu = (): void => {
    const menu = navigation.current?.closest('details');
    if (menu !== null && menu !== undefined) menu.open = false;
  };

  return (
    <nav ref={navigation} aria-label={label} className="admin-navigation">
      {groups.map((group) => (
        <div key={group.id} className="admin-nav-group">
          {group.title === null ? null : (
            <p className="admin-eyebrow admin-nav-caption">{group.title}</p>
          )}
          {group.links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="admin-nav-link"
              aria-current={isCurrent(pathname, link) ? 'page' : undefined}
              onClick={closeMenu}
            >
              <Icon name={link.icon} />
              {link.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
