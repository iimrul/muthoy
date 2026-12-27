// An expiry date as people and Excel write it (founder 2026-12-26: an expiry
// date is not required, so a blank one is no mistake).
//
// DAY OR MONTH FIRST. Bangladesh writes 31/12/2027, but an Excel set to US
// English rewrites every date it recognises as 12/31/2027. One cell cannot tell
// the two apart; the whole column usually can, because a day above 12 fits one
// order only. dateOrderOf() reads that from every date in the sheet, and only a
// sheet that proves month first, with nothing that proves day first, is read so.
//
// "27-Dec". Excel turns a typed 12/27 into that, so a number in front of a
// month name is taken for the year when it can be one, and pointed at.
//
// Pure: no React, database or Next imports.

import { foldBengaliDigits } from '@muthoy/utils';
import { plainText, type CellReading } from './medicineSheetCells';

export type DateOrder = 'day_first' | 'month_first';
export type ExpiryProblem = 'expiry_unreadable' | 'expiry_no_year' | 'expiry_guessed' | 'expiry_past' | 'expiry_far';

const FIRST_YEAR = 2000;
const LAST_YEAR = 2100;
const FAR_YEARS = 10;
/** A two-digit year after a month name ("Dec-27") counts as one from 2015 on; "Dec 5" is a day. */
const FIRST_SHORT_YEAR = 15;

const ENGLISH_MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];
const BANGLA_MONTHS = [
  ['জানুয়ারি', 'জানুয়ারী'], ['ফেব্রুয়ারি', 'ফেব্রুয়ারী'], ['মার্চ'], ['এপ্রিল'], ['মে'], ['জুন'],
  ['জুলাই'], ['আগস্ট', 'আগষ্ট', 'অগাস্ট'], ['সেপ্টেম্বর'], ['অক্টোবর'], ['নভেম্বর'], ['ডিসেম্বর'],
].map((names) => names.map((name) => name.normalize('NFC')));

const TRAILING_TIME = /[\st]\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?\s*(?:[ap]m)?z?$/;
const LEADING_LABEL = new RegExp(
  '^(?:exp(?:iry|ires)?|' + 'মেয়াদ'.normalize('NFC') + ')(?![\\p{L}\\p{M}])[\\s.:]*', 'u',
);
const ORDINAL = /(\d)(?:st|nd|rd|th)(?![a-z])/g;

/** A number keeps its digits: "05" may be a day, "0027" is no year. */
type Token = { digits: string } | { month: number } | { word: string };

function tokensOf(written: string | undefined): Token[] {
  const text = foldBengaliDigits(plainText(written).normalize('NFC'))
    .toLowerCase()
    .replace(TRAILING_TIME, '')
    .replace(LEADING_LABEL, '')
    .replace(ORDINAL, '$1');
  return (text.match(/\d+|[\p{L}\p{M}]+/gu) ?? []).map((part): Token => {
    if (/^\d/.test(part)) return { digits: part };
    const english = part.length >= 3 ? ENGLISH_MONTHS.findIndex((name) => name.startsWith(part)) : -1;
    const month = english >= 0 ? english : BANGLA_MONTHS.findIndex((names) => names.includes(part));
    return month >= 0 ? { month: month + 1 } : { word: part };
  });
}

/** 2027 or 27 → 2027; null when it cannot be a year of this century. */
function yearOf(digits: string): number | null {
  if (digits.length === 2) return FIRST_YEAR + Number(digits);
  const year = Number(digits);
  return digits.length === 4 && year >= FIRST_YEAR && year <= LAST_YEAR ? year : null;
}

const daysIn = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();
const isoDate = (year: number, month: number, day: number): string =>
  year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');

function dayDate(year: number | null, month: number, day: number): string | null {
  if (year === null || month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) return null;
  return isoDate(year, month, day);
}

const monthEnd = (year: number | null, month: number): string | null =>
  year === null || month < 1 || month > 12 ? null : isoDate(year, month, daysIn(year, month));

type Found = { value: string | null; problem: 'expiry_unreadable' | 'expiry_no_year' | 'expiry_guessed' | null };
const found = (value: string | null): Found => ({ value, problem: value === null ? 'expiry_unreadable' : null });
const NO_YEAR: Found = { value: null, problem: 'expiry_no_year' };

/** "Dec 2027", "Dec-27", "27-Dec": a month name and one number. */
function monthNameAndNumber(month: number, digits: string, isNumberFirst: boolean, today: string): Found {
  if (digits.length > 2) return found(monthEnd(yearOf(digits), month));
  const short = Number(digits);
  if (!isNumberFirst) return short >= FIRST_SHORT_YEAR ? found(monthEnd(FIRST_YEAR + short, month)) : NO_YEAR;
  const thisYear = Number(today.slice(2, 4));
  if (short < thisYear - 1 || short > thisYear + FAR_YEARS) return NO_YEAR;
  return { value: monthEnd(FIRST_YEAR + short, month), problem: 'expiry_guessed' };
}

/** "12/2027", "2027-12", "12/27": two numbers are a month and a year. */
function monthAndYear(first: string, second: string): Found {
  if (first.length === 4) return found(monthEnd(yearOf(first), Number(second)));
  // 27/12 and 5/6 could as well be a day and a month: no year can be told.
  if (second.length === 2 && Number(second) <= 12) return NO_YEAR;
  if (second.length === 1) return NO_YEAR;
  return found(monthEnd(yearOf(second), Number(first)));
}

function threeNumbers(first: string, second: string, third: string, order: DateOrder): Found {
  const [a, b] = [Number(first), Number(second)];
  if (first.length === 4) return found(dayDate(yearOf(first), b, Number(third)) ?? dayDate(yearOf(first), Number(third), b));
  const year = yearOf(third);
  const dayFirst = dayDate(year, b, a);
  const monthFirst = dayDate(year, a, b);
  return found(order === 'day_first' ? dayFirst ?? monthFirst : monthFirst ?? dayFirst);
}

function dateFrom(tokens: readonly Token[], order: DateOrder, today: string): Found {
  const numbers = tokens.flatMap((token) => ('digits' in token ? [token.digits] : []));
  const months = tokens.flatMap((token) => ('month' in token ? [token.month] : []));
  const [first = '', second = '', third = ''] = numbers;
  if (tokens.some((token) => 'word' in token) || months.length > 1) return found(null);
  const month = months[0];
  if (month !== undefined) {
    if (numbers.length === 1) return monthNameAndNumber(month, first, 'digits' in (tokens[0] ?? {}), today);
    if (numbers.length !== 2) return found(null);
    return found(first.length === 4 ? dayDate(yearOf(first), month, Number(second)) : dayDate(yearOf(second), month, Number(first)));
  }
  if (numbers.length === 2) return monthAndYear(first, second);
  return numbers.length === 3 ? threeNumbers(first, second, third, order) : found(null);
}

/** @param today the business date in Dhaka, YYYY-MM-DD. */
export function readExpiry(
  written: string | undefined, order: DateOrder, today: string,
): CellReading<string | null, ExpiryProblem> {
  if (!plainText(written)) return { value: null, problem: null };
  const date = dateFrom(tokensOf(written), order, today);
  if (date.problem !== null || date.value === null) return date;
  if (date.value < today) return { value: date.value, problem: 'expiry_past' };
  const far = Number(today.slice(0, 4)) + FAR_YEARS + today.slice(4);
  return { value: date.value, problem: date.value > far ? 'expiry_far' : null };
}

export interface SheetDateOrder {
  order: DateOrder;
  /** At least one date fits both orders, so the page says which one was used. */
  hasEitherWay: boolean;
}

export function dateOrderOf(samples: readonly string[]): SheetDateOrder {
  const pairs = samples.flatMap((sample): [number, number][] => {
    const tokens = tokensOf(sample);
    const numbers = tokens.flatMap((token) => ('digits' in token ? [token.digits] : []));
    const [first = '', second = ''] = numbers;
    return tokens.length === 3 && numbers.length === 3 && first.length <= 2 ? [[Number(first), Number(second)]] : [];
  });
  const provesDayFirst = pairs.some(([first, second]) => first > 12 && second <= 12);
  const provesMonthFirst = pairs.some(([first, second]) => second > 12 && first <= 12);
  return {
    order: provesMonthFirst && !provesDayFirst ? 'month_first' : 'day_first',
    hasEitherWay: pairs.some(([first, second]) => first <= 12 && second <= 12 && first !== second),
  };
}
