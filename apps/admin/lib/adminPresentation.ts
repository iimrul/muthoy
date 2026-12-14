// Pure presentation helpers for the redesigned kit: how a role, a status, a
// plan, an error sentence and a date are SHOWN. No request, no database, no
// React — every function here is a table lookup or arithmetic on its
// arguments, so each one is unit-tested in lib/adminPresentation.test.ts.
//
// Nothing here decides access or changes a number. The raw keys (a role name,
// a status key) stay lookup keys: what a reader sees is always the human word.

import type { Translate } from '../i18n/translate';

// ──────────────────────────────────────────────────────────────────── tones

/** The five ways the kit colours a state. Always shown with an icon and a word. */
export type Tone = 'good' | 'attention' | 'problem' | 'neutral' | 'info';

/** Own-property lookup, so an inherited name cannot resolve to an entry. */
function own<Value>(table: Readonly<Record<string, Value>>, key: string): Value | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

// ──────────────────────────────────────────────────────────────────── roles

const ROLE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  super_admin: 'Super admin',
  billing: 'Billing',
  support: 'Support',
  read_only: 'Read only',
});

/**
 * A stored key made readable: "sync_stalled" -> "Sync stalled".
 *
 * The LAST resort for a key no label table knows, so a new database value
 * shows as words rather than as a snake_case identifier.
 */
export function humanizeKey(key: string): string {
  const spaced = key.replaceAll('_', ' ').trim();
  return spaced === '' ? 'Unknown' : spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** "super_admin" -> "Super admin". An unknown role is spaced, never printed raw. */
export function roleLabel(role: string): string {
  return own(ROLE_LABELS, role) ?? humanizeKey(role);
}

/**
 * A label helper's answer, humanised when the helper did not know the key.
 *
 * `statusLabel` and `tierLabel` in lib/adminViews.ts return the key itself for
 * a value they have no word for (their outputs are pinned by tests, so that
 * stays). The kit runs their answer through this before showing it.
 */
export function knownOrHumanized(key: string, label: string): string {
  return label === key ? humanizeKey(key) : label;
}

// ───────────────────────────────────────────────────────────────── statuses

const STATUS_TONES: Readonly<Record<string, Tone>> = Object.freeze({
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
});

/**
 * The tone a status key is drawn in. The colour follows the STATUS, never its
 * position in a list, so "Expired" looks the same on every page.
 */
export function statusTone(status: string): Tone {
  return own(STATUS_TONES, status) ?? 'neutral';
}

// ──────────────────────────────────────────────────────────────────── plans

export type PlanKey = 'free' | 'pro' | 'ultra' | 'other';

/** The style key of a plan tier. Anything unrecognised is drawn plainly. */
export function planKey(tier: string): PlanKey {
  return tier === 'free' || tier === 'pro' || tier === 'ultra' ? tier : 'other';
}

// ─────────────────────────────────────────────────────────── error sentences

// The fixed sentences of lib/errors.ts `toDisplayMessage`, mirrored so a notice
// can tell which one it was handed WITHOUT constructing an error. The test
// pins each of these to the real function, so they cannot drift apart.
export const SESSION_ENDED_SENTENCE = 'Your admin session has ended. Sign in again.';
export const FORBIDDEN_SENTENCE = 'Your admin role does not have access to this page.';
export const NOT_CONFIGURED_SENTENCE =
  'This admin panel is not configured yet. See apps/admin/README.md for the server environment it needs.';
export const DATA_FAILED_SENTENCE = 'Could not load data from Supabase. The server log has the details.';
export const UNEXPECTED_SENTENCE =
  'Something went wrong loading this page. The server log has the details.';

export type ErrorKind =
  | 'session-ended'
  | 'forbidden'
  | 'not-configured'
  | 'data'
  | 'unexpected'
  | 'custom';

const KIND_BY_SENTENCE: ReadonlyMap<string, ErrorKind> = new Map<string, ErrorKind>([
  [SESSION_ENDED_SENTENCE, 'session-ended'],
  [FORBIDDEN_SENTENCE, 'forbidden'],
  [NOT_CONFIGURED_SENTENCE, 'not-configured'],
  [DATA_FAILED_SENTENCE, 'data'],
  [UNEXPECTED_SENTENCE, 'unexpected'],
]);

/** Which fixed sentence a notice was given; `custom` for a page's own message. */
export function errorKind(message: string): ErrorKind {
  return KIND_BY_SENTENCE.get(message) ?? 'custom';
}

const ERROR_TITLES: Readonly<Record<ErrorKind, string | null>> = Object.freeze({
  'session-ended': 'You are signed out',
  forbidden: 'This page is not open to you',
  'not-configured': 'Setup is not finished',
  data: 'This page did not load',
  unexpected: 'Something went wrong',
  // A page's own message is already the headline.
  custom: null,
});

/** The short English headline above a notice, or null when the message stands alone. */
export function errorTitle(kind: ErrorKind): string | null {
  return ERROR_TITLES[kind];
}

// ──────────────────────────────────────────────────────────────────── dates

// Bangladesh is UTC+06:00 all year (no daylight saving), the same fixed offset
// lib/adminViews.ts uses.
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

const EMPTY_VALUE = '—';

/** The Dhaka wall clock of an instant, read through the UTC getters. */
function dhakaClock(timestamp: string): Date | null {
  const instant = new Date(timestamp).getTime();
  return Number.isNaN(instant) ? null : new Date(instant + DHAKA_OFFSET_MS);
}

/**
 * "8 Dec 2026" — the Dhaka calendar day of a timestamp.
 *
 * The month name goes through `t`, so Bengali reads "8 ডিসেম্বর 2026" with the
 * digits still Latin. A missing or unreadable timestamp is the em dash.
 */
export function formatHumanDate(timestamp: string | null | undefined, t?: Translate): string {
  if (timestamp === null || timestamp === undefined) return EMPTY_VALUE;
  const clock = dhakaClock(timestamp);
  if (clock === null) return EMPTY_VALUE;
  const month = MONTHS[clock.getUTCMonth()] ?? '';
  return (
    String(clock.getUTCDate()) + ' ' + (t === undefined ? month : t(month)) + ' ' + String(clock.getUTCFullYear())
  );
}

/**
 * "8 Dec 2026, 3:05 pm" — Dhaka time, 12-hour clock, Latin digits. The
 * am/pm mark stays Latin in Bengali too, the way a phone clock shows it.
 */
export function formatHumanDateTime(timestamp: string | null | undefined, t?: Translate): string {
  if (timestamp === null || timestamp === undefined) return EMPTY_VALUE;
  const clock = dhakaClock(timestamp);
  if (clock === null) return EMPTY_VALUE;
  const hour24 = clock.getUTCHours();
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const minutes = String(clock.getUTCMinutes()).padStart(2, '0');
  return (
    formatHumanDate(timestamp, t) + ', ' + String(hour12) + ':' + minutes + ' ' + (hour24 < 12 ? 'am' : 'pm')
  );
}

/**
 * "just now", "12 min ago", "3 hr ago", "yesterday", "4 days ago", then the
 * date. `now` is the PAGE'S single clock: this never reads the time itself, so
 * every relative time on a page agrees with every other.
 */
export function formatRelativeTime(
  timestamp: string | null | undefined,
  now: Date,
  t: Translate,
): string {
  if (timestamp === null || timestamp === undefined) return EMPTY_VALUE;
  const instant = new Date(timestamp).getTime();
  if (Number.isNaN(instant)) return EMPTY_VALUE;

  const elapsed = now.getTime() - instant;
  // A timestamp ahead of the page clock is shown as a date, not as "in 3 min".
  if (elapsed < 0) return formatHumanDate(timestamp, t);
  if (elapsed < MINUTE_MS) return t('just now');
  if (elapsed < HOUR_MS) return t('{count} min ago', { count: Math.floor(elapsed / MINUTE_MS) });
  if (elapsed < DAY_MS) return t('{count} hr ago', { count: Math.floor(elapsed / HOUR_MS) });

  // From here the unit is the Dhaka CALENDAR day, not 24-hour blocks, so
  // "yesterday" means the day before today in Bangladesh.
  const dayOf = (ms: number) => Math.floor((ms + DHAKA_OFFSET_MS) / DAY_MS);
  const days = dayOf(now.getTime()) - dayOf(instant);
  if (days <= 1) return t('yesterday');
  if (days < 7) return t('{count} days ago', { count: days });
  return formatHumanDate(timestamp, t);
}

/**
 * "8 Dec" — a day on a chart's axis and in its table, where the year would
 * only repeat itself thirty times. Takes a timestamp or a `YYYY-MM-DD` Dhaka
 * day. Bengali reads "8 ডিসেম্বর", digits still Latin.
 */
export function formatShortDay(timestamp: string | null | undefined, t?: Translate): string {
  if (timestamp === null || timestamp === undefined) return EMPTY_VALUE;
  const clock = dhakaClock(timestamp);
  if (clock === null) return EMPTY_VALUE;
  const month = MONTHS[clock.getUTCMonth()] ?? '';
  return String(clock.getUTCDate()) + ' ' + (t === undefined ? month : t(month));
}

/**
 * "15:05" — the Dhaka wall clock of an instant, 24-hour, Latin digits, for an
 * "Updated 15:05" line. `instantMs` is the PAGE'S single clock reading: this
 * never reads the time itself.
 */
export function formatClockTime(instantMs: number): string {
  if (!Number.isFinite(instantMs)) return EMPTY_VALUE;
  const clock = new Date(instantMs + DHAKA_OFFSET_MS);
  return (
    String(clock.getUTCHours()).padStart(2, '0') + ':' + String(clock.getUTCMinutes()).padStart(2, '0')
  );
}

// ─────────────────────────────────────────────────── chart colours by status

// The chart series a subscription status is drawn in, on every page. The
// colour follows the STATUS, never its position in a list (design spec 5.6).
// 1 green, 2 blue, 3 orange, 4 violet, 5 amber, 6 pink.
const STATUS_SERIES: Readonly<Record<string, number>> = Object.freeze({
  active: 1,
  trialing: 2,
  past_due: 3,
  canceled: 4,
  grace: 5,
  expired: 6,
});

/**
 * The series number (1 to 6) of a subscription status, or 0 for a status the
 * table does not know: a chart draws 0 in its neutral colour, so an unknown
 * status never borrows another status's colour.
 */
export function statusSeries(status: string): number {
  return own(STATUS_SERIES, status) ?? 0;
}
