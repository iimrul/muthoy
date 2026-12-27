// lib/adminBillingPresentation.ts — the pure helpers behind the redesigned
// /subscriptions and /payments pages (2026-12-14), and the Bengali for every
// English word those pages print through a VARIABLE `t(...)` call (the
// completeness scan in lib/adminI18n.test.ts only sees literals).

import { describe, expect, test } from 'vitest';
import { BN_DICTIONARY } from '../i18n/bn';
import {
  accessGroup,
  accessGroupCounts,
  ACCESS_STATUS_ORDER,
  auditOutcomeBadge,
  cycleWindowDays,
  needsAttention,
  PAYMENT_STATE_ORDER,
  paymentStateMeaning,
  paymentStateSeries,
  statusCounts,
  timeLeft,
  timeLeftMeter,
  UNKNOWN_PAYMENT_STATE_MEANING,
} from './adminBillingPresentation';
import { OUTCOME_SENTENCES } from './adminOutcomes';
import { statusSeries } from './adminPresentation';
import { nextBillingBasisLabel, type NextBillingBasis } from './adminSubscriptionViews';
import { billingCycleLabel } from './adminViews';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 14, 6, 0, 0);
const iso = (ms: number): string => new Date(ms).toISOString();

function row(over: Partial<{
  id: string; status: string; entitlementStatus: string; billingCycle: string;
  on: string | null; basis: NextBillingBasis; paidThrough: string; graceEndsAt: string | null;
}> = {}) {
  return {
    id: over.id ?? 'a',
    status: over.status ?? 'active',
    entitlementStatus: over.entitlementStatus ?? 'active',
    billingCycle: over.billingCycle ?? 'monthly',
    nextBilling: { on: over.on === undefined ? iso(NOW + 10 * DAY) : over.on, basis: over.basis ?? 'paid_through' },
    paidThrough: over.paidThrough ?? iso(NOW + 10 * DAY),
    graceEndsAt: over.graceEndsAt ?? null,
  };
}

describe('accessGroup: where a subscription stands, in four plain groups', () => {
  test.each([
    [{ status: 'active', entitlementStatus: 'active' }, 'paying'],
    [{ status: 'active', entitlementStatus: 'trialing' }, 'trial'],
    [{ status: 'active', entitlementStatus: 'active', billingCycle: 'grant' }, 'grant'],
    [{ status: 'past_due', entitlementStatus: 'active' }, 'extra'],
    [{ status: 'active', entitlementStatus: 'past_due' }, 'extra'],
    [{ status: 'grace', entitlementStatus: 'grace' }, 'extra'],
    [{ status: 'canceled', entitlementStatus: 'active', paidThrough: iso(NOW - DAY) }, 'ended'],
    [{ status: 'expired', entitlementStatus: 'expired' }, 'ended'],
    [{ status: 'odd', entitlementStatus: 'unknown' }, 'unknown'],
  ] as const)('%o -> %s', (over, group) => {
    expect(accessGroup(row(over), NOW)).toBe(group);
  });

  test('counts every row exactly once, zeros included', () => {
    const counts = accessGroupCounts([row(), row({ entitlementStatus: 'trialing' }), row({ status: 'expired' })], NOW);
    expect(counts).toEqual({ trial: 1, paying: 1, grant: 0, extra: 0, ended: 1, unknown: 0 });
    expect(accessGroupCounts([], NOW)).toEqual({ trial: 0, paying: 0, grant: 0, extra: 0, ended: 0, unknown: 0 });
  });

  // The server keeps a CANCELED plan's paid features until paid_through
  // (`status in ('active','canceled') and paid_through > now`), so the tiles
  // must not call it "Ended" while the table row says it ends in N days.
  test('a canceled plan still paid up counts where its features are: paying, or given free', () => {
    const paidUp = { status: 'canceled', entitlementStatus: 'canceled', paidThrough: iso(NOW + 27 * DAY) };
    expect(accessGroup(row(paidUp), NOW)).toBe('paying');
    expect(accessGroup(row({ ...paidUp, entitlementStatus: 'active' }), NOW)).toBe('paying');
    expect(accessGroup(row({ ...paidUp, billingCycle: 'grant' }), NOW)).toBe('grant');
  });

  test('a canceled plan whose paid time has run out, or is unreadable, is ended', () => {
    const base = { status: 'canceled', entitlementStatus: 'canceled' };
    expect(accessGroup(row({ ...base, paidThrough: iso(NOW - DAY) }), NOW)).toBe('ended');
    expect(accessGroup(row({ ...base, paidThrough: iso(NOW) }), NOW)).toBe('ended');
    expect(accessGroup(row({ ...base, paidThrough: 'not a date' }), NOW)).toBe('ended');
    expect(accessGroup(row({ ...base, paidThrough: iso(NOW + DAY) }), Number.NaN)).toBe('ended');
    // Expired always wins, whatever paid_through says.
    expect(accessGroup(row({ status: 'canceled', entitlementStatus: 'expired', paidThrough: iso(NOW + DAY) }), NOW)).toBe('ended');
  });

  test('the counts follow the same clock', () => {
    const rows = [
      row({ status: 'canceled', entitlementStatus: 'canceled', paidThrough: iso(NOW + 27 * DAY) }),
      row({ status: 'canceled', entitlementStatus: 'canceled', paidThrough: iso(NOW - 3 * DAY) }),
    ];
    expect(accessGroupCounts(rows, NOW)).toEqual({ trial: 0, paying: 1, grant: 0, extra: 0, ended: 1, unknown: 0 });
  });
});

describe('statusCounts', () => {
  test('lifecycle order, zeros left out, unknown statuses last and kept', () => {
    expect(statusCounts(['expired', 'active', 'weird', 'active', 'trialing'], ACCESS_STATUS_ORDER)).toEqual([
      { status: 'trialing', count: 1 },
      { status: 'active', count: 2 },
      { status: 'expired', count: 1 },
      { status: 'weird', count: 1 },
    ]);
    expect(statusCounts([], ACCESS_STATUS_ORDER)).toEqual([]);
  });
});

describe('timeLeft: from the page clock, never a second one', () => {
  test('a future date counts whole days left, rounded down', () => {
    expect(timeLeft(row({ on: iso(NOW + 3 * DAY + 5) }), NOW)).toMatchObject({ kind: 'ends', days: 3 });
    expect(timeLeft(row({ on: iso(NOW + DAY / 2) }), NOW)).toMatchObject({ kind: 'ends', days: 0 });
  });

  test('a past date counts days since', () => {
    expect(timeLeft(row({ on: iso(NOW - 2 * DAY - 5) }), NOW)).toMatchObject({ kind: 'ended', days: 2 });
  });

  test('an ended row with no next date counts from the later of paid-through and grace end', () => {
    const ended = row({
      status: 'expired', on: null, basis: 'none',
      paidThrough: iso(NOW - 9 * DAY), graceEndsAt: iso(NOW - 4 * DAY),
    });
    expect(timeLeft(ended, NOW)).toEqual({ kind: 'ended', days: 4, on: iso(NOW - 4 * DAY) });
  });

  test('a running row with no date, or an unreadable date, says nothing', () => {
    expect(timeLeft(row({ on: null, basis: 'none' }), NOW).kind).toBe('none');
    expect(timeLeft(row({ on: 'not a date' }), NOW).kind).toBe('none');
    expect(timeLeft(row({ status: 'canceled', on: null, paidThrough: '' }), NOW).kind).toBe('none');
  });
});

describe('timeLeftMeter: only for a running paid cycle of known length', () => {
  test('monthly and annual cycles are measured against their own length', () => {
    expect(cycleWindowDays('monthly')).toBe(30);
    expect(cycleWindowDays('annual')).toBe(365);
    expect(cycleWindowDays('grant')).toBeNull();
    const monthly = row({ on: iso(NOW + 12 * DAY) });
    expect(timeLeftMeter(monthly, timeLeft(monthly, NOW))).toEqual({ value: 12, max: 30 });
  });

  test('never more than full, and nothing for a trial, a grace period, a grant or an ended row', () => {
    const odd = row({ on: iso(NOW + 40 * DAY) });
    expect(timeLeftMeter(odd, timeLeft(odd, NOW))).toEqual({ value: 30, max: 30 });
    for (const other of [
      row({ basis: 'trial_ends_at' }),
      row({ basis: 'grace_ends_at' }),
      row({ billingCycle: 'grant', basis: 'grant_ends_at' }),
      row({ on: iso(NOW - DAY) }),
    ]) {
      expect(timeLeftMeter(other, timeLeft(other, NOW))).toBeNull();
    }
  });
});

describe('needsAttention', () => {
  test('ending soon (by the page horizon) or past due', () => {
    expect(needsAttention(row({ id: 'x' }), new Set(['x']))).toBe(true);
    expect(needsAttention(row({ status: 'past_due' }), new Set())).toBe(true);
    expect(needsAttention(row({ entitlementStatus: 'past_due' }), new Set())).toBe(true);
    expect(needsAttention(row(), new Set())).toBe(false);
  });
});

describe('payment states', () => {
  test('every state has a meaning; an unknown one gets the fixed fallback', () => {
    for (const state of PAYMENT_STATE_ORDER) {
      expect(paymentStateMeaning(state)).not.toBe(UNKNOWN_PAYMENT_STATE_MEANING);
    }
    expect(paymentStateMeaning('constructor')).toBe(UNKNOWN_PAYMENT_STATE_MEANING);
  });

  test('each state has its own colour, and a shared status keeps the colour it has elsewhere', () => {
    const series = PAYMENT_STATE_ORDER.map(paymentStateSeries);
    expect(new Set(series).size).toBe(series.length);
    expect(series.every((value) => value >= 1 && value <= 6)).toBe(true);
    expect(paymentStateSeries('expired')).toBe(statusSeries('expired'));
    expect(paymentStateSeries('canceled')).toBe(statusSeries('canceled'));
    expect(paymentStateSeries('toString')).toBe(0);
  });

  test('every state the database allows is listed, so the parts add up to every order', () => {
    // The payment_orders.status check in 20260831000000_b4_commercial_platform.sql.
    expect([...PAYMENT_STATE_ORDER].sort()).toEqual(['canceled', 'created', 'expired', 'failed', 'pending', 'verified']);
    const statuses = ['verified', 'canceled', 'verified', 'created', 'refunded'];
    const counts = statusCounts(statuses, PAYMENT_STATE_ORDER);
    expect(counts.reduce((sum, entry) => sum + entry.count, 0)).toBe(statuses.length);
    expect(counts.map((entry) => entry.status)).toEqual(['created', 'verified', 'canceled', 'refunded']);
  });

  test('audit outcomes have a word and a tone; an unknown one has none', () => {
    expect(auditOutcomeBadge('success')).toEqual({ word: 'Done', tone: 'good' });
    expect(auditOutcomeBadge('failure')?.tone).toBe('problem');
    expect(auditOutcomeBadge('denied')?.tone).toBe('attention');
    expect(auditOutcomeBadge('hasOwnProperty')).toBeNull();
  });
});

describe('Bengali for the words these pages print through a variable', () => {
  test('every one of them has a translation', () => {
    const words = [
      ...(['paid_through', 'trial_ends_at', 'grace_ends_at', 'grant_ends_at', 'none'] as const).map(nextBillingBasisLabel),
      ...['monthly', 'annual', 'grant'].map(billingCycleLabel),
      ...PAYMENT_STATE_ORDER.map(paymentStateMeaning),
      UNKNOWN_PAYMENT_STATE_MEANING,
      ...['success', 'failure', 'denied'].map((outcome) => auditOutcomeBadge(outcome)?.word ?? ''),
      OUTCOME_SENTENCES.failed,
      OUTCOME_SENTENCES.applied_unrecorded,
      'Payment order marked expired.',
    ];
    expect(words.filter((word) => !BN_DICTIONARY.has(word))).toEqual([]);
  });
});
