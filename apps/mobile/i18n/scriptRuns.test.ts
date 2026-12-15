import { describe, expect, it } from 'vitest';
import { banglaFaceClass, fontFaceOf, hasBangla, hasLatin, scriptRuns } from './scriptRuns';

// UI polish step 2 (founder, 2026-12-15): Bengali letters get the Bengali face
// (Hind Siliguri) while Latin letters and every digit keep Plus Jakarta Sans or
// DM Mono (CLAUDE.md rule 6). These are the pure decisions behind
// components/ui/Text.tsx.

describe('hasBangla', () => {
  it('finds Bengali letters, vowel signs and the danda', () => {
    expect(hasBangla('বিক্রি')).toBe(true);
    expect(hasBangla('ি')).toBe(true);
    expect(hasBangla('শেষ।')).toBe(true);
    expect(hasBangla('\u0964')).toBe(true);
  });

  it('ignores Latin text, digits and the taka sign', () => {
    expect(hasBangla('Sales 12')).toBe(false);
    expect(hasBangla('৳1,250.00')).toBe(false);
    expect(hasBangla('')).toBe(false);
  });
});

describe('hasLatin', () => {
  it('finds Latin letters and digits only', () => {
    expect(hasLatin('Napa')).toBe(true);
    expect(hasLatin('3টি')).toBe(true);
    expect(hasLatin('মোট: ৳ · ।')).toBe(false);
    expect(hasLatin('নাপা ৫০০')).toBe(false);
  });
});

describe('scriptRuns', () => {
  it('keeps a Bengali-only string in one run, spaces and punctuation included', () => {
    expect(scriptRuns('আজকের বিক্রি, মোট।')).toEqual([{ text: 'আজকের বিক্রি, মোট।', bangla: true }]);
  });

  it('keeps a Latin-only string in one run', () => {
    expect(scriptRuns('Napa 500mg')).toEqual([{ text: 'Napa 500mg', bangla: false }]);
  });

  it('splits a count from the Bengali word after it', () => {
    expect(scriptRuns('2টি বিল')).toEqual([
      { text: '2', bangla: false },
      { text: 'টি বিল', bangla: true },
    ]);
  });

  it('gives a space or colon to the run before it, so digits stay whole', () => {
    expect(scriptRuns('সকাল 8:20')).toEqual([
      { text: 'সকাল ', bangla: true },
      { text: '8:20', bangla: false },
    ]);
    expect(scriptRuns('John · সকাল 8:20 থেকে')).toEqual([
      { text: 'John · ', bangla: false },
      { text: 'সকাল ', bangla: true },
      { text: '8:20 ', bangla: false },
      { text: 'থেকে', bangla: true },
    ]);
  });

  it('gives leading punctuation to the first real run', () => {
    expect(scriptRuns('(মোট 3)')).toEqual([
      { text: '(মোট ', bangla: true },
      { text: '3)', bangla: false },
    ]);
  });

  it('treats the taka sign as neither script, so money stays one run', () => {
    expect(scriptRuns('৳1,250.00')).toEqual([{ text: '৳1,250.00', bangla: false }]);
    expect(scriptRuns('বাকি ৳500')).toEqual([
      { text: 'বাকি ৳', bangla: true },
      { text: '500', bangla: false },
    ]);
  });

  it('keeps Bengali digits typed into a name with the Bengali text', () => {
    expect(scriptRuns('নাপা ৫০০')).toEqual([{ text: 'নাপা ৫০০', bangla: true }]);
  });

  it('keeps the zero-width joiners inside the Bengali run', () => {
    const joined = 'র\u200Dযা';
    expect(scriptRuns(joined)).toEqual([{ text: joined, bangla: true }]);
  });

  it('returns no runs for an empty string and one plain run for punctuation only', () => {
    expect(scriptRuns('')).toEqual([]);
    expect(scriptRuns(' · ')).toEqual([{ text: ' · ', bangla: false }]);
  });

  it('never loses or reorders a character', () => {
    const samples = ['2টি বিল', 'John · সকাল 8:20 থেকে', 'বাকি ৳500 (3 জন)', 'ক্যাপসুল 20 · ৳3.00 / পিস'];
    for (const sample of samples) {
      expect(scriptRuns(sample).map((run) => run.text).join('')).toBe(sample);
    }
  });
});

describe('fontFaceOf', () => {
  it('reads the family and weight from a font class', () => {
    expect(fontFaceOf('flex-1 font-sans-bold text-sm')).toEqual({ family: 'sans', weight: 'bold' });
    expect(fontFaceOf('font-sans text-xs')).toEqual({ family: 'sans', weight: 'regular' });
    expect(fontFaceOf('font-mono-medium text-lg')).toEqual({ family: 'mono', weight: 'medium' });
    expect(fontFaceOf('font-bangla-semibold')).toEqual({ family: 'bangla', weight: 'semibold' });
  });

  it('reads a weight-only class as a weight without a family', () => {
    expect(fontFaceOf('text-sm font-semibold')).toEqual({ family: null, weight: 'semibold' });
  });

  it('lets the family class win over a weight-only class', () => {
    expect(fontFaceOf('font-mono text-xl font-bold')).toEqual({ family: 'mono', weight: 'regular' });
  });

  it('returns null when the class names no font at all', () => {
    expect(fontFaceOf('text-sm text-midGray')).toBeNull();
    expect(fontFaceOf(undefined)).toBeNull();
    expect(fontFaceOf('')).toBeNull();
  });

  it('ignores state-prefixed and look-alike classes', () => {
    expect(fontFaceOf('active:font-sans-bold')).toBeNull();
    expect(fontFaceOf('font-sansx')).toBeNull();
  });
});

describe('banglaFaceClass', () => {
  it('maps each weight to the nearest loaded Hind Siliguri face', () => {
    // Hind Siliguri ships 300/400/600/700 only (components/auth/typography.ts).
    expect(banglaFaceClass({ family: 'sans', weight: 'light' })).toBe('font-bangla-light');
    expect(banglaFaceClass({ family: 'sans', weight: 'regular' })).toBe('font-bangla');
    expect(banglaFaceClass({ family: 'sans', weight: 'medium' })).toBe('font-bangla-semibold');
    expect(banglaFaceClass({ family: 'sans', weight: 'semibold' })).toBe('font-bangla-semibold');
    expect(banglaFaceClass({ family: 'sans', weight: 'bold' })).toBe('font-bangla-bold');
    expect(banglaFaceClass({ family: 'sans', weight: 'extrabold' })).toBe('font-bangla-bold');
  });

  it('uses the regular face when nothing is known', () => {
    expect(banglaFaceClass(null)).toBe('font-bangla');
  });
});
