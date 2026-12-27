import { describe, expect, it } from 'vitest';
import {
  readBarcode,
  readBatchNo,
  readForm,
  readPrice,
  readStock,
  readText,
  readThreshold,
  readUnit,
  standInOf,
} from './medicineSheetCells';

describe('readStock', () => {
  it.each([
    ['100', 100],
    ['১০০', 100],
    ['1,000', 1000],
    ['১,০০,০০০', 100_000],
    ['100.00', 100],
    ['1000.000', 1000],
    ['0.000', 0],
    ['0', 0],
    ['100 pcs', 100],
    ['১০০ পিস', 100],
    ['30 Tab.', 30],
    ['1000000', 1_000_000],
    ['1,000,000', 1_000_000],
    ['10,00,000', 1_000_000],
  ])('reads "%s" as %d', (written, value) => {
    expect(readStock(written)).toEqual({ value, problem: null });
  });

  it.each([
    [undefined, 0, 'stock_missing'],
    ['-', 0, 'stock_missing'],
    ['N/A', 0, 'stock_missing'],
    ['many', 0, 'stock_unreadable'],
    ['10x10', 0, 'stock_unreadable'],
    ['10+5', 0, 'stock_unreadable'],
    ['1E+05', 0, 'stock_unreadable'],
    ['-5', 0, 'stock_negative'],
    ['1000001', 0, 'stock_too_large'],
    ['8941234567896', 0, 'stock_too_large'],
    ['10.5', 10, 'stock_fraction'],
    // One, or a thousand with a point where the comma belongs.
    ['1.000', 1, 'stock_fraction'],
    ['10,5', 0, 'stock_unreadable'],
    ['1,00', 0, 'stock_unreadable'],
    ['10 box', 10, 'stock_words'],
    ['৫ পাতা', 5, 'stock_words'],
  ])('reads "%s" as %d and says %s', (written, value, problem) => {
    expect(readStock(written)).toEqual({ value, problem });
  });
});

describe('readPrice, in paisa', () => {
  it.each([
    ['12.50', 1250],
    ['12.5', 1250],
    ['12', 1200],
    ['.75', 75],
    ['১২.৫০', 1250],
    ['1,250.00', 125_000],
    ['৳12.50', 1250],
    ['Tk. 12.50', 1250],
    ['12.50 টাকা', 1250],
    ['12.50tk', 1250],
    ['TK12', 1200],
    ['12/-', 1200],
    ['12.50/=', 1250],
    ['0', 0],
    ['1000000', 100_000_000],
    ['1,00,000.50', 10_000_050],
  ])('reads "%s" as %d', (written, value) => {
    expect(readPrice(written)).toEqual({ value, problem: null });
  });

  it('rounds a third decimal to the nearest paisa without floating point', () => {
    expect(readPrice('1.005').value).toBe(101);
    expect(readPrice('0.804').value).toBe(80);
    expect(readPrice('0.995').value).toBe(100);
  });

  it.each([
    ['1.200', 120],
    ['12.500', 1250],
    ['১.২৫০', 125],
  ])('asks about "%s": it may be thousands, with a point where the comma belongs', (written, value) => {
    expect(readPrice(written)).toEqual({ value, problem: 'price_point' });
  });

  it.each(['0.800', '3.333', '1200.500'])('has no doubt about "%s", which cannot be thousands or is a worked-out price', (written) => {
    expect(readPrice(written).problem).toBeNull();
  });

  it.each([
    [undefined, 'price_missing'],
    ['-', 'price_missing'],
    ['12-15', 'price_unreadable'],
    ['12/15', 'price_unreadable'],
    ['12.50 per strip', 'price_unreadable'],
    ['12.5.0', 'price_unreadable'],
    // A comma for the decimal point: read as a thousands mark, ৳12.50 became ৳1,250.
    ['12,50', 'price_unreadable'],
    ['0,80', 'price_unreadable'],
    ['0,800', 'price_unreadable'],
    ['1,2,3', 'price_unreadable'],
    ['tk', 'price_unreadable'],
    ['-12', 'price_negative'],
    ['1000000.01', 'price_too_large'],
  ])('never takes a leading number: "%s" is ৳0 and %s', (written, problem) => {
    expect(readPrice(written)).toEqual({ value: 0, problem });
  });
});

describe('readThreshold', () => {
  it('leaves a blank level to the pharmacy', () => {
    expect(readThreshold(undefined)).toEqual({ value: null, problem: null });
    expect(readThreshold('-')).toEqual({ value: null, problem: null });
  });

  it('reads a whole number and refuses anything else', () => {
    expect(readThreshold('২০')).toEqual({ value: 20, problem: null });
    expect(readThreshold('0')).toEqual({ value: 0, problem: null });
    for (const written of ['low', '-1', '1.5', '2 box', '1000001']) {
      expect(readThreshold(written)).toEqual({ value: null, problem: 'threshold_unreadable' });
    }
  });
});

describe('readForm', () => {
  it("reads a form in the app's own words", () => {
    expect(readForm('Tab.')).toEqual({ value: 'tablet', problem: null });
    expect(readForm('সিরাপ')).toEqual({ value: 'syrup', problem: null });
    expect(readForm(undefined)).toEqual({ value: null, problem: null });
    expect(readForm('Other')).toEqual({ value: null, problem: null });
  });

  it('says when a word is not a form it knows', () => {
    expect(readForm('Allopathic')).toEqual({ value: null, problem: 'form_unknown' });
  });
});

describe('readUnit', () => {
  it('is a piece unless the sheet says otherwise', () => {
    expect(readUnit(undefined)).toEqual({ value: 'piece', problem: null });
    expect(readUnit('bottle')).toEqual({ value: 'bottle', problem: null });
  });

  it.each(['Box', 'strip', '10 pcs/box', '10 pcs', "10's", 'পাতা', 'বক্স', 'প্যাকেট'])(
    'points out a unit that is a pack: %s', (written) => {
      expect(readUnit(written)).toEqual({ value: written, problem: 'unit_pack' });
    },
  );

  it.each(['1 pc', '100 ml bottle', 'টি'])('takes a unit that is one piece: %s', (written) => {
    expect(readUnit(written)).toEqual({ value: written, problem: null });
  });
});

describe('readBarcode', () => {
  it('keeps the code as written, with Bangla digits as the scanner gives them', () => {
    expect(readBarcode('৮৯৪১২৩৪৫৬৭৮৯৬')).toEqual({ value: '8941234567896', problem: null });
    expect(readBarcode('="0036000291452"')).toEqual({ value: '0036000291452', problem: null });
    expect(readBarcode(undefined)).toEqual({ value: null, problem: null });
  });

  it('leaves out a code that Excel shortened, and points at one that may have lost a zero', () => {
    expect(readBarcode('8.94123E+12')).toEqual({ value: null, problem: 'barcode_lost' });
    expect(readBarcode('36000291452')).toEqual({ value: '36000291452', problem: 'barcode_zero' });
  });
});

describe('readBatchNo', () => {
  it.each(['1.23457E+11', '1E+234', '2.4e+07'])('leaves out a number the spreadsheet shortened: %s', (written) => {
    expect(readBatchNo(written)).toEqual({ value: '', problem: 'batch_lost' });
  });

  it.each(['1E234', '5E03', 'A1E+11', 'B-12', '240701'])('keeps %s, which is a number of its own', (written) => {
    expect(readBatchNo(written)).toEqual({ value: written, problem: null });
  });
});

describe('standInOf: what stands in a cell in place of a value', () => {
  it.each(['"', "''", '“', '”', '〃', '″', 'do', 'Do.', '-do-', '"do"', 'Ditto', 'same', 'Same as above', 'ঐ', 'একই'])(
    'knows %s for “the same as above”', (written) => {
      expect(standInOf(written)).toBe('ditto_mark');
      expect(readText(written)).toEqual({ value: '', problem: null });
    },
  );

  it.each(['#REF!', '#N/A', '#VALUE!', '#NAME?', '#DIV/0!', '#ERROR!', '#', '########', 'Err:502'])(
    'knows %s for an error of the spreadsheet', (written) => {
      expect(standInOf(written)).toBe('cell_error');
      expect(readText(written)).toEqual({ value: '', problem: null });
    },
  );

  it.each([undefined, '', '-', '????', 'Dolo 650', 'Same Pharma', '#A12', 'B#12', '5"', 'Todo'])('finds none in %s', (written) => {
    expect(standInOf(written)).toBeNull();
  });

  it('is never stored, whatever the column', () => {
    for (const written of ['"', '#REF!']) {
      expect(readUnit(written)).toEqual({ value: 'piece', problem: null });
      expect(readForm(written)).toEqual({ value: null, problem: null });
      expect(readBarcode(written)).toEqual({ value: null, problem: null });
      expect(readStock(written)).toEqual({ value: 0, problem: 'stock_missing' });
      expect(readPrice(written)).toEqual({ value: 0, problem: 'price_missing' });
    }
  });
});

describe('readText', () => {
  it.each(['.', '...', '*', '/', '_', '?', '--'])('takes %s for nothing: it has no letter and no digit', (written) => {
    expect(readText(written)).toEqual({ value: '', problem: null });
  });

  it('keeps what was typed on one line', () => {
    expect(readText('TEST\n Napa   500 mg')).toEqual({ value: 'TEST Napa 500 mg', problem: null });
    expect(readText('নাপা')).toEqual({ value: 'নাপা', problem: null });
    expect(readText(undefined)).toEqual({ value: '', problem: null });
    expect(readText('—')).toEqual({ value: '', problem: null });
  });

  it('points at letters that Excel turned into question marks', () => {
    expect(readText('???? 500')).toEqual({ value: '???? 500', problem: 'letters_lost' });
    expect(readText('????')).toEqual({ value: '????', problem: 'letters_lost' });
    expect(readText('Napa�')).toEqual({ value: 'Napa�', problem: 'letters_lost' });
    expect(readText('Napa?')).toEqual({ value: 'Napa?', problem: null });
  });

  it('cuts a text at 200 characters without splitting one', () => {
    const long = '💊'.repeat(201);
    expect(readText(long)).toEqual({ value: '💊'.repeat(200), problem: 'text_cut' });
  });
});
