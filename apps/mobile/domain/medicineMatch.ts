// domain/medicineMatch.ts — hand-rolled fuzzy name matching for OCR-scanned
// invoice lines against existing inventory. Deliberately separate from
// domain/ocrText.ts's findExactNameMatch (which requires an exact
// normalized match, by design, for the unattended-cart-add safety case):
// this is a human-reviewed match PICKER, where surfacing close-but-imperfect
// candidates for the operator to confirm or reject is the whole point.
// No external dependency — a small in-repo normalized-Levenshtein ratio,
// matching the existing OCR module's build-vs-install posture.

import { levenshteinDistance } from '@muthoy/utils';

// Shared with domain/stripMatcher.ts, so there is one implementation, not two.
export { levenshteinDistance };

export interface FuzzyMatchable {
  medicineId: string;
  name: string;
}

export interface FuzzyMatch<T extends FuzzyMatchable> {
  medicine: T;
  /** 0-100, higher is closer. Deterministic string distance, never ML-inferred. */
  score: number;
}

function similarityScore(a: string, b: string): number {
  const normalizedA = a.trim().toLowerCase();
  const normalizedB = b.trim().toLowerCase();
  if (!normalizedA || !normalizedB) return 0;
  const distance = levenshteinDistance(normalizedA, normalizedB);
  const maxLength = Math.max(normalizedA.length, normalizedB.length);
  return Math.round((1 - distance / maxLength) * 100);
}

const TOP_MATCH_COUNT = 3;
const MIN_SCORE = 40;

/** Top-N closest existing medicines by name, for a human to pick from — never auto-applied. */
export function fuzzyMatchMedicines<T extends FuzzyMatchable>(
  candidateName: string,
  medicines: readonly T[],
): FuzzyMatch<T>[] {
  return medicines
    .map((medicine) => ({ medicine, score: similarityScore(candidateName, medicine.name) }))
    .filter((match) => match.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_MATCH_COUNT);
}
