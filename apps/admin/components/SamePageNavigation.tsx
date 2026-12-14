'use client';

// Makes a link that stays on this page and only changes the query (?page=2, a
// tab, Clear, Show all) load the whole page, instead of Next's client router,
// which in 15.5.29 can leave such a click hanging with nothing changed (see
// lib/adminSamePageNavigation.ts for the measurements). Links to other pages
// keep the fast client navigation.
//
// Renders nothing. One click listener on the window, in the capture phase, so
// it runs before next/link's own handler; it never reads or sends data and
// decides nothing about access (every page still runs requireAdminPermission
// on the server).

import { useEffect } from 'react';
import { wholePageDestination } from '../lib/adminSamePageNavigation';

function isPlainLeftClick(event: MouseEvent): boolean {
  return (
    !event.defaultPrevented
    && event.button === 0
    && !event.metaKey
    && !event.ctrlKey
    && !event.shiftKey
    && !event.altKey
  );
}

export default function SamePageNavigation() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (!isPlainLeftClick(event) || !(event.target instanceof Element)) return;
      const anchor = event.target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      // A new tab, a download or a target frame stays the browser's own.
      if ((anchor.target !== '' && anchor.target !== '_self') || anchor.hasAttribute('download')) return;

      const destination = wholePageDestination(anchor.getAttribute('href') ?? '', window.location.href);
      if (destination === null) return;
      // next/link skips a click whose default is already prevented.
      event.preventDefault();
      window.location.assign(destination);
    };
    window.addEventListener('click', onClick, { capture: true });
    return () => window.removeEventListener('click', onClick, { capture: true });
  }, []);

  return null;
}
