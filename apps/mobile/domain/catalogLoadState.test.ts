import { describe, expect, it } from 'vitest';
import { catalog } from '../i18n/catalog';
import { catalogLoadPercent, catalogStateAfterLoad, emptySearchTextOf } from './catalogLoadState';

describe('catalogLoadPercent', () => {
  it.each([
    [0, 450, 0],
    [200, 450, 44], // 44.4
    [400, 450, 88], // 88.9: rounded down, never up
    [450, 450, 99], // every row is in, the last step is still to come
    [1, 21_639, 0],
  ])('says that %i of %i rows is %i percent', (rowsIn, rowsInAll, percent) => {
    expect(catalogLoadPercent(rowsIn, rowsInAll)).toBe(percent);
  });

  it('never says 100 while a row is missing', () => {
    expect(catalogLoadPercent(21_638, 21_639)).toBe(99);
    expect(catalogLoadPercent(999_999, 1_000_000)).toBe(99);
  });

  it('never says 100 at all: a load is at work until its last step is done, and then nothing says "loading"', () => {
    expect(catalogLoadPercent(21_639, 21_639)).toBe(99);
    expect(catalogLoadPercent(21_640, 21_639)).toBe(99);
  });

  it.each([
    ['a file without rows', 0, 0],
    ['rows of a file without rows', 5, 0],
    ['a count below zero', -5, 10],
    ['a count that is not a number', Number.NaN, 10],
    ['a total that is not a number', 5, Number.NaN],
  ])('says 0 for %s', (_what, rowsIn, rowsInAll) => {
    expect(catalogLoadPercent(rowsIn, rowsInAll)).toBe(0);
  });
});

describe('catalogStateAfterLoad', () => {
  it.each(['already-loaded', 'loaded'] as const)(
    'after a load that ends "%s" the catalogue is loaded, and nobody is asked whether rows are there',
    (end) => {
      let asked = 0;

      const state = catalogStateAfterLoad(end, () => {
        asked += 1;
        return false;
      });

      expect(state).toEqual({ phase: 'loaded' });
      expect(asked).toBe(0);
    },
  );

  it.each(['refused', 'failed'] as const)(
    'after a load that ends "%s" the catalogue is incomplete when rows are on the phone',
    (end) => {
      expect(catalogStateAfterLoad(end, () => true)).toEqual({ phase: 'incomplete' });
    },
  );

  it.each(['refused', 'failed'] as const)(
    'after a load that ends "%s" the catalogue is not there when the phone holds no row',
    (end) => {
      expect(catalogStateAfterLoad(end, () => false)).toEqual({ phase: 'not-loaded' });
    },
  );
});

describe('emptySearchTextOf', () => {
  it('says the catalogue is not connected when it is not loaded, as before', () => {
    expect(emptySearchTextOf({ phase: 'not-loaded' })).toEqual({
      title: 'medicineDatabaseNotConnected',
      hint: 'medicineDatabaseNotConnectedHint',
    });
  });

  it('says the catalogue is loading while rows are still going in', () => {
    expect(emptySearchTextOf({ phase: 'loading', percent: 44 })).toEqual({
      title: 'medicineDatabaseLoading',
      hint: 'medicineDatabaseLoadingHint',
    });
  });

  it('says no medicine was found when the whole catalogue is in', () => {
    expect(emptySearchTextOf({ phase: 'loaded' })).toEqual({
      title: 'medicineNotFound',
      hint: 'medicineNotFoundHint',
    });
  });

  it('says no medicine was found when rows are on the phone but not the whole file: the search did look in them', () => {
    expect(emptySearchTextOf({ phase: 'incomplete' })).toEqual({
      title: 'medicineNotFound',
      hint: 'medicineNotFoundHint',
    });
  });

  it('names texts that exist in both languages, the loading line with a place for the percent', () => {
    const everyState = [
      { phase: 'not-loaded' },
      { phase: 'loading', percent: 1 },
      { phase: 'incomplete' },
      { phase: 'loaded' },
    ] as const;
    for (const state of everyState) {
      const { title, hint } = emptySearchTextOf(state);
      for (const key of [title, hint]) {
        expect(catalog.en[key]).toEqual(expect.any(String));
        expect(catalog.bn[key]).toEqual(expect.any(String));
      }
    }
    expect(catalog.en.medicineDatabaseLoading).toContain('{percent}');
    expect(catalog.bn.medicineDatabaseLoading).toContain('{percent}');
  });
});
