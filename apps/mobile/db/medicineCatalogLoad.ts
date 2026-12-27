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
//    written, and the rows that are there stay. The file comes as bytes and
//    is looked at in turns (domain/catalogFileCheck.ts): finding its lines and
//    making 25 of its rows again is longer than a phone may be held;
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
import { readCatalogFileRow } from "../domain/catalogFile";
import { checkCatalogFile } from "../domain/catalogFileCheck";
import type { CatalogFileBytes, CatalogFileRefusal } from "../domain/catalogFileCheck";
import { uuidV5 } from "../domain/deterministicId";
import { turnsOf } from "../domain/turns";

/** Rows per transaction: few enough that one write is a short pause on a phone. */
const LOAD_CHUNK_ROWS = 200;

/**
 * How long one turn of work may go on before whatever waits gets its turn. A
 * screen is drawn 60 times a second, so a turn of this length costs it one
 * picture at most.
 */
const TURN_BUDGET_MS = 12;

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

/** The file as native/ read it: its bytes, and the SHA-256 of those bytes. */
export type CatalogFileContent = CatalogFileBytes;

export interface CatalogLoadInput {
  manifest: CatalogManifest;
  /** Called only when the catalogue is not loaded yet. */
  readFile: () => Promise<CatalogFileContent>;
  /** Called after every write with the rows that are in, and the rows of the file. */
  onProgress?: (rowsIn: number, rowsInAll: number) => void;
  /**
   * Awaited after every write, and whenever a turn of other work is over.
   * Left out, it waits for the next turn of the event loop.
   */
  pause?: () => Promise<void>;
  /**
   * Milliseconds from a clock that only runs forward: it says when a turn is
   * over. Left out, the phone's own.
   */
  now?: () => number;
}

/**
 * Why a file was not loaded. All but "row" are found before anything is
 * written. "row" is a line that is not a catalogue row, met after the rows
 * before it went in: those stay, and the next load stops at the same line.
 */
export type CatalogLoadRefusal = CatalogFileRefusal | "row";

export type CatalogLoadResult =
  | { status: "already-loaded" }
  | { status: "loaded"; rows: number; resumedFrom: number }
  | { status: "refused"; reason: CatalogLoadRefusal };

/** The load wrote every line and the catalogue still does not hold the file's rows. */
class IncompleteLoad extends Error {}

/** A line past the sample rows that is not a catalogue row. */
class NotARow extends Error {}

function ledgerIdOf(manifest: CatalogManifest): string {
  return uuidV5(LOAD_LEDGER_NAMESPACE, manifest.sha256);
}

/**
 * Did another load of this source begin when the load `id` began, or later?
 * The load of a source that began last is the one that owns its rows: in its
 * last step it removes what an earlier load left, and on its way there it
 * writes over the products both files hold.
 */
function wasOvertaken(source: string, id: string, startedAt: string): boolean {
  const later = db
    .select({ id: medicineCatalogImports.id })
    .from(medicineCatalogImports)
    .where(sql`${medicineCatalogImports.source} = ${source}
               and ${medicineCatalogImports.id} <> ${id}
               and ${medicineCatalogImports.startedAt} >= ${startedAt}`)
    .limit(1)
    .get();
  return later !== undefined;
}

/**
 * Three small questions, asked at every start of the app, and none of them
 * reads a row of the catalogue: did a load of this file finish, did no other
 * load of its source begin after it, and does the source hold as many rows as
 * the file has, all of them under the file's version?
 *
 * The ledger says whose rows they are. The count is the look at the rows
 * themselves, and an index alone answers it. Counting the rows of one load by
 * the time they carry would visit every row: that took half a second on a
 * phone, at every start. What the count does not see is a row that was
 * changed where it stands. Nothing but this loader and the Owner's importer
 * writes the catalogue, and each leaves its own row in the ledger.
 */
function isLoaded(manifest: CatalogManifest): boolean {
  const id = ledgerIdOf(manifest);
  const finished = db
    .select({ startedAt: medicineCatalogImports.startedAt })
    .from(medicineCatalogImports)
    .where(sql`${medicineCatalogImports.id} = ${id}
               and ${medicineCatalogImports.status} = 'completed'`)
    .get();
  if (!finished || wasOvertaken(manifest.source, id, finished.startedAt)) return false;
  const held = db
    .select({
      rows: sql<number>`count(*)`,
      ofThisVersion: sql<number>`coalesce(sum(${medicineCatalog.sourceVersion} = ${manifest.sourceVersion}), 0)`,
    })
    .from(medicineCatalog)
    .where(eq(medicineCatalog.source, manifest.source))
    .get();
  return held?.rows === manifest.rows && held.ofThisVersion === manifest.rows;
}

/**
 * The time a new load carries: now, or one millisecond after the latest load
 * of the source began, whichever is later. The loads of a source are then in
 * the ledger in the order they began, also when two begin in the same
 * millisecond or the phone's clock was set back between them, and no row
 * that an earlier load wrote carries the new time.
 *
 * (A row the Owner's importer wrote carries the time it was written, which is
 * later than that import's row in the ledger. Should a clock that was set
 * back ever bring a load onto exactly such a time, its last step finds a row
 * too many, the load is given up as incomplete, and the next one begins with
 * a later time.)
 */
function timeOfANewLoad(source: string): string {
  const latest = db
    .select({ startedAt: sql<string | null>`max(${medicineCatalogImports.startedAt})` })
    .from(medicineCatalogImports)
    .where(eq(medicineCatalogImports.source, source))
    .get()?.startedAt;
  const now = Date.now();
  const afterTheLatest = latest ? Date.parse(latest) + 1 : Number.NaN;
  return new Date(Number.isNaN(afterTheLatest) ? now : Math.max(now, afterTheLatest)).toISOString();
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
 * write with the time it began, as long as no other load of its source began
 * after it: that one took the rows of this load away in its last step, or
 * wrote over some of them on its way there. Anything else begins at the first
 * row with a new time: no earlier load, a finished load whose rows are no
 * longer all there, a load that was given up as incomplete, or a stopped
 * load that another one overtook.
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

  const canGoOn =
    earlier !== undefined &&
    earlier.status !== "completed" &&
    earlier.rowCount > 0 &&
    !wasOvertaken(manifest.source, id, earlier.startedAt);
  if (canGoOn) {
    db.update(medicineCatalogImports)
      .set({ status: "running", error: null, finishedAt: null })
      .where(eq(medicineCatalogImports.id, id))
      .run();
    return { cursor: earlier.rowCount, stamp: earlier.startedAt };
  }

  const stamp = timeOfANewLoad(manifest.source);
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

/**
 * Rows `from` up to `to` of the file, ready to store. Throws at a line that
 * is not a row: one that cannot be decoded is as little a row as one that is
 * not nine values.
 */
function rowsToStore(
  rowLine: (rowIndex: number) => string | null,
  from: number,
  to: number,
  manifest: CatalogManifest,
  stamp: string,
): StoredCatalogRow[] {
  const rows: StoredCatalogRow[] = [];
  for (let rowIndex = from; rowIndex < to; rowIndex += 1) {
    const line = rowLine(rowIndex);
    const row = line === null ? null : readCatalogFileRow(line);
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

/** It only runs forward, also when somebody sets the phone's time of day back. */
function clockOfThePhone(): number {
  return performance.now();
}

async function runLoad(input: CatalogLoadInput): Promise<CatalogLoadResult> {
  const { manifest } = input;
  if (isLoaded(manifest)) return { status: "already-loaded" };

  const pause = input.pause ?? nextTurn;
  const turns = turnsOf({ now: input.now ?? clockOfThePhone, pause, budgetMs: TURN_BUDGET_MS });
  const file = await input.readFile();
  // The read ends in work that cannot give way (the copy of the bytes, their
  // hash), so whatever waited through it goes before the file is looked at.
  if (turns.due()) await turns.rest();
  const checked = await checkCatalogFile(file, manifest, turns);
  if (!checked.ok) return { status: "refused", reason: checked.reason };

  const ledgerId = ledgerIdOf(manifest);
  const place = beginOrGoOn(manifest);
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
