import { describe, expect, test } from 'vitest';
import {
  caseCounts,
  daysUntil,
  hasListFilter,
  memberRoleKind,
  otherName,
  peopleBreakdown,
  placeLine,
  planEndState,
  shopAccessKind,
  shopLimitReason,
} from './adminPharmacyPresentation';

describe('the pharmacy pages: pure presentation helpers', () => {
  test('a date range alone is a filter (an empty list then is not "nobody joined")', () => {
    expect(hasListFilter({})).toBe(false);
    expect(hasListFilter({ search: '  ' })).toBe(false);
    expect(hasListFilter({ from: '2026-12-01' })).toBe(true);
    expect(hasListFilter({ to: '2026-12-01' })).toBe(true);
    expect(hasListFilter({ plan: 'pro' })).toBe(true);
  });

  test('access and limit reasons map only the keys the server writes', () => {
    expect(shopAccessKind('active')).toBe('working');
    expect(shopAccessKind('read_only')).toBe('limited');
    expect(shopAccessKind('suspended')).toBe('other');
    expect(shopLimitReason(null)).toBe('none');
    expect(shopLimitReason(' ')).toBe('none');
    expect(shopLimitReason('plan_shop_limit')).toBe('shop_limit');
    expect(shopLimitReason('plan_staff_limit')).toBe('staff_limit');
    expect(shopLimitReason('something_new')).toBe('other');
  });

  test('place and second name say only what is known and new', () => {
    expect(placeLine('Banani', 'Dhaka')).toBe('Banani, Dhaka');
    expect(placeLine(null, 'Dhaka')).toBe('Dhaka');
    expect(placeLine('Dhaka', 'Dhaka')).toBe('Dhaka');
    expect(placeLine(' ', null)).toBeNull();
    expect(otherName('Banani Pharmacy', 'Banani Pharmacy')).toBeNull();
    expect(otherName('বনানী ফার্মেসি', 'Banani Pharmacy')).toBe('Banani Pharmacy');
    expect(otherName('X', null)).toBeNull();
  });

  test('days are Bangladesh calendar days from the page clock', () => {
    // 2026-12-14 20:00 Dhaka = 14:00 UTC.
    const now = Date.parse('2026-12-14T14:00:00.000Z');
    // 2026-12-15 01:00 Dhaka is tomorrow, though only five hours away.
    expect(daysUntil('2026-12-14T19:00:00.000Z', now)).toBe(1);
    expect(daysUntil('2026-12-14T00:00:00.000Z', now)).toBe(0);
    expect(daysUntil('2026-12-10T00:00:00.000Z', now)).toBe(-4);
    expect(daysUntil(null, now)).toBeNull();
    expect(daysUntil('not a date', now)).toBeNull();
    expect(daysUntil('2026-12-14T00:00:00.000Z', Number.NaN)).toBeNull();
  });

  test('the plan end state', () => {
    expect(planEndState(null)).toBe('unknown');
    expect(planEndState(-1)).toBe('ended');
    expect(planEndState(0)).toBe('today');
    expect(planEndState(7)).toBe('soon');
    expect(planEndState(8)).toBe('later');
  });

  test('people are counted by role, paused apart, and an empty list is all zero', () => {
    expect(peopleBreakdown([])).toEqual({ owners: 0, managers: 0, staff: 0, others: 0, paused: 0, total: 0 });
    expect(
      peopleBreakdown([
        { role: 'owner', isActive: true },
        { role: 'staff', isActive: true },
        { role: 'staff', isActive: false },
        { role: 'manager', isActive: true },
        { role: 'cashier', isActive: true },
      ]),
    ).toEqual({ owners: 1, managers: 1, staff: 1, others: 1, paused: 1, total: 5 });
    expect(memberRoleKind('owner')).toBe('owner');
    expect(memberRoleKind('cashier')).toBe('other');
  });

  test('case counts', () => {
    expect(caseCounts([])).toEqual({ open: 0, done: 0, total: 0 });
    expect(caseCounts([{ isOpen: true }, { isOpen: false }, { isOpen: true }])).toEqual({ open: 2, done: 1, total: 3 });
  });
});
