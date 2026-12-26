import { describe, expect, it } from 'vitest';
import {
  SHEET_FIELDS,
  joinHeadings,
  pharmacyTag,
  readPharmacyTag,
  sheetColumnFor,
} from './medicineSheetColumns';

describe('sheetColumnFor: which column a heading is', () => {
  it("knows the app's own column names", () => {
    expect(SHEET_FIELDS.map((field) => sheetColumnFor(field))).toEqual([...SHEET_FIELDS]);
  });

  it.each([
    ['Medicine Name', 'name'],
    ['ওষুধের নাম', 'name'],
    ['ঔষধের নাম', 'name'],
    ['নাম', 'name'],
    ['Generic Name', 'generic'],
    ['জেনেরিক', 'generic'],
    ['Company', 'manufacturer'],
    ['কোম্পানী', 'manufacturer'],
    ['Dosage Form', 'type'],
    ['ধরন', 'type'],
    ['Batch No.', 'batch_no'],
    ['ব্যাচ নম্বর', 'batch_no'],
    ['EXP Date', 'expiry_date'],
    ['মেয়াদ', 'expiry_date'],
    ['QTY', 'stock'],
    ['পরিমাণ', 'stock'],
    ['TP', 'purchase_price'],
    ['ক্রয় মূল্য', 'purchase_price'],
    ['MRP', 'sale_price'],
    ['বিক্রয় মূল্য', 'sale_price'],
    ['একক', 'unit'],
    ['Low stock', 'threshold'],
    ['বারকোড', 'barcode'],
  ])('reads %s as %s', (heading, field) => {
    expect(sheetColumnFor(heading)).toBe(field);
  });

  it('ignores a hint in brackets, the currency and "per piece"', () => {
    expect(sheetColumnFor('name (ওষুধের নাম)')).toBe('name');
    expect(sheetColumnFor('MRP (Tk)')).toBe('sale_price');
    expect(sheetColumnFor('Price Tk.')).toBe('sale_price');
    expect(sheetColumnFor('Sale price per piece')).toBe('sale_price');
    expect(sheetColumnFor('প্রতি পিস দাম')).toBe('sale_price');
  });

  it('reads a heading written in two ways', () => {
    expect(sheetColumnFor('Medicine Name / ওষুধের নাম')).toBe('name');
    expect(sheetColumnFor('Batch/Lot')).toBe('batch_no');
    expect(sheetColumnFor('MRP/Tab')).toBe('sale_price');
  });

  it.each(['MRP/TP', 'Company | Brand'])('does not choose between the two things "%s" names', (heading) => {
    expect(sheetColumnFor(heading)).toBeNull();
  });

  it.each(['Strength', 'Power', 'শক্তি'])('knows a column for the strength: %s', (heading) => {
    expect(sheetColumnFor(heading)).toBe('strength');
  });

  it('reads the same Bangla heading in either spelling of য়', () => {
    expect(sheetColumnFor('মেয়াদ')).toBe('expiry_date');
    expect(sheetColumnFor('মেয়াদ')).toBe('expiry_date');
  });

  it('knows a serial number column as one to pass over', () => {
    for (const heading of ['SL', 'Sl. No.', '#', 'ক্রমিক নং']) {
      expect(sheetColumnFor(heading)).toBe('serial');
    }
  });

  it.each(['Total', 'মোট', 'Mfg Date', 'Remarks', 'Rate'])(
    'does not guess what "%s" holds',
    (heading) => {
      expect(sheetColumnFor(heading)).toBeNull();
    },
  );

  // Read as a column for one piece, any of these puts a wrong number on every line.
  it.each([
    'Price per box', 'Price/Box', 'Price / strip', 'MRP/Strip', 'TP/Box', 'Stock (strips)', 'Stock/Box', 'Box/Qty',
    'Pcs/Box', 'স্টক/পাতা', 'বক্সের দাম', 'প্রতি পাতা দাম', 'Price (per 10)', 'MRP (10 pcs)', "MRP (10's)", 'MRP/10',
    'Stock (1x10)', '১০ পিসের দাম', 'Pack Size', 'Box', 'Alert level (boxes)',
  ])('says that "%s" is about a pack', (heading) => {
    expect(sheetColumnFor(heading)).toBe('pack');
  });

  it.each([
    ['Price (per 1 pc)', 'sale_price'],
    ['Stock (26/12/2026)', 'stock'],
    ['Stock (Dec 2026)', 'stock'],
    ['Unit (piece, strip, box)', 'unit'],
    ['Name (as on the box)', 'name'],
    ['Batch no. (on the strip)', 'batch_no'],
    ['Price (100% cash)', 'sale_price'],
  ])('is not misled by a number or a pack that says nothing about the count: %s', (heading, field) => {
    expect(sheetColumnFor(heading)).toBe(field);
  });
});

describe('joinHeadings: a heading row and the row below it', () => {
  it.each<[string, string[], string[], (string | null)[]]>([
    ['two prices', ['name', 'Stock', 'Price', ''], ['', '', 'Buy', 'Sell'], ['name', 'stock', 'purchase_price', 'sale_price']],
    ['two prices in Bangla', ['নাম', 'দাম', ''], ['', 'ক্রয়', 'বিক্রয়'], ['name', 'purchase_price', 'sale_price']],
    ['two prices by their short names', ['name', 'Price', ''], ['', 'TP', 'MRP'], ['name', 'purchase_price', 'sale_price']],
    ['a word that only makes sense with the one above', ['name', 'Batch', 'Expiry', 'Stock'], ['', 'No', 'Date', 'Qty'],
      ['name', 'batch_no', 'expiry_date', 'stock']],
    ['a hint below each', ['name', 'Stock', 'Price', 'Expiry'], ['', '(pcs)', '(tk)', '(dd/mm/yyyy)'],
      ['name', 'stock', 'sale_price', 'expiry_date']],
    ['one heading above the name and the generic', ['Medicine', '', 'Qty'], ['Name', 'Generic', ''], ['name', 'generic', 'stock']],
    ['the same names in the other language', ['name', 'generic', 'stock'], ['নাম', 'জেনেরিক', 'স্টক'], ['name', 'generic', 'stock']],
    // The piece's price is not a number of pieces, and the box's is not the piece's.
    ['the price of a box and of a piece', ['name', 'Price', ''], ['', 'Box', 'Pcs'], ['name', 'pack', null]],
    ['prices it does not know', ['name', 'Price', ''], ['', 'Old', 'New'], ['name', null, null]],
    ['a text column with a word it does not know', ['name', 'Kind', 'Price', ''], ['', 'Tab or Cap', 'Buy', 'Sell'],
      ['name', null, 'purchase_price', 'sale_price']],
    ['a known text column with a word it does not know', ['name', 'Type', 'Price', ''], ['', 'Tab or Cap', 'Buy', 'Sell'],
      ['name', 'type', 'purchase_price', 'sale_price']],
  ])('reads the two together: %s', (_what, top, below, columns) => {
    expect(joinHeadings(top, below)?.map(sheetColumnFor)).toEqual(columns);
  });

  it.each<[string, string[], string[]]>([
    ['a medicine', ['name', 'stock', 'price'], ['TEST-Napa', '', '']],
    ['a medicine with words where numbers belong', ['name', 'stock', 'price'], ['TEST-Napa', 'some', 'free']],
    ['a generic without a name', ['name', 'generic', 'price'], ['', 'Paracetamol', 'free']],
    ['numbers without a name', ['name', 'stock', 'price'], ['', '10', '১২']],
    ['a company without a name', ['name', 'company', 'type'], ['', 'TEST Pharma', 'tablet']],
    ['a blank line', ['name', 'stock'], []],
  ])('is null when the row below is no heading: %s', (_what, top, below) => {
    expect(joinHeadings(top, below)).toBeNull();
  });
});

describe('the pharmacy tag in the last heading', () => {
  const SHOP = '7f3a19c2-1111-4222-8333-444455556666';

  it('comes back as the pharmacy it was made for', () => {
    const tag = pharmacyTag({ id: SHOP, name: 'Rahim, "New" Pharmacy' });
    expect(readPharmacyTag(tag)).toEqual({ name: 'Rahim, "New" Pharmacy', shopPrefix: '7f3a19c2' });
  });

  it('is read whatever the case or the spaces around it', () => {
    expect(readPharmacyTag('  PHARMACY:  রহিম ফার্মেসি   #7F3A19C2 ')).toEqual({
      name: 'রহিম ফার্মেসি', shopPrefix: '7f3a19c2',
    });
  });

  it('keeps a pharmacy name to one line', () => {
    expect(pharmacyTag({ id: SHOP, name: 'Rahim\r\nPharmacy' })).toBe('pharmacy: Rahim Pharmacy #7f3a19c2');
  });

  it.each(['pharmacy', 'pharmacy: Rahim', 'Rahim #7f3a19c2', ''])('is not found in "%s"', (cell) => {
    expect(readPharmacyTag(cell)).toBeNull();
  });
});
