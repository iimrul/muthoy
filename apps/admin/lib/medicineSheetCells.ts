// How one cell of a medicine sheet is read (founder 2026-12-26). Each reader
// answers the value that will be stored and, when something is wrong, one
// problem code; it never throws and never drops a problem silently.
//
// TWO RULES RUN THROUGH ALL OF THEM.
//   - A number is taken only when the whole cell is that number. "12-15" and
//     "12.50 per strip" are not 12: a wrong price is worse than a missing one,
//     which the first upload points at and the pharmacy fills in.
//   - Stock is counted, and prices are, per tablet or piece. A word that names
//     a pack (box, strip, পাতা) is pointed at, never converted
//     (lib/medicineSheetPacks.ts).
//
// A mark for "the same as above" and a spreadsheet's own error are no values:
// every reader takes them for a blank cell, and standInOf() says which it was.
//
// Pure: no React, database or Next imports.

import {
  MAX_BATCH_QUANTITY,
  MAX_LOW_STOCK_THRESHOLD,
  MAX_UNIT_PRICE_PAISA,
  foldBengaliDigits,
  normalizeDosageForm,
  readImportedBarcode,
  unwrapExcelText,
  type DosageForm,
} from '@muthoy/utils';
import { isExampleText } from './medicineSheetExample';
import { isPieceWord, namesPack } from './medicineSheetPacks';

export type TextProblem = 'letters_lost' | 'text_cut' | 'example_text';
export type StockProblem =
  | 'stock_missing' | 'stock_unreadable' | 'stock_negative' | 'stock_too_large' | 'stock_fraction' | 'stock_words';
export type PriceProblem = 'price_missing' | 'price_unreadable' | 'price_negative' | 'price_too_large' | 'price_point';
/** What stands in a cell in place of a value: "the same as above", or an error of the spreadsheet. */
export type StandIn = 'ditto_mark' | 'cell_error';

/** The forms a medicine may be stored with. "Other" is stored as no form. */
export type StockedForm = Exclude<DosageForm, 'other'>;

export interface CellReading<Value, Problem extends string> {
  /** What will be stored. */
  value: Value;
  problem: Problem | null;
}

/** The app's own default (apps/mobile db/inventoryImport.ts). */
export const DEFAULT_UNIT = 'piece';
/** Characters in one text, counted as the database counts them. */
export const MAX_TEXT_LENGTH = 200;

const INVISIBLE = /[\u200b\ufeff]/g;
const oneLine = (written: string | undefined): string =>
  unwrapExcelText(written ?? '').replace(INVISIBLE, '').replace(/[\p{Cc}\s]+/gu, ' ').trim();

const DITTO_MARKS = /^["'“”„‘’`´〃″]+$/;
const DITTO_WORDS: ReadonlySet<string> = new Set(['do', 'ditto', 'same', 'same as above', 'as above', 'ঐ', 'একই']);
const LONGEST_DITTO = 20;
/** #REF!, #N/A, ##### for a column that is too narrow, and Err:502 from LibreOffice. */
const CELL_ERROR = /^(?:#+|#[\p{L}\d/]+[!?]|#n\/a|err:\d{3})$/iu;

function standInFor(text: string): StandIn | null {
  if (CELL_ERROR.test(text)) return 'cell_error';
  if (text.length > LONGEST_DITTO) return null;
  const word = text.toLowerCase().replace(/^\p{P}+|\p{P}+$/gu, '');
  return DITTO_MARKS.test(text) || DITTO_WORDS.has(word) ? 'ditto_mark' : null;
}

export const standInOf = (written: string | undefined): StandIn | null => standInFor(oneLine(written));

const BLANK_WORDS: ReadonlySet<string> = new Set(['?', 'n/a', 'na', 'nil', 'none', 'নেই', 'নাই']);
/** Dashes, points and the like, and no more. Not ????, which is what Excel leaves of Bangla letters. */
const ONLY_MARKS = /^[^\P{P}?]+$/u;

/** The cell on one line, or '' when it only says that there is nothing to say. */
export function plainText(written: string | undefined): string {
  const text = oneLine(written);
  const isBlank = ONLY_MARKS.test(text) || BLANK_WORDS.has(text.toLowerCase()) || standInFor(text) !== null;
  return isBlank ? '' : text;
}

/** 1,000 or 1,00,000. Never "12,50": there the comma is a decimal point, and ৳12.50 is not ৳1,250. */
const GROUPED = /^[1-9]\d{0,2}(?:,\d{2,3})*,\d{3}$/;

/** Digits as 0-9, with the commas that only group them taken out. Any other comma stays, and is no number. */
const numberText = (written: string | undefined): string =>
  foldBengaliDigits(plainText(written))
    .replace(/\d[\d,]*/g, (digits) => (GROUPED.test(digits) ? digits.replaceAll(',', '') : digits));

const words = (text: string): string[] => text.toLowerCase().normalize('NFC').match(/[\p{L}\p{M}]+/gu) ?? [];

export function readText(written: string | undefined): CellReading<string, TextProblem> {
  const text = plainText(written);
  if (isExampleText(text)) return { value: '', problem: 'example_text' };
  const characters = [...text];
  if (characters.length > MAX_TEXT_LENGTH) {
    return { value: characters.slice(0, MAX_TEXT_LENGTH).join('').trim(), problem: 'text_cut' };
  }
  // Excel's plain "CSV" writes ? for every Bangla letter.
  return { value: text, problem: /\?{2,}|\ufffd/.test(text) ? 'letters_lost' : null };
}

/** A long number as a spreadsheet saves it: 123456789012 becomes 1.23457E+11, and the digits are gone. */
const SHORTENED = /^\d(?:\.\d+)?e\+\d+$/i;

export function readBatchNo(written: string | undefined): CellReading<string, TextProblem | 'batch_lost'> {
  const reading = readText(written);
  return SHORTENED.test(reading.value) ? { value: '', problem: 'batch_lost' } : reading;
}

/** 1.200 may be one thousand two hundred, with a point where the comma belongs. A worked-out price hardly ends in 0. */
const mayBeThousands = (whole: string, fraction: string): boolean => /^[1-9]\d{0,2}$/.test(whole) && /^\d\d0$/.test(fraction);

const STOCK = /^([+-]?)(\d+)(?:\.(\d+))?(?: ?([\p{L}\p{M}][\p{L}\p{M}. ]*))?$/u;

export function readStock(written: string | undefined): CellReading<number, StockProblem> {
  const text = numberText(written);
  if (!text) return { value: 0, problem: 'stock_missing' };
  const match = STOCK.exec(text);
  if (!match) return { value: 0, problem: 'stock_unreadable' };
  const [, sign, whole = '', fraction = '', rest = ''] = match;
  if (sign === '-') return { value: 0, problem: 'stock_negative' };
  const value = Number(whole);
  if (value > MAX_BATCH_QUANTITY) return { value: 0, problem: 'stock_too_large' };
  if (/[1-9]/.test(fraction) || mayBeThousands(whole, fraction)) return { value, problem: 'stock_fraction' };
  return { value, problem: words(rest).every(isPieceWord) ? null : 'stock_words' };
}

const CURRENCY = /৳|(?<![a-z])(?:taka|tk|bdt)(?![a-z])\.?|টাকা/gi;
const PRICE = /^([+-]?)(\d*)(?:\.(\d*))?$/;

export function readPrice(written: string | undefined): CellReading<number, PriceProblem> {
  const text = numberText(written);
  if (!text) return { value: 0, problem: 'price_missing' };
  const match = PRICE.exec(text.replace(CURRENCY, '').replace(/\/[-=]\s*$/, '').trim());
  const [, sign = '', whole = '', fraction = ''] = match ?? [];
  if (!match || !(whole || fraction)) return { value: 0, problem: 'price_unreadable' };
  if (sign === '-') return { value: 0, problem: 'price_negative' };
  // Digit by digit, never through a binary fraction: 1.005 is 101 paisa.
  const decimals = fraction.padEnd(3, '0');
  const paisa = Number(whole || '0') * 100 + Number(decimals.slice(0, 2)) + (Number(decimals[2]) >= 5 ? 1 : 0);
  if (paisa > MAX_UNIT_PRICE_PAISA) return { value: 0, problem: 'price_too_large' };
  return { value: paisa, problem: mayBeThousands(whole, fraction) ? 'price_point' : null };
}

/** The level that warns of low stock. Blank is no mistake: the pharmacy's own level applies. */
export function readThreshold(written: string | undefined): CellReading<number | null, 'threshold_unreadable'> {
  const reading = readStock(written);
  if (reading.problem === 'stock_missing') return { value: null, problem: null };
  return reading.problem === null && reading.value <= MAX_LOW_STOCK_THRESHOLD
    ? { value: reading.value, problem: null }
    : { value: null, problem: 'threshold_unreadable' };
}

const SAYS_OTHER: ReadonlySet<string> = new Set(['other', 'others', 'অন্যান্য']);

export function readForm(written: string | undefined): CellReading<StockedForm | null, 'form_unknown'> {
  const text = plainText(written);
  const form = normalizeDosageForm(text);
  if (form !== 'other') return { value: form, problem: null };
  return { value: null, problem: SAYS_OTHER.has(text.toLowerCase()) ? null : 'form_unknown' };
}

export function readUnit(written: string | undefined): CellReading<string, 'unit_pack'> {
  const unit = [...plainText(written)].slice(0, MAX_TEXT_LENGTH).join('') || DEFAULT_UNIT;
  return { value: unit, problem: namesPack(unit) ? 'unit_pack' : null };
}

export function readBarcode(written: string | undefined): CellReading<string | null, 'barcode_lost' | 'barcode_zero'> {
  const code = readImportedBarcode(foldBengaliDigits(plainText(written)));
  if (code.isLost) return { value: null, problem: 'barcode_lost' };
  return {
    value: code.value === null ? null : [...code.value].slice(0, MAX_TEXT_LENGTH).join(''),
    problem: code.possibleOriginal ? 'barcode_zero' : null,
  };
}
