// domain/inventoryCsvMatch.ts — which inventory medicine a CSV row belongs to
// (founder, 2026-11-28: "দুটোই করো").
//
// A row joins an existing medicine only when the name and generic match, the
// company is the same company (domain/manufacturerName.ts: "Square" ==
// "Square Pharmaceuticals Ltd."), and the dosage form does not contradict:
//   - a row that names a form never lands on a medicine of ANOTHER form —
//     Telmepress 20 capsule is never added as a batch of Telmepress 20 tablet;
//     it prefers a medicine of the same form, else one with no form recorded;
//   - a row with no form joins the one same-name medicine; when the shop has
//     several (tablet AND capsule) it is refused and asked to name its form.
// Anything else becomes a new medicine. A new medicine whose company is
// spelled almost like one already used for that medicine is reported as a
// warning — never merged, never refused.
//
// Pure: no React, native or DB imports.

import { normalizeDosageForm } from "./dosageForm";
import type { InventoryCsvIssue, InventoryCsvWarning } from "./inventoryCsvIssue";
import { isSimilarManufacturer, manufacturerKey } from "./manufacturerName";

export interface CsvMatchRow {
  rowNumber: number;
  name: string;
  generic: string;
  manufacturer: string;
  batchNo: string;
  /** Canonical dosage form, or null when the row gave none. */
  type: string | null;
}

export interface ExistingMedicineForMatch {
  id: string;
  name: string;
  generic: string | null;
  manufacturer: string | null;
  type: string | null;
}

export interface ExistingBatchForMatch {
  medicineId: string;
  batchNo: string;
}

export type MatchedRow<R extends CsvMatchRow> = R & {
  action: "create_medicine" | "add_batch";
  medicineId: string | null;
  medicineKey: string;
};

const fold = (value: string | null | undefined) => (value ?? "").trim().toLocaleLowerCase();

/** A stored form, or null when none is known — legacy free text ("Allopathic") reads as "other", which says nothing. */
const formOf = (value: string | null | undefined) => {
  const form = normalizeDosageForm(value);
  return form === "other" ? null : form;
};

/** Same name and generic — the medicine, regardless of company or form. */
function isSameMedicineName(medicine: { name: string; generic: string | null }, row: CsvMatchRow): boolean {
  return fold(medicine.name) === fold(row.name) && fold(medicine.generic) === fold(row.generic);
}

/** One key per product in the file: name, generic, company core and form. */
export function csvMedicineKey(row: Pick<CsvMatchRow, "name" | "generic" | "manufacturer" | "type">): string {
  return [fold(row.name), fold(row.generic), manufacturerKey(row.manufacturer), row.type ?? ""].join("|");
}

/** The inventory medicines this row may join, by the rules in the header. */
function candidatesFor(row: CsvMatchRow, existing: readonly ExistingMedicineForMatch[]): ExistingMedicineForMatch[] {
  const sameCompany = existing.filter(
    (medicine) => isSameMedicineName(medicine, row) && manufacturerKey(medicine.manufacturer) === manufacturerKey(row.manufacturer),
  );
  if (row.type === null) return sameCompany;
  const sameForm = sameCompany.filter((medicine) => formOf(medicine.type) === row.type);
  return sameForm.length > 0 ? sameForm : sameCompany.filter((medicine) => formOf(medicine.type) === null);
}

function similarCompany(
  row: CsvMatchRow,
  known: readonly { name: string; generic: string | null; manufacturer: string | null; type: string | null }[],
): string | null {
  const twin = known.find(
    (medicine) =>
      isSameMedicineName(medicine, row)
      && (row.type === null || formOf(medicine.type) === null || formOf(medicine.type) === row.type)
      && isSimilarManufacturer(medicine.manufacturer, row.manufacturer),
  );
  return twin?.manufacturer ?? null;
}

/** Name + generic + company: one medicine, whatever form a row states. */
const productKey = (row: CsvMatchRow) => [fold(row.name), fold(row.generic), manufacturerKey(row.manufacturer)].join("|");

/** The forms each product is stated as somewhere in the file. */
function statedForms(parsed: readonly CsvMatchRow[]): Map<string, Set<string>> {
  const stated = new Map<string, Set<string>>();
  for (const row of parsed) {
    if (row.type === null) continue;
    const forms = stated.get(productKey(row)) ?? new Set<string>();
    forms.add(row.type);
    stated.set(productKey(row), forms);
  }
  return stated;
}

/**
 * A row with the form left blank, in a file whose other rows of the same
 * medicine state exactly ONE form, is that form: "Napa" tablet on batch 1 and
 * "Napa" (blank) on batch 2 is one medicine, not two (review, 2026-11-28).
 * With two stated forms the blank row stays blank and is asked for its form.
 */
function inheritStatedForms<R extends CsvMatchRow>(parsed: readonly R[], stated: Map<string, Set<string>>): R[] {
  return parsed.map((row) => {
    if (row.type !== null) return row;
    const forms = stated.get(productKey(row));
    return forms && forms.size === 1 ? { ...row, type: [...forms][0] ?? null } : row;
  });
}

type RowAt = { rowNumber: number; medicineName: string };

const askForForm = (at: RowAt, forms: readonly string[]): InventoryCsvIssue => ({
  ...at, code: "ambiguous_medicine", column: "type", value: forms.join(", "),
});

function ambiguityIssue(row: CsvMatchRow, at: RowAt, matches: readonly ExistingMedicineForMatch[]): InventoryCsvIssue {
  const known = [...new Set(matches.map((medicine) => formOf(medicine.type)).filter((form) => form !== null))];
  const hasFormless = matches.some((medicine) => formOf(medicine.type) === null);
  // A blank row can still be steered by writing a form: "tablet" picks the
  // tablet, any other form the one with no form recorded. A row that already
  // names its form reaches here only when the shop holds that form (or no
  // form) twice — no cell in the sheet can fix that.
  const sheetCanChoose = row.type === null && (known.length > 1 || (known.length === 1 && hasFormless));
  return sheetCanChoose ? askForForm(at, known) : { ...at, code: "duplicate_inventory_medicine" };
}

export function matchCsvRows<R extends CsvMatchRow>(
  rawRows: readonly R[],
  existingMedicines: readonly ExistingMedicineForMatch[],
  existingBatches: readonly ExistingBatchForMatch[],
): { rows: MatchedRow<R>[]; issues: InventoryCsvIssue[]; warnings: InventoryCsvWarning[] } {
  const stated = statedForms(rawRows);
  const parsed = inheritStatedForms(rawRows, stated);
  const proposed = new Map<string, R>();
  const issues: InventoryCsvIssue[] = [];
  const warnings: InventoryCsvWarning[] = [];
  // Where each row's batch will land: two rows on one medicine and batch would
  // break the (medicine, batch) unique key at import with no row number.
  const landing = new Set<string>();
  const rows = parsed.flatMap((row): MatchedRow<R>[] => {
    const at = { rowNumber: row.rowNumber, medicineName: row.name };
    // Still blank after inheriting: the file names this medicine in two forms
    // and the row could be either (review, 2026-11-28).
    const fileForms = row.type === null ? stated.get(productKey(row)) : undefined;
    if (fileForms && fileForms.size > 1) {
      issues.push(askForForm(at, [...fileForms]));
      return [];
    }
    const matches = candidatesFor(row, existingMedicines);
    if (matches.length > 1) {
      issues.push(ambiguityIssue(row, at, matches));
      return [];
    }
    const match = matches[0];
    if (match && existingBatches.some(
      (batch) => batch.medicineId === match.id && fold(batch.batchNo) === fold(row.batchNo),
    )) {
      issues.push({ ...at, code: "batch_exists", column: "batch_no", value: row.batchNo });
      return [];
    }
    const medicineKey = csvMedicineKey(row);
    const target = `${match?.id ?? medicineKey}|${fold(row.batchNo)}`;
    if (landing.has(target)) {
      issues.push({ ...at, code: "duplicate_row", column: "batch_no", value: row.batchNo });
      return [];
    }
    landing.add(target);
    const isNewMedicine = !match && !proposed.has(medicineKey);
    if (isNewMedicine) {
      const existing = similarCompany(row, [...existingMedicines, ...proposed.values()]);
      if (existing !== null) {
        warnings.push({ ...at, code: "similar_company", value: row.manufacturer, existing });
      }
      proposed.set(medicineKey, row);
    }
    return [{ ...row, action: isNewMedicine ? "create_medicine" : "add_batch", medicineId: match?.id ?? null, medicineKey }];
  });
  return { rows, issues, warnings };
}
