// The sheet the field team downloads for ONE pharmacy, fills in at the counter
// and uploads (founder 2026-12-26).
//
// THE LAST HEADING NAMES THE PHARMACY. A sheet filled in one shop and uploaded
// to another is then refused instead of added.
//
// THE EXAMPLE LINE EARNS ITS PLACE. It shows how a line looks, it is never
// added (lib/medicineSheetExample.ts), and its date is the 31st: a spreadsheet
// saves it the way that computer writes dates, which tells the panel whether
// 05/06 is June or May.
//
// Pure: no React, database or Next imports.

import { toCsv } from './adminCsv';
import { SHEET_FIELDS, pharmacyTag, type TemplateField } from './medicineSheetColumns';
import { EXAMPLE_LINE } from './medicineSheetExample';

/** For the person at the counter, whatever language the panel is in. In brackets, so the reader skips it. */
const HINTS: Readonly<Record<TemplateField, string>> = {
  name: 'ওষুধের নাম',
  generic: 'জেনেরিক নাম',
  manufacturer: 'কোম্পানি',
  type: 'ধরন',
  batch_no: 'ব্যাচ নম্বর',
  expiry_date: 'মেয়াদ: না জানলে খালি',
  stock: 'কত পিস আছে',
  purchase_price: 'প্রতি পিস কেনা দাম',
  sale_price: 'প্রতি পিস বিক্রি দাম',
  unit: 'একক: খালি রাখলে piece',
  threshold: 'কত পিসে নামলে সতর্কতা',
  barcode: 'বারকোড',
};

/** @param today the business date in Dhaka, YYYY-MM-DD. */
export function medicineSheetTemplate(shop: { id: string; name: string }, today: string): { filename: string; csv: string } {
  const line = { ...EXAMPLE_LINE, expiry_date: String(Number(today.slice(0, 4)) + 1) + '-12-31' };
  const slug = shop.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return {
    filename: ['medicines', slug, shop.id.slice(0, 8)].filter(Boolean).join('-') + '.csv',
    csv: toCsv({
      headers: [...SHEET_FIELDS.map((field) => field + ' (' + HINTS[field] + ')'), pharmacyTag(shop)],
      rows: [[...SHEET_FIELDS.map((field) => line[field]), '']],
    }),
  };
}
