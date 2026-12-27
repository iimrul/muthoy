import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { BN_DICTIONARY } from '../i18n/bn';
import { ADMIN_REPORT_DEFINITIONS, moneyColumnIndexes } from './adminReports';
import {
  WHAT_IF_MAX_MORE,
  clampIndex,
  clampMore,
  formatMonthLabel,
  hasOnlyUnpricedPlans,
  hasSomeUnpricedPlans,
  incomeWhatIf,
  numericColumnIndexes,
  planSeries,
  reportCellNumber,
  typedIndex,
  whatIfLead,
  whatIfSteps,
} from './adminIncomePresentation';

describe('the subscription-income what-if', () => {
  test('with zero priced subscriptions there is nothing to project', () => {
    expect(incomeWhatIf({ monthlyPaisa: 0, pricedCount: 0 }, 5)).toBeNull();
    expect(incomeWhatIf({ monthlyPaisa: 50_000, pricedCount: 0 }, 5)).toBeNull();
    expect(incomeWhatIf({ monthlyPaisa: 0, pricedCount: 3 }, 5)).toBeNull();
    expect(incomeWhatIf({ monthlyPaisa: Number.NaN, pricedCount: 3 }, 5)).toBeNull();
    expect(whatIfSteps({ monthlyPaisa: 0, pricedCount: 0 })).toEqual([]);
  });

  test('no extra payer gives back today’s figure', () => {
    expect(incomeWhatIf({ monthlyPaisa: 150_000, pricedCount: 3 }, 0)).toEqual({
      averagePaisa: 50_000,
      monthlyPaisa: 150_000,
      yearlyPaisa: 1_800_000,
    });
  });

  test('each extra payer adds the current average, rounded once', () => {
    // 100 000 paisa over 3 subscriptions: the average is 33 333.33...
    const result = incomeWhatIf({ monthlyPaisa: 100_000, pricedCount: 3 }, 3);
    expect(result?.monthlyPaisa).toBe(200_000);
    expect(result?.yearlyPaisa).toBe(2_400_000);
    expect(result?.averagePaisa).toBe(33_333);
  });

  test('large numbers stay exact whole paisa', () => {
    const result = incomeWhatIf({ monthlyPaisa: 9_999_999_900, pricedCount: 10_000 }, WHAT_IF_MAX_MORE);
    expect(result?.monthlyPaisa).toBe(10_199_999_898);
    expect(Number.isSafeInteger(result?.yearlyPaisa)).toBe(true);
    expect(result?.yearlyPaisa).toBe(10_199_999_898 * 12);
  });

  test('a negative, fractional or impossible "more" is clamped', () => {
    expect(clampMore(-4)).toBe(0);
    expect(clampMore(Number.NaN)).toBe(0);
    expect(clampMore(2.9)).toBe(2);
    expect(clampMore(1_000_000)).toBe(WHAT_IF_MAX_MORE);
    expect(incomeWhatIf({ monthlyPaisa: 1_000, pricedCount: 1 }, -10)?.monthlyPaisa).toBe(1_000);
  });

  test('one step per slider position, starting at today', () => {
    const steps = whatIfSteps({ monthlyPaisa: 1_000, pricedCount: 2 }, 4);
    expect(steps.map((step) => step.monthlyPaisa)).toEqual([1_000, 1_500, 2_000, 2_500, 3_000]);
    expect(whatIfSteps({ monthlyPaisa: 1_000, pricedCount: 2 })).toHaveLength(WHAT_IF_MAX_MORE + 1);
  });

  test('one and two extra owners over a third of a taka: rounded once, half up', () => {
    // 100 000 paisa over 3 owners. One more is 133 333.33..., two more is
    // 166 666.66..., and each monthly figure is rounded ONCE; the year is
    // twelve of that rounded month, never a separately rounded figure.
    const one = incomeWhatIf({ monthlyPaisa: 100_000, pricedCount: 3 }, 1);
    expect(one?.monthlyPaisa).toBe(133_333);
    expect(one?.yearlyPaisa).toBe(1_599_996);

    const two = incomeWhatIf({ monthlyPaisa: 100_000, pricedCount: 3 }, 2);
    expect(two?.monthlyPaisa).toBe(166_667);
    expect(two?.yearlyPaisa).toBe(2_000_004);
  });

  test('"nobody pays" and "the plans have no price" are told apart', () => {
    // The run rate's own two counts: counted (priced) and unpriced.
    expect(hasOnlyUnpricedPlans(0, 2)).toBe(true);
    expect(hasOnlyUnpricedPlans(0, 0)).toBe(false);
    // Once anything is counted the what-if works, so it is never this case.
    expect(hasOnlyUnpricedPlans(1, 2)).toBe(false);
    expect(hasOnlyUnpricedPlans(3, 0)).toBe(false);
  });

  test('the mixed state: some paid plans priced and some not, so the card says how many more', () => {
    expect(hasSomeUnpricedPlans(1, 1)).toBe(true);
    expect(hasSomeUnpricedPlans(3, 2)).toBe(true);
    // Every paying owner priced: the count stands alone.
    expect(hasSomeUnpricedPlans(3, 0)).toBe(false);
    // Nothing priced is the empty card's case, never this one.
    expect(hasSomeUnpricedPlans(0, 2)).toBe(false);
    expect(hasSomeUnpricedPlans(0, 0)).toBe(false);
    for (const [counted, unpriced] of [[0, 2], [1, 1], [3, 0], [0, 0], [2, 5]] as const) {
      expect(hasSomeUnpricedPlans(counted, unpriced) && hasOnlyUnpricedPlans(counted, unpriced)).toBe(false);
    }
    // A count that is not a real number says nothing extra.
    expect(hasSomeUnpricedPlans(Number.NaN, 2)).toBe(false);
    expect(hasSomeUnpricedPlans(2, Number.NaN)).toBe(false);
  });

  test('a count or a total that is not a real number gives nothing to work from', () => {
    for (const pricedCount of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      expect(incomeWhatIf({ monthlyPaisa: 100_000, pricedCount }, 1), String(pricedCount)).toBeNull();
    }
    for (const monthlyPaisa of [-500, Number.POSITIVE_INFINITY]) {
      expect(incomeWhatIf({ monthlyPaisa, pricedCount: 3 }, 1), String(monthlyPaisa)).toBeNull();
    }
  });
});

describe('the what-if controls', () => {
  test('the box or the slider text becomes a slider position', () => {
    expect(clampIndex('')).toBe(0);
    expect(clampIndex('250')).toBe(WHAT_IF_MAX_MORE);
    expect(clampIndex('2.7')).toBe(2);
    expect(clampIndex('-3')).toBe(0);
    expect(clampIndex(' 7 ')).toBe(7);
    expect(clampIndex('abc')).toBe(0);
    expect(clampIndex('9', 4)).toBe(4);
  });

  test('a blank or half-typed box keeps the figures where they are', () => {
    expect(typedIndex('')).toBeNull();
    expect(typedIndex('   ')).toBeNull();
    expect(typedIndex('abc')).toBeNull();
    expect(typedIndex('12')).toBe(12);
    expect(typedIndex('250')).toBe(WHAT_IF_MAX_MORE);
    expect(typedIndex('-3')).toBe(0);
  });

  test('the sentence before the figures: today, one more, or a number of owners', () => {
    const words = {
      today: 'Today:',
      one: 'If 1 more owner paid:',
      many: 'If {count} more owners paid:',
    };
    expect(whatIfLead(0, words)).toBe('Today:');
    expect(whatIfLead(1, words)).toBe('If 1 more owner paid:');
    expect(whatIfLead(2, words)).toBe('If 2 more owners paid:');
    expect(whatIfLead(200, words)).toBe('If 200 more owners paid:');
    // Never a leftover placeholder, and nothing odd for an odd input.
    expect(whatIfLead(Number.NaN, words)).toBe('Today:');
    expect(whatIfLead(-4, words)).toBe('Today:');
    expect(whatIfLead(2.9, words)).toBe('If 2 more owners paid:');
  });

  test('the controls module reaches neither the translator nor the dictionary', () => {
    // The client component imports it, and a client file must not pull the
    // dictionary into the browser bundle (lib/adminI18n.test.ts holds the
    // general rule; this pins the one file the what-if depends on).
    const source = readFileSync(join(import.meta.dirname, 'adminIncomePresentation.ts'), 'utf8');
    expect(source).not.toMatch(/^\s*import\b/m);
  });
});

describe('labels and cells', () => {
  test('a month key reads as a month', () => {
    expect(formatMonthLabel('2026-09')).toBe('Sep 2026');
    expect(formatMonthLabel('2026-12', (word) => '[' + word + ']')).toBe('[Dec] 2026');
    expect(formatMonthLabel('2026-13')).toBe('2026-13');
    expect(formatMonthLabel('Total')).toBe('Total');
  });

  test('an empty report cell is withheld (null), never zero', () => {
    expect(reportCellNumber('')).toBeNull();
    expect(reportCellNumber('  ')).toBeNull();
    expect(reportCellNumber(undefined)).toBeNull();
    expect(reportCellNumber('abc')).toBeNull();
    expect(reportCellNumber('0')).toBe(0);
    expect(reportCellNumber('500.00')).toBe(500);
  });

  test('numeric columns ignore withheld cells and the key column', () => {
    expect(numericColumnIndexes([])).toEqual([]);
    expect(
      numericColumnIndexes([
        ['2026-09', '12', 'pro'],
        ['2026-10', '', 'ultra'],
      ]),
    ).toEqual([1]);
  });

  test('plan colours follow the entity, with a neutral fallback', () => {
    expect(planSeries('pro')).toBe(1);
    expect(planSeries('ultra')).toBe(4);
    expect(planSeries('free')).toBe(0);
  });
});

describe('words the report page translates through a variable', () => {
  test('every report column heading that is not money has Bengali', () => {
    const missing: string[] = [];
    for (const entry of ADMIN_REPORT_DEFINITIONS) {
      const money = moneyColumnIndexes(entry);
      entry.columns.forEach((column, index) => {
        if (!money.includes(index) && !BN_DICTIONARY.has(column)) missing.push(entry.id + ': ' + column);
      });
    }
    expect(missing).toEqual([]);
  });

  test('the stored plan and billing-cycle words have Bengali', () => {
    for (const word of ['Free', 'Pro', 'Ultra', 'Monthly', 'Annual', 'Grant']) {
      expect(BN_DICTIONARY.has(word), word).toBe(true);
    }
  });
});
