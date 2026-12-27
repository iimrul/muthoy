// Words that count packs instead of single pieces (founder 2026-12-26: the
// smallest unit that is sold, one tablet or piece, is what a sheet counts).
//
// A box price read as the price of one tablet is wrong on every line and looks
// right in the list, so a column or a unit that names a pack is pointed at and
// never converted: how many pieces a box holds is not in the sheet.
//
// Pure: no React, database or Next imports.

import { foldBengaliDigits } from '@muthoy/utils';

const wordSet = (words: readonly string[]): ReadonlySet<string> => new Set(words.map((word) => word.normalize('NFC')));

const PIECE_WORDS = wordSet([
  'pc', 'pcs', 'piece', 'pieces', 'tab', 'tabs', 'tablet', 'tablets', 'cap', 'caps', 'capsule', 'capsules',
  'পিস', 'পিসের', 'টি', 'টির', 'টা', 'টার', 'ট্যাবলেট', 'ট্যাবলেটের', 'ক্যাপসুল', 'ক্যাপসুলের',
]);
const PACK_WORDS = wordSet([
  'box', 'boxes', 'strip', 'strips', 'pack', 'packs', 'packet', 'packets', 'packing', 'packsize', 'dozen',
  'carton', 'cartons', 'blister', 'blisters', 'leaf', 'leaves', 'pata',
]);
/** Bangla joins its endings to the word: পাতার, বক্সের, প্রতিপাতা. */
const PACK_WORD_BN = new RegExp('^(?:প্রতি)?(?:পাতা|বক্স|বাক্স|প্যাকেট|প্যাক|স্ট্রিপ|ডজন|কার্টন)'.normalize('NFC'), 'u');

/** "Per 10", "MRP/10", "1x10": the number after one of these is a pack. */
const BEFORE_A_COUNT = wordSet(['per', 'for', 'প্রতি', '/', 'x', '×', '*']);
/** "10 pcs", "10's", "10x1": so is the number before one of these. */
const isAfterACount = (part: string): boolean => PIECE_WORDS.has(part) || ['s', 'x', '×', '*'].includes(part);

const ZERO_WIDTH = /[\u200b-\u200d\ufeff]/g;
const DATE = /\d{1,4}([-/.])\d{1,2}\1\d{1,4}/g;
const PART = /\d+|[\p{L}\p{M}]+|[/×*]/gu;

/** The word names one tablet or piece. */
export const isPieceWord = (word: string): boolean => PIECE_WORDS.has(word);

/** The text names a box, a strip or another pack, or a number of pieces other than one. */
export function namesPack(text: string): boolean {
  const parts = foldBengaliDigits(text.normalize('NFC').toLowerCase())
    .replace(ZERO_WIDTH, '')
    .replace(DATE, ' ')
    .match(PART) ?? [];
  return parts.some((part, index) => {
    if (!/^\d/.test(part)) return PACK_WORDS.has(part) || PACK_WORD_BN.test(part);
    return Number(part) !== 1 && (BEFORE_A_COUNT.has(parts[index - 1] ?? '') || isAfterACount(parts[index + 1] ?? ''));
  });
}
