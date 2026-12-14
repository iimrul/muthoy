'use client';

// English | বাংলা. The server already rendered the page in the saved language
// (see i18n/locale.ts), so this only has to react to a click: write the cookie
// and ask the server to render the page again in the other language.
//
// The same shape as AppearanceControls, for the same reason: nothing runs
// before hydration, and without JavaScript the page simply stays in the
// language it was rendered in.
//
// It is given two strings and imports only the pure locale helpers — never the
// dictionary, which stays on the server.

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { ADMIN_LOCALES, localeCookieString, type AdminLocale } from '../i18n/locale';

// Each language is named in ITSELF, so a reader who cannot read the current
// one can still find their own.
const LANGUAGE_NAMES: Readonly<Record<AdminLocale, string>> = {
  en: 'English',
  bn: 'বাংলা',
};

interface LanguageControlProps {
  /** The language the server rendered this page in, read from the cookie. */
  initial: AdminLocale;
  /** The accessible name of the control, already translated. */
  label: string;
}

function applyToDocument(locale: AdminLocale): void {
  document.cookie = localeCookieString(locale, window.location.protocol === 'https:');
  // At once, so the Bengali type rules in the stylesheet apply (or stop
  // applying) without waiting for the server.
  document.documentElement.setAttribute('lang', locale);
}

export default function LanguageControl({ initial, label }: LanguageControlProps) {
  const router = useRouter();
  const [locale, setLocale] = useState<AdminLocale>(initial);
  const [isSwitching, startSwitch] = useTransition();

  const choose = (next: AdminLocale): void => {
    if (next === locale) return;
    applyToDocument(next);
    setLocale(next);
    // Every word on the page is rendered on the server: ask it again.
    startSwitch(() => router.refresh());
  };

  return (
    <div className="admin-segment" role="group" aria-label={label} aria-busy={isSwitching}>
      {ADMIN_LOCALES.map((choice) => (
        <button
          key={choice}
          type="button"
          lang={choice}
          aria-pressed={choice === locale}
          onClick={() => choose(choice)}
        >
          {LANGUAGE_NAMES[choice]}
        </button>
      ))}
    </div>
  );
}
