// 2026-12-08 redesign — the two-language layer (i18n/).
//
// English is the canonical, tested copy; Bengali is a dictionary keyed by the
// English sentence. Four things can go wrong without anybody seeing it, and
// each has a block below:
//
//   1. THE LANGUAGE CHOICE. Anything but exactly `bn` must be English, because
//      every other test, the role-matrix harness and the privacy review render
//      without the cookie and pin English copy.
//   2. THE TRANSLATOR. A missing entry must fall back to English (a cosmetic
//      gap), never to a blank or a crash, and a hand-written `t` must not be
//      able to put its own caption on a metric.
//   3. DICTIONARY HYGIENE, over EVERY area file: no empty value, the same
//      `{placeholders}` on both sides, Latin digits only, and one English
//      sentence never translated two different ways.
//   4. COMPLETENESS. Every sentence the shell and the kit ask for has a Bengali
//      entry: checked by reading the source for `t('…')` calls, by reading the
//      label tables, and by actually rendering the kit in Bengali.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { describe, expect, test, vi } from 'vitest';
import AuditSourceNotice from '../components/AuditSourceNotice';
import DataTable from '../components/DataTable';
import ErrorNotice from '../components/ErrorNotice';
import { FilterForm, MetricTile, Pager } from '../components/PageParts';
import PageSkeleton from '../components/PageSkeleton';
import PharmacyTable from '../components/PharmacyTable';
import ConfirmStep from '../components/ui/ConfirmStep';
import { FilterActions } from '../components/ui/FilterBar';
import PlanBadge from '../components/ui/PlanBadge';
import StatusBadge from '../components/ui/StatusBadge';
import { BN_AREAS, BN_DICTIONARY } from '../i18n/bn/index';
import {
  ADMIN_LOCALES,
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE_SECONDS,
  localeCookieString,
  parseLocale,
} from '../i18n/locale';
import {
  canonicalTranslator,
  collectMissingTranslations,
  collectMissingTranslationsAsync,
  createTranslator,
  ENGLISH,
  placeholdersOf,
  translatorLocale,
  type Translate,
} from '../i18n/translate';
import { DASHBOARD_ALERT_IDS, dashboardAlerts } from './adminDashboard';
import { pageMeta, rangeSpec } from './adminFilters';
import { ADMIN_METRICS } from './adminMetrics';
import {
  DATA_FAILED_SENTENCE,
  errorKind,
  errorTitle,
  FORBIDDEN_SENTENCE,
  formatHumanDate,
  formatRelativeTime,
  NOT_CONFIGURED_SENTENCE,
  roleLabel,
  SESSION_ENDED_SENTENCE,
  UNEXPECTED_SENTENCE,
} from './adminPresentation';
import { ADMIN_ROLE_NAMES } from './adminRoles';

// A plain anchor. `next/link` wants the router context a real request supplies.
vi.mock('next/link', async () => {
  const react = await import('react');
  return {
    default: ({ href, children }: { href: string; children?: ReactNode }) =>
      react.createElement('a', { href }, children),
  };
});

const ADMIN_ROOT = join(import.meta.dirname, '..');
const BENGALI = createTranslator('bn');
const BENGALI_DIGIT = /[০-৯]/;
const BENGALI_LETTER = /[ঀ-৿]/;

const FIXED_SENTENCES = [
  SESSION_ENDED_SENTENCE,
  FORBIDDEN_SENTENCE,
  NOT_CONFIGURED_SENTENCE,
  DATA_FAILED_SENTENCE,
  UNEXPECTED_SENTENCE,
] as const;

// ─────────────────────────────────────────────────────────── source reading

function read(relativePath: string): string {
  return readFileSync(join(ADMIN_ROOT, relativePath), 'utf8');
}

const PARSED = new Map<string, ts.SourceFile>();

/** One parse per file, shared by every check that reads the source. */
function parse(relativePath: string): ts.SourceFile {
  const cached = PARSED.get(relativePath);
  if (cached !== undefined) return cached;
  const parsed = ts.createSourceFile(
    relativePath,
    read(relativePath),
    ts.ScriptTarget.Latest,
    true,
    relativePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  PARSED.set(relativePath, parsed);
  return parsed;
}

const IGNORED_DIRECTORIES = new Set(['node_modules', '.next', '.turbo']);

/** Every non-test source file under a folder of the admin app, `/`-separated. */
function listSources(relativeDirectory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(join(ADMIN_ROOT, relativeDirectory), { withFileTypes: true })) {
    const path = relativeDirectory + '/' + entry.name;
    if (entry.isDirectory()) {
      if (!IGNORED_DIRECTORIES.has(entry.name)) found.push(...listSources(path));
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      found.push(path);
    }
  }
  return found.sort();
}

/** The declaration `const NAME = …` in a file, or a failure that says where to look. */
function declaration(relativePath: string, constName: string): ts.Expression {
  let found: ts.Expression | undefined;
  const visit = (node: ts.Node): void => {
    if (
      found === undefined
      && ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && node.name.text === constName
      && node.initializer !== undefined
    ) {
      found = node.initializer;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(relativePath));
  if (found === undefined) throw new Error(constName + ' was not found in ' + relativePath);
  return found;
}

/** Every string written as the value of `propertyName` inside `const NAME = …`. */
function stringProperties(relativePath: string, constName: string, propertyName: string | null): string[] {
  const values: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node)
      && ts.isStringLiteralLike(node.initializer)
      && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
      && (propertyName === null || node.name.text === propertyName)
    ) {
      values.push(node.initializer.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(declaration(relativePath, constName));
  return values;
}

/** `'a' + 'b' + 'c'` as one string; null for anything that is not plain text. */
function foldedString(node: ts.Expression): string | null {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isParenthesizedExpression(node)) return foldedString(node.expression);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = foldedString(node.left);
    const right = foldedString(node.right);
    return left === null || right === null ? null : left + right;
  }
  return null;
}

// The names a translator goes by in this codebase: a page's `t`, the metric
// tile's `translate`, the loading page's `bengali`.
const TRANSLATOR_NAMES = new Set(['t', 'translate', 'bengali']);

interface TranslatorCall {
  where: string;
  /** The sentence, when it was written as a plain string. */
  key: string | null;
  /** True when the sentence was glued together inside the call. */
  isBuilt: boolean;
}

function calledName(expression: ts.Expression): string | null {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return null;
}

function translatorCalls(relativePath: string): TranslatorCall[] {
  const source = parse(relativePath);
  const calls: TranslatorCall[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const name = calledName(node.expression);
      const first = node.arguments[0];
      if (name !== null && TRANSLATOR_NAMES.has(name) && first !== undefined) {
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        const where = relativePath + ':' + String(line);
        if (ts.isStringLiteralLike(first)) {
          calls.push({ where, key: first.text, isBuilt: false });
        } else if (
          ts.isTemplateExpression(first)
          || (ts.isBinaryExpression(first) && first.operatorToken.kind === ts.SyntaxKind.PlusToken)
        ) {
          calls.push({ where, key: null, isBuilt: true });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return calls;
}

let scannedCalls: TranslatorCall[] | undefined;

/** Every translator call in the pages, the components and lib/. */
function allTranslatorCalls(): TranslatorCall[] {
  scannedCalls ??= ['app', 'components', 'lib'].flatMap(listSources).flatMap(translatorCalls);
  return scannedCalls;
}

function renderInBengali(build: () => ReactElement): { html: string; missing: string[] } {
  const { result, missing } = collectMissingTranslations(() => renderToStaticMarkup(build()));
  return { html: result, missing };
}

// ─────────────────────────────────────────────────────── 1. the language choice

describe('the language choice', () => {
  test('English is the default, and the two languages are exactly these', () => {
    expect(DEFAULT_LOCALE).toBe('en');
    expect([...ADMIN_LOCALES]).toEqual(['en', 'bn']);
  });

  test('exactly `bn` and exactly `en` are accepted', () => {
    expect(parseLocale('bn')).toBe('bn');
    expect(parseLocale('en')).toBe('en');
  });

  test.each([undefined, null, '', 'BN', 'Bn', ' bn', 'bn ', 'bn-BD', 'bengali', 'fr', 'constructor', '__proto__'])(
    'anything else (%j) is English',
    (value) => {
      expect(parseLocale(value)).toBe('en');
    },
  );

  test('the cookie is site-wide, a year long and Lax', () => {
    expect(LOCALE_COOKIE).toBe('muthoy_admin_locale');
    expect(LOCALE_COOKIE_MAX_AGE_SECONDS).toBe(31_536_000);
    expect(localeCookieString('bn')).toBe(
      'muthoy_admin_locale=bn; Path=/; Max-Age=31536000; SameSite=Lax',
    );
    expect(localeCookieString('en')).toBe(
      'muthoy_admin_locale=en; Path=/; Max-Age=31536000; SameSite=Lax',
    );
  });

  test('it is Secure on HTTPS and only there', () => {
    expect(localeCookieString('bn', true)).toBe(
      'muthoy_admin_locale=bn; Path=/; Max-Age=31536000; SameSite=Lax; Secure',
    );
    expect(localeCookieString('bn', false)).not.toContain('Secure');
  });

  test('what the control writes is what the server reads back', () => {
    for (const locale of ADMIN_LOCALES) {
      const pair = localeCookieString(locale).split('; ')[0] ?? '';
      const [name, value] = pair.split('=');
      expect(name).toBe(LOCALE_COOKIE);
      expect(parseLocale(value)).toBe(locale);
    }
  });
});

// ──────────────────────────────────────────────────────────── 2. the translator

describe('the English translator', () => {
  test('returns the sentence it was given', () => {
    expect(ENGLISH('Pharmacies')).toBe('Pharmacies');
    expect(ENGLISH('A sentence nobody has translated.')).toBe('A sentence nobody has translated.');
    expect(createTranslator('en')).toBe(ENGLISH);
  });

  test('fills every placeholder, as often as it appears', () => {
    expect(ENGLISH('{count} of {total} raised', { count: 3, total: 12 })).toBe('3 of 12 raised');
    expect(ENGLISH('{name} and {name}', { name: 'Rahim' })).toBe('Rahim and Rahim');
  });

  test('a placeholder with no value is left as written, so the gap is visible', () => {
    expect(ENGLISH('{count} of {total} raised', { count: 3 })).toBe('3 of {total} raised');
    expect(ENGLISH('{count} raised')).toBe('{count} raised');
  });

  test('a value is printed as it is and never expanded a second time', () => {
    expect(ENGLISH('{a}', { a: '{b}', b: 'x' })).toBe('{b}');
    expect(ENGLISH('{count} pharmacies', { count: 0 })).toBe('0 pharmacies');
    expect(ENGLISH('{count} pharmacies', { count: '1,234' })).toBe('1,234 pharmacies');
  });

  test('an inherited property name is not a value', () => {
    expect(ENGLISH('{constructor} {toString}', {})).toBe('{constructor} {toString}');
  });

  test('placeholdersOf lists each name once, sorted', () => {
    expect(placeholdersOf('{b} {a} {a}')).toEqual(['a', 'b']);
    expect(placeholdersOf('No placeholders here.')).toEqual([]);
    expect(placeholdersOf('{first}–{last} of {total} {noun}')).toEqual(['first', 'last', 'noun', 'total']);
    // Not names: an empty pair, a number, a space inside.
    expect(placeholdersOf('{} {1} { a }')).toEqual([]);
  });
});

describe('the Bengali translator', () => {
  test('looks the English sentence up', () => {
    expect(BENGALI('Pharmacies')).toBe('ফার্মেসি');
    expect(BENGALI('Sign in')).toBe(BN_DICTIONARY.get('Sign in'));
  });

  test('fills the placeholders of the Bengali sentence, digits still Latin', () => {
    const shown = BENGALI('{count} min ago', { count: 12 });
    expect(shown).toBe('12 মিনিট আগে');
    expect(shown).not.toMatch(BENGALI_DIGIT);
    // The Bengali word order differs; every value still lands.
    const sentence = BENGALI('Showing {first}–{last} of {total} {noun}', {
      first: '1',
      last: '25',
      total: '60',
      noun: BENGALI('Pharmacies'),
    });
    for (const part of ['1', '25', '60', 'ফার্মেসি']) expect(sentence).toContain(part);
    expect(sentence).not.toMatch(/[{}]/);
  });

  test('falls back to the English sentence, filled, when there is no entry', () => {
    expect(BENGALI('A sentence nobody has translated.')).toBe('A sentence nobody has translated.');
    expect(BENGALI('Nobody translated {count} of these.', { count: 3 })).toBe(
      'Nobody translated 3 of these.',
    );
  });

  test('an inherited property name is not a dictionary entry', () => {
    for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(BN_DICTIONARY.has(name)).toBe(false);
      expect(BENGALI(name)).toBe(name);
    }
  });

  test('there is one translator per language, recognised by identity', () => {
    expect(createTranslator('bn')).toBe(BENGALI);
    expect(translatorLocale(BENGALI)).toBe('bn');
    expect(translatorLocale(ENGLISH)).toBe('en');
    expect(translatorLocale(undefined)).toBe('en');
  });

  test('a hand-written function is not a translator', () => {
    const impostor: Translate = () => 'Profit';
    expect(translatorLocale(impostor)).toBe('en');
    expect(canonicalTranslator(impostor)).toBe(ENGLISH);
    expect(canonicalTranslator(impostor)('Registered pharmacies')).toBe('Registered pharmacies');
    expect(canonicalTranslator(BENGALI)).toBe(BENGALI);
    expect(canonicalTranslator(undefined)).toBe(ENGLISH);
  });
});

describe('collectMissingTranslations (the test hook)', () => {
  test('reports each sentence the dictionary did not have, once, sorted', () => {
    const { result, missing } = collectMissingTranslations(() => {
      BENGALI('Zebra sentence with no entry.');
      BENGALI('Apple sentence with no entry.');
      BENGALI('Apple sentence with no entry.');
      BENGALI('Pharmacies');
      return 'done';
    });
    expect(result).toBe('done');
    expect(missing).toEqual(['Apple sentence with no entry.', 'Zebra sentence with no entry.']);
  });

  test('the English translator never reports anything', () => {
    const { missing } = collectMissingTranslations(() => ENGLISH('A sentence with no entry.'));
    expect(missing).toEqual([]);
  });

  test('a nested collection keeps its own list', () => {
    const outer = collectMissingTranslations(() => {
      BENGALI('Outer sentence with no entry.');
      const inner = collectMissingTranslations(() => BENGALI('Inner sentence with no entry.'));
      BENGALI('Second outer sentence with no entry.');
      return inner.missing;
    });
    expect(outer.result).toEqual(['Inner sentence with no entry.']);
    expect(outer.missing).toEqual(['Outer sentence with no entry.', 'Second outer sentence with no entry.']);
  });

  test('a failure inside does not leave the collector switched on', () => {
    expect(() =>
      collectMissingTranslations(() => {
        BENGALI('Sentence before the failure.');
        throw new Error('render failed');
      }),
    ).toThrow('render failed');
    const { missing } = collectMissingTranslations(() => BENGALI('Pharmacies'));
    expect(missing).toEqual([]);
  });

  // 2026-12-14: the page-level variant, used by the route contract test.
  test('the async variant keeps recording across awaits, and switches off after', async () => {
    const { result, missing } = await collectMissingTranslationsAsync(async () => {
      BENGALI('Before the await, with no entry.');
      await Promise.resolve();
      BENGALI('After the await, with no entry.');
      BENGALI('Pharmacies');
      return 'page';
    });
    expect(result).toBe('page');
    expect(missing).toEqual(['After the await, with no entry.', 'Before the await, with no entry.']);
    const after = collectMissingTranslations(() => BENGALI('Pharmacies'));
    expect(after.missing).toEqual([]);
    await expect(
      collectMissingTranslationsAsync(async () => {
        await Promise.resolve();
        throw new Error('page failed');
      }),
    ).rejects.toThrow('page failed');
    expect(collectMissingTranslations(() => 0).missing).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────── 3. dictionary hygiene

interface Entry {
  area: string;
  english: string;
  bengali: string;
}

const ENTRIES: readonly Entry[] = Object.entries(BN_AREAS).flatMap(([area, sentences]) =>
  Object.entries(sentences).map(([english, bengali]) => ({ area, english, bengali })),
);

/** `area: "sentence"` for every entry that breaks a rule. */
function offenders(breaksRule: (entry: Entry) => boolean): string[] {
  return ENTRIES.filter(breaksRule).map((entry) => entry.area + ': ' + JSON.stringify(entry.english));
}

describe('dictionary hygiene, over every area file', () => {
  test('the eleven area files are all loaded, and the two shared ones are filled', () => {
    expect(Object.keys(BN_AREAS)).toEqual([
      'common',
      'shell',
      'dashboard',
      'pharmacies',
      'medicines',
      'accounts',
      'billing',
      'revenue',
      'insight',
      'support',
      'control',
    ]);
    expect(Object.keys(BN_AREAS.common ?? {}).length).toBeGreaterThan(100);
    expect(Object.keys(BN_AREAS.shell ?? {}).length).toBeGreaterThan(30);
  });

  test('every area file on disk is in the merged dictionary', () => {
    const onDisk = readdirSync(join(ADMIN_ROOT, 'i18n', 'bn'))
      .filter((name) => name.endsWith('.ts') && name !== 'index.ts')
      .map((name) => name.replace(/\.ts$/, ''))
      .sort();
    expect(Object.keys(BN_AREAS).sort()).toEqual(onDisk);
  });

  test('no key and no value is empty or padded with spaces', () => {
    expect(offenders((entry) => entry.english.trim() === '' || entry.bengali.trim() === '')).toEqual([]);
    expect(
      offenders((entry) => entry.english !== entry.english.trim() || entry.bengali !== entry.bengali.trim()),
    ).toEqual([]);
  });

  test('a value carries exactly the placeholders its key carries', () => {
    expect(
      offenders(
        (entry) => placeholdersOf(entry.bengali).join(',') !== placeholdersOf(entry.english).join(','),
      ),
    ).toEqual([]);
  });

  test('digits are Latin 0-9, never Bengali numerals (CLAUDE.md rule 6)', () => {
    expect(offenders((entry) => BENGALI_DIGIT.test(entry.bengali))).toEqual([]);
  });

  test('a value is a translation: it has Bengali letters and is not the key again', () => {
    expect(offenders((entry) => entry.bengali === entry.english)).toEqual([]);
    expect(offenders((entry) => !BENGALI_LETTER.test(entry.bengali))).toEqual([]);
  });

  test('one English sentence is never translated two different ways', () => {
    const translations = new Map<string, Map<string, string[]>>();
    for (const entry of ENTRIES) {
      const byBengali = translations.get(entry.english) ?? new Map<string, string[]>();
      byBengali.set(entry.bengali, [...(byBengali.get(entry.bengali) ?? []), entry.area]);
      translations.set(entry.english, byBengali);
    }
    const conflicts = [...translations.entries()]
      .filter(([, byBengali]) => byBengali.size > 1)
      .map(
        ([english, byBengali]) =>
          JSON.stringify(english) + ' -> ' + [...byBengali.values()].map((areas) => areas.join('+')).join(' vs '),
      );
    expect(conflicts).toEqual([]);
  });

  test('the merged dictionary holds every key of every area', () => {
    const keys = new Set(ENTRIES.map((entry) => entry.english));
    expect(BN_DICTIONARY.size).toBe(keys.size);
    for (const entry of ENTRIES) expect(BN_DICTIONARY.has(entry.english)).toBe(true);
  });
});

describe('the metric families stay apart in Bengali too', () => {
  // The same rule lib/adminLabels.test.ts enforces on the English captions:
  // a pharmacy's takings are SALES (বিক্রি) and are never called income (আয়),
  // profit (লাভ, মুনাফা) or a subscription figure.
  //
  // Both sides are normalised: the letter য় can be stored as one code point
  // or as two, and a substring check must not depend on which.
  const normal = (text: string): string => text.normalize('NFC');
  const caption = (label: string): string => normal(BN_DICTIONARY.get(label) ?? '');
  const SALES = normal('বিক্রি');
  const INCOME = normal('আয়');
  const SUBSCRIPTION = normal('সাবস্ক্রিপশন');
  const PROFIT = [normal('লাভ'), normal('মুনাফা')];

  test('every metric caption has a Bengali entry', () => {
    expect(ADMIN_METRICS.filter((metric) => !BN_DICTIONARY.has(metric.label)).map((metric) => metric.id)).toEqual([]);
  });

  test('a pharmacy-sales caption says sales, and never income or subscription', () => {
    const salesMetrics = ADMIN_METRICS.filter((metric) => metric.family === 'pharmacy_sales');
    expect(salesMetrics.length).toBeGreaterThan(0);
    for (const metric of salesMetrics) {
      expect(caption(metric.label)).toContain(SALES);
      expect(caption(metric.label)).not.toContain(INCOME);
      expect(caption(metric.label)).not.toContain(SUBSCRIPTION);
    }
  });

  test('a subscription caption never says pharmacy sales', () => {
    const subscriptionMetrics = ADMIN_METRICS.filter((metric) => metric.family === 'subscription');
    expect(subscriptionMetrics.length).toBeGreaterThan(0);
    for (const metric of subscriptionMetrics) {
      expect(caption(metric.label)).not.toContain(SALES);
    }
  });

  test('no caption of any family says profit', () => {
    for (const metric of ADMIN_METRICS) {
      for (const word of PROFIT) expect(caption(metric.label)).not.toContain(word);
    }
  });

  test('two metrics never share a Bengali caption', () => {
    const captions = ADMIN_METRICS.map((metric) => caption(metric.label));
    expect(new Set(captions).size).toBe(ADMIN_METRICS.length);
  });
});

// ────────────────────────────────────────────────────────── 4. completeness

describe('completeness: the sentences written in the source', () => {
  // Under load a full pass over the tree takes a moment; it is one parse per
  // file, cached for the tests below.
  const SCAN_TIMEOUT_MS = 30_000;

  test('every sentence written inside t(…) has a Bengali entry', { timeout: SCAN_TIMEOUT_MS }, () => {
    const missing = allTranslatorCalls()
      .filter((call) => call.key !== null && !BN_DICTIONARY.has(call.key))
      .map((call) => call.where + ' ' + JSON.stringify(call.key));
    // Add the sentence to the area file for that page (i18n/bn/), or to
    // common.ts when more than one page says it.
    expect(missing).toEqual([]);
  });

  test('a sentence is never glued together inside t(…)', { timeout: SCAN_TIMEOUT_MS }, () => {
    // t('Showing ' + n) can never match a dictionary key. Write the sentence
    // whole, with a {placeholder}: t('Showing {count}', { count: n }).
    expect(allTranslatorCalls().filter((call) => call.isBuilt).map((call) => call.where)).toEqual([]);
  });

  test('the scan really reads the shell and the kit', { timeout: SCAN_TIMEOUT_MS }, () => {
    const calls = allTranslatorCalls();
    const keys = new Set(calls.map((call) => call.key));
    expect(calls.length).toBeGreaterThan(40);
    for (const sentence of ['Skip to content', 'Sign in', 'Username', 'Pagination', 'What counts here?', 'Cancel', 'just now']) {
      expect(keys.has(sentence)).toBe(true);
    }
    const files = new Set(calls.map((call) => call.where.replace(/:\d+$/, '')));
    for (const file of [
      'app/layout.tsx',
      'app/login/page.tsx',
      'app/not-found.tsx',
      'components/ErrorNotice.tsx',
      'components/PageParts.tsx',
      'components/PageSkeleton.tsx',
      'components/ui/ConfirmStep.tsx',
      'components/ui/FilterBar.tsx',
      'components/ui/StatusBadge.tsx',
      'lib/adminPresentation.ts',
    ]) {
      expect(files.has(file)).toBe(true);
    }
  });

  test('the twelve destinations and their group captions', () => {
    const labels = stringProperties('app/layout.tsx', 'NAV_LINKS', 'label');
    const titles = stringProperties('app/layout.tsx', 'NAV_GROUPS', 'title');
    // Twelve since 2026-12-15: "Owners" (/accounts) right after Dashboard.
    expect(labels).toHaveLength(12);
    expect(titles).toHaveLength(4);
    expect([...labels, ...titles].filter((word) => !BN_DICTIONARY.has(word))).toEqual([]);
    // Two entries that read the same in Bengali could not be told apart.
    expect(new Set(labels.map((label) => BENGALI(label))).size).toBe(12);
    expect(new Set(titles.map((title) => BENGALI(title))).size).toBe(4);
  });

  test('every status and plan word of lib/adminViews.ts', () => {
    const words = [
      ...stringProperties('lib/adminViews.ts', 'STATUS_LABELS', null),
      ...stringProperties('lib/adminViews.ts', 'TIER_LABELS', null),
    ];
    expect(words.length).toBeGreaterThanOrEqual(17);
    expect(words.filter((word) => !BN_DICTIONARY.has(word))).toEqual([]);
  });

  test('every role name', () => {
    expect(ADMIN_ROLE_NAMES.map((role) => roleLabel(role)).filter((word) => !BN_DICTIONARY.has(word))).toEqual([]);
  });

  test('the five fixed error sentences and their headlines', () => {
    const wanted = FIXED_SENTENCES.flatMap((sentence) => [sentence, errorTitle(errorKind(sentence)) ?? '']);
    expect(wanted).toHaveLength(10);
    expect(wanted.filter((sentence) => !BN_DICTIONARY.has(sentence))).toEqual([]);
  });

  test('every loading page names what is loading, in both languages', () => {
    const loadingPages = listSources('app').filter((path) => path.endsWith('/loading.tsx'));
    expect(loadingPages.length).toBeGreaterThanOrEqual(13);
    for (const page of loadingPages) {
      const label = /<PageSkeleton\s+label="([^"]+)"(?:\s+variant="[a-z]+")?\s*\/>/.exec(read(page))?.[1];
      // A label that is not a plain string cannot be checked here: keep it one.
      expect(label, page).toBeDefined();
      expect(BN_DICTIONARY.has(label ?? ''), page + ': ' + String(label)).toBe(true);
    }
  });

  test('the five dashboard checks are named in Bengali, each differently', () => {
    // The Dashboard's card of checks (components/DashboardChecks.tsx) prints
    // `t(alert.label)`: a variable, so the scan of written sentences above
    // cannot see these five. lib/adminDashboard.ts owns them;
    // if one is reworded there, reword its key in i18n/bn/dashboard.ts with it.
    const alerts = dashboardAlerts(
      { shops: [], subscriptions: [], entitlements: [], orders: [], events: [] },
      Date.UTC(2026, 11, 8),
    );
    expect(alerts.map((alert) => alert.id)).toEqual([...DASHBOARD_ALERT_IDS]);
    expect(alerts.map((alert) => alert.label).filter((label) => !BN_DICTIONARY.has(label))).toEqual([]);
    expect(new Set(alerts.map((alert) => BENGALI(alert.label))).size).toBe(alerts.length);
  });

  test('the sentence the activity-history note is handed when the read fails', () => {
    // lib/adminAuditStore.ts owns this sentence (`AuditHistory.unavailable`).
    // If it is reworded there, reword the key in i18n/bn/common.ts with it.
    const sentence = foldedString(declaration('lib/adminAuditStore.ts', 'AUDIT_UNAVAILABLE'));
    expect(sentence).not.toBeNull();
    expect(BN_DICTIONARY.has(sentence ?? '')).toBe(true);
  });
});

describe('completeness: the kit, rendered in Bengali', () => {
  test('status and plan badges', () => {
    const statusKeys = [
      'trialing', 'active', 'past_due', 'grace', 'canceled', 'expired', 'created',
      'pending', 'verified', 'failed', 'read_only', 'received', 'rejected', 'unknown',
    ];
    // Every status lib/adminViews.ts has a word for is rendered here.
    expect(statusKeys).toHaveLength(stringProperties('lib/adminViews.ts', 'STATUS_LABELS', null).length);
    const { html, missing } = renderInBengali(() =>
      createElement(
        'div',
        null,
        ...statusKeys.map((status) => createElement(StatusBadge, { key: status, status, t: BENGALI })),
        createElement(StatusBadge, { key: 'none', t: BENGALI }),
        ...['free', 'pro', 'ultra'].map((tier) => createElement(PlanBadge, { key: tier, tier, t: BENGALI })),
      ),
    );
    expect(missing).toEqual([]);
    // No stored key and no English status word is left on the page.
    expect(html).not.toMatch(/past_due|read_only|trialing/);
    expect(html).not.toMatch(/>(Trial|Active|Past due|Expired|Free|Pro|Ultra|Unknown)</);
  });

  test('the two-step confirmation and the filter buttons', () => {
    const { missing } = renderInBengali(() =>
      createElement(
        'div',
        null,
        // `children` is a required prop of ConfirmStep and this file has no
        // JSX, so the typed createElement takes it only inside the props.
        // eslint-disable-next-line react/no-children-prop
        createElement(ConfirmStep, {
          label: BENGALI('Save'),
          consequence: BENGALI('Details'),
          t: BENGALI,
          children: createElement('form'),
        }),
        createElement(FilterActions, { t: BENGALI }),
      ),
    );
    expect(missing).toEqual([]);
  });

  test('a metric tile for every metric, hidden and with its counting rule', () => {
    const { html, missing } = renderInBengali(() =>
      createElement(
        'div',
        null,
        ...ADMIN_METRICS.map((metric) =>
          createElement(MetricTile, {
            key: metric.id,
            metric,
            value: '—',
            isHidden: true,
            details: BENGALI('Details'),
            t: BENGALI,
          }),
        ),
      ),
    );
    expect(missing).toEqual([]);
    for (const metric of ADMIN_METRICS) expect(html).not.toContain('>' + metric.label + '<');
  });

  test('the pager and the filter form', () => {
    const { html, missing } = renderInBengali(() =>
      createElement(
        'div',
        null,
        createElement(Pager, {
          meta: pageMeta(rangeSpec({ page: 2, pageSize: 25 }), 60),
          params: { search: 'a' },
          noun: BENGALI('Pharmacies'),
          t: BENGALI,
        }),
        createElement(FilterForm, {
          search: { value: '', label: BENGALI('Search'), placeholder: '' },
          range: { from: '', to: '' },
          t: BENGALI,
        }),
      ),
    );
    expect(missing).toEqual([]);
    expect(html).not.toMatch(BENGALI_DIGIT);
    expect(html).not.toMatch(/[{}]/);
  });

  test('the notice for each of the five fixed sentences', () => {
    const { html, missing } = renderInBengali(() =>
      createElement(
        'div',
        null,
        ...FIXED_SENTENCES.map((message) => createElement(ErrorNotice, { key: message, message, t: BENGALI })),
      ),
    );
    expect(missing).toEqual([]);
    for (const sentence of FIXED_SENTENCES) expect(html).not.toContain(sentence);
  });

  test('the two shared tables', () => {
    interface Row {
      id: string;
    }
    const { missing } = renderInBengali(() =>
      createElement(
        'div',
        null,
        DataTable<Row>({
          columns: [{ heading: BENGALI('Status'), cell: (row) => row.id }],
          rows: [{ id: 'a' }],
          rowKey: (row) => row.id,
          emptyMessage: BENGALI('No pharmacies have registered yet.'),
          t: BENGALI,
        }),
        createElement(PharmacyTable, {
          pharmacies: [
            {
              id: 'shop-1',
              name: 'Rahim Pharmacy',
              phone: '+8801700000000',
              registeredAt: '2026-12-01T06:00:00Z',
              plan: 'pro',
              commercialStatus: 'read_only',
            },
          ],
          t: BENGALI,
        }),
        createElement(PharmacyTable, { pharmacies: [], t: BENGALI }),
      ),
    );
    expect(missing).toEqual([]);
  });

  test('the activity-history note, complete and incomplete', () => {
    const unavailable = foldedString(declaration('lib/adminAuditStore.ts', 'AUDIT_UNAVAILABLE')) ?? '';
    const { html, missing } = renderInBengali(() =>
      createElement(
        'div',
        null,
        createElement(AuditSourceNotice, { unavailable: null, t: BENGALI }),
        createElement(AuditSourceNotice, { unavailable, t: BENGALI }),
      ),
    );
    expect(missing).toEqual([]);
    // Translated, so it is not marked as an English passage.
    expect(html).not.toContain(unavailable);
  });

  test('the loading page, for every label in use', () => {
    const labels = listSources('app')
      .filter((path) => path.endsWith('/loading.tsx'))
      .map((path) => /<PageSkeleton\s+label="([^"]+)"/.exec(read(path))?.[1] ?? '');
    const { missing } = renderInBengali(() =>
      createElement('div', null, ...labels.map((label) => createElement(PageSkeleton, { key: label, label }))),
    );
    expect(missing).toEqual([]);
  });

  test('dates, relative times and role names', () => {
    const now = new Date('2026-12-08T10:00:00Z');
    const { missing } = collectMissingTranslations(() => {
      for (let month = 1; month <= 12; month += 1) {
        formatHumanDate('2026-' + String(month).padStart(2, '0') + '-15T06:00:00Z', BENGALI);
      }
      for (const minutesAgo of [0, 5, 180, 24 * 60, 3 * 24 * 60, 30 * 24 * 60]) {
        formatRelativeTime(new Date(now.getTime() - minutesAgo * 60_000).toISOString(), now, BENGALI);
      }
      for (const role of ADMIN_ROLE_NAMES) BENGALI(roleLabel(role));
    });
    expect(missing).toEqual([]);
  });
});

// ─────────────────────────────────────────── the dictionary stays on the server

describe('a client component is handed strings, never the dictionary', () => {
  const EXTENSIONS = ['.ts', '.tsx', '/index.ts', '/index.tsx'];

  function resolveImport(fromFile: string, specifier: string): string | null {
    const parts = fromFile.split('/').slice(0, -1);
    for (const segment of specifier.split('/')) {
      if (segment === '.' || segment === '') continue;
      if (segment === '..') parts.pop();
      else parts.push(segment);
    }
    const base = parts.join('/');
    for (const extension of EXTENSIONS) {
      if (existsSync(join(ADMIN_ROOT, base + extension))) return base + extension;
    }
    return null;
  }

  /** Every file reachable from `entry` through relative imports. */
  function importClosure(entry: string): Set<string> {
    const seen = new Set<string>([entry]);
    const queue = [entry];
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      for (const match of read(file).matchAll(/from\s+'(\.[^']+)'/g)) {
        const resolved = resolveImport(file, match[1] ?? '');
        if (resolved !== null && !seen.has(resolved)) {
          seen.add(resolved);
          queue.push(resolved);
        }
      }
    }
    return seen;
  }

  const isClientFile = (path: string): boolean => /^\s*['"]use client['"]/m.test(read(path));

  test('no client component reaches i18n/translate.ts or an area file', () => {
    const clientFiles = ['app', 'components'].flatMap(listSources).filter(isClientFile);
    // The shell's three, at least.
    for (const expected of [
      'components/AdminNavigation.tsx',
      'components/AppearanceControls.tsx',
      'components/LanguageControl.tsx',
    ]) {
      expect(clientFiles).toContain(expected);
    }

    const offending = clientFiles.flatMap((file) =>
      [...importClosure(file)]
        .filter((reached) => reached === 'i18n/translate.ts' || reached.startsWith('i18n/bn/'))
        .map((reached) => file + ' -> ' + reached),
    );
    expect(offending).toEqual([]);
  });

  test('the language control imports the pure locale helpers and nothing else of ours', () => {
    expect([...importClosure('components/LanguageControl.tsx')].sort()).toEqual([
      'components/LanguageControl.tsx',
      'i18n/locale.ts',
    ]);
  });
});
