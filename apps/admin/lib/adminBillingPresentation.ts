// Presentation helpers for the subscriptions and payment-order pages
// (app/subscriptions, app/payments). Pure: no clock, no query, no words in
// Bengali — every function returns an English key or a number, and the page
// translates the key with `t`. The 2026-12-14 redesign added this file; it
// reads the rows the two pages already load and changes none of them.

import type { Tone } from './adminPresentation';
import type { SubscriptionDetailRow } from './adminSubscriptionViews';
import { isAdminGrantCycle } from './adminViews';

const DAY_MS = 86_400_000;

// ───────────────────────────────────────────── where a subscription stands

/**
 * The four plain groups the summary tiles count, plus the two that fall
 * outside them. Read from what the pharmacy can use NOW (the entitlement
 * snapshot's status), because a trial exists only there.
 */
export type AccessGroup = 'trial' | 'paying' | 'grant' | 'extra' | 'ended' | 'unknown';

const ENDED_STATUSES: readonly string[] = ['canceled', 'expired'];
const LATE_STATUSES: readonly string[] = ['past_due', 'grace'];

type GroupRow = Pick<SubscriptionDetailRow, 'status' | 'entitlementStatus' | 'billingCycle' | 'paidThrough'>;

/**
 * A CANCELED plan keeps its paid features until `paid_through`, exactly as the
 * server's entitlement checks read it (`status in ('active','canceled') and
 * paid_through > now`, migration 20260831000000_b4_commercial_platform.sql).
 * Measured from the PAGE'S one clock reading, as timeLeft() is.
 */
function isCanceledButPaidUp(row: GroupRow, nowMs: number): boolean {
  if (row.status === 'expired' || row.entitlementStatus === 'expired') return false;
  if (row.status !== 'canceled' && row.entitlementStatus !== 'canceled') return false;
  const paidUntil = Date.parse(row.paidThrough);
  return Number.isFinite(paidUntil) && Number.isFinite(nowMs) && paidUntil > nowMs;
}

export function accessGroup(row: GroupRow, nowMs: number): AccessGroup {
  if (isCanceledButPaidUp(row, nowMs)) return isAdminGrantCycle(row.billingCycle) ? 'grant' : 'paying';
  if (ENDED_STATUSES.includes(row.status) || ENDED_STATUSES.includes(row.entitlementStatus)) return 'ended';
  if (LATE_STATUSES.includes(row.status) || LATE_STATUSES.includes(row.entitlementStatus)) return 'extra';
  if (row.entitlementStatus === 'trialing') return 'trial';
  if (isAdminGrantCycle(row.billingCycle)) return 'grant';
  if (row.status === 'active') return 'paying';
  return 'unknown';
}

export type AccessGroupCounts = Readonly<Record<AccessGroup, number>>;

export function accessGroupCounts(rows: readonly GroupRow[], nowMs: number): AccessGroupCounts {
  const counts: Record<AccessGroup, number> = { trial: 0, paying: 0, grant: 0, extra: 0, ended: 0, unknown: 0 };
  for (const row of rows) counts[accessGroup(row, nowMs)] += 1;
  return counts;
}

/** The access statuses in lifecycle order, then anything unrecognised. */
export const ACCESS_STATUS_ORDER = Object.freeze([
  'trialing',
  'active',
  'past_due',
  'grace',
  'canceled',
  'expired',
] as const);

export interface StatusCount {
  status: string;
  count: number;
}

/**
 * How many rows hold each status, in lifecycle order, zeros left out. An
 * unrecognised status keeps its own key (the page humanises it) and comes last.
 */
export function statusCounts(statuses: readonly string[], order: readonly string[]): readonly StatusCount[] {
  const tally = new Map<string, number>();
  for (const status of statuses) tally.set(status, (tally.get(status) ?? 0) + 1);
  const known = order.filter((status) => tally.has(status));
  const rest = [...tally.keys()].filter((status) => !order.includes(status)).sort();
  return [...known, ...rest].map((status) => ({ status, count: tally.get(status) ?? 0 }));
}

// ───────────────────────────────────────────────────────── time left

export type TimeLeftKind = 'ends' | 'ended' | 'none';

export interface TimeLeft {
  kind: TimeLeftKind;
  /** Whole days: left until the date (rounded down) or since it. 0 = within a day. */
  days: number;
  /** The date the words are about, or null. */
  on: string | null;
}

const NO_TIME: TimeLeft = Object.freeze({ kind: 'none', days: 0, on: null });

function later(left: string | null, right: string | null): string | null {
  const a = left === null ? Number.NaN : Date.parse(left);
  const b = right === null ? Number.NaN : Date.parse(right);
  if (!Number.isFinite(a)) return Number.isFinite(b) ? right : null;
  if (!Number.isFinite(b)) return left;
  return b > a ? right : left;
}

/**
 * "Ends in N days" / "ended N days ago", from the PAGE'S one clock reading.
 *
 * A row with a next date counts towards it (the same date the "Next billing"
 * column prints). A canceled or expired row has none by design, so it counts
 * from the day its access ran out: the later of `paid_through` and the grace
 * end. Anything else says nothing rather than guess.
 */
export function timeLeft(
  row: Pick<SubscriptionDetailRow, 'status' | 'nextBilling' | 'paidThrough' | 'graceEndsAt'>,
  nowMs: number,
): TimeLeft {
  const on =
    row.nextBilling.on ?? (ENDED_STATUSES.includes(row.status) ? later(row.paidThrough, row.graceEndsAt) : null);
  if (on === null) return NO_TIME;
  const at = Date.parse(on);
  if (!Number.isFinite(at) || !Number.isFinite(nowMs)) return NO_TIME;
  const diff = at - nowMs;
  return diff >= 0
    ? { kind: 'ends', days: Math.floor(diff / DAY_MS), on }
    : { kind: 'ended', days: Math.floor(-diff / DAY_MS), on };
}

/** The length of one paid cycle, in days, or null when there is no fixed one. */
export function cycleWindowDays(cycle: string): number | null {
  if (cycle === 'monthly') return 30;
  if (cycle === 'annual') return 365;
  return null;
}

/**
 * The time-left meter: only for a PAID cycle that is still running, measured
 * against the cycle's own length. A trial, a grant or a grace period has no
 * known full length here, so it gets words and no meter.
 */
export function timeLeftMeter(
  row: Pick<SubscriptionDetailRow, 'billingCycle' | 'nextBilling'>,
  left: TimeLeft,
): { value: number; max: number } | null {
  if (left.kind !== 'ends' || row.nextBilling.basis !== 'paid_through') return null;
  const window = cycleWindowDays(row.billingCycle);
  if (window === null) return null;
  return { value: Math.min(left.days, window), max: window };
}

/** Past due now, or among the rows whose date falls within the horizon. */
export function needsAttention(
  row: Pick<SubscriptionDetailRow, 'id' | 'status' | 'entitlementStatus'>,
  upcomingIds: ReadonlySet<string>,
): boolean {
  return upcomingIds.has(row.id) || row.status === 'past_due' || row.entitlementStatus === 'past_due';
}

// ───────────────────────────────────────────────────── payment orders

/**
 * A payment order's states, in the order an order moves through them: every
 * value the `payment_orders.status` check allows (migration
 * 20260831000000_b4_commercial_platform.sql), so no order is left uncounted.
 */
export const PAYMENT_STATE_ORDER = Object.freeze([
  'created',
  'pending',
  'verified',
  'failed',
  'canceled',
  'expired',
] as const);

// A state keeps one colour on every page: `expired` and `canceled` match
// statusSeries() in lib/adminPresentation.ts; the rest take the free slots.
const PAYMENT_STATE_SERIES: Readonly<Record<string, number>> = Object.freeze({
  verified: 1,
  pending: 2,
  failed: 3,
  canceled: 4,
  created: 5,
  expired: 6,
});

export function paymentStateSeries(status: string): number {
  return Object.hasOwn(PAYMENT_STATE_SERIES, status) ? PAYMENT_STATE_SERIES[status] ?? 0 : 0;
}

const PAYMENT_STATE_MEANINGS: Readonly<Record<string, string>> = Object.freeze({
  created: 'A payment was started, but the pharmacy did not go on to pay.',
  pending: 'Waiting for the payment company to confirm it.',
  verified: 'Paid. The payment company confirmed the money.',
  failed: 'The payment did not go through.',
  canceled: 'Stopped before it was paid: the pharmacy cancelled it, or another payment of theirs went through first.',
  expired: 'Not paid in time, so the order was closed.',
});

export const UNKNOWN_PAYMENT_STATE_MEANING = 'This state has no plain description yet.';

/** One plain English sentence for a stored payment-order state. */
export function paymentStateMeaning(status: string): string {
  return Object.hasOwn(PAYMENT_STATE_MEANINGS, status)
    ? PAYMENT_STATE_MEANINGS[status] ?? UNKNOWN_PAYMENT_STATE_MEANING
    : UNKNOWN_PAYMENT_STATE_MEANING;
}

// ─────────────────────────────────────────────────── change history

const AUDIT_OUTCOMES: Readonly<Record<string, { word: string; tone: Tone }>> = Object.freeze({
  success: { word: 'Done', tone: 'good' },
  failure: { word: 'Failed', tone: 'problem' },
  denied: { word: 'Refused', tone: 'attention' },
});

/** The word and tone for an audit row's outcome; an unknown one stays neutral. */
export function auditOutcomeBadge(outcome: string): { word: string; tone: Tone } | null {
  return Object.hasOwn(AUDIT_OUTCOMES, outcome) ? AUDIT_OUTCOMES[outcome] ?? null : null;
}
