import { describe, expect, test } from 'vitest';
import { BN_DICTIONARY } from '../i18n/bn';
import { ADMIN_REPORT_DEFINITIONS, moneyColumnIndexes } from './adminReports';
import {
  WHAT_IF_MAX_MORE,
  clampMore,
  formatMonthLabel,
  incomeWhatIf,
  numericColumnIndexes,
  planSeries,
  reportCellNumber,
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
