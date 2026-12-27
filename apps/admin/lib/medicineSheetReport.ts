// All that was found in one sheet, ready to be shown (founder 2026-12-26:
// "কোন কলাম কিংবা রো তে কি ভুল আছে স্পেসিপিক করে বলে দিবে"). The checker and
// the plan each find mistakes; here they become one list in the order of the
// sheet, every one with the line number and the column letter the person sees
// in their own spreadsheet.
//
// Pure: no React, database or Next imports.

import { type CheckedSheet, type SheetFinding } from './medicineSheetCheck';
import { type MedicineSheet } from './medicineSheetRead';
import {
  FINDINGS_SENT,
  LINE_NUMBERS_SHOWN,
  type LineTally,
  type ProblemTally,
  type SheetReport,
} from './medicineUploadTypes';

export const lineTally = (lines: readonly number[]): LineTally =>
  ({ count: lines.length, lines: lines.slice(0, LINE_NUMBERS_SHOWN) });

function withLetter(finding: SheetFinding, letters: MedicineSheet['letters']): SheetFinding {
  const letter = finding.letter ?? (finding.column === null ? undefined : letters[finding.column]);
  return letter === undefined ? finding : { ...finding, letter };
}

function problemTallies(findings: readonly SheetFinding[]): ProblemTally[] {
  const tallies = new Map<string, ProblemTally>();
  for (const { code, column } of findings) {
    const key = code + ' ' + String(column);
    tallies.set(key, { code, column, count: (tallies.get(key)?.count ?? 0) + 1 });
  }
  // Stable: kinds with the same count stay in the order of the sheet.
  return [...tallies.values()].sort((a, b) => b.count - a.count);
}

/** @param limit the most findings to send; every one of them is counted. */
export function sheetReport(
  sheet: MedicineSheet, checked: CheckedSheet, planFindings: readonly SheetFinding[], limit = FINDINGS_SENT,
): SheetReport {
  // Stable: on one line the checker's findings stay in the order of the columns.
  const findings = [...checked.findings, ...planFindings].sort((a, b) => a.line - b.line);
  return {
    lineCount: sheet.lines.length,
    findings: findings.slice(0, limit).map((finding) => withLetter(finding, sheet.letters)),
    findingCount: findings.length,
    problems: problemTallies(findings),
    noSalePrice: lineTally(checked.lines.filter((line) => line.salePrice === 0).map((line) => line.line)),
    dates: checked.eitherWayDates,
  };
}
