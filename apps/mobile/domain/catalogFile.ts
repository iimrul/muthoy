// domain/catalogFile.ts — the prepared catalogue file: the one thing the PC
// script (scripts/medicine-catalog/build.ts) hands to the phone.
//
// The file is JSON Lines in UTF-8, with line feeds and no byte-order mark.
// Line 1 is a header. Every line after it is one catalogue row, written as an
// array in the order of CATALOG_FILE_COLUMNS. The id, the search key and the
// row checksum are already in it, made by the same function the phone's own
// importer uses (domain/catalogRow.ts), so the phone only has to store them.
//
// The file has no column for a second (Bangla) name: no source that goes
// through this path has one. A record's second names are therefore left out
// of the key and the checksum too, so a row says exactly what the file holds.
//
// The second half of this module reads the file back, for the loader on the
// phone (db/medicineCatalogLoad.ts). It takes nothing on trust: a header of
// another format, key recipe or column order is refused, so is a row line
// that is not nine values of the right kind, and a row can be checked against
// what this app makes from the same fields.
//
// Pure: no file, database or native import.

import { CATALOG_KEY_RECIPE, prepareCatalogRow } from "./catalogRow";
import type { CatalogRow } from "./catalogRow";

/** Raise it when the header or the shape of a row line changes. */
export const CATALOG_FILE_FORMAT = 1;

/** What one row line holds, in this order. */
export const CATALOG_FILE_COLUMNS = [
  "id",
  "brandName",
  "genericName",
  "manufacturer",
  "strength",
  "dosageForm",
  "packSize",
  "searchKey",
  "rowChecksum",
] as const;

/** One record to write. Absent values are null. */
export interface CatalogFileRecord {
  brandName: string;
  genericName: string | null;
  manufacturer: string | null;
  strength: string | null;
  dosageForm: string | null;
  packSize: string | null;
}

export interface CatalogFileInput {
  /** Short name of where the records come from; it is stored on every row. */
  source: string;
  sourceVersion: string;
  records: readonly CatalogFileRecord[];
}

function quoted(text: string): string {
  return JSON.stringify(text);
}

function rowOf(record: CatalogFileRecord, position: number): CatalogRow {
  const row = prepareCatalogRow({
    brandName: record.brandName,
    genericName: record.genericName,
    manufacturer: record.manufacturer,
    strength: record.strength,
    dosageForm: record.dosageForm,
    packSize: record.packSize,
  });
  if (!row) {
    throw new Error(
      `Record ${position} (${quoted(record.brandName)}) folds to nothing: no search could find it`,
    );
  }
  return row;
}

/** Two rows with one id would overwrite each other on the phone, silently. */
function refuseSharedIds(rows: readonly CatalogRow[]): void {
  const firstWithId = new Map<string, { position: number; brandName: string }>();
  rows.forEach((row, index) => {
    const first = firstWithId.get(row.id);
    if (first) {
      throw new Error(
        `Records ${first.position} and ${index + 1} ` +
          `(${quoted(first.brandName)}, ${quoted(row.brandName)}) have one id`,
      );
    }
    firstWithId.set(row.id, { position: index + 1, brandName: row.brandName });
  });
}

/**
 * The whole file as text. The same input always gives the same text, so the
 * same bytes and the same SHA-256.
 *
 * Throws instead of writing a file the phone would load wrongly: a record
 * that no search could find, or two records that the app takes for one.
 */
export function catalogFileText(input: CatalogFileInput): string {
  const rows = input.records.map((record, index) => rowOf(record, index + 1));
  refuseSharedIds(rows);
  const header = {
    format: CATALOG_FILE_FORMAT,
    source: input.source,
    sourceVersion: input.sourceVersion,
    rows: rows.length,
    keyRecipe: CATALOG_KEY_RECIPE,
    columns: CATALOG_FILE_COLUMNS,
  };
  const lines = [
    JSON.stringify(header),
    ...rows.map((row) => JSON.stringify(CATALOG_FILE_COLUMNS.map((column) => row[column]))),
  ];
  return `${lines.join("\n")}\n`;
}

/** What the first line of a prepared file tells its reader. */
export interface CatalogFileHeader {
  source: string;
  sourceVersion: string;
  rows: number;
}

function parsedLine(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isTextOrAbsent(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

/**
 * The header of a prepared file, or null when the line is not one this app
 * can load: another format, another key recipe, other columns, or no source,
 * version or row count.
 */
export function readCatalogFileHeader(line: string): CatalogFileHeader | null {
  const value = parsedLine(line);
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const header = value as Record<string, unknown>;
  if (header.format !== CATALOG_FILE_FORMAT || header.keyRecipe !== CATALOG_KEY_RECIPE) return null;
  if (JSON.stringify(header.columns) !== JSON.stringify(CATALOG_FILE_COLUMNS)) return null;
  if (!isText(header.source) || !isText(header.sourceVersion)) return null;
  if (typeof header.rows !== "number" || !Number.isSafeInteger(header.rows) || header.rows < 0) return null;
  return { source: header.source, sourceVersion: header.sourceVersion, rows: header.rows };
}

/**
 * One row line as the row it was written from, or null when the line is not
 * nine values of the right kind. The file has no column for a second name, so
 * those are null.
 */
export function readCatalogFileRow(line: string): CatalogRow | null {
  const values = parsedLine(line);
  if (!Array.isArray(values) || values.length !== CATALOG_FILE_COLUMNS.length) return null;
  const [id, brandName, genericName, manufacturer, strength, dosageForm, packSize, searchKey, rowChecksum] =
    values as unknown[];
  if (!isText(id) || !isText(brandName) || !isText(searchKey) || !isText(rowChecksum)) return null;
  if (
    !isTextOrAbsent(genericName) ||
    !isTextOrAbsent(manufacturer) ||
    !isTextOrAbsent(strength) ||
    !isTextOrAbsent(dosageForm) ||
    !isTextOrAbsent(packSize)
  ) {
    return null;
  }
  return {
    id,
    brandName,
    brandNameBn: null,
    genericName,
    genericNameBn: null,
    manufacturer,
    manufacturerBn: null,
    strength,
    dosageForm,
    packSize,
    searchKey,
    rowChecksum,
  };
}

/**
 * Whether this app, given the row's own fields, makes the same id, search key
 * and checksum. A row that fails was made by another recipe or changed after
 * it was made, and a search would not find it the way the app expects.
 */
export function isOwnCatalogRow(row: CatalogRow): boolean {
  const own = prepareCatalogRow(row);
  return (
    own !== null &&
    own.id === row.id &&
    own.searchKey === row.searchKey &&
    own.rowChecksum === row.rowChecksum
  );
}
