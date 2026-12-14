// The admin panel's display language. Presentation only: no account,
// environment or data dependencies, so both the server and the small client
// language control can import it.
//
// THE CHOICE IS A COOKIE, AND THE SERVER APPLIES IT, exactly like the
// appearance (see theme/appearance.ts for why nothing runs before hydration).
// The default is English: every existing test, the role-matrix harness and the
// privacy review scripts render without the cookie and pin English copy.

export type AdminLocale = 'bn' | 'en';

export const ADMIN_LOCALES = ['en', 'bn'] as const satisfies readonly AdminLocale[];

export const LOCALE_COOKIE = 'muthoy_admin_locale';

export const DEFAULT_LOCALE: AdminLocale = 'en';

/** One year: a display preference, not a credential. */
export const LOCALE_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

/** Anything that is not exactly `bn` or `en` is the default. */
export function parseLocale(value: string | null | undefined): AdminLocale {
  return value === 'bn' || value === 'en' ? value : DEFAULT_LOCALE;
}

/**
 * The Set-Cookie value the language control writes.
 *
 * The same attributes as the appearance cookie: site-wide, a year long, Lax,
 * and Secure on HTTPS, which every hosted origin is.
 */
export function localeCookieString(locale: AdminLocale, isHttps = false): string {
  return [
    LOCALE_COOKIE + '=' + locale,
    'Path=/',
    'Max-Age=' + String(LOCALE_COOKIE_MAX_AGE_SECONDS),
    'SameSite=Lax',
    ...(isHttps ? ['Secure'] : []),
  ].join('; ');
}
