// lib/adminSupportPresentation.ts — the words and small counts of the support
// page (redesign 2026-12-14).

import {
  ADMIN_SUPPORT_CATEGORY_VALUES,
  ADMIN_SUPPORT_PRIORITY_VALUES,
  ADMIN_SUPPORT_STATUS_VALUES,
} from '@muthoy/validation';
import { describe, expect, test } from 'vitest';
import { collectMissingTranslations, createTranslator, ENGLISH } from '../i18n/translate';
import {
  supportCaseHref,
  supportCategoryCounts,
  supportCategoryOptions,
  supportCategoryWord,
  supportListHref,
  supportPriorityOptions,
  supportPriorityTone,
  supportPriorityWord,
  supportStatusOptions,
  supportStatusTone,
  supportStatusWord,
} from './adminSupportPresentation';

const BENGALI = createTranslator('bn');

describe('support words', () => {
  test('every stored status, priority and kind has a known English word', () => {
    for (const status of ADMIN_SUPPORT_STATUS_VALUES) expect(supportStatusWord(status, ENGLISH).isKnown).toBe(true);
    for (const priority of ADMIN_SUPPORT_PRIORITY_VALUES) {
      expect(supportPriorityWord(priority, ENGLISH).isKnown).toBe(true);
    }
    for (const category of ADMIN_SUPPORT_CATEGORY_VALUES) {
      expect(supportCategoryWord(category, ENGLISH).isKnown).toBe(true);
    }
    expect(supportStatusWord('pending', ENGLISH).text).toBe('Waiting');
    expect(supportCategoryWord('onboarding', ENGLISH).text).toBe('Getting started');
  });

  test('every known word has a Bengali translation', () => {
    const { missing } = collectMissingTranslations(() => [
      ...supportStatusOptions(BENGALI),
      ...supportPriorityOptions(BENGALI),
      ...supportCategoryOptions(BENGALI),
    ]);
    expect(missing).toEqual([]);
  });

  test('an unknown key is humanised, never raw, and marked unknown', () => {
    expect(supportStatusWord('on_hold', ENGLISH)).toEqual({ text: 'On hold', isKnown: false });
    expect(supportPriorityWord('', ENGLISH)).toEqual({ text: 'Unknown', isKnown: false });
    expect(supportCategoryWord('__proto__', ENGLISH).isKnown).toBe(false);
  });

  test('the options keep the stored keys as values, in the schema order', () => {
    expect(supportStatusOptions(ENGLISH).map((option) => option.value)).toEqual([...ADMIN_SUPPORT_STATUS_VALUES]);
    expect(supportPriorityOptions(ENGLISH).map((option) => option.value)).toEqual([
      ...ADMIN_SUPPORT_PRIORITY_VALUES,
    ]);
    expect(supportCategoryOptions(ENGLISH).map((option) => option.value)).toEqual([
      ...ADMIN_SUPPORT_CATEGORY_VALUES,
    ]);
  });

  test('tones follow the key, and an inherited name is neutral', () => {
    expect(supportStatusTone('open')).toBe('attention');
    expect(supportStatusTone('resolved')).toBe('good');
    expect(supportStatusTone('constructor')).toBe('neutral');
    expect(supportPriorityTone('urgent')).toBe('problem');
    expect(supportPriorityTone('toString')).toBe('neutral');
  });
});

describe('support counts and links', () => {
  test('category counts include zeros, keep the order and add up', () => {
    const counts = supportCategoryCounts([{ category: 'sync' }, { category: 'sync' }, { category: 'weird' }]);
    expect(counts.map((entry) => entry.category)).toEqual([...ADMIN_SUPPORT_CATEGORY_VALUES, 'weird']);
    expect(counts.find((entry) => entry.category === 'sync')?.count).toBe(2);
    expect(counts.reduce((sum, entry) => sum + entry.count, 0)).toBe(3);
    expect(supportCategoryCounts([]).every((entry) => entry.count === 0)).toBe(true);
  });

  test('a case link keeps the filters, and the list link drops only the case', () => {
    const id = '7b000000-0000-4000-8000-000000000001';
    expect(supportCaseHref({ status: 'open', search: 'sync & pay' }, id)).toBe(
      '?status=open&search=sync+%26+pay&case=' + id,
    );
    expect(supportCaseHref({ status: '', search: '' }, id)).toBe('?case=' + id);
    expect(supportListHref({ status: 'open', search: '' })).toBe('?status=open');
    expect(supportListHref({ status: '', search: '' })).toBe('/support');
  });
});
