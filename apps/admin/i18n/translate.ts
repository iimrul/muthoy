// The two-language layer, gettext style: the ENGLISH sentence is the key.
//
//   t('Pharmacies')
//   t('{count} of {total} raised', { count: 3, total: 12 })
//
// English is the canonical, tested copy, so the English translator returns its
// argument (with the placeholders filled) and never consults a dictionary. The
// Bengali translator looks the sentence up in the merged dictionary and FALLS
// BACK TO ENGLISH when there is no entry, so a missing translation is a
// cosmetic gap and never a blank or a crash.
//
// Pure: no cookies, no request, no React. `lib/adminLocale.ts` is the server
// half that reads the cookie and hands a page `{ locale, t }`.
//
// Digits are always Latin 0-9, also inside Bengali sentences (CLAUDE.md
// rule 6): a number is passed in as a value and printed as it is.

// `./bn/index` is spelled out so the client-boundary walk in
// lib/serviceRoleExposure.test.ts can follow this import.
import { BN_DICTIONARY } from './bn/index';
import type { AdminLocale } from './locale';

export type TranslateValues = Record<string, string | number>;

export type Translate = (english: string, values?: TranslateValues) => string;

const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9_]*)\}/g;

/** The `{names}` a sentence carries, sorted and without repeats. */
export function placeholdersOf(text: string): string[] {
  const names = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER)) {
    if (match[1] !== undefined) names.add(match[1]);
  }
  return [...names].sort();
}

/** A placeholder with no value is left as written, so the gap is visible. */
function fill(text: string, values: TranslateValues | undefined): string {
  if (values === undefined) return text;
  return text.replace(PLACEHOLDER, (whole, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : whole,
  );
}

// The test hook. Null outside `collectMissingTranslations`, so nothing is
// recorded (and nothing grows) while the panel is serving requests.
let missingKeys: Set<string> | null = null;

const translateToEnglish: Translate = (english, values) => fill(english, values);

const translateToBengali: Translate = (english, values) => {
  const bengali = BN_DICTIONARY.get(english);
  if (bengali === undefined) missingKeys?.add(english);
  return fill(bengali ?? english, values);
};

// ONE function per locale, so a translator can be recognised by identity.
const TRANSLATORS: Readonly<Record<AdminLocale, Translate>> = {
  en: translateToEnglish,
  bn: translateToBengali,
};

export function createTranslator(locale: AdminLocale): Translate {
  return TRANSLATORS[locale];
}

/** The default for an optional `t` prop: the English copy, unchanged. */
export const ENGLISH: Translate = translateToEnglish;

/**
 * The locale a translator was created for.
 *
 * Anything that is not the Bengali translator itself counts as English, so a
 * hand-written function passed as `t` cannot put its own words on the page.
 */
export function translatorLocale(t: Translate | undefined): AdminLocale {
  return t === translateToBengali ? 'bn' : 'en';
}

/**
 * The genuine translator behind a `t` prop.
 *
 * Components that print a caption which must not be supplied by a caller (a
 * metric tile, most of all) translate through this, never through the prop
 * directly.
 */
export function canonicalTranslator(t: Translate | undefined): Translate {
  return TRANSLATORS[translatorLocale(t)];
}

/**
 * TEST HOOK. Runs `run` and reports every English key the Bengali translator
 * was asked for and did not have. Synchronous on purpose: the components the
 * tests render are synchronous too.
 */
export function collectMissingTranslations<Result>(run: () => Result): {
  result: Result;
  missing: string[];
} {
  const previous = missingKeys;
  const recorded = new Set<string>();
  missingKeys = recorded;
  try {
    const result = run();
    return { result, missing: [...recorded].sort() };
  } finally {
    missingKeys = previous;
  }
}

/**
 * TEST HOOK, for a whole page. A page is an async Server Component: most of
 * its `t(…)` calls run while its promise is pending, before the synchronous
 * render of its children, so the synchronous hook above cannot see them.
 * This one keeps recording until `run` settles. Tests run one page at a time,
 * so nothing else is translating meanwhile.
 */
export async function collectMissingTranslationsAsync<Result>(run: () => Promise<Result>): Promise<{
  result: Result;
  missing: string[];
}> {
  const previous = missingKeys;
  const recorded = new Set<string>();
  missingKeys = recorded;
  try {
    const result = await run();
    return { result, missing: [...recorded].sort() };
  } finally {
    missingKeys = previous;
  }
}
