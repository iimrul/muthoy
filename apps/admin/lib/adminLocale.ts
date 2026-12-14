import 'server-only';

// The server half of the two-language layer: which language THIS request is
// in, and the translator for it.
//
// A page asks once, AFTER its permission gate, and passes `t` (or strings it
// already translated) down as props:
//
//   const { locale, t } = await getTranslator();
//
// Nested components stay synchronous, so they never call this themselves — the
// route contract test renders pages with `renderToStaticMarkup`, which cannot
// await a nested async component. Client components receive strings only.
//
// With no cookie the locale is English, which is what every existing test, the
// role-matrix harness and the privacy review scripts render.

import { cookies } from 'next/headers';
import { LOCALE_COOKIE, parseLocale, type AdminLocale } from '../i18n/locale';
import { createTranslator, type Translate } from '../i18n/translate';

export interface AdminTranslator {
  locale: AdminLocale;
  t: Translate;
}

export async function getAdminLocale(): Promise<AdminLocale> {
  return parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
}

export async function getTranslator(): Promise<AdminTranslator> {
  const locale = await getAdminLocale();
  return { locale, t: createTranslator(locale) };
}
