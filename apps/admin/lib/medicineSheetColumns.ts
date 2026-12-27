// The columns of a pharmacy's medicine sheet (founder 2026-12-26).
//
// The field team fills a sheet at the pharmacy and the panel reads it. The
// column names are the app's own CSV import names (apps/mobile
// domain/inventoryCsvTemplate.ts), and the headings people write instead, in
// English or Bangla, are read as the same columns. A heading that could mean
// two things ("Rate", "Total", "MRP/TP") is NOT guessed, and one that counts
// packs ("Price/Box") is not read as if it counted pieces: a wrong guess would
// put a wrong number on every line.
//
// Pure: no React, database or Next imports.

import { namesPack } from './medicineSheetPacks';

/** The columns of the downloaded sheet, in its order. */
export const SHEET_FIELDS = [
  'name',
  'generic',
  'manufacturer',
  'type',
  'batch_no',
  'expiry_date',
  'stock',
  'purchase_price',
  'sale_price',
  'unit',
  'threshold',
  'barcode',
] as const;

export type TemplateField = (typeof SHEET_FIELDS)[number];
/** A team's own sheet may give the strength a column. The app keeps it in the name. */
export type SheetField = TemplateField | 'strength';

/** Headings, however typed: headingKey() folds case, dots, brackets and Bangla spellings. */
const HEADINGS: Readonly<Record<SheetField | 'serial', readonly string[]>> = {
  name: [
    'name', 'medicine', 'medicine name', 'name of medicine', 'medicines', 'product', 'product name',
    'brand', 'brand name', 'item', 'item name', 'drug', 'drug name', 'medicine brand name',
    'নাম', 'ওষুধ', 'ওষুধের নাম', 'ঔষধ', 'ঔষধের নাম', 'ঔষুধ', 'ঔষুধের নাম', 'ঔষোধ', 'ঔষোধের নাম',
    'মেডিসিন', 'মেডিসিনের নাম', 'পণ্য', 'পণ্যের নাম', 'ব্র্যান্ড', 'ব্র্যান্ডের নাম', 'ব্র্যান্ড নাম',
  ],
  strength: [
    'strength', 'medicine strength', 'power', 'dose', 'mg',
    'শক্তি', 'মাত্রা', 'পাওয়ার', 'স্ট্রেংথ', 'স্ট্রেন্থ', 'ডোজ',
  ],
  generic: [
    'generic', 'generic name', 'generics', 'group', 'group name', 'generic group',
    'জেনেরিক', 'জেনেরিক নাম', 'জেনেরিকের নাম', 'জেনেরিক গ্রুপ', 'গ্রুপ', 'গ্রুপের নাম',
  ],
  manufacturer: [
    'manufacturer', 'manufacturer name', 'manufactured by', 'company', 'company name', 'pharma company',
    'কোম্পানি', 'কোম্পানী', 'কোম্পানির নাম', 'কোম্পানীর নাম', 'কোম্পানি নাম',
    'প্রস্তুতকারক', 'প্রস্তুতকারী', 'উৎপাদক', 'উৎপাদনকারী',
  ],
  type: [
    'type', 'medicine type', 'form', 'dosage form', 'dosage', 'dose form',
    'ধরন', 'ধরণ', 'ওষুধের ধরন', 'ঔষধের ধরন', 'টাইপ', 'ফর্ম', 'প্রকার',
  ],
  batch_no: [
    'batch', 'batch no', 'batch number', 'batch nos', 'batch name', 'lot', 'lot no', 'lot number',
    'ব্যাচ', 'ব্যাচ নং', 'ব্যাচ নম্বর', 'ব্যাচ নাম্বার', 'লট', 'লট নং', 'লট নম্বর',
  ],
  expiry_date: [
    'expiry date', 'expiry', 'expire', 'expire date', 'expired date', 'expires', 'exp', 'exp date',
    'expiration', 'expiration date',
    'মেয়াদ', 'মেয়াদ তারিখ', 'মেয়াদের তারিখ', 'মেয়াদ শেষ', 'মেয়াদ শেষের তারিখ',
    'মেয়াদ উত্তীর্ণ', 'মেয়াদ উত্তীর্ণের তারিখ', 'এক্সপায়ার', 'এক্সপায়ার ডেট', 'এক্সপায়ারি', 'এক্সপায়ারি ডেট',
  ],
  stock: [
    'stock', 'quantity', 'qty', 'stock qty', 'stock quantity', 'opening stock', 'current stock',
    'pcs', 'pieces', 'piece',
    'স্টক', 'পরিমাণ', 'পরিমান', 'মজুদ', 'মজুত', 'সংখ্যা', 'পিস', 'স্টকের পরিমাণ', 'স্টক পরিমাণ',
  ],
  purchase_price: [
    'purchase price', 'purchase rate', 'purchase', 'buy price', 'buying price', 'cost', 'cost price',
    'unit cost', 'tp', 'trade price',
    'ক্রয় মূল্য', 'ক্রয়মূল্য', 'ক্রয় দাম', 'ক্রয়', 'কেনা দাম', 'কেনার দাম', 'কেনা মূল্য', 'টিপি',
  ],
  sale_price: [
    'sale price', 'sales price', 'sell price', 'selling price', 'sale rate', 'price', 'unit price', 'mrp',
    'retail price',
    'বিক্রয় মূল্য', 'বিক্রয়মূল্য', 'বিক্রয় দাম', 'বিক্রি মূল্য', 'বিক্রি দাম', 'বিক্রির দাম', 'বিক্রয়',
    'দাম', 'মূল্য', 'এমআরপি', 'খুচরা মূল্য',
  ],
  unit: ['unit', 'unit of measure', 'uom', 'একক', 'ইউনিট'],
  threshold: [
    'threshold', 'low stock threshold', 'low stock', 'low stock alert', 'alert level', 'reorder level',
    'minimum stock', 'min stock', 'সর্বনিম্ন স্টক', 'সর্বনিম্ন মজুদ', 'কম স্টক', 'কম স্টক সতর্কতা',
  ],
  barcode: ['barcode', 'bar code', 'barcode no', 'barcode number', 'ean', 'gtin', 'upc', 'বারকোড', 'বার কোড'],
  serial: [
    'sl', 'sl no', 'sr', 'sr no', 'si', 'si no', 'sn', 's n', 's l', 'no', 'serial', 'serial no', 'serial number',
    'ক্রমিক', 'ক্রমিক নং', 'ক্রমিক নম্বর', 'ক্রম', 'ক্রম নং', 'নং',
  ],
};

const ZERO_WIDTH = /[\u200b-\u200d\ufeff]/g;
const IN_BRACKETS = /\([^()]*\)/g;
const NOT_A_WORD = /[^\p{L}\p{M}\p{N}]+/gu;
const CURRENCY_WORDS: ReadonlySet<string> = new Set(['tk', 'taka', 'bdt', 'টাকা', 'টাকায়'.normalize('NFC')]);
/** Prices are per tablet or piece anyway, so a heading that says so adds nothing. */
const PER_PIECE = [
  'per piece', 'per pieces', 'per pcs', 'per pc', 'per unit', 'per tablet', 'প্রতি পিস', 'প্রতি একক', 'প্রতি ইউনিট',
].map((phrase) => ' ' + phrase.normalize('NFC') + ' ');

function headingKey(text: string): string {
  const words = text
    .normalize('NFC')
    .toLowerCase()
    .replace(ZERO_WIDTH, '')
    .replace(IN_BRACKETS, ' ')
    .replace(NOT_A_WORD, ' ')
    .split(' ')
    .filter((word) => word !== '' && !CURRENCY_WORDS.has(word));
  return PER_PIECE.reduce((key, phrase) => key.replace(phrase, ' '), ' ' + words.join(' ') + ' ').trim();
}

const COLUMN_BY_HEADING: ReadonlyMap<string, SheetField | 'serial'> = new Map(
  (Object.entries(HEADINGS) as [SheetField | 'serial', readonly string[]][]).flatMap(([field, headings]) =>
    headings.map((heading): [string, SheetField | 'serial'] => [headingKey(heading), field]),
  ),
);

/** "Medicine Name / ওষুধের নাম" is read by its parts, when they all name the same column. */
function namedColumn(heading: string): SheetField | 'serial' | null {
  const whole = COLUMN_BY_HEADING.get(headingKey(heading));
  if (whole) return whole;
  const parts = new Set(heading.split(/[/|\n]/).flatMap((part) => COLUMN_BY_HEADING.get(headingKey(part)) ?? []));
  return parts.size === 1 ? [...parts][0] ?? null : null;
}

/** Letters. What is longer is no heading, and reading thousands of them would hold the panel up. */
const LONGEST_HEADING = 200;

/** The column a heading names, 'serial' for line numbers, 'pack' for a count or a price of packs, or null for an unknown one. */
export type HeadingMeaning = SheetField | 'serial' | 'pack' | null;

/** What is counted, or priced, for one piece. A pack in any other heading is only a hint. */
const PER_PIECE_COLUMNS: ReadonlySet<HeadingMeaning> = new Set(['stock', 'purchase_price', 'sale_price', 'threshold']);

export function sheetColumnFor(heading: string): HeadingMeaning {
  if (heading.length > LONGEST_HEADING) return null;
  if (heading.trim() === '#') return 'serial';
  const column = namedColumn(heading);
  return (column === null || PER_PIECE_COLUMNS.has(column)) && namesPack(heading) ? 'pack' : column;
}

const NAMING_COLUMNS: ReadonlySet<HeadingMeaning> = new Set(['name', 'generic']);
const PRICE_COLUMNS: ReadonlySet<HeadingMeaning> = new Set(['purchase_price', 'sale_price']);

interface JoinedHeading {
  text: string;
  /** The cell below is part of the heading, and not the beginning of a medicine. */
  isJoined: boolean;
}

/** @param own the cell above, or '' where a merged one began further to the left; @param above that merged one. */
function joinHeading(own: string, above: string, below: string): JoinedHeading {
  // "Buy" with "Price", "Batch" with "No", and "MRP", which needs no other word.
  const known = [below + ' ' + above, above + ' ' + below, below].find((heading) => sheetColumnFor(heading) !== null);
  // "Pcs" names a stock column, but under "Price" it is a price.
  const isPriceOfPieces = known !== undefined && sheetColumnFor(known) === 'stock' && PRICE_COLUMNS.has(sheetColumnFor(above));
  if (known !== undefined && !isPriceOfPieces) return { text: known, isJoined: true };
  // A word this panel does not know may change what is counted or priced, never what a text is about.
  const isPerPiece = PER_PIECE_COLUMNS.has(sheetColumnFor(above));
  return { text: isPerPiece || own === '' ? above + ' ' + below : own, isJoined: isPerPiece };
}

/**
 * The headings of a sheet that writes them on two rows, or null when the row
 * below is no heading. "Price" merged above "Buy" and "Sell" is saved as one
 * filled cell and one blank one: read alone, it would make the purchase price of
 * every medicine its sale price.
 */
export function joinHeadings(top: readonly string[], below: readonly string[]): string[] | null {
  const isMedicine = below.some((cell, index) =>
    /\p{Nd}/u.test(cell)
    || (cell !== '' && NAMING_COLUMNS.has(sheetColumnFor(top[index] ?? '')) && sheetColumnFor(cell) === null));
  if (isMedicine) return null;
  const joined = Array.from({ length: Math.max(top.length, below.length) }, (_, index): JoinedHeading => {
    const own = top[index] ?? '';
    const cell = below[index] ?? '';
    return cell === '' ? { text: own, isJoined: false } : joinHeading(own, own || (top.slice(0, index).filter(Boolean).at(-1) ?? ''), cell);
  });
  return joined.some((heading) => heading.isJoined) ? joined.map((heading) => heading.text) : null;
}

/**
 * The last heading of a downloaded sheet names the pharmacy it was made for,
 * so one pharmacy's sheet is never added to another by mistake.
 */
export interface PharmacyTag {
  name: string;
  /** The first 8 characters of the shop's id, lower case. */
  shopPrefix: string;
}

const TAG_START = /^pharmacy:/i;
const TAG_END = /#([0-9a-f]{8})$/i;

export function pharmacyTag(shop: { id: string; name: string }): string {
  const name = shop.name.replace(/[\p{Cc}\s]+/gu, ' ').trim();
  return 'pharmacy: ' + name + ' #' + shop.id.slice(0, 8).toLowerCase();
}

export function readPharmacyTag(cell: string): PharmacyTag | null {
  const text = cell.trim();
  const start = TAG_START.exec(text);
  const end = TAG_END.exec(text);
  if (!start || !end) return null;
  return { name: text.slice(start[0].length, end.index).trim(), shopPrefix: (end[1] ?? '').toLowerCase() };
}
