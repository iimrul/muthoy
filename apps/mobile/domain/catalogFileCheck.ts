// domain/catalogFileCheck.ts — is this the catalogue file the app was built
// with? Asked by the loader (db/medicineCatalogLoad.ts) before it writes
// anything, of the bytes that native/ read.
//
// The SHA-256 is what says so: native code made it from the very bytes that
// are handed in here, and the manifest that was built into the app names the
// one it must be. The header, the line count and the sample rows are a second
// look, with the app's own code, at a file whose hash already fits.
//
// The file stays bytes. Only where each line begins is kept, and one line is
// decoded when somebody asks for it: a text of the whole file would have to be
// made in one piece, and one piece of that size holds the phone for most of a
// second. For the same reason the work is done in turns (domain/turns.ts):
// finding the lines of the real file and making 25 of its rows again is far
// longer than a phone may be held.
//
// Pure: no file, database or native import.

import { isOwnCatalogRow, readCatalogFileHeader, readCatalogFileRow } from "./catalogFile";
import type { Turns } from "./turns";
import { decodeUtf8 } from "./utf8";

/**
 * The longest line this app decodes, in bytes without its line feed. A longer
 * one is taken for no line at all: decoding is one piece of work that cannot
 * give way, so its length has to have a limit. The longest line of a real
 * file is a small part of this.
 */
export const CATALOG_LINE_MAX_BYTES = 65_536;

/** How many rows are made again with the app's own code. */
const SAMPLE_ROWS = 25;

/** How many lines are found between two looks at the clock. */
const LINES_PER_CLOCK_CHECK = 256;

const LINE_FEED = 10;

/** The file as native/ read it. */
export interface CatalogFileBytes {
  /** SHA-256 of `bytes`, in lower-case hex. */
  sha256: string;
  bytes: Uint8Array;
}

/** What the manifest of the app says about its file. */
export interface WantedCatalogFile {
  source: string;
  sourceVersion: string;
  rows: number;
  /** SHA-256 of the file's bytes, in lower-case hex. */
  sha256: string;
}

/** Why a file is not the one the app was built with, in the order it is asked. */
export type CatalogFileRefusal = "hash" | "header" | "row-count" | "sample";

export type CheckedCatalogFile =
  | {
      ok: true;
      /**
       * The text of one row line, without its line feed; row 0 is the first
       * line after the header. Null for a row the file does not have, and for
       * a line that is not UTF-8 or is longer than CATALOG_LINE_MAX_BYTES.
       */
      rowLine: (rowIndex: number) => string | null;
    }
  | { ok: false; reason: CatalogFileRefusal };

function refused(reason: CatalogFileRefusal): CheckedCatalogFile {
  return { ok: false, reason };
}

/** The text of `bytes[start, end)` as one line, or null when it is not one this app decodes. */
function lineOf(bytes: Uint8Array, start: number, end: number): string | null {
  return end - start > CATALOG_LINE_MAX_BYTES ? null : decodeUtf8(bytes, start, end);
}

/**
 * Where each line begins. The bytes end in a line feed, so the last one ends
 * the last line and begins none; a line feed before it begins a line, also an
 * empty one.
 */
async function lineStarts(bytes: Uint8Array, turns: Turns): Promise<number[]> {
  const starts = [0];
  const lastByte = bytes.length - 1;
  for (let at = bytes.indexOf(LINE_FEED); at !== -1 && at < lastByte; at = bytes.indexOf(LINE_FEED, at + 1)) {
    starts.push(at + 1);
    if (starts.length % LINES_PER_CLOCK_CHECK === 0 && turns.due()) await turns.rest();
  }
  return starts;
}

/** The first row, the last row and rows spread evenly between them. */
function sampleRows(rowCount: number): number[] {
  if (rowCount <= SAMPLE_ROWS) return Array.from({ length: rowCount }, (_unused, index) => index);
  const picked = new Set<number>();
  for (let step = 0; step < SAMPLE_ROWS; step += 1) {
    picked.add(Math.round((step * (rowCount - 1)) / (SAMPLE_ROWS - 1)));
  }
  return [...picked];
}

/**
 * Says whether `file` is the file of `wanted`, and if it is, hands back a way
 * to read its row lines. Rests when `turns` says a turn is over, and rejects
 * when that rest does.
 */
export async function checkCatalogFile(
  file: CatalogFileBytes,
  wanted: WantedCatalogFile,
  turns: Turns,
): Promise<CheckedCatalogFile> {
  if (file.sha256 !== wanted.sha256) return refused("hash");

  const { bytes } = file;
  const firstBreak = bytes.indexOf(LINE_FEED);
  const firstLine = lineOf(bytes, 0, firstBreak === -1 ? bytes.length : firstBreak);
  const header = firstLine === null ? null : readCatalogFileHeader(firstLine);
  if (!header || header.source !== wanted.source || header.sourceVersion !== wanted.sourceVersion) {
    return refused("header");
  }

  // A file without rows is refused too: loading it would take every row of
  // the source away and call that complete.
  if (header.rows < 1 || header.rows !== wanted.rows) return refused("row-count");
  if (bytes[bytes.length - 1] !== LINE_FEED) return refused("row-count");
  const starts = await lineStarts(bytes, turns);
  if (starts.length - 1 !== header.rows) return refused("row-count");

  // Line 0 is the header, so row 0 is line 1.
  const rowLine = (rowIndex: number): string | null => {
    const start = rowIndex < 0 ? undefined : starts[rowIndex + 1];
    if (start === undefined) return null;
    return lineOf(bytes, start, (starts[rowIndex + 2] ?? bytes.length) - 1);
  };

  for (const rowIndex of sampleRows(header.rows)) {
    const line = rowLine(rowIndex);
    const row = line === null ? null : readCatalogFileRow(line);
    if (!row || !isOwnCatalogRow(row)) return refused("sample");
    if (turns.due()) await turns.rest();
  }
  return { ok: true, rowLine };
}
