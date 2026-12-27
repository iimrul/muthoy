// domain/medexCatalogSource.ts — BUILD TIME ONLY. Turns the rows of the source
// file (`medicine.csv`, a 2022 copy of medex.com.bd from Kaggle dataset
// 1978382) into catalogue records. Its one caller is the PC script
// scripts/medicine-catalog/build.ts. Nothing the app runs imports it, so it is
// not in the app bundle.
//
// It lives beside the app's own rules for two reasons. It must use them: the
// id the app gives a row (domain/catalogRow.ts) and the unit words the app
// knows (domain/catalogPrefill.ts). And here the app's type check, lint and
// tests cover it, which nothing does for the scripts/ folder.
//
// The data is loaded by the founder's decision of 2026-12-26. The licence
// condition of docs/plans/medicine-catalog-provenance.md is not met.
//
// The rules, numbered as in docs/plans/medicine-catalog-load-plan-2026-12-26.md:
//   1  take brand, generic, strength, dosage form, maker and the first package
//      label; the slug is read only for rule 3; every other column is ignored
//   2  tidy spaces
//   3  restore percent strengths the site rounded or padded, from the slug
//   4  leave out rows marked "Not for sale" (done first, so that every other
//      rule and its count sees only rows that are kept)
//   5  the unit is one bare word from the first package label
//   6  three dosage labels gain a word the app knows
//   7  drop exact duplicates
//   8  one record for each id the app would give
//   9  the same input gives the same records in the same order
//
// The rules are fitted to that one file: the build script refuses any other
// input by its SHA-256. A new file needs a new look at its labels first.
//
// Pure: no file, database or native import.

import { unitOfMeasureFromPackSize } from "./catalogPrefill";
import { catalogRowId } from "./catalogRow";

/** One catalogue record made from the source. Absent values are null. */
export interface MedexCatalogRecord {
  brandName: string;
  genericName: string | null;
  manufacturer: string | null;
  strength: string | null;
  dosageForm: string | null;
  packSize: string | null;
}

/**
 * What each rule did, printed by the build script and kept with the file.
 * A row that is not for sale is left out before any other rule looks at it,
 * so every count but `sourceRows` and `notForSaleRows` is about kept rows.
 */
export interface MedexCatalogCounts {
  sourceRows: number;
  notForSaleRows: number;
  cellsTidied: number;
  percentValuesRestored: number;
  percentPaddingRemoved: number;
  unitsFromDropLabel: number;
  dosageLabelsExtended: number;
  exactDuplicatesDropped: number;
  groupsWithOneId: number;
  rowsMergedAway: number;
  unitsEmptiedByDisagreement: number;
  genericsEmptiedByDisagreement: number;
  recordsWithUnitTheAppDoesNotKnow: number;
  records: number;
}

export interface MedexCatalogResult {
  records: MedexCatalogRecord[];
  counts: MedexCatalogCounts;
}

// ---------------------------------------------------------------------------
// Reading the CSV
// ---------------------------------------------------------------------------

interface CsvLine {
  /** Line of the file the row starts on, counted from 1. */
  line: number;
  cells: string[];
}

/**
 * A plain RFC 4180 reader. `parseCsv` of @muthoy/utils cannot be used: it
 * stops at 2 MiB and 1,000 rows, a guard for the shop's own inventory import,
 * and this file is larger than both.
 */
function readCsv(text: string): CsvLine[] {
  const rows: CsvLine[] = [];
  let cells: string[] = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  const endRow = (): void => {
    cells.push(field);
    field = "";
    // A line with nothing on it is not a row.
    if (cells.some((value) => value.length > 0)) rows.push({ line: rowLine, cells });
    cells = [];
  };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        if (char === "\n") line += 1;
        field += char;
      }
    } else if (char === '"' && field.length === 0) {
      quoted = true;
    } else if (char === ",") {
      cells.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      endRow();
      line += 1;
      rowLine = line;
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error(`Line ${rowLine} opens a quoted cell that never closes`);
  endRow();
  return rows;
}

/** The cells of one row that the rules read. */
interface SourceRow {
  line: number;
  brandName: string;
  slug: string;
  dosageForm: string;
  generic: string;
  strength: string;
  manufacturer: string;
  packageContainer: string;
}

function sourceRows(csvText: string): SourceRow[] {
  const [header, ...lines] = readCsv(csvText);
  if (!header) throw new Error("The file is empty");
  const position = (name: string): number => {
    const index = header.cells.indexOf(name);
    if (index < 0) throw new Error(`The file has no "${name}" column`);
    return index;
  };
  const at = {
    brandName: position("brand name"),
    slug: position("slug"),
    dosageForm: position("dosage form"),
    generic: position("generic"),
    strength: position("strength"),
    manufacturer: position("manufacturer"),
    packageContainer: position("package container"),
  };
  const width = header.cells.length;
  return lines.map(({ line, cells }) => {
    if (cells.length !== width) {
      throw new Error(`Line ${line} has ${cells.length} cells, the header has ${width}`);
    }
    const cell = (index: number): string => cells[index] ?? "";
    return {
      line,
      brandName: cell(at.brandName),
      slug: cell(at.slug),
      dosageForm: cell(at.dosageForm),
      generic: cell(at.generic),
      strength: cell(at.strength),
      manufacturer: cell(at.manufacturer),
      packageContainer: cell(at.packageContainer),
    };
  });
}

// ---------------------------------------------------------------------------
// Rule 2: spaces
// ---------------------------------------------------------------------------

/** No-break spaces become spaces, runs collapse, the ends are trimmed. */
function tidy(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function orNull(value: string): string | null {
  return value === "" ? null : value;
}

// ---------------------------------------------------------------------------
// Rule 3: percent strengths
// ---------------------------------------------------------------------------

/** A name the way the site writes it inside a slug: "Eye Drops" is "eye-drops". */
function slugPart(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_-]/gu, "")
    .replace(/-{2,}/g, "-");
}

/** whole.fraction in hundredths, a half rounded up: ("0", "025") is 3n. */
function hundredths(whole: string, fraction: string): bigint {
  const kept = BigInt(whole + fraction.slice(0, 2).padEnd(2, "0"));
  return (fraction[2] ?? "0") >= "5" ? kept + 1n : kept;
}

type PercentRepair = "value" | "padding";

interface RestoredPercent {
  strength: string;
  repair: PercentRepair;
}

/**
 * The site shows every single-percent strength with two decimals: 0.025% is
 * shown as 0.03% (a wrong value) and 0.1% as 0.10% (padding). The slug ends
 * with the true digits, after the brand and the dosage form. The strength is
 * restored only when exactly one way of placing the decimal point in those
 * digits rounds to the value shown. Anything else is left as it is.
 */
function restoredPercent(row: SourceRow): RestoredPercent | null {
  const strength = tidy(row.strength);
  const shown = /^(\d+)\.(\d{2})%$/.exec(strength);
  if (!shown) return null;
  const prefix = slugPart(row.brandName) + slugPart(row.dosageForm);
  if (!row.slug.startsWith(prefix)) return null;
  const digits = row.slug.slice(prefix.length);
  if (!/^\d+$/.test(digits)) return null;

  const shownHundredths = BigInt(`${shown[1]}${shown[2]}`);
  const readings: RestoredPercent[] = [];
  for (let point = 1; point <= digits.length; point += 1) {
    const whole = digits.slice(0, point);
    const fraction = digits.slice(point);
    // "00.25" is not a way anybody writes a number.
    if (fraction.length > 0 && whole.length > 1 && digits.startsWith("0")) continue;
    if (hundredths(whole, fraction) !== shownHundredths) continue;
    readings.push({
      strength: `${fraction ? `${whole}.${fraction}` : whole}%`,
      repair: /^0*$/.test(fraction.slice(2)) ? "padding" : "value",
    });
  }
  const [only, ...others] = readings;
  if (!only || others.length > 0 || only.strength === strength) return null;
  return only;
}

// ---------------------------------------------------------------------------
// Rule 4: not for sale
// ---------------------------------------------------------------------------

function isNotForSale(packageContainer: string): boolean {
  const squeezed = packageContainer.toLowerCase().replace(/\s+/g, "");
  return squeezed === "notforsale" || squeezed === "notforsale,notforsale";
}

// ---------------------------------------------------------------------------
// Rule 5: the unit
// ---------------------------------------------------------------------------

/**
 * Words of a package label and the unit each one names, spelled the app's way
 * where the app knows the word. The first pattern found in the label wins, so
 * the more exact word stands first: a "pen cartridge" is a cartridge and a
 * "kit pen" is a pen. Only words that the first label of some row of the file
 * uses are listed. A label with none of them ("300 ml solution" may be a
 * bottle or a bag) gives no unit.
 */
const UNIT_WORDS: readonly (readonly [RegExp, string])[] = [
  [/pre-?filled syringe/i, "syringe"],
  [/pre-filled oral applicator/i, "piece"],
  // A Penfill is an insulin cartridge, not a pen.
  [/cartridges?|penfill/i, "cartridge"],
  [/flexpen|kwikpen|biopen|penset|flextouch|\bpen\b/i, "pen"],
  [/bottles?|botttle/i, "bottle"],
  // Founder, 2026-12-26: an eye, ear or nose drop is sold as a "drop".
  [/\bdrops?\b/i, "drop"],
  [/\btubes?\b/i, "tube"],
  [/\bvials?\b/i, "vial"],
  [/\bampoules?\b/i, "ampoule"],
  [/\bbags?\b/i, "bag"],
  [/\bsachets?\b/i, "sachet"],
  [/\bcontainers?\b/i, "container"],
  [/combipack|\bkits?\b/i, "kit"],
  [/\bstrips?\b|\bblisters?\b/i, "strip"],
  [/\bcans?\b/i, "can"],
  [/\bjars?\b|\bpots?\b/i, "jar"],
  [/\bpacks?\b/i, "packet"],
  [/metered dose|\bdoses\b|\bpuffs\b/i, "inhaler"],
  [/metered sprays|\bspray\b/i, "bottle"],
  [/\bbar\b/i, "piece"],
  [/\bsyrup\b|\bsuspension\b/i, "bottle"],
  [/\bgel\b/i, "tube"],
  // "(21 white+7 brown) tablet" and "28 tablet" are one cycle strip.
  [/^\(?\s*\d+[^:]*\)?\s*tablets?$/i, "strip"],
];

/**
 * The unit the first package label names. The label is what stands before the
 * first colon: "100 ml bottle" in "100 ml bottle: (price)". An empty cell and
 * "Price Unavailable" hold none of the words, so they give no unit.
 */
function unitWord(packageContainer: string): string | null {
  const label = packageContainer.replace(/:.*$/s, "").trim();
  if (/^(?:unit price|each\s.+)$/i.test(label)) return "piece";
  return UNIT_WORDS.find(([pattern]) => pattern.test(label))?.[1] ?? null;
}

// ---------------------------------------------------------------------------
// Rule 6: dosage labels
// ---------------------------------------------------------------------------

/**
 * Three labels name no form the app knows, so Add Medicine would show them as
 * "other". A word the app does know is added in brackets, the way the source
 * itself writes "Tablet (Enteric Coated)".
 */
const DOSAGE_LABELS_EXTENDED: ReadonlyMap<string, string> = new Map([
  ["Ophthalmic Solution", "Ophthalmic Solution (Eye Drops)"],
  ["IV Infusion", "IV Infusion (Injection)"],
  ["Oral Solution", "Oral Solution (Syrup)"],
]);

// ---------------------------------------------------------------------------
// Rules 1 to 3, 5 and 6, for one row that is kept
// ---------------------------------------------------------------------------

interface RowReading {
  record: MedexCatalogRecord;
  cellsTidied: number;
  percentRepair: PercentRepair | null;
  dosageLabelExtended: boolean;
}

function readRow(row: SourceRow): RowReading {
  const brandName = tidy(row.brandName);
  if (!brandName) throw new Error(`Line ${row.line} has no brand name`);
  const restored = restoredPercent(row);
  const dosageForm = tidy(row.dosageForm);
  const extended = DOSAGE_LABELS_EXTENDED.get(dosageForm);
  const tidiedCells = [row.brandName, row.generic, row.manufacturer, row.strength, row.dosageForm];
  return {
    record: {
      brandName,
      genericName: orNull(tidy(row.generic)),
      manufacturer: orNull(tidy(row.manufacturer)),
      strength: restored?.strength ?? orNull(tidy(row.strength)),
      dosageForm: extended ?? orNull(dosageForm),
      packSize: unitWord(row.packageContainer),
    },
    cellsTidied: tidiedCells.filter((value) => tidy(value) !== value).length,
    percentRepair: restored?.repair ?? null,
    dosageLabelExtended: extended !== undefined,
  };
}

// ---------------------------------------------------------------------------
// Rules 7 and 8
// ---------------------------------------------------------------------------

function withoutExactDuplicates(records: readonly MedexCatalogRecord[]): MedexCatalogRecord[] {
  const seen = new Set<string>();
  return records.filter((record) => {
    const fingerprint = JSON.stringify([
      record.brandName,
      record.genericName,
      record.manufacturer,
      record.strength,
      record.dosageForm,
      record.packSize,
    ]);
    if (seen.has(fingerprint)) return false;
    seen.add(fingerprint);
    return true;
  });
}

/** The records of one app id, in file order. Never empty. */
type IdGroup = readonly [MedexCatalogRecord, ...MedexCatalogRecord[]];

/** A Map keeps the order of first appearance, which is rule 9's stable order. */
function groupsById(records: readonly MedexCatalogRecord[]): IdGroup[] {
  const byId = new Map<string, IdGroup>();
  for (const record of records) {
    const id = catalogRowId(record);
    const group = byId.get(id);
    byId.set(id, group ? [...group, record] : [record]);
  }
  return [...byId.values()];
}

function disagree(group: IdGroup, field: "packSize" | "genericName"): boolean {
  return new Set(group.map((record) => record[field])).size > 1;
}

/**
 * The first row of the group. Where the rows disagree on the unit or on the
 * generic, no value is better than a guessed one: the field stays empty and
 * the user fills it in.
 */
function oneRecord(group: IdGroup): MedexCatalogRecord {
  const [first] = group;
  return {
    ...first,
    packSize: disagree(group, "packSize") ? null : first.packSize,
    genericName: disagree(group, "genericName") ? null : first.genericName,
  };
}

// ---------------------------------------------------------------------------
// The whole run
// ---------------------------------------------------------------------------

function count<T>(items: readonly T[], test: (item: T) => boolean): number {
  return items.filter(test).length;
}

/**
 * The catalogue records of one source file, with what each rule did.
 * Throws on a file it cannot read safely: a missing column, a row of the
 * wrong width, a quoted cell that never closes or a row without a brand name.
 */
export function medexCatalogRecords(csvText: string): MedexCatalogResult {
  const rows = sourceRows(csvText);
  const readings = rows.filter((row) => !isNotForSale(row.packageContainer)).map(readRow);
  const unique = withoutExactDuplicates(readings.map((reading) => reading.record));
  const groups = groupsById(unique);
  const shared = groups.filter((group) => group.length > 1);
  const records = groups.map(oneRecord);
  return {
    records,
    counts: {
      sourceRows: rows.length,
      notForSaleRows: rows.length - readings.length,
      cellsTidied: readings.reduce((sum, reading) => sum + reading.cellsTidied, 0),
      percentValuesRestored: count(readings, (reading) => reading.percentRepair === "value"),
      percentPaddingRemoved: count(readings, (reading) => reading.percentRepair === "padding"),
      unitsFromDropLabel: count(readings, (reading) => reading.record.packSize === "drop"),
      dosageLabelsExtended: count(readings, (reading) => reading.dosageLabelExtended),
      exactDuplicatesDropped: readings.length - unique.length,
      groupsWithOneId: shared.length,
      rowsMergedAway: unique.length - records.length,
      unitsEmptiedByDisagreement: count(shared, (group) => disagree(group, "packSize")),
      genericsEmptiedByDisagreement: count(shared, (group) => disagree(group, "genericName")),
      recordsWithUnitTheAppDoesNotKnow: count(
        records,
        (record) =>
          record.packSize !== null && unitOfMeasureFromPackSize(record.packSize) === undefined,
      ),
      records: records.length,
    },
  };
}
