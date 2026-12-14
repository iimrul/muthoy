import { describe, expect, test } from 'vitest';
import {
  calendarDaysFrom,
  countListViews,
  filterAccountList,
  formatDhakaDay,
  grantBasePaidThrough,
  isEndingSoon,
  isGrantReasonValid,
  layoutPeriod,
  parseGrantDays,
  previewPlanGrant,
  readListSearch,
  readListView,
} from './adminAccountsPresentation';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-14T06:00:00.000Z'); // 12:00 in Dhaka
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

describe('the days box, read the way the shared schema reads it', () => {
  test('whole numbers from 1 to 366 pass', () => {
    expect(parseGrantDays('1')).toBe(1);
    expect(parseGrantDays('30')).toBe(30);
    expect(parseGrantDays(' 366 ')).toBe(366);
    expect(parseGrantDays(45)).toBe(45);
  });

  test('empty, zero, too many, fractional and words are refused', () => {
    for (const raw of ['', '   ', '0', '367', '-3', '2.5', 'ten', 'NaN']) {
      expect(parseGrantDays(raw), raw).toBeNull();
    }
  });

  test('a reason must be 5 to 500 characters once trimmed', () => {
    expect(isGrantReasonValid('    abc    ')).toBe(false);
    expect(isGrantReasonValid('promo')).toBe(true);
    expect(isGrantReasonValid('x'.repeat(500))).toBe(true);
    expect(isGrantReasonValid('x'.repeat(501))).toBe(false);
  });
});

describe('previewPlanGrant mirrors admin_grant_plan (migration 42)', () => {
  test('with no live subscription the days start now, extra time is 7 days more', () => {
    const preview = previewPlanGrant({ nowMs: NOW, currentPaidThroughMs: null, days: 30 });
    expect(preview).toEqual({
      startMs: NOW,
      paidThroughMs: NOW + 30 * DAY,
      extraTimeEndsMs: NOW + 37 * DAY,
      extendsCurrent: false,
    });
  });

  test('paid days still left: the new days are added after them', () => {
    const paid = NOW + 10 * DAY;
    const preview = previewPlanGrant({ nowMs: NOW, currentPaidThroughMs: paid, days: 30 });
    expect(preview?.startMs).toBe(paid);
    expect(preview?.paidThroughMs).toBe(paid + 30 * DAY);
    expect(preview?.extraTimeEndsMs).toBe(paid + 37 * DAY);
    expect(preview?.extendsCurrent).toBe(true);
  });

  test('a paid-through date in the past (or exactly now) starts from now', () => {
    expect(previewPlanGrant({ nowMs: NOW, currentPaidThroughMs: NOW - DAY, days: 7 })?.startMs).toBe(NOW);
    expect(previewPlanGrant({ nowMs: NOW, currentPaidThroughMs: NOW, days: 7 })?.extendsCurrent).toBe(false);
  });

  test('days the server would refuse give no preview at all', () => {
    expect(previewPlanGrant({ nowMs: NOW, currentPaidThroughMs: null, days: 0 })).toBeNull();
    expect(previewPlanGrant({ nowMs: NOW, currentPaidThroughMs: null, days: 367 })).toBeNull();
    expect(previewPlanGrant({ nowMs: NOW, currentPaidThroughMs: null, days: 1.5 })).toBeNull();
  });

  test('the base is the first row (newest first) in an extendable status', () => {
    const rows = [
      { status: 'expired', paidThrough: '2027-03-01T00:00:00.000Z' },
      { status: 'canceled', paidThrough: '2027-01-01T00:00:00.000Z' },
      { status: 'active', paidThrough: '2027-02-01T00:00:00.000Z' },
    ];
    expect(grantBasePaidThrough(rows)).toBe(Date.parse('2027-01-01T00:00:00.000Z'));
    expect(grantBasePaidThrough([{ status: 'trialing', paidThrough: '2027-01-01T00:00:00.000Z' }])).toBeNull();
    expect(grantBasePaidThrough([{ status: 'active', paidThrough: '' }])).toBeNull();
    expect(grantBasePaidThrough([])).toBeNull();
  });
});

describe('dates on the Dhaka calendar', () => {
  test('a day is printed with the given month names and Latin digits', () => {
    expect(formatDhakaDay(NOW, MONTHS)).toBe('14 Dec 2026');
    // 20:00 UTC on the 31st is already 1 Jan in Dhaka.
    expect(formatDhakaDay(Date.parse('2026-12-31T20:00:00.000Z'), MONTHS)).toBe('1 Jan 2027');
    expect(formatDhakaDay(Number.NaN, MONTHS)).toBe('—');
  });

  test('calendar days count Dhaka days, not 24-hour blocks', () => {
    expect(calendarDaysFrom(NOW, NOW)).toBe(0);
    expect(calendarDaysFrom(NOW, Date.parse('2026-12-14T18:30:00.000Z'))).toBe(1); // 00:30 tomorrow
    expect(calendarDaysFrom(NOW, NOW - DAY)).toBe(-1);
    expect(calendarDaysFrom(NOW, null)).toBeNull();
  });
});

describe('layoutPeriod places periods and today on one track', () => {
  test('positions are shares of the whole span', () => {
    const layout = layoutPeriod(NOW, [
      { id: 'paid', kind: 'paid', fromMs: NOW, toMs: NOW + 30 * DAY },
      { id: 'extra', kind: 'extra', fromMs: NOW + 30 * DAY, toMs: NOW + 40 * DAY },
    ]);
    expect(layout.todayLeft).toBe(0);
    expect(layout.segments).toEqual([
      { id: 'paid', kind: 'paid', left: 0, width: 75 },
      { id: 'extra', kind: 'extra', left: 75, width: 25 },
    ]);
  });

  test('today after every period sits at the right end', () => {
    const layout = layoutPeriod(NOW, [{ id: 'paid', kind: 'paid', fromMs: NOW - 10 * DAY, toMs: NOW - 5 * DAY }]);
    expect(layout.todayLeft).toBe(100);
    expect(layout.segments[0]).toEqual({ id: 'paid', kind: 'paid', left: 0, width: 50 });
  });

  test('a zero span and unreadable segments never produce NaN', () => {
    expect(layoutPeriod(NOW, [])).toEqual({ segments: [], todayLeft: 0 });
    const layout = layoutPeriod(NOW, [
      { id: 'same', kind: 'paid', fromMs: NOW, toMs: NOW },
      { id: 'bad', kind: 'paid', fromMs: Number.NaN, toMs: NOW },
      { id: 'reversed', kind: 'paid', fromMs: NOW + DAY, toMs: NOW },
    ]);
    expect(layout).toEqual({ segments: [{ id: 'same', kind: 'paid', left: 0, width: 0 }], todayLeft: 0 });
  });
});

describe('the account list views', () => {
  const accounts = [
    { tier: 'free', primaryShopName: 'Banani Pharmacy', accessEndsAt: null },
    { tier: 'pro', primaryShopName: 'Gulshan Drugs', accessEndsAt: new Date(NOW + 3 * DAY).toISOString() },
    { tier: 'ultra', primaryShopName: 'Mirpur Medicine', accessEndsAt: new Date(NOW + 60 * DAY).toISOString() },
    { tier: 'pro', primaryShopName: 'Uttara Care', accessEndsAt: new Date(NOW - 2 * DAY).toISOString() },
  ];

  test('unknown views fall back to all; search is trimmed and capped', () => {
    expect(readListView('ending')).toBe('ending');
    expect(readListView(['pro', 'free'])).toBe('pro');
    expect(readListView('constructor')).toBe('all');
    expect(readListView(undefined)).toBe('all');
    expect(readListSearch('  dhaka ')).toBe('dhaka');
    expect(readListSearch('x'.repeat(300))).toHaveLength(120);
  });

  test('ending soon means today up to 14 days ahead, not already past', () => {
    expect(isEndingSoon(NOW, accounts[1]?.accessEndsAt ?? null)).toBe(true);
    expect(isEndingSoon(NOW, accounts[2]?.accessEndsAt ?? null)).toBe(false);
    expect(isEndingSoon(NOW, accounts[3]?.accessEndsAt ?? null)).toBe(false);
    expect(isEndingSoon(NOW, null)).toBe(false);
  });

  test('each view and the search keep the right accounts, in order', () => {
    const names = (view: Parameters<typeof filterAccountList>[1], search = '') =>
      filterAccountList(accounts, view, search, NOW).map((account) => account.primaryShopName);
    expect(names('all')).toHaveLength(4);
    expect(names('pro')).toEqual(['Gulshan Drugs', 'Uttara Care']);
    expect(names('ending')).toEqual(['Gulshan Drugs']);
    expect(names('all', 'MIRPUR')).toEqual(['Mirpur Medicine']);
    expect(names('free', 'mirpur')).toEqual([]);
  });

  test('the counts per view, including an empty list', () => {
    expect(countListViews(accounts, NOW)).toEqual({ all: 4, free: 1, pro: 2, ultra: 1, ending: 1 });
    expect(countListViews([], NOW)).toEqual({ all: 0, free: 0, pro: 0, ultra: 0, ending: 0 });
  });
});
