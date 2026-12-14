import { describe, expect, test } from 'vitest';
import { BN_DICTIONARY } from '../i18n/bn';
import { ADMIN_REPORT_DEFINITIONS, moneyColumnIndexes } from './adminReports';
import {
  formatMonthLabel,
  numericColumnIndexes,
  planSeries,
  reportCellNumber,
} from './adminIncomePresentation';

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
