// i18n/scriptRuns.ts — where Bengali text starts and stops inside a string, and
// which Bengali face matches a font class. Pure: components/ui/Text.tsx uses
// these to give Bengali letters the Bengali face (Hind Siliguri) while Latin
// letters and every digit keep Plus Jakarta Sans or DM Mono (CLAUDE.md rule 6).
// UI polish step 2, founder-approved 2026-12-15.

export interface ScriptRun {
  readonly text: string;
  readonly bangla: boolean;
}

export type FontFamily = 'sans' | 'mono' | 'bangla';
export type FontWeight = 'light' | 'regular' | 'medium' | 'semibold' | 'bold' | 'extrabold';

export interface FontFace {
  readonly family: FontFamily | null;
  readonly weight: FontWeight;
}

// The Bengali block minus the taka sign ৳ (U+09F3), so a money string stays one
// run inside its DM Mono element; plus the danda । and double danda ॥.
const BANGLA = /[\u0980-\u09F2\u09F4-\u09FF\u0964\u0965]/;
// Letters and digits that are not Bengali: ASCII and the Latin letter blocks
// (× and ÷ excluded). Everything else (spaces, punctuation, symbols, the
// zero-width joiners) belongs to neither script and joins the run before it.
const LATIN = /[0-9A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u1E00-\u1EFF]/;

export function hasBangla(text: string): boolean {
  return BANGLA.test(text);
}

/** True when the text holds a Latin letter or a digit (not a Bengali digit). */
export function hasLatin(text: string): boolean {
  return LATIN.test(text);
}

/**
 * Splits text into alternating Bengali and non-Bengali runs. A space or a
 * punctuation mark joins the run before it; leading ones join the first run.
 * Joining the runs back always gives the original text.
 */
export function scriptRuns(text: string): ScriptRun[] {
  const runs: ScriptRun[] = [];
  let leading = '';
  for (const char of text) {
    const bangla = BANGLA.test(char);
    if (!bangla && !LATIN.test(char)) {
      const last = runs[runs.length - 1];
      if (last) runs[runs.length - 1] = { text: last.text + char, bangla: last.bangla };
      else leading += char;
      continue;
    }
    const last = runs[runs.length - 1];
    if (last && last.bangla === bangla) {
      runs[runs.length - 1] = { text: last.text + char, bangla };
    } else {
      runs.push({ text: (last ? '' : leading) + char, bangla });
    }
  }
  if (runs.length === 0 && text) return [{ text, bangla: false }];
  return runs;
}

const FAMILY_CLASS = /(?:^|\s)font-(sans|mono|bangla)(?:-(light|medium|semibold|bold|extrabold))?(?=\s|$)/;
const WEIGHT_CLASS = /(?:^|\s)font-(light|normal|medium|semibold|bold|extrabold)(?=\s|$)/;

/** The font a class string asks for, or null when it names none. */
export function fontFaceOf(className: string | undefined): FontFace | null {
  if (!className) return null;
  const family = FAMILY_CLASS.exec(className);
  if (family) {
    return { family: family[1] as FontFamily, weight: (family[2] as FontWeight | undefined) ?? 'regular' };
  }
  const weight = WEIGHT_CLASS.exec(className);
  if (weight) {
    return { family: null, weight: weight[1] === 'normal' ? 'regular' : (weight[1] as FontWeight) };
  }
  return null;
}

// Hind Siliguri ships 300/400/600/700 only, so medium and extra-bold resolve
// to the nearest loaded face (as components/auth/typography.ts does).
const BANGLA_FACE: Readonly<Record<FontWeight, string>> = {
  light: 'font-bangla-light',
  regular: 'font-bangla',
  medium: 'font-bangla-semibold',
  semibold: 'font-bangla-semibold',
  bold: 'font-bangla-bold',
  extrabold: 'font-bangla-bold',
};

/** The Hind Siliguri class for a face's weight; regular when nothing is known. */
export function banglaFaceClass(face: FontFace | null): string {
  return BANGLA_FACE[face?.weight ?? 'regular'];
}
