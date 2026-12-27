// Pure presentation helpers for the owner-account pages (app/accounts,
// app/accounts/[id]) and the plan-grant preview (components/accounts/).
//
// NO IMPORTS, on purpose: components/accounts/GrantPlanPreview.tsx is a client
// component and imports this file, so it must never reach a server module or
// the dictionary. Everything here is arithmetic on numbers and short strings.
//
// THE GRANT PREVIEW MIRRORS THE SERVER, IT DOES NOT DECIDE. The rule is
// `admin_grant_plan` in backend/supabase/migrations/20261122000000_admin_grant_cycle.sql
// (the newest definition):
//   - the account's current subscription is the row whose status is active,
//     past_due, grace or canceled;
//   - start = that row's paid_through when it is later than now, else now;
//   - paid_through = start + days; grace_ends_at = paid_through + 7 days.
// And the shared schema (packages/validation/src/admin.ts,
// adminGrantPlanActionSchema): days a whole number 1..366, reason 5..500
// characters after trimming. The page labels the result a PREVIEW: the server
// computes the real dates at the moment it runs.

export const GRANT_DAYS_MIN = 1;
export const GRANT_DAYS_MAX = 366;
export const GRANT_DEFAULT_DAYS = 30;
export const GRANT_EXTRA_DAYS = 7;
export const GRANT_REASON_MIN = 5;
export const GRANT_REASON_MAX = 500;
/** Quick choices offered next to the days box (a native <datalist>). */
export const GRANT_DAY_PRESETS: readonly number[] = [7, 30, 90, 180, 365];
/** The subscription statuses admin_grant_plan extends rather than replaces. */
export const GRANT_EXTENDS_STATUSES: readonly string[] = ['active', 'past_due', 'grace', 'canceled'];
/** The list page's "Ending soon" window. */
export const ENDING_SOON_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;
// Bangladesh is UTC+06:00 all year, the offset every other admin date uses.
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

/** A timestamp string as epoch ms, or null when absent or unreadable. */
export function toMs(timestamp: string | null | undefined): number | null {
  if (timestamp === null || timestamp === undefined || timestamp === '') return null;
  const parsed = Date.parse(timestamp);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The days box as the shared schema reads it (`z.coerce.number().int().min(1).max(366)`),
 * or null when the schema would refuse it. An empty box is refused (it coerces to 0).
 */
export function parseGrantDays(raw: string | number): number | null {
  const value = typeof raw === 'number' ? raw : Number(raw.trim() === '' ? Number.NaN : raw);
  if (!Number.isInteger(value)) return null;
  return value >= GRANT_DAYS_MIN && value <= GRANT_DAYS_MAX ? value : null;
}

/** Whether a reason passes the schema: 5..500 characters once trimmed. */
export function isGrantReasonValid(reason: string): boolean {
  const length = reason.trim().length;
  return length >= GRANT_REASON_MIN && length <= GRANT_REASON_MAX;
}

/**
 * The paid-through instant admin_grant_plan would extend from, or null.
 * `subscriptions` is newest first (the order the page receives them in); the
 * first row in an extendable status is the one the server locks.
 */
export function grantBasePaidThrough(
  subscriptions: readonly { status: string; paidThrough: string }[],
): number | null {
  const current = subscriptions.find((row) => GRANT_EXTENDS_STATUSES.includes(row.status));
  return current === undefined ? null : toMs(current.paidThrough);
}

export interface GrantPreview {
  startMs: number;
  paidThroughMs: number;
  extraTimeEndsMs: number;
  /** True when the new days are added after days that are still paid. */
  extendsCurrent: boolean;
}

/** The dates a grant of `days` would set, by the server's rule. Null for refused days. */
export function previewPlanGrant(input: {
  nowMs: number;
  currentPaidThroughMs: number | null;
  days: number;
}): GrantPreview | null {
  const days = parseGrantDays(input.days);
  if (days === null || !Number.isFinite(input.nowMs)) return null;
  const base = input.currentPaidThroughMs;
  const extendsCurrent = base !== null && base > input.nowMs;
  const startMs = extendsCurrent ? base : input.nowMs;
  const paidThroughMs = startMs + days * DAY_MS;
  return {
    startMs,
    paidThroughMs,
    extraTimeEndsMs: paidThroughMs + GRANT_EXTRA_DAYS * DAY_MS,
    extendsCurrent,
  };
}

/** "8 Dec 2026" on the Dhaka calendar, with the caller's (translated) month names. */
export function formatDhakaDay(ms: number, monthNames: readonly string[]): string {
  if (!Number.isFinite(ms)) return '—';
  const clock = new Date(ms + DHAKA_OFFSET_MS);
  const month = monthNames[clock.getUTCMonth()] ?? '';
  return String(clock.getUTCDate()) + ' ' + month + ' ' + String(clock.getUTCFullYear());
}

/**
 * Whole Dhaka calendar days from today to the day of `ms`: 0 = today,
 * 1 = tomorrow, -1 = yesterday. Null for a missing date.
 */
export function calendarDaysFrom(nowMs: number, ms: number | null): number | null {
  if (ms === null || !Number.isFinite(ms) || !Number.isFinite(nowMs)) return null;
  const day = (value: number) => Math.floor((value + DHAKA_OFFSET_MS) / DAY_MS);
  return day(ms) - day(nowMs);
}

// ──────────────────────────────────────────────────────────── period bar

export type PeriodKind = 'trial' | 'paid' | 'new' | 'extra';

export interface PeriodSegment {
  id: string;
  kind: PeriodKind;
  fromMs: number;
  toMs: number;
}

export interface PeriodLayout {
  segments: { id: string; kind: PeriodKind; left: number; width: number }[];
  /** Where today sits on the track, 0..100. */
  todayLeft: number;
}

const clampPercent = (value: number): number => Math.min(100, Math.max(0, value));

/**
 * Places periods and today on one 0..100 track that spans all of them. A
 * zero-length span (everything on one instant) puts every mark at 0 with no
 * width, never NaN. Segments with an unreadable or reversed range are dropped.
 */
export function layoutPeriod(nowMs: number, segments: readonly PeriodSegment[]): PeriodLayout {
  const usable = segments.filter(
    (segment) => Number.isFinite(segment.fromMs) && Number.isFinite(segment.toMs) && segment.toMs >= segment.fromMs,
  );
  const instants = [nowMs, ...usable.flatMap((segment) => [segment.fromMs, segment.toMs])].filter(Number.isFinite);
  if (instants.length === 0) return { segments: [], todayLeft: 0 };
  const start = Math.min(...instants);
  const span = Math.max(...instants) - start;
  const at = (ms: number) => (span <= 0 ? 0 : clampPercent(((ms - start) / span) * 100));
  return {
    segments: usable.map((segment) => ({
      id: segment.id,
      kind: segment.kind,
      left: at(segment.fromMs),
      width: Math.max(0, at(segment.toMs) - at(segment.fromMs)),
    })),
    todayLeft: Number.isFinite(nowMs) ? at(nowMs) : 0,
  };
}

// ──────────────────────────────────────────────────────────── the list

export type AccountListView = 'all' | 'free' | 'pro' | 'ultra' | 'ending';

const LIST_VIEWS: readonly AccountListView[] = ['all', 'free', 'pro', 'ultra', 'ending'];
const SEARCH_MAX = 120;

/** The `view` query parameter, or 'all' for anything unrecognised. */
export function readListView(raw: string | string[] | undefined): AccountListView {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return LIST_VIEWS.find((view) => view === value) ?? 'all';
}

/** The `q` query parameter, trimmed and capped. */
export function readListSearch(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (value ?? '').trim().slice(0, SEARCH_MAX);
}

interface ListedAccount {
  tier: string;
  primaryShopName: string;
  /** Every pharmacy of the owner (lib/adminViews.ts). The search matches any of their names. */
  pharmacies?: readonly { name: string }[];
  accessEndsAt: string | null;
}

/** How many pharmacy names one owner row shows before "+N more". */
export const OWNER_ROW_PHARMACY_LIMIT = 3;

/**
 * The first `limit` items and how many are left for "+N more". The items keep
 * the order given (an owner's pharmacies come ordered from lib/adminViews.ts),
 * so the same owner shows the same names on every visit. A limit below 1
 * shows nothing and counts every item as more.
 */
export function previewList<Item>(
  items: readonly Item[],
  limit: number = OWNER_ROW_PHARMACY_LIMIT,
): { shown: Item[]; moreCount: number } {
  const size = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  const shown = items.slice(0, size);
  return { shown, moreCount: items.length - shown.length };
}

/** Whether the search text is in the main shop name or in any pharmacy name of the owner. */
function matchesSearch(account: ListedAccount, needle: string): boolean {
  if (needle === '') return true;
  const names = [account.primaryShopName, ...(account.pharmacies ?? []).map((pharmacy) => pharmacy.name)];
  return names.some((name) => name.toLocaleLowerCase().includes(needle));
}

/** Whether an account's last day falls today or within the next ENDING_SOON_DAYS days. */
export function isEndingSoon(nowMs: number, accessEndsAt: string | null): boolean {
  const days = calendarDaysFrom(nowMs, toMs(accessEndsAt));
  return days !== null && days >= 0 && days <= ENDING_SOON_DAYS;
}

/** The accounts a view and a search keep, in the order given. */
export function filterAccountList<Account extends ListedAccount>(
  accounts: readonly Account[],
  view: AccountListView,
  search: string,
  nowMs: number,
): Account[] {
  const needle = search.toLocaleLowerCase();
  return accounts.filter((account) => {
    if (!matchesSearch(account, needle)) return false;
    if (view === 'ending') return isEndingSoon(nowMs, account.accessEndsAt);
    if (view === 'all') return true;
    return account.tier === view;
  });
}

/** How many accounts each view would show (search not applied). */
export function countListViews(
  accounts: readonly ListedAccount[],
  nowMs: number,
): Record<AccountListView, number> {
  const counts: Record<AccountListView, number> = { all: 0, free: 0, pro: 0, ultra: 0, ending: 0 };
  for (const account of accounts) {
    counts.all += 1;
    if (account.tier === 'free' || account.tier === 'pro' || account.tier === 'ultra') counts[account.tier] += 1;
    if (isEndingSoon(nowMs, account.accessEndsAt)) counts.ending += 1;
  }
  return counts;
}
