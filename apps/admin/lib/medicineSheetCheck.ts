// Every line of a medicine sheet, read and judged (founder 2026-12-26: "প্যানেল
// প্রতিটা লাইন যাচাই করে কোন ভুল থাকলে কোন কলাম কিংবা রো তে কি ভুল আছে
// স্পেসিপিক করে বলে দিবে").
//
// EVERY MISTAKE IS SURVIVABLE. From the second upload on nothing is held back,
// so each reading already has a safe value to store: no stock rather than a
// wrong stock, ৳0 rather than a wrong price, no date rather than a wrong date.
// A finding says where, what was written, what is wrong and what is stored
// instead. Only a line that names no medicine is left out.
//
// Which medicine a line belongs to, and lines that repeat each other, are the
// next step: lib/medicineSheetPlan.ts.
//
// Pure: no React, database or Next imports.

import { asPaisa } from '@muthoy/types';
import { foldBengaliDigits, formatMoney, formatNumber } from '@muthoy/utils';
import {
  readBarcode,
  readBatchNo,
  readForm,
  readPrice,
  readStock,
  readText,
  readThreshold,
  readUnit,
  standInOf,
  type CellReading,
  type PriceProblem,
  type StandIn,
  type StockProblem,
  type StockedForm,
  type TextProblem,
} from './medicineSheetCells';
import { type SheetField } from './medicineSheetColumns';
import { dateOrderOf, readExpiry, type DateOrder, type ExpiryProblem } from './medicineSheetDates';
import { type MedicineSheet, type SheetLine, type UnusedHeading } from './medicineSheetRead';

export type FindingCode =
  // A whole column, on the line of the headings.
  | 'column_empty' | 'column_pack' | 'column_unknown' | 'column_repeated'
  // A whole line.
  | 'line_unnamed' | 'line_total' | 'cells_shifted'
  // One cell.
  | TextProblem | StockProblem | PriceProblem | ExpiryProblem | StandIn
  | 'name_missing' | 'generic_missing' | 'company_missing' | 'batch_missing' | 'batch_lost'
  | 'form_unknown' | 'price_loss' | 'unit_pack' | 'threshold_unreadable' | 'barcode_lost' | 'barcode_zero'
  // Lines compared with each other and with the pharmacy (lib/medicineSheetPlan.ts).
  | 'form_unclear' | 'company_similar' | 'line_repeated' | 'line_batch_differs' | 'barcode_repeated';

export interface SheetFinding {
  /** The line as the spreadsheet numbers it; the headings' own line for a column. */
  line: number;
  /** Null for a whole line, or for a column that is not read. */
  column: SheetField | null;
  /**
   * The column as the spreadsheet letters it. Set here only for a column that is
   * not the one its field is read from; lib/medicineSheetReport.ts adds the rest.
   */
  letter?: string;
  code: FindingCode;
  /** What the sheet says, cut short; '' for a blank cell. */
  written: string;
  /** What goes into the pharmacy instead; null when that is left empty or left out. */
  stored: string | null;
  /** The other line or company this is about, for the codes that compare. */
  about: string | null;
  /** Set when `stored` is an amount: shown in the money font (CLAUDE.md rule 6). */
  isMoney?: true;
}

export interface CheckedLine {
  line: number;
  /** Which upload part the line belongs to, from its place in the sheet alone. */
  part: number;
  name: string;
  generic: string;
  manufacturer: string;
  form: StockedForm | null;
  /** What the sheet says there, to be shown; the form may still be null. */
  writtenForm: string;
  /** '' when the sheet gives none. */
  batchNo: string;
  expiryDate: string | null;
  stock: number;
  /** In paisa, like every price in the database. */
  purchasePrice: number;
  salePrice: number;
  unit: string;
  threshold: number | null;
  barcode: string | null;
}

export interface CheckedSheet {
  lines: CheckedLine[];
  findings: SheetFinding[];
  /** How a date like 05/06/2027 was read, or null when the sheet has none. */
  eitherWayDates: DateOrder | null;
}

/** One part is one call to the database, which takes at most 500 batches. */
export const LINES_PER_PART = 500;
export const NO_BATCH = 'NO-BATCH';
const WRITTEN_SHOWN = 60;

/** Worth one finding when the whole column is missing. The rest are optional. */
const COLUMNS_WORTH_HAVING: readonly SheetField[] = [
  'name', 'generic', 'manufacturer', 'batch_no', 'stock', 'purchase_price', 'sale_price',
];
const SAYS_TOTAL: ReadonlySet<string> = new Set([
  'total', 'totals', 'grand total', 'sub total', 'subtotal', 'total stock', 'মোট', 'সর্বমোট', 'মোট স্টক',
]);
const NO_PRICE = formatMoney(asPaisa(0));
/** What every line gets when a whole column is blank. */
const STORED_WITHOUT_COLUMN: Readonly<Partial<Record<SheetField, string>>> = {
  batch_no: NO_BATCH, stock: '0', purchase_price: NO_PRICE, sale_price: NO_PRICE,
};
const moneyMark = (column: SheetField): Pick<SheetFinding, 'isMoney'> =>
  column === 'purchase_price' || column === 'sale_price' ? { isMoney: true } : {};

export function shownText(written: string | undefined): string {
  const text = [...(written ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim()];
  return text.length > WRITTEN_SHOWN ? text.slice(0, WRITTEN_SHOWN).join('') + '…' : text.join('');
}

/** What a finding says about one cell: the code, and what is stored in its place. */
type CellFinding = [column: SheetField, code: FindingCode | null, stored: string | null];
type Cells = SheetLine['cells'];

const wordsAndNumbers = (text: string): string[] =>
  foldBengaliDigits(text.normalize('NFC').toLowerCase()).match(/\d+(?:\.\d+)?|[\p{L}\p{M}]+/gu) ?? [];

/** "500 mg" is in "Napa 500" and not in "B 50": the first number tells, or the first word when there is none. */
function holdsStrength(name: string, strength: string): boolean {
  const said = wordsAndNumbers(strength);
  const telling = said.find((part) => /^\d/.test(part)) ?? said[0];
  return telling === undefined || wordsAndNumbers(name).includes(telling);
}

/** The name as the app keeps it: with the strength in it, and the generic in its place when it is blank. */
function readName(cells: Cells): CellReading<string, FindingCode> {
  const own = readText(cells.name);
  const base = own.value || readText(cells.generic).value;
  const strength = readText(cells.strength).value;
  if (!base || holdsStrength(base, strength)) {
    return { value: base, problem: own.problem ?? (own.value ? null : 'name_missing') };
  }
  const joined = readText(base + ' ' + strength);
  const isCut = joined.problem === 'text_cut';
  return { value: joined.value, problem: own.problem ?? (own.value ? (isCut ? 'text_cut' : null) : 'name_missing') };
}

function readCells(cells: Cells, order: DateOrder, today: string) {
  return {
    name: readName(cells),
    strength: readText(cells.strength),
    generic: readText(cells.generic),
    manufacturer: readText(cells.manufacturer),
    form: readForm(cells.type),
    batch: readBatchNo(cells.batch_no),
    expiry: readExpiry(cells.expiry_date, order, today),
    stock: readStock(cells.stock),
    purchase: readPrice(cells.purchase_price),
    sale: readPrice(cells.sale_price),
    unit: readUnit(cells.unit),
    threshold: readThreshold(cells.threshold),
    barcode: readBarcode(cells.barcode),
  };
}
type CellsRead = ReturnType<typeof readCells>;

function cellFindings(read: CellsRead): CellFinding[] {
  const { name, generic, manufacturer, batch, purchase, sale } = read;
  const missing = (reading: CellReading<string, FindingCode>, code: FindingCode): FindingCode | null =>
    reading.problem ?? (reading.value ? null : code);
  const money = (paisa: number): string => formatMoney(asPaisa(paisa));
  const isLoss = purchase.value > sale.value && sale.value > 0;
  return [
    ['name', name.problem, name.value],
    ['strength', read.strength.problem, name.value],
    ['generic', missing(generic, 'generic_missing'), generic.value || null],
    ['manufacturer', missing(manufacturer, 'company_missing'), manufacturer.value || null],
    ['type', read.form.problem, null],
    ['batch_no', missing(batch, 'batch_missing'), batch.value || NO_BATCH],
    ['expiry_date', read.expiry.problem, read.expiry.value],
    ['stock', read.stock.problem, formatNumber(read.stock.value)],
    ['purchase_price', purchase.problem ?? (isLoss ? 'price_loss' : null), money(purchase.value)],
    // Nothing may be sold for ৳0 by accident, so a written 0 is pointed at too.
    ['sale_price', sale.problem ?? (sale.value === 0 ? 'price_missing' : null), money(sale.value)],
    ['unit', read.unit.problem, read.unit.value],
    ['threshold', read.threshold.problem, null],
    ['barcode', read.barcode.problem, read.barcode.value],
  ];
}

/** A line that names no medicine, or that adds the others up, is not a medicine. */
function reasonToLeaveOut({ name, generic, manufacturer, batch }: CellsRead): 'line_unnamed' | 'line_total' | null {
  if (!name.value) return 'line_unnamed';
  const isOnlyName = !generic.value && !manufacturer.value && !batch.value;
  const words = name.value.toLowerCase().split(/[:=.\s]+/).filter(Boolean).join(' ');
  return isOnlyName && SAYS_TOTAL.has(words) ? 'line_total' : null;
}

const storedLine = (line: SheetLine, part: number, read: CellsRead): CheckedLine => ({
  line: line.line,
  part,
  name: read.name.value,
  generic: read.generic.value,
  manufacturer: read.manufacturer.value,
  form: read.form.value,
  writtenForm: shownText(line.cells.type),
  batchNo: read.batch.value,
  expiryDate: read.expiry.value,
  stock: read.stock.value,
  purchasePrice: read.purchase.value,
  salePrice: read.sale.value,
  unit: read.unit.value,
  threshold: read.threshold.value,
  barcode: read.barcode.value,
});

function checkLine(
  line: SheetLine, part: number, order: DateOrder, today: string,
): { checked: CheckedLine | null; findings: SheetFinding[] } {
  const { cells, extraCell } = line;
  const read = readCells(cells, order, today);
  const wholeLine = { line: line.line, column: null, stored: null, about: null };
  const leftOut = reasonToLeaveOut(read);
  if (leftOut) return { checked: null, findings: [{ ...wholeLine, code: leftOut, written: shownText(cells.name) }] };
  const shifted: SheetFinding[] = extraCell
    ? [{ ...wholeLine, letter: extraCell.letter, code: 'cells_shifted', written: shownText(extraCell.text) }]
    : [];
  return {
    checked: storedLine(line, part, read),
    findings: [
      ...shifted,
      ...cellFindings(read).flatMap(([column, problem, stored]): SheetFinding[] => {
        const code = standInOf(cells[column]) ?? problem;
        return code === null ? [] : [{
          line: line.line, column, code, written: shownText(cells[column]), stored, about: null, ...moneyMark(column),
        }];
      }),
    ],
  };
}

function columnFindings(sheet: MedicineSheet): SheetFinding[] {
  const at = { line: sheet.headingLine, about: null };
  const notRead = (code: FindingCode) => ({ heading, letter }: UnusedHeading): SheetFinding => ({
    ...at, column: null, letter, code, written: shownText(heading), stored: null,
  });
  return [
    ...COLUMNS_WORTH_HAVING.filter((field) => sheet.emptyFields.includes(field)).map((column): SheetFinding => ({
      ...at, column, code: 'column_empty', written: '',
      stored: STORED_WITHOUT_COLUMN[column] ?? null, ...moneyMark(column),
    })),
    ...sheet.repeatedHeadings.map((repeated): SheetFinding => ({
      ...at, column: repeated.field, letter: repeated.letter, code: 'column_repeated',
      written: shownText(repeated.heading), stored: null,
    })),
    ...sheet.packHeadings.map(notRead('column_pack')),
    ...sheet.unknownHeadings.map(notRead('column_unknown')),
  ];
}

const MISSING_CODES: ReadonlySet<FindingCode> = new Set([
  'name_missing', 'generic_missing', 'company_missing', 'batch_missing', 'stock_missing', 'price_missing',
]);

/** @param today the business date in Dhaka, YYYY-MM-DD. */
export function checkMedicineSheet(sheet: MedicineSheet, today: string): CheckedSheet {
  const { order, hasEitherWay } = dateOrderOf(sheet.dateSamples);
  const checked = sheet.lines.map((line, index) =>
    checkLine(line, Math.floor(index / LINES_PER_PART) + 1, order, today));
  // A column that is empty all the way down is one mistake, not one per line.
  const isSaidOnce = (finding: SheetFinding): boolean =>
    MISSING_CODES.has(finding.code) && finding.column !== null && sheet.emptyFields.includes(finding.column);
  return {
    lines: checked.flatMap((result) => result.checked ?? []),
    findings: [
      ...columnFindings(sheet),
      ...checked.flatMap((result) => result.findings).filter((finding) => !isSaidOnce(finding)),
    ],
    eitherWayDates: hasEitherWay ? order : null,
  };
}
