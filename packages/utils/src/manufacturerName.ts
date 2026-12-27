// One company, however a sheet spells it
// (founder, 2026-11-28: "দুটোই করো").
//
// "Square", "Square Pharmaceuticals" and "SQUARE PHARMACEUTICALS LTD." are one
// company: the words that only say "this is a drug company" are dropped before
// comparing. A near miss ("Sqaure") is NOT silently merged — it is reported, so
// the owner decides; merging two real companies would put one company's stock
// under another's medicine.
//
// Shared by the app's CSV import and the admin panel's medicine upload.
// Pure: no React, native or DB imports.

import { isWithinEdits } from './editDistance';

// Only words that say "this is a (registered) drug company". Words that tell
// two companies apart stay: "ACI" and "ACI HealthCare", "Drug International"
// and "International" are different companies (review, 2026-11-28).
const LEGAL_WORDS = new Set([
  'pharma', 'pharmaceutical', 'pharmaceuticals', 'ltd', 'limited', 'plc',
  'laboratories', 'laboratory', 'labs', 'lab', 'company', 'co', 'inc',
]);

// Zero-width (non-)joiners shape Bangla conjuncts; they are not part of a name.
const ZERO_WIDTH_JOINERS = /[‌‍]/g;
// Letters, combining marks (Bangla vowel signs and the hasanta live here) and
// digits. Without \p{M}, "বেক্সিমকো" and "বাক্সামকো" both became "ব ক স মক".
const NOT_NAME_CHARACTER = /[^\p{L}\p{M}\p{N}]+/gu;

/** The comparable core of a company name; "" when there is none. */
export function manufacturerKey(value: string | null | undefined): string {
  const words = (value ?? '')
    .normalize('NFC')
    .toLocaleLowerCase()
    .replace(ZERO_WIDTH_JOINERS, '')
    .replace(NOT_NAME_CHARACTER, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const core = words.filter((word) => !LEGAL_WORDS.has(word));
  return (core.length > 0 ? core : words).join(' ');
}

/** Different companies on paper, but probably one company typed two ways. */
export function isSimilarManufacturer(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = manufacturerKey(a);
  const right = manufacturerKey(b);
  if (!left || !right || left === right) return false;
  if (left.replace(/ /g, '') === right.replace(/ /g, '')) return true;
  const longest = Math.max(left.length, right.length);
  return isWithinEdits(left, right, longest >= 5 ? 2 : 1);
}
