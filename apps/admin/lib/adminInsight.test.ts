import { describe, expect, test } from 'vitest';
import {
  districtCounts,
  districtListHref,
  peakWhenNothingHidden,
  planSeries,
  totalWhenNothingHidden,
} from './adminInsight';

describe('planSeries', () => {
  test('each plan keeps one colour, and an unknown plan is neutral', () => {
    expect(planSeries('pro')).toBe(1);
    expect(planSeries('ultra')).toBe(4);
    expect(planSeries('free')).toBe(0);
    expect(planSeries('something_else')).toBe(0);
  });

  test('an inherited property name is not a plan', () => {
    expect(planSeries('constructor')).toBe(0);
    expect(planSeries('__proto__')).toBe(0);
  });
});

describe('totalWhenNothingHidden', () => {
  test('adds a fully visible series', () => {
    expect(totalWhenNothingHidden([5, 6, 7])).toBe(18);
  });

  test('an empty series is a real zero', () => {
    expect(totalWhenNothingHidden([])).toBe(0);
  });

  test('ONE hidden value means no total at all, wherever it is', () => {
    expect(totalWhenNothingHidden([null])).toBeNull();
    expect(totalWhenNothingHidden([5, null])).toBeNull();
    expect(totalWhenNothingHidden([null, 5, 6])).toBeNull();
  });
});

describe('peakWhenNothingHidden', () => {
  test('names the largest value and its position, the earliest on a tie', () => {
    expect(peakWhenNothingHidden([5, 9, 7, 9])).toEqual({ value: 9, index: 1 });
  });

  test('nothing when any value is hidden', () => {
    expect(peakWhenNothingHidden([5, null, 9])).toBeNull();
  });

  test('nothing for an empty or all-zero series', () => {
    expect(peakWhenNothingHidden([])).toBeNull();
    expect(peakWhenNothingHidden([0, 0])).toBeNull();
  });
});

describe('districtCounts', () => {
  test('largest first, ties by name, no district last', () => {
    const rows = [
      { district: 'Sylhet' },
      { district: null },
      { district: 'Dhaka' },
      { district: ' Dhaka ' },
      { district: 'Khulna' },
      { district: '' },
      { district: null },
      { district: null },
    ];
    expect(districtCounts(rows)).toEqual([
      { district: 'Dhaka', count: 2 },
      { district: 'Khulna', count: 1 },
      { district: 'Sylhet', count: 1 },
      { district: null, count: 4 },
    ]);
  });

  test('no rows, no districts', () => {
    expect(districtCounts([])).toEqual([]);
  });
});

describe('districtListHref', () => {
  test('a district name is encoded, never pasted into the URL', () => {
    expect(districtListHref('Dhaka')).toBe('/pharmacies?district=Dhaka');
    expect(districtListHref('Cox’s Bazar & more')).toBe(
      '/pharmacies?district=Cox%E2%80%99s%20Bazar%20%26%20more',
    );
  });
});
