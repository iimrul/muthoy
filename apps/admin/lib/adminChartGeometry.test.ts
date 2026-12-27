// 2026-12-08 redesign — the arithmetic behind the server-drawn figures.
//
// Three promises are tested for every function, because each one is a way a
// chart can lie without anybody noticing:
//   - a HIDDEN value is never drawn or counted as zero;
//   - a ZERO TOTAL gives 0, never NaN or Infinity;
//   - nothing is invented: no line across a gap, no rounded-up "100%".

import { describe, expect, test } from 'vitest';
import {
  formatShare,
  meterFraction,
  percentWidth,
  rankedLayout,
  shareLayout,
  sparklineShape,
  summarizeSeries,
  trendMarks,
} from './adminChartGeometry';

const BOX = { width: 100, height: 40, padding: 4 };
const NOT_A_NUMBER = /NaN|Infinity|undefined/;

describe('summarizeSeries', () => {
  test('adds the visible values and finds the peak and the latest', () => {
    // Arrange
    const values = [2, 5, 1, 4];

    // Act
    const summary = summarizeSeries(values);

    // Assert
    expect(summary).toEqual({
      total: 12,
      visibleCount: 4,
      hiddenCount: 0,
      peak: 5,
      peakIndex: 1,
      latest: 4,
      latestIndex: 3,
    });
  });

  test('a hidden value adds nothing and is counted as hidden, not as zero', () => {
    const summary = summarizeSeries([3, null, 7, null]);

    expect(summary.total).toBe(10);
    expect(summary.visibleCount).toBe(2);
    expect(summary.hiddenCount).toBe(2);
    // The latest VISIBLE value, not the hidden one after it.
    expect(summary.latest).toBe(7);
    expect(summary.latestIndex).toBe(2);
  });

  test('an empty series and an all-hidden series have no peak and no latest', () => {
    for (const values of [[], [null, null, null]]) {
      const summary = summarizeSeries(values);
      expect(summary.total).toBe(0);
      expect(summary.visibleCount).toBe(0);
      expect(summary.peak).toBeNull();
      expect(summary.peakIndex).toBeNull();
      expect(summary.latest).toBeNull();
      expect(summary.latestIndex).toBeNull();
    }
    expect(summarizeSeries([null, null, null]).hiddenCount).toBe(3);
  });

  test('a real zero is a value: it is the peak of a series of zeros', () => {
    const summary = summarizeSeries([0, 0, 0]);

    expect(summary.visibleCount).toBe(3);
    expect(summary.peak).toBe(0);
    expect(summary.peakIndex).toBe(0);
  });

  test('two days that tie keep the earlier one as the peak', () => {
    expect(summarizeSeries([4, 9, 9, 1]).peakIndex).toBe(1);
  });

  test('a value that is not a finite number is treated as hidden', () => {
    const summary = summarizeSeries([1, Number.NaN, Number.POSITIVE_INFINITY, 2]);

    expect(summary.total).toBe(3);
    expect(summary.hiddenCount).toBe(2);
  });
});

describe('trendMarks', () => {
  test('only the last visible point of an unbroken line is marked', () => {
    expect(trendMarks([1, 2, 3])).toEqual(['none', 'none', 'end']);
  });

  test('a point alone between two gaps gets its own mark', () => {
    expect(trendMarks([1, 2, null, 5, null, 7, 8])).toEqual([
      'none', 'none', 'none', 'lone', 'none', 'none', 'end',
    ]);
  });

  test('the end mark is the last VISIBLE point, not the last point', () => {
    expect(trendMarks([1, 2, null, null])).toEqual(['none', 'end', 'none', 'none']);
  });

  test('a single visible point is the end, and a hidden series has no mark', () => {
    expect(trendMarks([null, 4, null])).toEqual(['none', 'end', 'none']);
    expect(trendMarks([6])).toEqual(['end']);
    expect(trendMarks([null, null])).toEqual(['none', 'none']);
    expect(trendMarks([])).toEqual([]);
  });

  test('a lone first point is marked, so one published day is never invisible', () => {
    expect(trendMarks([3, null, 4, 5])).toEqual(['lone', 'none', 'none', 'end']);
  });
});

describe('sparklineShape', () => {
  test('an unbroken series is one line, one wash under it and an end marker', () => {
    const shape = sparklineShape([0, 5, 10], BOX);

    expect(shape.lines).toEqual(['M4 36 L50 20 L96 4']);
    // The wash is the same line closed down to the baseline.
    expect(shape.areas).toEqual(['M4 36 L50 20 L96 4 L96 36 L4 36 Z']);
    expect(shape.dots).toEqual([]);
    expect(shape.end).toEqual({ x: 96, y: 4 });
  });

  test('a hidden value BREAKS the line: the two sides are never joined', () => {
    const shape = sparklineShape([1, 2, null, 3, 4], BOX);

    expect(shape.lines).toHaveLength(2);
    expect(shape.areas).toHaveLength(2);
    // Neither path reaches the x of the hidden point (index 2 of 5 -> x 50).
    for (const line of shape.lines) expect(line).not.toContain('50 ');
    // The first run stops at index 1 (x 27), the second starts at index 3 (x 73).
    expect(shape.lines[0]?.endsWith('L27 20')).toBe(true);
    expect(shape.lines[1]?.startsWith('M73 12')).toBe(true);
  });

  test('a hidden value is never drawn on the baseline as if it were zero', () => {
    const shape = sparklineShape([8, null, 8], BOX);

    // Two lone points, no line at all: one dot and the end marker.
    expect(shape.lines).toEqual([]);
    expect(shape.areas).toEqual([]);
    expect(shape.dots).toEqual([{ x: 4, y: 4 }]);
    expect(shape.end).toEqual({ x: 96, y: 4 });
  });

  test('a single point sits in the middle and is only a marker', () => {
    const shape = sparklineShape([7], BOX);

    expect(shape.lines).toEqual([]);
    expect(shape.dots).toEqual([]);
    expect(shape.end).toEqual({ x: 50, y: 4 });
  });

  test('a series of zeros lies on the baseline: no division by a zero span', () => {
    const shape = sparklineShape([0, 0, 0], BOX);

    expect(shape.lines).toEqual(['M4 36 L50 36 L96 36']);
    expect(shape.end).toEqual({ x: 96, y: 36 });
    expect(JSON.stringify(shape)).not.toMatch(NOT_A_NUMBER);
  });

  test('nothing visible gives nothing to draw', () => {
    for (const values of [[], [null], [null, null, null]]) {
      expect(sparklineShape(values, BOX)).toEqual({ lines: [], areas: [], dots: [], end: null });
    }
  });

  test('the baseline is zero, so a high flat series sits at the top, not the bottom', () => {
    const shape = sparklineShape([5, 5], BOX);

    expect(shape.lines).toEqual(['M4 4 L96 4']);
  });

  test('a box smaller than its padding still gives finite coordinates', () => {
    const shape = sparklineShape([1, 2, 3], { width: 4, height: 4, padding: 10 });

    expect(JSON.stringify(shape)).not.toMatch(NOT_A_NUMBER);
    expect(shape.end).not.toBeNull();
  });

  test('coordinates carry at most two decimals', () => {
    const shape = sparklineShape([1, 2, 3, 4, 5, 6, 7], { width: 101, height: 37 });

    expect(shape.lines.join(' ')).not.toMatch(/\.\d{3}/);
  });
});

describe('formatShare', () => {
  test.each([
    [0, '0%'],
    [0.004, '<1%'],
    [0.42, '42%'],
    [0.996, '99%'],
    [1, '100%'],
  ])('%f is printed as %s', (share, expected) => {
    expect(formatShare(share)).toBe(expected);
  });

  test('never prints NaN, a negative share or more than the whole', () => {
    expect(formatShare(Number.NaN)).toBe('0%');
    expect(formatShare(-0.3)).toBe('0%');
    expect(formatShare(4)).toBe('100%');
    expect(formatShare(Number.POSITIVE_INFINITY)).toBe('0%');
  });
});

describe('shareLayout', () => {
  test('splits one whole into its parts', () => {
    const layout = shareLayout([
      { label: 'Active', value: 6 },
      { label: 'Trial', value: 3 },
      { label: 'Expired', value: 1 },
    ]);

    expect(layout.total).toBe(10);
    expect(layout.isDrawable).toBe(true);
    expect(layout.segments.map((segment) => segment.percent)).toEqual(['60%', '30%', '10%']);
    expect(layout.segments.map((segment) => segment.weight)).toEqual([6, 3, 1]);
  });

  test('a zero total is an answer: nothing to draw, no share, no NaN', () => {
    const layout = shareLayout([
      { label: 'Active', value: 0 },
      { label: 'Trial', value: 0 },
    ]);

    expect(layout.total).toBe(0);
    expect(layout.isDrawable).toBe(false);
    expect(layout.segments.map((segment) => segment.share)).toEqual([0, 0]);
    expect(layout.segments.map((segment) => segment.percent)).toEqual(['', '']);
    // The real zeros are still there for the legend.
    expect(layout.segments.map((segment) => segment.value)).toEqual([0, 0]);
    expect(JSON.stringify(layout)).not.toMatch(NOT_A_NUMBER);
  });

  test('no parts at all is not drawable either', () => {
    expect(shareLayout([])).toEqual({ total: 0, hiddenCount: 0, isDrawable: false, segments: [] });
  });

  test('one hidden part makes the whole unknown: no bar and no percentages', () => {
    const layout = shareLayout([
      { label: 'Active', value: 6 },
      { label: 'Trial', value: null },
    ]);

    expect(layout.hiddenCount).toBe(1);
    expect(layout.isDrawable).toBe(false);
    // "100%" for the visible part would claim the hidden one is zero.
    expect(layout.segments.map((segment) => segment.percent)).toEqual(['', '']);
    expect(layout.segments[1]?.value).toBeNull();
    expect(layout.segments[1]?.weight).toBe(0);
  });

  test('a tiny part keeps its real share: "<1%", never rounded to nothing or up', () => {
    const layout = shareLayout([
      { label: 'Active', value: 999 },
      { label: 'Expired', value: 1 },
    ]);

    expect(layout.segments.map((segment) => segment.percent)).toEqual(['99%', '<1%']);
    expect(layout.segments[1]?.weight).toBe(1);
  });

  test('a negative value has no width and takes nothing from the others', () => {
    const layout = shareLayout([
      { label: 'A', value: -5 },
      { label: 'B', value: 5 },
    ]);

    expect(layout.total).toBe(5);
    expect(layout.segments.map((segment) => segment.weight)).toEqual([0, 5]);
    expect(layout.segments[1]?.percent).toBe('100%');
  });

  test('a very long label is carried whole, in order', () => {
    const long = 'A status name that is far longer than any real one '.repeat(6).trim();
    const layout = shareLayout([
      { label: long, value: 1 },
      { label: 'Short', value: 1 },
    ]);

    expect(layout.segments.map((segment) => segment.label)).toEqual([long, 'Short']);
    expect(layout.segments.map((segment) => segment.index)).toEqual([0, 1]);
  });
});

describe('meterFraction and percentWidth', () => {
  test('a part of a maximum, clamped to the track', () => {
    expect(meterFraction(3, 12)).toBe(0.25);
    expect(meterFraction(20, 10)).toBe(1);
    expect(meterFraction(-4, 10)).toBe(0);
  });

  test('a zero, negative or hidden maximum is an empty meter, not NaN', () => {
    expect(meterFraction(5, 0)).toBe(0);
    expect(meterFraction(0, 0)).toBe(0);
    expect(meterFraction(5, -2)).toBe(0);
    expect(meterFraction(5, null)).toBe(0);
  });

  test('a hidden value is an empty meter', () => {
    expect(meterFraction(null, 10)).toBe(0);
  });

  test('a width has one decimal and stays between 0% and 100%', () => {
    expect(percentWidth(0.425)).toBe('42.5%');
    expect(percentWidth(1 / 3)).toBe('33.3%');
    expect(percentWidth(0)).toBe('0%');
    expect(percentWidth(7)).toBe('100%');
    expect(percentWidth(-1)).toBe('0%');
    expect(percentWidth(Number.NaN)).toBe('0%');
  });
});

describe('rankedLayout', () => {
  test('largest first, each bar measured against the largest', () => {
    const layout = rankedLayout([
      { label: 'Dhaka', value: 4 },
      { label: 'Chattogram', value: 8 },
      { label: 'Sylhet', value: 2 },
    ]);

    expect(layout.max).toBe(8);
    expect(layout.rows.map((row) => row.label)).toEqual(['Chattogram', 'Dhaka', 'Sylhet']);
    expect(layout.rows.map((row) => row.fraction)).toEqual([1, 0.5, 0.25]);
    // Where each row came from, so the caller can find its own extras.
    expect(layout.rows.map((row) => row.sourceIndex)).toEqual([1, 0, 2]);
  });

  test('a tie keeps the order the items arrived in', () => {
    const layout = rankedLayout([
      { label: 'First', value: 3 },
      { label: 'Second', value: 3 },
      { label: 'Third', value: 3 },
    ]);

    expect(layout.rows.map((row) => row.label)).toEqual(['First', 'Second', 'Third']);
  });

  test('a hidden value goes last with an empty bar, never ranked as zero', () => {
    const layout = rankedLayout([
      { label: 'Hidden', value: null },
      { label: 'Zero', value: 0 },
      { label: 'Five', value: 5 },
    ]);

    expect(layout.rows.map((row) => row.label)).toEqual(['Five', 'Zero', 'Hidden']);
    expect(layout.rows[2]?.value).toBeNull();
    expect(layout.rows[2]?.fraction).toBe(0);
  });

  test('all zeros and all hidden give empty bars, not NaN', () => {
    const zeros = rankedLayout([{ label: 'A', value: 0 }, { label: 'B', value: 0 }]);
    const hidden = rankedLayout([{ label: 'A', value: null }]);

    expect(zeros.max).toBe(0);
    expect(zeros.rows.map((row) => row.fraction)).toEqual([0, 0]);
    expect(hidden.max).toBe(0);
    expect(JSON.stringify([zeros, hidden])).not.toMatch(NOT_A_NUMBER);
  });

  test('the limit keeps the top rows, and a bad limit keeps none or all', () => {
    const items = [
      { label: 'A', value: 1 },
      { label: 'B', value: 3 },
      { label: 'C', value: 2 },
    ];

    expect(rankedLayout(items, 2).rows.map((row) => row.label)).toEqual(['B', 'C']);
    expect(rankedLayout(items, 2.9).rows).toHaveLength(2);
    expect(rankedLayout(items, 0).rows).toEqual([]);
    expect(rankedLayout(items, -3).rows).toEqual([]);
    expect(rankedLayout(items, Number.NaN).rows).toHaveLength(3);
    // The largest is still measured over every item, limit or not.
    expect(rankedLayout(items, 1).max).toBe(3);
  });

  test('an empty list is an empty ranking, and the input is not reordered', () => {
    const items = [{ label: 'A', value: 1 }, { label: 'B', value: 9 }];

    expect(rankedLayout([])).toEqual({ max: 0, rows: [] });
    rankedLayout(items);
    expect(items.map((item) => item.label)).toEqual(['A', 'B']);
  });

  test('a very long label is carried whole', () => {
    const long = 'Pharmacy '.repeat(40).trim();

    expect(rankedLayout([{ label: long, value: 1 }]).rows[0]?.label).toBe(long);
  });
});
