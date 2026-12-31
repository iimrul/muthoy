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
//  - a phone that has the catalogue is asked little at a start of the app:
//    its ledger, and then a count that an index alone answers, a window of
//    rows at a time (`isLoaded`). Neither the file nor a row of the
//    catalogue is read then;
//  - a file that is not the one in the manifest is refused before anything is
//    written, and the rows that are there stay. The file comes as bytes and
//    is looked at in turns (domain/catalogFileCheck.ts): finding its lines and
//    making 25 of its rows again is longer than a phone may be held;
//  - rows go in in turns. A turn is one transaction: it ends when its time is
//    used, or when it holds LOAD_TURN_MAX_ROWS rows on a phone whose clock
//    does not move. Whatever waits (a tap, a redraw) gets its turn after
//    every one of them, the last one too: the last step is more work, and
//    it is done in turns as well. Before the first of them, the write
//    that begins a load and the making of its statements give way too.
//    How a turn writes is in db/medicineCatalogWrite.ts;
//  - a load that was stopped goes on from its last turn the next time: its
//    place is kept in the ledger, in the same transaction as the rows. One
//    that was stopped in its last step goes on with that step;
//  - a load is called complete only when the catalogue holds, for this
//    source, the rows of the file and no other row. The last step first
//    goes over the table once, a window of rows at a time, and counts the
//    rows of this load: when they are not the rows of the file the load
//    ends there, and nothing was taken out. What an earlier file of the
//    source left behind then goes out in turns, and one last short
//    transaction counts the rows of the source once more and says
//    "complete";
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

import { eq, getTableName, sql } from "drizzle-orm";
import { db, sqliteConnection } from "./client";
import type { StoredCatalogRow } from "./medicineCatalogImport";
import { inOneTransaction, openCatalogWrites } from "./medicineCatalogWrite";
import type { CatalogWrites } from "./medicineCatalogWrite";
import { medicineCatalog, medicineCatalogImports } from "./schema";
import { readCatalogFileRow } from "../domain/catalogFile";
import { checkCatalogFile } from "../domain/catalogFileCheck";
import type { CatalogFileBytes, CatalogFileRefusal } from "../domain/catalogFileCheck";
import { uuidV5 } from "../domain/deterministicId";
import { turnsOf } from "../domain/turns";
import type { Turns } from "../domain/turns";

/**
 * The most rows of one turn, which is one transaction. It is the time that
 * ends a turn; this ends one on a phone whose clock does not move.
 */
const LOAD_TURN_MAX_ROWS = 200;

/**
 * How long one turn of work may go on before whatever waits gets its turn.
 * The clock is asked between two statements, so a turn is this long and then
 * the statement that was running and the commit: more than one picture of a
 * screen that draws 90 of them a second (one every 11 ms). A start value:
 * what a turn costs a phone is measured on a phone, and this is set from it.
 */
const TURN_BUDGET_MS = 12;

/**
 * After this many rows SQLite is asked to clear its log, in a turn of its own.
 * 0 is "never ask": SQLite then clears the log by itself, inside the commit
 * of some turn, and that turn is a long one.
 */
const CHECKPOINT_AFTER_ROWS: number = 100;

/**
 * Rows of one window of the pass that the last step makes over the table. A
 * window is one statement: the shortest piece of work the pass has.
 */
const PASS_WINDOW_ROWS = 200;

/**
 * Rows of one window of the count that a start of the app makes. An index
 * alone answers it, so a window holds many more rows than one of the pass.
 */
const COUNT_WINDOW_ROWS = 2000;

/** Fixed namespace: a file's row in the ledger gets its id from the file's SHA-256. */
const LOAD_LEDGER_NAMESPACE = "b7a4c2e9-3f61-5d08-9a47-6e1c0d2f8b35";

/** How many errors deep the reason of a failure is read: an error can hold another. */
const REASON_DEPTH = 5;

// The names in the questions that are written out below, as the schema has them.
const CATALOGUE = getTableName(medicineCatalog);
const SOURCE = medicineCatalog.source.name;
const SOURCE_VERSION = medicineCatalog.sourceVersion.name;
const UPDATED_AT = medicineCatalog.updatedAt.name;
const LEDGER = getTableName(medicineCatalogImports);
const STARTED_AT = medicineCatalogImports.startedAt.name;

/** When did the load ?1 begin? No answer when it did not finish. */
const TIME_OF_A_FINISHED_LOAD = `
  SELECT "${STARTED_AT}" AS startedAt FROM "${LEDGER}" WHERE "id" = ?1 AND "status" = 'completed'`;

/** A load of the source ?1, other than the load ?2, that began at the time ?3 or later. */
const A_LATER_LOAD = `
  SELECT "id" FROM "${LEDGER}" WHERE "source" = ?1 AND "id" <> ?2 AND "${STARTED_AT}" >= ?3 LIMIT 1`;

/** Does the source ?1 hold a row under any version but ?2? */
const A_ROW_OF_ANOTHER_VERSION = `
  SELECT EXISTS (SELECT 1 FROM "${CATALOGUE}" WHERE "${SOURCE}" = ?1 AND "${SOURCE_VERSION}" < ?2)
           OR EXISTS (SELECT 1 FROM "${CATALOGUE}" WHERE "${SOURCE}" = ?1 AND "${SOURCE_VERSION}" > ?2) AS found`;

/**
 * One window of the count: the next COUNT_WINDOW_ROWS rows that the source ?1
 * holds under the version ?2, after the row number ?3 (SQLite's `rowid`).
 */
const WINDOW_OF_THE_COUNT = `
  SELECT max(at) AS last, count(*) AS seen
  FROM (SELECT rowid AS at
        FROM "${CATALOGUE}"
        WHERE "${SOURCE}" = ?1 AND "${SOURCE_VERSION}" = ?2 AND rowid > ?3
        ORDER BY rowid
        LIMIT ${COUNT_WINDOW_ROWS})`;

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
  /** Called after every turn that stored rows, with the rows that are in and the rows of the file. */
  onProgress?: (rowsIn: number, rowsInAll: number) => void;
  /**
   * Awaited whenever a turn is over: one of writing, or one of looking at the
   * file. Left out, it waits for the next turn of the event loop.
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

/** The answer to a question that is written out, and not built with the query builder: see `isLoaded`. */
function ask<Row>(question: string, values: string[]): Row[] {
  return sqliteConnection.prepareSync(question).executeSync<Row>(values).getAllSync();
}

/**
 * Did another load of this source begin when the load `id` began, or later?
 * The load of a source that began last is the one that owns its rows: in its
 * last step it removes what an earlier load left, and on its way there it
 * writes over the products both files hold.
 */
function wasOvertaken(source: string, id: string, startedAt: string): boolean {
  return ask(A_LATER_LOAD, [source, id, startedAt]).length > 0;
}

/** How many rows the source holds under the version of the file, counted a window at a time. */
async function rowsOfTheVersion(manifest: CatalogManifest, turns: Turns): Promise<number> {
  const statement = sqliteConnection.prepareSync(WINDOW_OF_THE_COUNT);
  let rows = 0;
  // SQLite numbers the rows it stores from 1.
  let after = 0;
  for (;;) {
    const found = statement
      .executeSync<{ last: number | null; seen: number }>([manifest.source, manifest.sourceVersion, after])
      .getAllSync()[0];
    if (!found || found.last === null) return rows;
    rows += found.seen;
    after = found.last;
    if (turns.due()) await turns.rest();
  }
}

/**
 * Four small questions, asked at every start of the app, and none of them
 * reads a row of the catalogue: did a load of this file finish, did no other
 * load of its source begin after it, does the source hold no row of another
 * version, and does it hold as many of this one as the file has?
 *
 * The ledger says whose rows they are. The count is the look at the rows
 * themselves, and an index alone answers it. Counting the rows of one load by
 * the time they carry would visit every row: that took half a second on a
 * phone, at every start. What the count does not see is a row that was
 * changed where it stands, or one that comes or goes while the count gives
 * way: that one the next start sees. Nothing but this loader and the Owner's
 * importer writes the catalogue, and each leaves its own row in the ledger.
 *
 * The questions are written out, and what waits may go between them. Built
 * with the query builder and asked in one go, they held a phone for 0.32
 * seconds at a start of the app, and most of that was the first use of the
 * builder in a new process (Galaxy A04s, dev app, 2026-12-30). Whatever is
 * used first costs a new process most: the making of the id, before any
 * question, took 73 ms there. Pages of the index that are not in memory yet
 * cost more too. Hence the rest before the first question, and the windows
 * of the count.
 */
async function isLoaded(manifest: CatalogManifest, turns: Turns): Promise<boolean> {
  const { source, sourceVersion } = manifest;
  const id = ledgerIdOf(manifest);
  if (turns.due()) await turns.rest();
  const finished = ask<{ startedAt: string }>(TIME_OF_A_FINISHED_LOAD, [id])[0];
  if (!finished || wasOvertaken(source, id, finished.startedAt)) return false;
  if (turns.due()) await turns.rest();
  if (ask<{ found: number }>(A_ROW_OF_ANOTHER_VERSION, [source, sourceVersion])[0]?.found !== 0) return false;
  return (await rowsOfTheVersion(manifest, turns)) === manifest.rows;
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
 * Moves the place of a load in the ledger. A turn calls it inside its own
 * transaction, so the rows and the place they bring the load to are there
 * together or not at all. Prepared once for a load: it runs in every turn
 * that stores rows.
 */
function placeKeeperOf(ledgerId: string): (reached: number) => void {
  const statement = db
    .update(medicineCatalogImports)
    .set({ rowCount: sql`${sql.placeholder("place")}`, importedRows: sql`${sql.placeholder("place")}` })
    .where(eq(medicineCatalogImports.id, ledgerId))
    .prepare();
  return (reached) => {
    statement.run({ place: reached });
  };
}

/** What the turns of one load share. */
interface Load {
  manifest: CatalogManifest;
  ledgerId: string;
  /** The time the load began, which every row of it carries. */
  stamp: string;
  writes: CatalogWrites;
  turns: Turns;
  /** Awaited after every turn that wrote, with the rows it stored or took out: see `restsOf`. */
  restAfter: (rows: number) => Promise<void>;
}

/**
 * What follows every turn that wrote: whatever waits gets its turn, and once
 * enough rows went in or out since the last time, SQLite is asked to clear
 * its log, in a turn of its own.
 */
function restsOf(writes: CatalogWrites, turns: Turns): (rows: number) => Promise<void> {
  let rowsSinceTheLogWasCleared = 0;
  return async (rows) => {
    rowsSinceTheLogWasCleared += rows;
    await turns.rest();
    if (CHECKPOINT_AFTER_ROWS > 0 && rowsSinceTheLogWasCleared >= CHECKPOINT_AFTER_ROWS) {
      writes.clearTheLog();
      rowsSinceTheLogWasCleared = 0;
      await turns.rest();
    }
  };
}

function incomplete(manifest: CatalogManifest, held: number): IncompleteLoad {
  return new IncompleteLoad(
    `The catalogue holds ${held} rows of "${manifest.source}" after the load; the file has ${manifest.rows}`,
  );
}

/**
 * One window of the pass that the last step makes over the table: the next
 * PASS_WINDOW_ROWS rows after a row number (SQLite's `rowid`), whatever
 * their source. Its answer is one row. ?1 is the source, ?2 the time of the
 * load, ?3 the row number to begin after.
 */
const WINDOW_OF_THE_PASS = `
  SELECT max(at) AS last, count(*) AS seen, coalesce(sum(ours), 0) AS ours, group_concat(leftBehind) AS leftBehind
  FROM (SELECT rowid AS at,
               ("${SOURCE}" = ?1 AND "${UPDATED_AT}" = ?2) AS ours,
               CASE WHEN "${SOURCE}" = ?1 AND "${UPDATED_AT}" <> ?2 THEN rowid END AS leftBehind
        FROM "${CATALOGUE}"
        WHERE rowid > ?3
        ORDER BY rowid
        LIMIT ${PASS_WINDOW_ROWS})`;

interface PassWindow {
  /** The row number of the last row of the window; null when no row was left. */
  last: number | null;
  /** How many rows the window holds. */
  seen: number;
  /** How many of them this load wrote. */
  ours: number;
  /** The row numbers of those that are of the source and that this load did not write, with commas between them. */
  leftBehind: string | null;
}

/**
 * The first part of the last step: one pass over the table, a window of rows
 * at a time, resting whenever the time of a turn is used. Returns the row
 * numbers of the rows that an earlier file of the source left behind. Throws
 * when the table does not hold, of this load, the rows of the file: nothing
 * has been taken out by then.
 *
 * A pass, and not one count: which rows are of this load is in `updated_at`,
 * which no index holds, so a count of them reads every row of the table in
 * one statement. That held a phone for half a second (Galaxy A04s,
 * 2026-12-27).
 */
async function passOverTheTable(load: Load): Promise<number[]> {
  const { manifest, stamp, turns } = load;
  const statement = sqliteConnection.prepareSync(WINDOW_OF_THE_PASS);
  const leftBehind: number[] = [];
  let ours = 0;
  // SQLite numbers the rows it stores from 1.
  let after = 0;
  for (;;) {
    const found = statement.executeSync<PassWindow>([manifest.source, stamp, after]).getAllSync()[0];
    if (!found || found.last === null) break;
    ours += found.ours;
    if (found.leftBehind !== null) leftBehind.push(...found.leftBehind.split(",").map(Number));
    // A window that is not full is the last of the table.
    if (found.seen < PASS_WINDOW_ROWS) break;
    after = found.last;
    if (turns.due()) await turns.rest();
  }
  if (ours !== manifest.rows) throw incomplete(manifest, ours);
  return leftBehind;
}

/**
 * The end of the last step, one short transaction: the source must hold as
 * many rows as the file has (an index alone says how many), the search index
 * gets its own merging back, and only then is the file marked complete.
 *
 * The pass counted the rows of this load before anything was taken out. This
 * count sees what the pass could not: a row of the source that came in after
 * it, or one that did not go out.
 */
function complete(load: Load): void {
  const { manifest } = load;
  inOneTransaction(() => {
    const held = db
      .select({ value: sql<number>`count(*)` })
      .from(medicineCatalog)
      .where(eq(medicineCatalog.source, manifest.source))
      .get();
    if (held?.value !== manifest.rows) throw incomplete(manifest, held?.value ?? 0);
    load.writes.giveMergingBack();
    db.update(medicineCatalogImports)
      .set({ status: "completed", finishedAt: new Date().toISOString() })
      .where(eq(medicineCatalogImports.id, load.ledgerId))
      .run();
  });
}

/**
 * The last step of a load, once every row of the file is in. Rows of this
 * source that this load did not write are to go: an older version of the
 * file, or another file under the same version, and neither carries the time
 * of this load.
 *
 * It looks first and takes out afterwards. The pass says which rows those
 * are, and ends the load when the rows of this load are not the rows of the
 * file. Then they go out in turns, as the rows went in. The place of the load
 * in the ledger stays the end of the file all the while, so a load that is
 * stopped here goes on here.
 */
async function lastStep(load: Load): Promise<void> {
  const { manifest, stamp, writes, turns } = load;
  const leftBehind = await passOverTheTable(load);
  let gone = 0;
  // As for the rows that went in: the turns go on while the index is owed a merge.
  while (gone < leftBehind.length || writes.owesMerges()) {
    const reached = writes.removeTurn({
      rowNumbers: leftBehind,
      from: gone,
      maxRows: LOAD_TURN_MAX_ROWS,
      source: manifest.source,
      stamp,
      turns,
    });
    const removed = reached - gone;
    gone = reached;
    await load.restAfter(removed);
  }
  // The pass does not rest after its last window.
  if (turns.due()) await turns.rest();
  complete(load);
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
 * Row `rowIndex` of the file, ready to store. Throws at a line that is not a
 * row: one that cannot be decoded is as little a row as one that is not nine
 * values.
 */
function rowToStore(
  rowLine: (rowIndex: number) => string | null,
  rowIndex: number,
  manifest: CatalogManifest,
  stamp: string,
): StoredCatalogRow {
  const line = rowLine(rowIndex);
  const row = line === null ? null : readCatalogFileRow(line);
  if (!row) throw new NotARow(`Row ${rowIndex + 1} of the file is not a catalogue row`);
  return {
    ...row,
    source: manifest.source,
    sourceVersion: manifest.sourceVersion,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

/** Lets whatever is waiting run before the next turn: taps and timers, not only promises. */
function nextTurn(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** It only runs forward, also when somebody sets the phone's time of day back. */
function clockOfThePhone(): number {
  return performance.now();
}

async function runLoad(input: CatalogLoadInput): Promise<CatalogLoadResult> {
  const { manifest } = input;
  const turns = turnsOf({
    now: input.now ?? clockOfThePhone,
    pause: input.pause ?? nextTurn,
    budgetMs: TURN_BUDGET_MS,
  });
  if (await isLoaded(manifest, turns)) return { status: "already-loaded" };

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
    // The write that begins a load and the making of its statements are
    // work of their own: after each of them, whatever waits goes first when
    // the time of a turn is used. Run on into the first turn of rows, they
    // were the longest stretch of a load.
    if (turns.due()) await turns.rest();
    const writes = openCatalogWrites();
    const keepPlace = placeKeeperOf(ledgerId);
    const load: Load = { manifest, ledgerId, stamp: place.stamp, writes, turns, restAfter: restsOf(writes, turns) };
    if (turns.due()) await turns.rest();
    // The turns go on after the last row while the index is owed a merge.
    while (cursor < manifest.rows || writes.owesMerges()) {
      // `cursor` moves only when a turn is over: a turn that throws wrote nothing.
      const reached = writes.writeTurn({
        from: cursor,
        end: manifest.rows,
        maxRows: LOAD_TURN_MAX_ROWS,
        rowAt: (rowIndex) => rowToStore(checked.rowLine, rowIndex, manifest, place.stamp),
        keepPlace,
        turns,
      });
      const stored = reached - cursor;
      if (stored > 0) {
        cursor = reached;
        input.onProgress?.(cursor, manifest.rows);
      }
      await load.restAfter(stored);
    }
    await lastStep(load);
    return { status: "loaded", rows: manifest.rows, resumedFrom: place.cursor };
  } catch (error: unknown) {
    // An incomplete load is begun again from the first row the next time: a
    // row that went missing under it is then written again. A load that was
    // stopped in its last step keeps its place, the end of the file: the next
    // one goes on with that step.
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
