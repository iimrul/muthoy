// From checked lines to what the database is asked to add: which medicine each
// line belongs to, which batch, and in which part (founder 2026-12-26).
//
// WHICH MEDICINE is decided by the app's own rules (apps/mobile
// domain/inventoryCsvMatch.ts), so a pharmacy gets the same result from the
// panel as from its phone: same name and generic, the same company however it
// is spelled, and never another form. Where the app stops and asks, this goes
// on with the safer answer (a separate medicine) and points at the line.
//
// THE SAME FILE ALWAYS PLANS THE SAME BATCHES. An upload that breaks off is
// repeated by sending the file again, and the database knows a part and a batch
// by its number only. So the batch numbers made here ("B1-2", "NO-BATCH")
// come from the lines of the sheet, never from what the pharmacy holds.
//
// Pure: no React, database or Next imports.

import {
  MAX_BATCH_QUANTITY,
  formatNumber,
  isSimilarManufacturer,
  manufacturerKey,
  normalizeDosageForm,
} from '@muthoy/utils';
import { MAX_TEXT_LENGTH, type StockedForm } from './medicineSheetCells';
import { NO_BATCH, shownText, type CheckedLine, type SheetFinding } from './medicineSheetCheck';

/** A medicine the pharmacy already has. Lists of them are oldest first. */
export interface ShopMedicine {
  id: string;
  name: string;
  generic: string | null;
  manufacturer: string | null;
  /** As stored: a form of the app, or old free text. */
  type: string | null;
}

/** The names the database function takes (admin_upload_medicines, migration 51). */
export interface NewMedicine {
  /** The number its batches name it by. */
  n: number;
  name: string;
  generic: string | null;
  manufacturer: string | null;
  type: StockedForm | null;
  unit: string;
  threshold: number | null;
  barcode: string | null;
}

interface BatchFigures {
  /** The line the batch comes from; the first, when lines were counted together. */
  line: number;
  batch_no: string;
  expiry_date: string | null;
  stock: number;
  purchase_price: number;
  sale_price: number;
}

/** A batch names a medicine of its own part, or one the pharmacy already has. */
export type NewBatch = BatchFigures & ({ medicine: number } | { medicine_id: string });

export interface UploadPart {
  part: number;
  /** Lines of the sheet in this part that name a medicine. */
  lineCount: number;
  medicines: NewMedicine[];
  batches: NewBatch[];
}

export interface MedicinePlan {
  parts: UploadPart[];
  findings: SheetFinding[];
}

/** For one medicine name, the most companies a new one is compared with. */
const COMPANIES_COMPARED = 20;
/** For one sheet, the most pairs of companies. An ordinary one of 5,000 lines needs fewer than that many. */
const PAIRS_COMPARED = 10_000;

const fold = (text: string | null): string => (text ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
type Named = Pick<ShopMedicine, 'name' | 'generic' | 'manufacturer'>;
const nameKey = (medicine: Named): string => fold(medicine.name) + '\u001f' + fold(medicine.generic);
const productKey = (medicine: Named): string => nameKey(medicine) + '\u001f' + manufacturerKey(medicine.manufacturer);

/** A stored form, or null for none; old free text ("Allopathic") says nothing. */
function formOf(type: string | null): StockedForm | null {
  const form = normalizeDosageForm(type);
  return form === 'other' ? null : form;
}

function groupBy<Item>(items: readonly Item[], keyOf: (item: Item) => string): ReadonlyMap<string, readonly Item[]> {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group) group.push(item);
    else groups.set(keyOf(item), [item]);
  }
  return groups;
}

/** A line with the medicine it belongs to. */
interface PlacedLine extends CheckedLine {
  /** The pharmacy's medicine, or null for one that is new. */
  shopId: string | null;
  /** One text per medicine, new or not. */
  medicineKey: string;
  isFormUnclear: boolean;
}

/** @param held the pharmacy's medicines of this name, generic and company, oldest first. */
function placeLine(line: CheckedLine, formsInSheet: readonly StockedForm[], held: readonly ShopMedicine[]): PlacedLine {
  const isOnlyForm = formsInSheet.length === 1;
  // A blank form is the one form the sheet gives the same medicine elsewhere.
  const form = line.form ?? (isOnlyForm ? formsInSheet[0] ?? null : null);
  const formless = held.find((medicine) => formOf(medicine.type) === null);
  const heldForms = new Set(held.map((medicine) => formOf(medicine.type)));
  const isFormUnclear = form === null && (formsInSheet.length > 1 || heldForms.size > 1);
  const joined = form === null
    ? isFormUnclear ? formless : held[0]
    // Two forms cannot both be the one medicine whose form nobody recorded.
    : held.find((medicine) => formOf(medicine.type) === form) ?? (isOnlyForm ? formless : undefined);
  return {
    ...line,
    form,
    isFormUnclear,
    shopId: joined?.id ?? null,
    medicineKey: joined ? 'held\u001f' + joined.id : productKey(line) + '\u001f' + (form ?? ''),
  };
}

function placeLines(lines: readonly CheckedLine[], shop: readonly ShopMedicine[]): PlacedLine[] {
  const heldByProduct = groupBy(shop, productKey);
  const formsByProduct = new Map([...groupBy(lines, productKey)].map(([key, own]): [string, StockedForm[]] =>
    [key, [...new Set(own.flatMap((line) => line.form ?? []))]]));
  return lines.map((line) => {
    const key = productKey(line);
    return placeLine(line, formsByProduct.get(key) ?? [], heldByProduct.get(key) ?? []);
  });
}

const formFindings = (lines: readonly PlacedLine[]): SheetFinding[] =>
  lines.filter((line) => line.isFormUnclear).map((line) => ({
    line: line.line, column: 'type', code: 'form_unclear', written: line.writtenForm, stored: null, about: null,
  }));

/** The medicines to make, by medicineKey: the first line's words, the first level and barcode given. */
function newMedicines(lines: readonly PlacedLine[]): {
  medicines: ReadonlyMap<string, NewMedicine>; findings: SheetFinding[];
} {
  const findings: SheetFinding[] = [];
  const barcodeLines = new Map<string, number>();
  const groups = [...groupBy(lines.filter((line) => line.shopId === null), (line) => line.medicineKey)];
  const medicines = groups.map(([key, own], index): [string, NewMedicine] => {
    const first = own[0]!;
    const coded = own.find((line) => line.barcode !== null);
    const taken = coded?.barcode ? barcodeLines.get(coded.barcode) : undefined;
    if (coded?.barcode && taken !== undefined) {
      findings.push({
        line: coded.line, column: 'barcode', code: 'barcode_repeated',
        written: shownText(coded.barcode), stored: null, about: String(taken),
      });
    } else if (coded?.barcode) {
      barcodeLines.set(coded.barcode, coded.line);
    }
    return [key, {
      n: index + 1,
      name: first.name,
      generic: first.generic || null,
      manufacturer: first.manufacturer || null,
      type: first.form,
      unit: first.unit,
      threshold: own.find((line) => line.threshold !== null)?.threshold ?? null,
      barcode: taken === undefined ? coded?.barcode ?? null : null,
    }];
  });
  return { medicines: new Map(medicines), findings };
}

/** New medicines whose company looks like a misspelling of one already used for that medicine. */
function companyFindings(lines: readonly PlacedLine[], shop: readonly ShopMedicine[]): SheetFinding[] {
  type Use = { company: string; form: StockedForm | null };
  const uses = new Map([...groupBy(shop, nameKey)].map(([key, held]): [string, Use[]] =>
    [key, held.map((medicine) => ({ company: medicine.manufacturer ?? '', form: formOf(medicine.type) }))]));
  const firstLines = [...groupBy(lines.filter((line) => line.shopId === null), (line) => line.medicineKey).values()]
    .flatMap((own) => own[0] ?? []);
  let pairs = 0;
  return firstLines.flatMap((line): SheetFinding[] => {
    const known = uses.get(nameKey(line)) ?? [];
    // One medicine of so many companies is a column in the wrong place, and
    // comparing every pair of them would hold the panel up for minutes.
    if (known.length < COMPANIES_COMPARED) {
      uses.set(nameKey(line), [...known, { company: line.manufacturer, form: line.form }]);
    }
    if (pairs >= PAIRS_COMPARED) return [];
    pairs += known.length;
    const twin = known.find((use) =>
      (line.form === null || use.form === null || use.form === line.form)
      && isSimilarManufacturer(use.company, line.manufacturer));
    return twin ? [{
      line: line.line, column: 'manufacturer', code: 'company_similar',
      written: shownText(line.manufacturer), stored: shownText(line.manufacturer), about: shownText(twin.company),
    }] : [];
  });
}

type Batch = CheckedLine & { medicineKey: string; shopId: string | null };

/**
 * Numbers for one medicine's batches that clash: the second "B1" is "B1-2", or
 * the next number nothing in the sheet uses for this medicine. The search goes
 * on where the last one ended: from the start every time, a sheet full of
 * clashes would hold the panel up for minutes.
 */
function clashNumbers(taken: ReadonlySet<string>): (base: string) => string {
  const lastByStem = new Map<string, number>();
  return (base) => {
    const stem = [...base].slice(0, MAX_TEXT_LENGTH - 8).join('') + '-';
    const folded = fold(stem);
    let next = (lastByStem.get(folded) ?? 1) + 1;
    while (taken.has(folded + next)) next += 1;
    lastByStem.set(folded, next);
    return stem + next;
  };
}

/** One medicine's lines as batches: twins counted together, clashes given a number of their own. */
function batchesOfMedicine(lines: readonly PlacedLine[]): { batches: Batch[]; findings: SheetFinding[] } {
  const nextNumber = clashNumbers(new Set(lines.map((line) => fold(line.batchNo || NO_BATCH))));
  const findings: SheetFinding[] = [];
  // By the batch number the sheet gives: every batch made from it.
  const made = new Map<string, Batch[]>();
  for (const line of lines) {
    const base = line.batchNo || NO_BATCH;
    const variants = made.get(fold(base)) ?? [];
    const twin = variants.find((batch) =>
      batch.expiryDate === line.expiryDate && batch.purchasePrice === line.purchasePrice
      && batch.salePrice === line.salePrice && batch.stock + line.stock <= MAX_BATCH_QUANTITY);
    if (twin) {
      const stock = twin.stock + line.stock;
      made.set(fold(base), variants.map((batch) => (batch === twin ? { ...twin, stock } : batch)));
      findings.push({
        line: line.line, column: 'stock', code: 'line_repeated',
        written: formatNumber(line.stock), stored: formatNumber(stock), about: String(twin.line),
      });
      continue;
    }
    const batchNo = variants.length === 0 ? base : nextNumber(base);
    made.set(fold(base), [...variants, { ...line, batchNo }]);
    if (variants[0]) {
      findings.push({
        line: line.line, column: 'batch_no', code: 'line_batch_differs',
        written: shownText(line.batchNo), stored: shownText(batchNo), about: String(variants[0].line),
      });
    }
  }
  return { batches: [...made.values()].flat(), findings };
}

function partsOf(
  lines: readonly PlacedLine[], batches: readonly Batch[], medicines: ReadonlyMap<string, NewMedicine>,
): UploadPart[] {
  const linesByPart = groupBy(lines, (line) => String(line.part));
  const ordered = [...batches].sort((a, b) => a.line - b.line);
  return [...groupBy(ordered, (batch) => String(batch.part))].map(([part, own]): UploadPart => {
    const needed = new Set(own.flatMap((batch) => medicines.get(batch.medicineKey) ?? []));
    return {
      part: Number(part),
      lineCount: linesByPart.get(part)?.length ?? own.length,
      medicines: [...needed].sort((a, b) => a.n - b.n),
      batches: own.map((batch): NewBatch => ({
        line: batch.line,
        ...(batch.shopId === null
          ? { medicine: medicines.get(batch.medicineKey)!.n }
          : { medicine_id: batch.shopId }),
        batch_no: batch.batchNo,
        expiry_date: batch.expiryDate,
        stock: batch.stock,
        purchase_price: batch.purchasePrice,
        sale_price: batch.salePrice,
      })),
    };
  });
}

/** @param shop every medicine the pharmacy has now, oldest first. */
export function planMedicineSheet(lines: readonly CheckedLine[], shop: readonly ShopMedicine[]): MedicinePlan {
  const placed = placeLines(lines, shop);
  const made = newMedicines(placed);
  const batches = [...groupBy(placed, (line) => line.medicineKey).values()].map(batchesOfMedicine);
  const findings = [
    ...companyFindings(placed, shop),
    ...formFindings(placed),
    ...batches.flatMap((medicine) => medicine.findings),
    ...made.findings,
  ];
  return {
    parts: partsOf(placed, batches.flatMap((medicine) => medicine.batches), made.medicines),
    findings: findings.sort((a, b) => a.line - b.line),
  };
}
