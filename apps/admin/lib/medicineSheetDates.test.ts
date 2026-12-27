import { describe, expect, it } from 'vitest';
import { dateOrderOf, readExpiry, type DateOrder } from './medicineSheetDates';

const TODAY = '2026-12-26';
const read = (written: string | undefined, order: DateOrder = 'day_first') => readExpiry(written, order, TODAY);

describe('readExpiry: dates with one possible reading', () => {
  it.each([
    ['2027-12-31', '2027-12-31'],
    ['2027/6/5', '2027-06-05'],
    ['31/12/2027', '2027-12-31'],
    ['31.12.27', '2027-12-31'],
    ['12/31/2027', '2027-12-31'],
    ['৩১/১২/২০২৭', '2027-12-31'],
    ['2027-12-31 00:00:00', '2027-12-31'],
    ['31/12/2027 12:00 AM', '2027-12-31'],
    ['31-Dec-2027', '2027-12-31'],
    ['31dec27', '2027-12-31'],
    ['Dec 31, 2027', '2027-12-31'],
    ['31st December 2027', '2027-12-31'],
    ['৩১ ডিসেম্বর ২০২৭', '2027-12-31'],
    ['EXP 12/2027', '2027-12-31'],
    ['মেয়াদ: ১২/২০২৭', '2027-12-31'],
  ])('reads "%s"', (written, value) => {
    expect(read(written)).toEqual({ value, problem: null });
  });

  it('reads a month and a year as the last day of that month', () => {
    for (const written of ['02/2028', '2/28', '2028-02', 'Feb 2028', 'Feb-28', "Feb'28", 'ফেব্রুয়ারি ২০২৮']) {
      expect(read(written)).toEqual({ value: '2028-02-29', problem: null });
    }
  });
});

describe('readExpiry: day and month either way round', () => {
  it('follows the order the sheet proves', () => {
    expect(read('05/06/2027', 'day_first').value).toBe('2027-06-05');
    expect(read('05/06/2027', 'month_first').value).toBe('2027-05-06');
  });

  it('still reads a date that only fits the other order', () => {
    expect(read('31/12/2027', 'month_first').value).toBe('2027-12-31');
    expect(read('12/31/2027', 'day_first').value).toBe('2027-12-31');
  });
});

describe('readExpiry: nothing written is no mistake', () => {
  it.each([undefined, '', '-', 'N/A', 'নেই'])('reads "%s" as no date', (written) => {
    expect(read(written)).toEqual({ value: null, problem: null });
  });
});

describe('readExpiry: what it points at', () => {
  it.each([
    ['31/02/2027', null, 'expiry_unreadable'],
    ['13/13/2027', null, 'expiry_unreadable'],
    ['soon', null, 'expiry_unreadable'],
    ['2027', null, 'expiry_unreadable'],
    ['31/12/0027', null, 'expiry_unreadable'],
    ['31/12/2127', null, 'expiry_unreadable'],
    ['12/27 or 01/28', null, 'expiry_unreadable'],
    ['5/6', null, 'expiry_no_year'],
    ['27/12', null, 'expiry_no_year'],
    ['5-Dec', null, 'expiry_no_year'],
    ['Dec 5', null, 'expiry_no_year'],
    ['27-Dec', '2027-12-31', 'expiry_guessed'],
    ['31/01/2026', '2026-01-31', 'expiry_past'],
    ['12/19', '2019-12-31', 'expiry_past'],
    ['31/12/2037', '2037-12-31', 'expiry_far'],
  ])('"%s"', (written, value, problem) => {
    expect(read(written)).toEqual({ value, problem });
  });

  it('counts a medicine that expires today as not yet expired', () => {
    expect(read('26/12/2026')).toEqual({ value: '2026-12-26', problem: null });
    expect(read('25/12/2026').problem).toBe('expiry_past');
  });

  it('starts "far" one day after ten years', () => {
    expect(read('26/12/2036').problem).toBeNull();
    expect(read('27/12/2036').problem).toBe('expiry_far');
  });
});

describe('dateOrderOf: how this sheet writes its dates', () => {
  it('is day first unless the sheet proves month first', () => {
    expect(dateOrderOf(['05/06/2027', '7/8/27'])).toEqual({ order: 'day_first', hasEitherWay: true });
    expect(dateOrderOf(['05/06/2027', '12/31/2027'])).toEqual({ order: 'month_first', hasEitherWay: true });
  });

  it('stays day first when the sheet mixes both', () => {
    expect(dateOrderOf(['12/31/2027', '31/12/2027', '05/06/2027']).order).toBe('day_first');
  });

  it('says so when no date can be read two ways', () => {
    expect(dateOrderOf(['31/12/2027', '2027-05-06', '06/2027', '05/05/2027', 'soon'])).toEqual({
      order: 'day_first', hasEitherWay: false,
    });
  });
});
