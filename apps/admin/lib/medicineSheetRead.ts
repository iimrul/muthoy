// From the bytes of an uploaded file to numbered lines with named cells
// (founder 2026-12-26). Nothing here judges what a cell says; that is
// lib/medicineSheetCheck.ts.
//
// THE PERSON IS NOT TECHNICAL. The file comes from Excel, Google Sheets or a
// phone, so a title above the headings, blank lines, a serial-number column,
// Bangla headings, a semicolon or a tab between the cells and Excel's plain
// "CSV" (not UTF-8) are all read. A file is refused only when nothing useful
// can be read from it.
//
// THE WHOLE PANEL WAITS while a file is read, so what cannot be a list of
// medicines is refused before the work is done and not after it.
//
// Pure: no React, database or Next imports.

import { parseCsv, type ParseCsvOptions } from '@muthoy/utils';
import {
  SHEET_FIELDS, joinHeadings, readPharmacyTag, sheetColumnFor, type HeadingMeaning, type PharmacyTag, type SheetField,
} from './medicineSheetColumns';
import { isUntouchedExample } from './medicineSheetExample';
import { MISTAKES_TAG } from './medicineUploadTypes';

export const MAX_SHEET_BYTES = 2 * 1024 * 1024;
/** Medicine lines in one sheet. */
export const MAX_SHEET_LINES = 5_000;
/** Line ends in one file, blank lines included; CR and LF count apart. */
const MAX_LINE_ENDS = 200_000;
/** Filled cells on one line. */
const MAX_FILLED_CELLS = 200;
/** Columns that may have a heading. What stands further to the right is pointed at as a cell without one. */
const MAX_COLUMNS = 200;
/** What is longer is cut here. A text over 200 characters is pointed at later. */
const MAX_CELL_LENGTH = 1_000;
/** How far down the headings are looked for, counting filled lines. */
const HEADING_SEARCH_LINES = 10;
const DIVIDERS = [',', ';', '\t'] as const satisfies readonly ParseCsvOptions['delimiter'][];

export type SheetRefusal =
  | 'empty'
  | 'excel_file'
  | 'not_a_sheet'
  | 'mistakes_list'
  | 'too_large'
  | 'too_many_lines'
  | 'broken_quotes'
  | 'no_headings';

export interface SheetLine {
  /** The line's number as the spreadsheet shows it. */
  line: number;
  /** Trimmed text; a blank cell has no entry. */
  cells: Readonly<Partial<Record<SheetField, string>>>;
  /** The first cell with no heading above it: a comma inside a cell probably split the line. */
  extraCell: { letter: string; text: string } | null;
}

export interface UnusedHeading {
  heading: string;
  letter: string;
}

export interface MedicineSheet {
  ok: true;
  headingLine: number;
  lines: readonly SheetLine[];
  /** The letter the spreadsheet shows above each column the lines are read from. */
  letters: Readonly<Partial<Record<SheetField, string>>>;
  /** Headings this panel does not know, where something is written under them. */
  unknownHeadings: readonly UnusedHeading[];
  /** Headings that count or price packs, where something is written under them. */
  packHeadings: readonly UnusedHeading[];
  /** A second filled column for something the sheet already has a column for. */
  repeatedHeadings: readonly (UnusedHeading & { field: SheetField })[];
  /** Columns the sheet does not have, or has and leaves blank on every line. */
  emptyFields: readonly SheetField[];
  /** Every expiry cell, the example's included: together they show the order of day and month. */
  dateSamples: readonly string[];
  /** The pharmacy a downloaded sheet names, or null. */
  madeFor: PharmacyTag | null;
}

export type SheetReadResult = MedicineSheet | { ok: false; reason: SheetRefusal };

const startsWith = (bytes: Uint8Array, signature: readonly number[]): boolean =>
  signature.every((byte, index) => bytes[index] === byte);

function refusalByBytes(bytes: Uint8Array): SheetRefusal | null {
  if (bytes.length === 0) return 'empty';
  if (bytes.length > MAX_SHEET_BYTES) return 'too_large';
  // .xlsx is a zip file; .xls is an OLE file.
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) return 'excel_file';
  // No text CSV holds a zero byte. UTF-16 ("Unicode Text") and pictures do.
  if (bytes.includes(0)) return 'not_a_sheet';
  let lineEnds = 0;
  for (const byte of bytes) if (byte === 0x0a || byte === 0x0d) lineEnds += 1;
  return lineEnds > MAX_LINE_ENDS ? 'too_many_lines' : null;
}

/** UTF-8, or else what Excel's plain "CSV" writes on an English Windows. */
function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** The line up to its last filled cell: a spreadsheet may add thousands of blank ones to every line. */
function tidyRow(row: readonly string[]): string[] {
  let length = row.length;
  while (length > 0 && !row[length - 1]?.trim()) length -= 1;
  return row.slice(0, length).map((cell) => cell.trim().slice(0, MAX_CELL_LENGTH));
}

function readRows(text: string, delimiter: ParseCsvOptions['delimiter']): string[][] | SheetRefusal {
  try {
    const rows = parseCsv(text, Number.MAX_SAFE_INTEGER, { keepBlankRows: true, allowRaggedRows: true, delimiter }).map(tidyRow);
    if (rows.every((row) => row.length === 0)) return 'empty';
    return rows.some((row) => row.filter(Boolean).length > MAX_FILLED_CELLS) ? 'not_a_sheet' : rows;
  } catch (error: unknown) {
    return error instanceof Error && error.message.startsWith('Unclosed') ? 'broken_quotes' : 'too_large';
  }
}

/** The heading row: the first that names the medicine and another column, else the first that names the medicine. */
function findHeadingIndex(rows: readonly (readonly string[])[]): number {
  const candidates = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => row.some(Boolean))
    .slice(0, HEADING_SEARCH_LINES)
    .map(({ row, index }) => ({ index, fields: row.slice(0, MAX_COLUMNS).map(sheetColumnFor) }))
    .filter(({ fields }) => fields.includes('name') || fields.includes('generic'));
  const known = (fields: readonly HeadingMeaning[]): number =>
    new Set(fields.filter((field) => field !== null && field !== 'serial' && field !== 'pack')).size;
  return (candidates.find((row) => known(row.fields) > 1) ?? candidates[0])?.index ?? -1;
}

interface Table {
  headings: readonly string[];
  /** The line of the headings, and the first line below them, as the spreadsheet numbers them. */
  headingLine: number;
  firstLine: number;
  body: readonly (readonly string[])[];
}

/** The headings, on one row or on two, and what stands below them. */
function tableBelow(rows: readonly (readonly string[])[], headingIndex: number): Table {
  const [top = [], below = []] = rows.slice(headingIndex, headingIndex + 2).map((row) => row.slice(0, MAX_COLUMNS));
  const joined = joinHeadings(top, below);
  const bodyIndex = headingIndex + (joined === null ? 1 : 2);
  return { headings: joined ?? top, headingLine: headingIndex + 1, firstLine: bodyIndex + 1, body: rows.slice(bodyIndex) };
}

/** The table, by the first divider that gives a line of headings. */
function readTable(text: string): Table | SheetRefusal {
  // The comma is always tried: a sheet of names alone holds no divider at all.
  for (const divider of DIVIDERS.filter((each) => each === ',' || text.includes(each))) {
    const rows = readRows(text, divider);
    if (typeof rows === 'string') return rows;
    if (rows.slice(0, HEADING_SEARCH_LINES).some((row) => row.includes(MISTAKES_TAG))) return 'mistakes_list';
    const headingIndex = findHeadingIndex(rows);
    if (headingIndex >= 0) return tableBelow(rows, headingIndex);
  }
  return 'no_headings';
}

/** 0 is A, 25 is Z, 26 is AA. */
function columnLetter(index: number): string {
  const last = String.fromCharCode('A'.charCodeAt(0) + (index % 26));
  return index < 26 ? last : columnLetter(Math.floor(index / 26) - 1) + last;
}

function extraCellOf(row: readonly string[], headings: readonly string[]): SheetLine['extraCell'] {
  const index = row.findIndex((cell, at) => Boolean(cell) && !headings[at]);
  return index < 0 ? null : { letter: columnLetter(index), text: row[index] ?? '' };
}

interface Column {
  index: number;
  heading: string;
  field: HeadingMeaning | 'tag';
  isFilled: boolean;
}

function columnsOf(headings: readonly string[], body: readonly (readonly string[])[]): Column[] {
  const filled = new Set<number>();
  for (const row of body) row.forEach((cell, index) => { if (cell) filled.add(index); });
  return headings.map((heading, index) => ({
    index, heading, field: readPharmacyTag(heading) ? 'tag' : sheetColumnFor(heading), isFilled: filled.has(index),
  }));
}

const headingsOf = (field: 'pack' | null, columns: readonly Column[]): UnusedHeading[] =>
  columns
    .filter((column) => column.field === field && column.heading && column.isFilled)
    .map((column) => ({ heading: column.heading, letter: columnLetter(column.index) }));

/** The one column each field is read from: the first that is filled in, else the first. */
function columnsInUse(columns: readonly Column[]): Map<SheetField, Column> {
  return new Map(
    [...SHEET_FIELDS, 'strength' as const].flatMap((field): [SheetField, Column][] => {
      const own = columns.filter((column) => column.field === field);
      const used = own.find((column) => column.isFilled) ?? own[0];
      return used ? [[field, used]] : [];
    }),
  );
}

type LinesRead = Pick<MedicineSheet, 'lines' | 'dateSamples'>;

/** Every line with something in a column that is read, or why the sheet cannot be used. */
function readLines(
  body: readonly (readonly string[])[], headings: readonly string[], used: ReadonlyMap<SheetField, Column>, firstLine: number,
): LinesRead | SheetRefusal {
  const lines: SheetLine[] = [];
  const dateSamples: string[] = [];
  for (const [offset, row] of body.entries()) {
    const cells: SheetLine['cells'] = Object.fromEntries(
      [...used].flatMap(([field, column]) => (row[column.index] ? [[field, row[column.index]]] : [])),
    );
    if (Object.keys(cells).length === 0) continue;
    if (cells.expiry_date) dateSamples.push(cells.expiry_date);
    if (isUntouchedExample(cells)) continue;
    if (lines.length === MAX_SHEET_LINES) return 'too_many_lines';
    lines.push({ line: firstLine + offset, cells, extraCell: extraCellOf(row, headings) });
  }
  return lines.length === 0 ? 'empty' : { lines, dateSamples };
}

export function readMedicineSheet(bytes: Uint8Array): SheetReadResult {
  const refusal = refusalByBytes(bytes);
  if (refusal) return { ok: false, reason: refusal };
  const table = readTable(decode(bytes));
  if (typeof table === 'string') return { ok: false, reason: table };

  const { headings, body } = table;
  const columns = columnsOf(headings, body);
  const used = columnsInUse(columns);
  const read = readLines(body, headings, used, table.firstLine);
  if (typeof read === 'string') return { ok: false, reason: read };
  return {
    ok: true,
    headingLine: table.headingLine,
    ...read,
    letters: Object.fromEntries([...used].map(([field, column]) => [field, columnLetter(column.index)])),
    unknownHeadings: headingsOf(null, columns),
    packHeadings: headingsOf('pack', columns),
    repeatedHeadings: [...used].flatMap(([field, own]) =>
      columns
        .filter((column) => column.field === field && column.isFilled && column !== own)
        .map((column) => ({ field, heading: column.heading, letter: columnLetter(column.index) }))),
    emptyFields: SHEET_FIELDS.filter((field) => !read.lines.some((line) => line.cells[field])),
    madeFor: headings.map(readPharmacyTag).find((tag) => tag !== null) ?? null,
  };
}
