// 2026-12-08 redesign — the pure helpers behind the kit: how a role, a status,
// a plan, an error sentence and a date are SHOWN.
//
// Three things here are easy to get quietly wrong, so each is pinned:
//   - a stored key (`past_due`, `super_admin`) must never reach a reader raw;
//   - the five fixed error sentences are MIRRORED from lib/errors.ts, and a
//     mirror that drifts would make a refused page look like a broken one;
//   - dates are Bangladesh dates (UTC+06:00) with Latin digits in both
//     languages, and "yesterday" means the Bangladesh calendar day.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { createTranslator, ENGLISH } from '../i18n/translate';
import {
  DATA_FAILED_SENTENCE,
  errorKind,
  errorTitle,
  FORBIDDEN_SENTENCE,
  formatClockTime,
  formatHumanDate,
  formatHumanDateTime,
  formatRelativeTime,
  formatShortDay,
  humanizeKey,
  knownOrHumanized,
  NOT_CONFIGURED_SENTENCE,
  planKey,
  roleLabel,
  SESSION_ENDED_SENTENCE,
  statusSeries,
  statusTone,
  UNEXPECTED_SENTENCE,
  type ErrorKind,
  type Tone,
} from './adminPresentation';
import { ADMIN_ROLE_NAMES } from './adminRoles';
import { statusLabel, tierLabel } from './adminViews';
import {
  AdminConfigError,
  AdminDataError,
  AdminForbiddenError,
  AdminUnauthenticatedError,
  toDisplayMessage,
} from './errors';

const BENGALI = createTranslator('bn');
const BENGALI_DIGIT = /[০-৯]/;
const SNAKE_CASE = /[a-z]_[a-z]/;

/** The keys of an object literal declared as `const NAME = …{ … }` in a file. */
function declaredKeys(relativePath: string, constName: string): string[] {
  const path = join(import.meta.dirname, '..', relativePath);
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
  const keys: string[] = [];
  let found = false;

  const collect = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node)) {
      if (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) keys.push(node.name.text);
    }
    ts.forEachChild(node, collect);
  };
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && node.name.text === constName
      && node.initializer !== undefined
    ) {
      found = true;
      collect(node.initializer);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  if (!found) throw new Error(constName + ' was not found in ' + relativePath);
  return keys;
}

describe('a stored key is never shown raw', () => {
  test('humanizeKey turns a snake_case key into words', () => {
    expect(humanizeKey('sync_stalled')).toBe('Sync stalled');
    expect(humanizeKey('active')).toBe('Active');
    expect(humanizeKey(' past_due ')).toBe('Past due');
  });

  test('humanizeKey never returns an empty label', () => {
    expect(humanizeKey('')).toBe('Unknown');
    expect(humanizeKey('___')).toBe('Unknown');
    expect(humanizeKey('   ')).toBe('Unknown');
  });

  test('each of the four roles has its own readable name', () => {
    expect(ADMIN_ROLE_NAMES.map((role) => roleLabel(role))).toEqual([
      'Super admin',
      'Billing',
      'Support',
      'Read only',
    ]);
  });

  test('no role name contains an underscore, known or not', () => {
    for (const role of [...ADMIN_ROLE_NAMES, 'night_auditor', 'x_y_z']) {
      expect(roleLabel(role)).not.toContain('_');
    }
    expect(roleLabel('night_auditor')).toBe('Night auditor');
  });

  test('an inherited property name is not mistaken for a role', () => {
    expect(roleLabel('constructor')).toBe('Constructor');
    expect(roleLabel('toString')).toBe('ToString');
    expect(roleLabel('__proto__')).toBe('Proto');
  });

  test('knownOrHumanized keeps a real label and repairs an unknown key', () => {
    expect(knownOrHumanized('past_due', statusLabel('past_due'))).toBe('Past due');
    expect(knownOrHumanized('read_only', statusLabel('read_only'))).toBe('Read-only');
    // `statusLabel` answers with the key itself when it has no word for it.
    expect(statusLabel('sync_stalled')).toBe('sync_stalled');
    expect(knownOrHumanized('sync_stalled', statusLabel('sync_stalled'))).toBe('Sync stalled');
    expect(knownOrHumanized('enterprise_plus', tierLabel('enterprise_plus'))).toBe('Enterprise plus');
  });

  test('every status word the panel knows is free of raw-key shapes', () => {
    for (const key of declaredKeys('lib/adminViews.ts', 'STATUS_LABELS')) {
      expect(knownOrHumanized(key, statusLabel(key))).not.toMatch(SNAKE_CASE);
    }
  });
});

describe('a status keeps one colour on every page', () => {
  const EXPECTED_TONES: Readonly<Record<string, Tone>> = {
    trialing: 'info',
    active: 'good',
    past_due: 'attention',
    grace: 'attention',
    canceled: 'neutral',
    expired: 'problem',
    created: 'neutral',
    pending: 'attention',
    verified: 'good',
    failed: 'problem',
    read_only: 'attention',
    received: 'info',
    rejected: 'problem',
    unknown: 'neutral',
  };

  test.each(Object.entries(EXPECTED_TONES))('%s is drawn as %s', (status, tone) => {
    expect(statusTone(status)).toBe(tone);
  });

  test('the tone table covers exactly the statuses that have a word', () => {
    // A status added to lib/adminViews.ts must be given a tone here on
    // purpose, not fall through to grey by accident.
    expect(Object.keys(EXPECTED_TONES).sort()).toEqual(
      declaredKeys('lib/adminViews.ts', 'STATUS_LABELS').sort(),
    );
    expect(declaredKeys('lib/adminPresentation.ts', 'STATUS_TONES').sort()).toEqual(
      Object.keys(EXPECTED_TONES).sort(),
    );
  });

  test('an unknown status is neutral, and so is an inherited property name', () => {
    expect(statusTone('sync_stalled')).toBe('neutral');
    expect(statusTone('')).toBe('neutral');
    expect(statusTone('constructor')).toBe('neutral');
    expect(statusTone('__proto__')).toBe('neutral');
  });
});

describe('plan keys', () => {
  test('the three plans keep their own style key', () => {
    expect(planKey('free')).toBe('free');
    expect(planKey('pro')).toBe('pro');
    expect(planKey('ultra')).toBe('ultra');
  });

  test('anything else is drawn plainly', () => {
    expect(planKey('Pro')).toBe('other');
    expect(planKey('')).toBe('other');
    expect(planKey('enterprise')).toBe('other');
    expect(planKey('constructor')).toBe('other');
  });
});

describe('the five fixed error sentences mirror lib/errors.ts', () => {
  test('a signed-out reader', () => {
    expect(toDisplayMessage(new AdminUnauthenticatedError('expired'))).toBe(SESSION_ENDED_SENTENCE);
  });

  test('a role without the permission', () => {
    expect(toDisplayMessage(new AdminForbiddenError('shops.read', 'support'))).toBe(FORBIDDEN_SENTENCE);
  });

  test('a panel that is not set up', () => {
    expect(toDisplayMessage(new AdminConfigError('missing key'))).toBe(NOT_CONFIGURED_SENTENCE);
  });

  test('a read that failed', () => {
    expect(toDisplayMessage(new AdminDataError('shops read failed'))).toBe(DATA_FAILED_SENTENCE);
  });

  test('anything else', () => {
    expect(toDisplayMessage(new Error('boom'))).toBe(UNEXPECTED_SENTENCE);
    expect(toDisplayMessage('a string was thrown')).toBe(UNEXPECTED_SENTENCE);
    expect(toDisplayMessage(undefined)).toBe(UNEXPECTED_SENTENCE);
  });

  test('the five sentences are five different sentences', () => {
    const sentences = [
      SESSION_ENDED_SENTENCE,
      FORBIDDEN_SENTENCE,
      NOT_CONFIGURED_SENTENCE,
      DATA_FAILED_SENTENCE,
      UNEXPECTED_SENTENCE,
    ];
    expect(new Set(sentences).size).toBe(5);
  });
});

describe('which sentence a notice was handed', () => {
  const KINDS: readonly [string, ErrorKind][] = [
    [SESSION_ENDED_SENTENCE, 'session-ended'],
    [FORBIDDEN_SENTENCE, 'forbidden'],
    [NOT_CONFIGURED_SENTENCE, 'not-configured'],
    [DATA_FAILED_SENTENCE, 'data'],
    [UNEXPECTED_SENTENCE, 'unexpected'],
  ];

  test.each(KINDS)('%s -> %s', (sentence, kind) => {
    expect(errorKind(sentence)).toBe(kind);
  });

  test("a page's own message is custom", () => {
    expect(errorKind('That report could not be built.')).toBe('custom');
    expect(errorKind('')).toBe('custom');
    // Close is not the same: recognition is by the exact sentence only.
    expect(errorKind(FORBIDDEN_SENTENCE + ' ')).toBe('custom');
    expect(errorKind(FORBIDDEN_SENTENCE.toLowerCase())).toBe('custom');
  });

  test('every fixed sentence has a short headline; a custom message has none', () => {
    expect(errorTitle('session-ended')).toBe('You are signed out');
    expect(errorTitle('forbidden')).toBe('This page is not open to you');
    expect(errorTitle('not-configured')).toBe('Setup is not finished');
    expect(errorTitle('data')).toBe('This page did not load');
    expect(errorTitle('unexpected')).toBe('Something went wrong');
    expect(errorTitle('custom')).toBeNull();
  });

  test('a headline never repeats or replaces the sentence under it', () => {
    for (const [sentence, kind] of KINDS) {
      const title = errorTitle(kind);
      expect(title).not.toBeNull();
      expect(title).not.toBe(sentence);
      // Short enough to be a headline.
      expect((title ?? '').split(' ').length).toBeLessThanOrEqual(8);
    }
  });
});

describe('dates are Bangladesh dates', () => {
  test('a timestamp is shown as its Dhaka calendar day', () => {
    expect(formatHumanDate('2026-12-08T10:00:00Z')).toBe('8 Dec 2026');
    expect(formatHumanDate('2026-01-05T00:00:00+06:00')).toBe('5 Jan 2026');
  });

  test('18:00 UTC is already the next day in Bangladesh', () => {
    expect(formatHumanDate('2026-12-08T17:59:59Z')).toBe('8 Dec 2026');
    expect(formatHumanDate('2026-12-08T18:00:00Z')).toBe('9 Dec 2026');
  });

  test('the year turns over at Bangladesh midnight', () => {
    expect(formatHumanDate('2026-12-31T17:59:59Z')).toBe('31 Dec 2026');
    expect(formatHumanDate('2026-12-31T18:00:00Z')).toBe('1 Jan 2027');
  });

  test('a missing or unreadable timestamp is the em dash, never "Invalid Date"', () => {
    expect(formatHumanDate(null)).toBe('—');
    expect(formatHumanDate(undefined)).toBe('—');
    expect(formatHumanDate('')).toBe('—');
    expect(formatHumanDate('not a date')).toBe('—');
    expect(formatHumanDateTime(null)).toBe('—');
    expect(formatHumanDateTime('not a date')).toBe('—');
  });

  test('Bengali gets a Bengali month and keeps Latin digits', () => {
    expect(formatHumanDate('2026-12-08T10:00:00Z', BENGALI)).toBe('8 ডিসেম্বর 2026');
    expect(formatHumanDate('2026-12-08T10:00:00Z', ENGLISH)).toBe('8 Dec 2026');
  });

  test('all twelve months are named in both languages, digits always Latin', () => {
    const english = new Set<string>();
    const bengali = new Set<string>();
    for (let month = 1; month <= 12; month += 1) {
      const timestamp = '2026-' + String(month).padStart(2, '0') + '-15T06:00:00Z';
      const inEnglish = formatHumanDate(timestamp);
      const inBengali = formatHumanDate(timestamp, BENGALI);
      expect(inEnglish).toMatch(/^15 [A-Z][a-z]{2} 2026$/);
      expect(inBengali).toMatch(/^15 \S+ 2026$/);
      expect(inBengali).not.toMatch(BENGALI_DIGIT);
      expect(inBengali).not.toBe(inEnglish);
      english.add(inEnglish);
      bengali.add(inBengali);
    }
    expect(english.size).toBe(12);
    expect(bengali.size).toBe(12);
  });

  test('the time is a 12-hour Dhaka clock', () => {
    // 09:05 UTC is 15:05 in Bangladesh.
    expect(formatHumanDateTime('2026-12-08T09:05:00Z')).toBe('8 Dec 2026, 3:05 pm');
    expect(formatHumanDateTime('2026-12-08T05:59:00Z')).toBe('8 Dec 2026, 11:59 am');
  });

  test('midnight and noon are 12, never 0', () => {
    expect(formatHumanDateTime('2026-12-08T18:00:00Z')).toBe('9 Dec 2026, 12:00 am');
    expect(formatHumanDateTime('2026-12-08T06:00:00Z')).toBe('8 Dec 2026, 12:00 pm');
    expect(formatHumanDateTime('2026-12-08T06:07:00Z')).toBe('8 Dec 2026, 12:07 pm');
  });

  test('the Bengali date-time keeps Latin digits and the Latin am/pm mark', () => {
    const shown = formatHumanDateTime('2026-12-08T09:05:00Z', BENGALI);
    expect(shown).toBe('8 ডিসেম্বর 2026, 3:05 pm');
    expect(shown).not.toMatch(BENGALI_DIGIT);
  });
});

describe('relative time reads the page clock, never its own', () => {
  // 16:00 on 8 Dec 2026 in Bangladesh.
  const NOW = new Date('2026-12-08T10:00:00Z');
  const ago = (ms: number): string => new Date(NOW.getTime() - ms).toISOString();
  const SECOND = 1000;
  const MINUTE = 60 * SECOND;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;

  test('under a minute is "just now"', () => {
    expect(formatRelativeTime(ago(0), NOW, ENGLISH)).toBe('just now');
    expect(formatRelativeTime(ago(30 * SECOND), NOW, ENGLISH)).toBe('just now');
    expect(formatRelativeTime(ago(MINUTE - 1), NOW, ENGLISH)).toBe('just now');
  });

  test('minutes, rounded down', () => {
    expect(formatRelativeTime(ago(MINUTE), NOW, ENGLISH)).toBe('1 min ago');
    expect(formatRelativeTime(ago(12 * MINUTE + 59 * SECOND), NOW, ENGLISH)).toBe('12 min ago');
    expect(formatRelativeTime(ago(HOUR - 1), NOW, ENGLISH)).toBe('59 min ago');
  });

  test('hours, rounded down, up to a full day', () => {
    expect(formatRelativeTime(ago(HOUR), NOW, ENGLISH)).toBe('1 hr ago');
    expect(formatRelativeTime(ago(3 * HOUR + 59 * MINUTE), NOW, ENGLISH)).toBe('3 hr ago');
    expect(formatRelativeTime(ago(DAY - 1), NOW, ENGLISH)).toBe('23 hr ago');
  });

  test('"yesterday" is the Bangladesh calendar day before today', () => {
    expect(formatRelativeTime(ago(DAY), NOW, ENGLISH)).toBe('yesterday');
    // 40 hours back is 00:00 on 7 Dec in Bangladesh: still yesterday.
    expect(formatRelativeTime(ago(40 * HOUR), NOW, ENGLISH)).toBe('yesterday');
    // One minute earlier is 23:59 on 6 Dec: two calendar days ago.
    expect(formatRelativeTime(ago(40 * HOUR + MINUTE), NOW, ENGLISH)).toBe('2 days ago');
  });

  test('two to six days are counted; a week or more is the date', () => {
    expect(formatRelativeTime(ago(3 * DAY), NOW, ENGLISH)).toBe('3 days ago');
    expect(formatRelativeTime(ago(6 * DAY), NOW, ENGLISH)).toBe('6 days ago');
    expect(formatRelativeTime(ago(7 * DAY), NOW, ENGLISH)).toBe('1 Dec 2026');
    expect(formatRelativeTime(ago(400 * DAY), NOW, ENGLISH)).toBe('3 Nov 2025');
  });

  test('a timestamp ahead of the page clock is a date, never "in 3 min"', () => {
    expect(formatRelativeTime(ago(-3 * MINUTE), NOW, ENGLISH)).toBe('8 Dec 2026');
    expect(formatRelativeTime(ago(-2 * DAY), NOW, ENGLISH)).toBe('10 Dec 2026');
  });

  test('a missing or unreadable timestamp is the em dash', () => {
    expect(formatRelativeTime(null, NOW, ENGLISH)).toBe('—');
    expect(formatRelativeTime(undefined, NOW, ENGLISH)).toBe('—');
    expect(formatRelativeTime('not a date', NOW, ENGLISH)).toBe('—');
  });

  test('every branch reads in Bengali with Latin digits', () => {
    const shown = [
      formatRelativeTime(ago(10 * SECOND), NOW, BENGALI),
      formatRelativeTime(ago(12 * MINUTE), NOW, BENGALI),
      formatRelativeTime(ago(3 * HOUR), NOW, BENGALI),
      formatRelativeTime(ago(DAY), NOW, BENGALI),
      formatRelativeTime(ago(3 * DAY), NOW, BENGALI),
      formatRelativeTime(ago(30 * DAY), NOW, BENGALI),
    ];
    expect(shown).toEqual([
      'এইমাত্র',
      '12 মিনিট আগে',
      '3 ঘণ্টা আগে',
      'গতকাল',
      '3 দিন আগে',
      '8 নভেম্বর 2026',
    ]);
    for (const text of shown) expect(text).not.toMatch(BENGALI_DIGIT);
  });

  test('the answer depends only on the two instants handed in', () => {
    const timestamp = ago(5 * MINUTE);
    const first = formatRelativeTime(timestamp, NOW, ENGLISH);
    const second = formatRelativeTime(timestamp, new Date(NOW.getTime()), ENGLISH);
    expect(first).toBe('5 min ago');
    expect(second).toBe(first);
  });
});

// ───────────────────────────────────────── the chart helpers (2026-12-08)

describe('formatShortDay', () => {
  test('a Dhaka day is a day and a month, with no year', () => {
    expect(formatShortDay('2026-12-08')).toBe('8 Dec');
    expect(formatShortDay('2026-01-31', ENGLISH)).toBe('31 Jan');
  });

  test('a timestamp is read on the Bangladesh calendar', () => {
    // 19:30 UTC on the 7th is already 01:30 on the 8th in Dhaka.
    expect(formatShortDay('2026-12-07T19:30:00Z')).toBe('8 Dec');
    expect(formatShortDay('2026-12-07T17:59:00Z')).toBe('7 Dec');
  });

  test('Bengali names the month and keeps Latin digits', () => {
    const shown = formatShortDay('2026-12-08', BENGALI);

    expect(shown).toBe('8 ডিসেম্বর');
    expect(shown).not.toMatch(BENGALI_DIGIT);
  });

  test('nothing, and something that is not a date, is a dash and never "Invalid Date"', () => {
    for (const value of [null, undefined, '', 'not a date']) {
      expect(formatShortDay(value)).toBe('—');
    }
  });

  test('thirty consecutive days give thirty different labels', () => {
    const labels = Array.from({ length: 30 }, (_, index) =>
      formatShortDay(new Date(Date.UTC(2026, 10, 9 + index, 6)).toISOString()),
    );

    // A chart keys its rows by label: two the same would lose a day.
    expect(new Set(labels).size).toBe(30);
    expect(labels[0]).toBe('9 Nov');
    expect(labels[29]).toBe('8 Dec');
  });
});

describe('formatClockTime', () => {
  test('is the Bangladesh wall clock, 24-hour, two digits each', () => {
    expect(formatClockTime(Date.UTC(2026, 11, 8, 9, 5))).toBe('15:05');
    expect(formatClockTime(Date.UTC(2026, 11, 8, 0, 0))).toBe('06:00');
  });

  test('rolls over midnight with the Bangladesh day', () => {
    expect(formatClockTime(Date.UTC(2026, 11, 8, 18, 0))).toBe('00:00');
    expect(formatClockTime(Date.UTC(2026, 11, 8, 17, 59))).toBe('23:59');
  });

  test('the same instant always prints the same time', () => {
    const instant = Date.UTC(2026, 11, 8, 3, 41, 59);

    expect(formatClockTime(instant)).toBe('09:41');
    expect(formatClockTime(instant)).toBe(formatClockTime(instant));
  });

  test('an unreadable instant is a dash', () => {
    expect(formatClockTime(Number.NaN)).toBe('—');
    expect(formatClockTime(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('statusSeries', () => {
  test('each subscription status has its own chart colour, 1 to 6', () => {
    const statuses = ['active', 'trialing', 'past_due', 'canceled', 'grace', 'expired'];
    const series = statuses.map((status) => statusSeries(status));

    expect(series).toEqual([1, 2, 3, 4, 5, 6]);
    expect(new Set(series).size).toBe(statuses.length);
  });

  test('a status the table does not know is the neutral colour, not a borrowed one', () => {
    for (const status of ['', 'unknown', 'ACTIVE', 'paused', 'constructor', '__proto__', 'toString']) {
      expect(statusSeries(status)).toBe(0);
    }
  });
});
