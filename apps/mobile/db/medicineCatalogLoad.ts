// db/medicineCatalogLoad.ts — loads the catalogue file that is built into the
// app into `medicine_catalog`.
//
// The file is made on a PC (scripts/medicine-catalog/build.ts). Every row in
// it already has its id, search key and checksum, so the phone only stores
// them. Which file the app may load is fixed when the app is built: the
// manifest names its source, version, row count and SHA-256, and nobody picks
// a file. That is why there is no Owner gate here, unlike the importer for a
// file somebody picks (db/medicineCatalogImport.ts): a staff member's own
// phone needs the catalogue too (founder, 2026-12-26).
//
// What it holds to:
//  - a file that is not the one in the manifest is refused before anything is
//    written, and the rows that are there stay;
//  - rows go in at most LOAD_CHUNK_ROWS at a time, one transaction for each,
//    and whatever waits (a tap, a redraw) gets a turn after every write, the
//    last one too: the last step is one more write;
//  - a load that was stopped goes on from its last write the next time: its
//    place is kept in the ledger, in the same transaction as the rows;
//  - a load is called complete only when the catalogue holds, for this
//    source, the rows of the file and no other row: what an earlier file of
//    the source left behind goes out in the transaction that says "complete";
//  - rows of another source are never removed. A product that another source
//    holds too becomes this file's row, though: a row's id comes from the
//    product (brand, strength, dosage form, maker) and not from its source,
//    so one product is one row, as it is for the importer.
//
// Every row of one load carries the time that load began, in `updated_at`
// (and in `created_at` when the row is new). That time is how the last step
// tells this file's rows from an earlier file's, also when both files carry
// one source and one version.
//
// No native import: the caller hands in `readFile` (native/ is the only code
// that touches the filesystem).
//
// INVARIANT, as for the importer: this module writes `medicine_catalog` and
// `medicine_catalog_imports` and NOTHING else.

import { eq, sql } from "drizzle-orm";
import { db } from "./client";
import { upsertCatalogRows } from "./medicineCatalogImport";
import type { StoredCatalogRow } from "./medicineCatalogImport";
import { medicineCatalog, medicineCatalogImports } from "./schema";
import { isOwnCatalogRow, readCatalogFileHeader, readCatalogFileRow } from "../domain/catalogFile";
import { uuidV5 } from "../domain/deterministicId";

/** Rows per transaction: few enough that one write is a short pause on a phone. */
const LOAD_CHUNK_ROWS = 200;

/** How many rows are made again with the app's own code before anything is written. */
const SAMPLE_ROWS = 25;

/** Fixed namespace: a file's row in the ledger gets its id from the file's SHA-256. */
const LOAD_LEDGER_NAMESPACE = "b7a4c2e9-3f61-5d08-9a47-6e1c0d2f8b35";

/** How many errors deep the reason of a failure is read: an error can hold another. */
const REASON_DEPTH = 5;

/** What the app was built with: the one file it will load, and nothing else. */
export interface CatalogManifest {
  source: string;
  sourceVersion: string;
  rows: number;
  /** SHA-256 of the file's bytes, in lower-case hex. */
  sha256: string;
}

/** The file as native/ read it. */
export interface CatalogFileContent {
  /** SHA-256 of the bytes that were read, in lower-case hex. */
  sha256: string;
  text: string;
}

export interface CatalogLoadInput {
  manifest: CatalogManifest;
  /** Called only when the catalogue is not loaded yet. */
  readFile: () => Promise<CatalogFileContent>;
  /** Called after every write with the rows that are in, and the rows of the file. */
  onProgress?: (rowsIn: number, rowsInAll: number) => void;
  /** Awaited after every write. Left out, it waits for the next turn of the event loop. */
  pause?: () => Promise<void>;
}

/**
 * Why a file was not loaded. All but "row" are found before anything is
 * written. "row" is a line that is not a catalogue row, met after the rows
 * before it went in: those stay, and the next load stops at the same line.
 */
export type CatalogLoadRefusal = "hash" | "header" | "row-count" | "sample" | "row";

export type CatalogLoadResult =
  | { status: "already-loaded" }
  | { status: "loaded"; rows: number; resumedFrom: number }
  | { status: "refused"; reason: CatalogLoadRefusal };

/** The load wrote every line and the catalogue still does not hold the file's rows. */
class IncompleteLoad extends Error {}

/** A line past the sample rows that is not a catalogue row. */
class NotARow extends Error {}

/** The lines of a file, cut out of its text one at a time. */
interface FileLines {
  count: number;
  at(index: number): string;
}

/**
 * Null when the text does not end in a line feed. No list of 21,000 lines is
 * made: only where each line begins is kept, so the phone never holds a
 * second copy of the file.
 */
function linesOf(text: string): FileLines | null {
  if (!text.endsWith("\n")) return null;
  const starts = [0];
  for (let at = text.indexOf("\n"); at !== -1 && at < text.length - 1; at = text.indexOf("\n", at + 1)) {
    starts.push(at + 1);
  }
  return {
    count: starts.length,
    at: (index) => text.slice(starts[index] ?? text.length, (starts[index + 1] ?? text.length) - 1),
  };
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

type Checked =
  | { ok: true; rowLine: (rowIndex: number) => string }
  | { ok: false; reason: CatalogLoadRefusal };

/**
 * Is this the file the app was built with? The SHA-256 is what says so. The
 * header, the line count and the sample rows are a second look, with the
 * app's own code, at a file whose hash already fits.
 */
function checkFile(file: CatalogFileContent, manifest: CatalogManifest): Checked {
  if (file.sha256 !== manifest.sha256) return { ok: false, reason: "hash" };

  const firstBreak = file.text.indexOf("\n");
  const header = readCatalogFileHeader(firstBreak === -1 ? file.text : file.text.slice(0, firstBreak));
  if (!header || header.source !== manifest.source || header.sourceVersion !== manifest.sourceVersion) {
    return { ok: false, reason: "header" };
  }

  // A file without rows is refused too: loading it would take every row of
  // the source away and call that complete.
  const lines = linesOf(file.text);
  if (!lines || header.rows < 1 || header.rows !== manifest.rows || lines.count - 1 !== header.rows) {
    return { ok: false, reason: "row-count" };
  }

  // Line 0 is the header, so row 0 is line 1.
  const rowLine = (rowIndex: number): string => lines.at(rowIndex + 1);
  for (const rowIndex of sampleRows(header.rows)) {
    const row = readCatalogFileRow(rowLine(rowIndex));
    if (!row || !isOwnCatalogRow(row)) return { ok: false, reason: "sample" };
  }
  return { ok: true, rowLine };
}

function ledgerIdOf(manifest: CatalogManifest): string {
  return uuidV5(LOAD_LEDGER_NAMESPACE, manifest.sha256);
}

function countRows(where: ReturnType<typeof sql>): number {
  const row = db.select({ value: sql<number>`count(*)` }).from(medicineCatalog).where(where).get();
  return row?.value ?? 0;
}

/**
 * Three small queries, asked at every start of the app: did a load of this
 * file finish, are the rows that load wrote all still there as it wrote
 * them, and does the source hold no other row?
 *
 * The rows of a load are known by the time it began. A count by source and
 * version alone would also be met by another file that carries the same
 * source, version and number of rows and was loaded after this one.
 */
function isLoaded(manifest: CatalogManifest): boolean {
  const finished = db
    .select({ startedAt: medicineCatalogImports.startedAt })
    .from(medicineCatalogImports)
    .where(sql`${medicineCatalogImports.id} = ${ledgerIdOf(manifest)}
               and ${medicineCatalogImports.status} = 'completed'`)
    .get();
  if (!finished) return false;
  const ofThatLoad = countRows(sql`${medicineCatalog.source} = ${manifest.source}
                                   and ${medicineCatalog.sourceVersion} = ${manifest.sourceVersion}
                                   and ${medicineCatalog.updatedAt} = ${finished.startedAt}`);
  const ofThisSource = countRows(sql`${medicineCatalog.source} = ${manifest.source}`);
  return ofThatLoad === manifest.rows && ofThisSource === manifest.rows;
}

/** A time that no row of this source carries yet. */
function unusedStamp(source: string): string {
  let time = Date.now();
  const carried = (): number =>
    countRows(sql`${medicineCatalog.source} = ${source}
                  and ${medicineCatalog.updatedAt} = ${new Date(time).toISOString()}`);
  while (carried() > 0) time += 1;
  return new Date(time).toISOString();
}

interface Place {
  /** Rows of the file that are in. The next write begins at this row. */
  cursor: number;
  /** The time this load began, which every row of it carries. */
  stamp: string;
}

/**
 * Where to go on. A load that was stopped, by a failure or by the death of
 * the process (its row then still says "running"), goes on from its last
 * write with the time it began. Anything else begins at the first row with a
 * new time: no earlier load, a finished load whose rows are no longer all
 * there, or a load that was given up as incomplete.
 */
function beginOrGoOn(manifest: CatalogManifest): Place {
  const id = ledgerIdOf(manifest);
  const earlier = db
    .select({
      status: medicineCatalogImports.status,
      rowCount: medicineCatalogImports.rowCount,
      startedAt: medicineCatalogImports.startedAt,
    })
    .from(medicineCatalogImports)
    .where(eq(medicineCatalogImports.id, id))
    .get();

  if (earlier && earlier.status !== "completed" && earlier.rowCount > 0) {
    db.update(medicineCatalogImports)
      .set({ status: "running", error: null, finishedAt: null })
      .where(eq(medicineCatalogImports.id, id))
      .run();
    return { cursor: earlier.rowCount, stamp: earlier.startedAt };
  }

  const stamp = unusedStamp(manifest.source);
  const fresh = {
    source: manifest.source,
    sourceVersion: manifest.sourceVersion,
    fileChecksum: manifest.sha256,
    rowCount: 0,
    importedRows: 0,
    status: "running" as const,
    error: null,
    startedAt: stamp,
    finishedAt: null,
  };
  db.insert(medicineCatalogImports)
    .values({ id, ...fresh })
    .onConflictDoUpdate({ target: medicineCatalogImports.id, set: fresh })
    .run();
  return { cursor: 0, stamp };
}

/**
 * One transaction. Not `db.transaction`: when SQLite has taken a transaction
 * back by itself (no room left on the phone, an I/O error, no memory), the
 * library's own "rollback" finds nothing to roll back, fails, and throws
 * that in place of the first failure (drizzle-orm 0.45.2). The first failure
 * is the one worth knowing, so here a rollback that fails is passed over.
 */
function inOneTransaction(work: () => void): void {
  db.run(sql`begin`);
  try {
    work();
    db.run(sql`commit`);
  } catch (error: unknown) {
    try {
      db.run(sql`rollback`);
    } catch {
      // Nothing is open any more: SQLite rolled back when the write failed.
    }
    throw error;
  }
}

/** The rows and the place they bring the load to, together or not at all. */
function writeRows(ledgerId: string, rows: readonly StoredCatalogRow[], cursor: number): void {
  inOneTransaction(() => {
    upsertCatalogRows(db, rows);
    db.update(medicineCatalogImports)
      .set({ rowCount: cursor, importedRows: cursor })
      .where(eq(medicineCatalogImports.id, ledgerId))
      .run();
  });
}

/**
 * The last step, one transaction: rows of this source that this load did not
 * write go out (an older version of the file, or another file under the same
 * version: neither carries this load's time), the count is checked against
 * the manifest, and only then is the file marked complete. A wrong count
 * throws, which puts the removed rows back.
 *
 * Today nothing is there to remove. When a second version of the file ships,
 * measure this step on a phone: removing thousands of rows is one long write.
 */
function complete(manifest: CatalogManifest, ledgerId: string, stamp: string): void {
  inOneTransaction(() => {
    db.delete(medicineCatalog)
      .where(sql`${medicineCatalog.source} = ${manifest.source}
                 and ${medicineCatalog.updatedAt} <> ${stamp}`)
      .run();
    const held = db
      .select({ value: sql<number>`count(*)` })
      .from(medicineCatalog)
      .where(eq(medicineCatalog.source, manifest.source))
      .get();
    if (held?.value !== manifest.rows) {
      throw new IncompleteLoad(
        `The catalogue holds ${held?.value ?? 0} rows of "${manifest.source}" after the load; ` +
          `the file has ${manifest.rows}`,
      );
    }
    db.update(medicineCatalogImports)
      .set({ status: "completed", finishedAt: new Date().toISOString() })
      .where(eq(medicineCatalogImports.id, ledgerId))
      .run();
  });
}

/**
 * Why a load stopped, the root of it first. An error can be built around
 * another one (the library does that for a "commit" that fails), and the one
 * inside is what SQLite said. Read REASON_DEPTH errors deep from the outside:
 * a longer chain, which nothing makes today, would lose its innermost ones.
 */
function reasonOf(error: unknown): string {
  const texts: string[] = [];
  let at: unknown = error;
  while (at instanceof Error && texts.length < REASON_DEPTH) {
    texts.unshift(at.message);
    at = at.cause;
  }
  return texts.length > 0 ? texts.join(" | ") : "load failed";
}

/**
 * Tells the ledger that the load stopped, where, and why. When this write
 * fails too (a phone with no room for the rows has none for this either),
 * the failure that stopped the load is still the one to hand on, so this
 * second one is passed over. The ledger row then still says "running" at the
 * place of the last write, as after the death of the process, and the next
 * load goes on from there. For a load that was given up as incomplete that
 * means one more start that ends the same way: the rows are written again
 * from the first one only after a start that could tell the ledger.
 */
function markFailed(ledgerId: string, cursor: number, why: string): void {
  try {
    db.update(medicineCatalogImports)
      .set({
        status: "failed",
        rowCount: cursor,
        importedRows: cursor,
        error: why.slice(0, 500),
        finishedAt: new Date().toISOString(),
      })
      .where(eq(medicineCatalogImports.id, ledgerId))
      .run();
  } catch {
    // See above: the caller gets the failure that stopped the load.
  }
}

/** Rows `from` up to `to` of the file, ready to store. Throws at a line that is not a row. */
function rowsToStore(
  rowLine: (rowIndex: number) => string,
  from: number,
  to: number,
  manifest: CatalogManifest,
  stamp: string,
): StoredCatalogRow[] {
  const rows: StoredCatalogRow[] = [];
  for (let rowIndex = from; rowIndex < to; rowIndex += 1) {
    const row = readCatalogFileRow(rowLine(rowIndex));
    if (!row) throw new NotARow(`Row ${rowIndex + 1} of the file is not a catalogue row`);
    rows.push({
      ...row,
      source: manifest.source,
      sourceVersion: manifest.sourceVersion,
      createdAt: stamp,
      updatedAt: stamp,
    });
  }
  return rows;
}

/** Lets whatever is waiting run before the next write: taps and timers, not only promises. */
function nextTurn(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function runLoad(input: CatalogLoadInput): Promise<CatalogLoadResult> {
  const { manifest } = input;
  if (isLoaded(manifest)) return { status: "already-loaded" };

  const checked = checkFile(await input.readFile(), manifest);
  if (!checked.ok) return { status: "refused", reason: checked.reason };

  const ledgerId = ledgerIdOf(manifest);
  const place = beginOrGoOn(manifest);
  const pause = input.pause ?? nextTurn;
  let cursor = place.cursor;
  try {
    while (cursor < manifest.rows) {
      const end = Math.min(cursor + LOAD_CHUNK_ROWS, manifest.rows);
      writeRows(ledgerId, rowsToStore(checked.rowLine, cursor, end, manifest, place.stamp), end);
      cursor = end;
      input.onProgress?.(cursor, manifest.rows);
      await pause();
    }
    complete(manifest, ledgerId, place.stamp);
    return { status: "loaded", rows: manifest.rows, resumedFrom: place.cursor };
  } catch (error: unknown) {
    // An incomplete load is begun again from the first row the next time: a
    // row that went missing under it is then written again.
    markFailed(ledgerId, error instanceof IncompleteLoad ? 0 : cursor, reasonOf(error));
    if (error instanceof NotARow) return { status: "refused", reason: "row" };
    throw error;
  }
}

let atWork: Promise<CatalogLoadResult> | null = null;

/**
 * Loads the file named by the manifest, unless it is loaded already. One load
 * runs at a time: a call made while a load is at work gets that load's
 * answer. An app is built with one file, so two calls never mean two files.
 *
 * Rejects, with the first failure, when the ledger cannot be read or written
 * at the beginning, when a write fails, or when a load cannot be called
 * complete. A load that had begun is then marked "failed" in the ledger, with
 * the reason, unless that could not be written either: see `markFailed`.
 */
export function loadBundledCatalog(input: CatalogLoadInput): Promise<CatalogLoadResult> {
  if (atWork) return atWork;
  const load = runLoad(input).finally(() => {
    atWork = null;
  });
  atWork = load;
  return load;
}

/**
 * Is any catalogue row on this phone, whatever file it came from? Asked after
 * a load that did not finish: the search screen then has to tell "there is
 * nothing to look in" from "nothing was found" (domain/catalogLoadState.ts).
 */
export function catalogHasRows(): boolean {
  return db.select({ id: medicineCatalog.id }).from(medicineCatalog).limit(1).get() !== undefined;
}
