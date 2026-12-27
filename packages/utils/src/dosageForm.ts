// What KIND of medicine a row is: tablet, capsule, syrup, injection, insulin,
// powder… (founder, 2026-11-27).
//
// One fixed list of forms, and a reader that maps whatever was typed or
// printed ("Tab.", "CAPS", "ট্যাবলেট", "Eye Drops") onto it. The label, icon and
// colour each form is drawn with stay in the app (apps/mobile
// domain/dosageForm.ts).
//
// Shared by the app and the admin panel's medicine upload.
// Pure: no React, native or DB imports.

export const DOSAGE_FORMS = [
  'tablet',
  'capsule',
  'syrup',
  'suspension',
  'injection',
  'insulin',
  'powder',
  'drops',
  'cream',
  'inhaler',
  'other',
] as const;

export type DosageForm = (typeof DOSAGE_FORMS)[number];

/** Words (lower-case, Latin or Bangla) that name each form. */
const SYNONYMS: Readonly<Record<Exclude<DosageForm, 'other'>, readonly string[]>> = {
  insulin: ['insulin', 'penfill', 'flexpen', 'ইনসুলিন'],
  tablet: ['tablet', 'tablets', 'tab', 'tabs', 'chewable', 'ট্যাবলেট', 'ট্যাব', 'বড়ি'],
  capsule: ['capsule', 'capsules', 'cap', 'caps', 'ক্যাপসুল', 'ক্যাপ'],
  suspension: ['suspension', 'susp', 'সাসপেনশন'],
  syrup: ['syrup', 'syp', 'syr', 'elixir', 'সিরাপ'],
  injection: ['injection', 'inj', 'vial', 'ampoule', 'ampule', 'ইনজেকশন', 'ইঞ্জেকশন'],
  powder: ['powder', 'pdr', 'sachet', 'sachets', 'granules', 'পাউডার', 'গুঁড়া', 'গুড়া', 'স্যাশে'],
  drops: ['drops', 'drop', 'ড্রপ'],
  cream: ['cream', 'ointment', 'oint', 'gel', 'lotion', 'ক্রিম', 'মলম', 'জেল'],
  inhaler: ['inhaler', 'spray', 'rotacap', 'rotacaps', 'ইনহেলার', 'স্প্রে'],
};

const SYNONYM_ENTRIES = Object.entries(SYNONYMS) as [Exclude<DosageForm, 'other'>, readonly string[]][];
const WORD = /[\p{L}\p{M}]+/gu;

// "Soft Gel" / "Softgel" / "soft gelatin" is a capsule. Read word by word it
// would say "gel", which is a cream (review, 2026-11-28).
const SOFT_GEL = /\bsoft[\s-]*gel(?:atin)?s?\b/g;
// Zero-width (non-)joiners shape Bangla conjuncts; they are not word breaks.
const ZERO_WIDTH_JOINERS = /[‌‍]/g;

function wordsOf(text: string): string[] {
  return (
    text
      .toLocaleLowerCase()
      .normalize('NFC')
      .replace(ZERO_WIDTH_JOINERS, '')
      .replace(SOFT_GEL, 'capsule')
      .match(WORD) ?? []
  );
}

/** The forms the words name, in order of first appearance. */
function formsInWords(words: readonly string[]): DosageForm[] {
  const found: DosageForm[] = [];
  for (const word of words) {
    for (const [form, synonyms] of SYNONYM_ENTRIES) {
      if (synonyms.includes(word) && !found.includes(form)) found.push(form);
    }
  }
  return found;
}

/**
 * The canonical form for a stored or typed value, or null when there is none.
 * A canonical value reads as itself; "Insulin Injection" is insulin, not a
 * generic injection; anything unrecognised but non-empty is "other".
 */
export function normalizeDosageForm(value: string | null | undefined): DosageForm | null {
  const text = value?.trim();
  if (!text) return null;
  const lower = text.toLocaleLowerCase();
  if ((DOSAGE_FORMS as readonly string[]).includes(lower)) return lower as DosageForm;
  const forms = formsInWords(wordsOf(text));
  if (forms.includes('insulin')) return 'insulin';
  return forms[0] ?? 'other';
}

/**
 * Every form a strip's OCR text names ("Telmepress 20 mg Capsule" → capsule).
 * Latin words shorter than 3 letters are ignored: too easy to misread on a
 * camera frame.
 */
export function dosageFormsInText(text: string): DosageForm[] {
  return formsInWords(wordsOf(text).filter((word) => word.length >= 3 || /[^\x00-\x7F]/.test(word)));
}
