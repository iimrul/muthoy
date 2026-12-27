// db/medicineCatalogWrite.ts — how the loader of the catalogue file that is
// built into the app (db/medicineCatalogLoad.ts) writes its rows. The loader
// says which rows go in and which go out, and keeps the ledger; this module
// is the writing.
//
// Written the plain way, one statement built and prepared for every row, a
// load held a phone for minutes (Galaxy A04s, 2026-12-27: 11 ms a row, and the
// search index merged its pieces in long bursts whenever it saw fit). So:
//
//  - a load prepares its statements once: one that stores ROWS_PER_STATEMENT
//    rows, and one that stores a single row for the last few of a file;
//  - rows go in in turns. A turn is one transaction: it ends when its time is
//    used (domain/turns.ts) or when it holds the most rows a turn may. While
//    a load rests, no transaction of it is open;
//  - the search index does not merge by itself while a load writes. After
//    every few statements the load asks it for a merge of a few pages, again
//    and again until one finds nothing to do. A merge that a turn has no time
//    for is the first work of the next turn. The last transaction of a load
//    gives the index its own merging back;
//  - rows that an earlier file of the source left behind go out the same way
//    in the last step of a load: a few rows a statement, by the row numbers
//    that the loader's pass over the table found, in turns, with the same
//    merges;
//  - SQLite is asked to clear its log (the WAL) between two transactions, in a
//    turn of its own.
//
// A turn is a stretch of statements with nothing between them only because
// the app talks to SQLite on the JS thread alone. A statement sent to SQLite's
// own thread could run in the middle of a turn and would be part of its
// transaction; medicine-catalog-load-turns.sqlite.test.ts holds the app to it.
//
// Every answer of SQLite is read to its end here (`getAllSync`): a statement
// that still has a row to give stays open, and SQLite does not clear its log
// while a statement is open.
//
// Writes `medicine_catalog`, and through it its search index, and nothing
// else: the ledger is the loader's.

import { sql } from "drizzle-orm";
import type { Placeholder, SQL } from "drizzle-orm";
import { db, sqliteConnection } from "./client";
import { CATALOG_FIELDS_WRITTEN_AGAIN } from "./medicineCatalogImport";
import type { CatalogFieldWrittenAgain, StoredCatalogRow } from "./medicineCatalogImport";
import { medicineCatalog } from "./schema";
import type { Turns } from "../domain/turns";

/** Rows in one statement: fewer statements for SQLite to run, each still a short one. */
const ROWS_PER_STATEMENT = 8;

/** After this many statements the search index is merged before more rows go in. */
const FTS_MERGE_AFTER_STATEMENTS = 4;

/** Pages of the index that one merge may write: what keeps a single merge short. */
const FTS_MERGE_PAGES = 4;

/** What SQLite sets for an index that nobody has set. Nothing in the app sets another. */
const FTS_AUTOMERGE_OF_THE_APP = 4;

/**
 * A command to the search index of the catalogue. Its number is part of the
 * text, so the index gets a whole number wherever this runs. It takes
 * nothing else, and how a bound number reaches SQLite is not the same
 * everywhere: a whole number on an Android phone, a real in the tests.
 */
function indexCommand(command: "automerge" | "merge", value: number): string {
  return `INSERT INTO medicine_catalog_fts(medicine_catalog_fts, rank) VALUES('${command}', ${value})`;
}

/** Every field of a row: which product it is, when it was made, and the fields that are written again. */
const FIELDS = ["id", "createdAt", ...CATALOG_FIELDS_WRITTEN_AGAIN] as const;

type Field = (typeof FIELDS)[number];

/** For each place a row can have in a statement: the name each of its values is bound under. */
const NAMES_OF_A_ROW: readonly (readonly (readonly [Field, string])[])[] = Array.from(
  { length: ROWS_PER_STATEMENT },
  (_, at) => FIELDS.map((field) => [field, `${field}_${at}`] as const),
);

/** For a product that is there already: every field written again takes the value of the new row. */
const TAKEN_FROM_THE_NEW_ROW = Object.fromEntries(
  CATALOG_FIELDS_WRITTEN_AGAIN.map((field) => [field, sql`excluded.${sql.identifier(medicineCatalog[field].name)}`]),
) as Record<CatalogFieldWrittenAgain, SQL>;

/** The statement that stores `rows` rows, made from the schema as the importer's is. */
function prepareRowStatement(rows: number) {
  const places = NAMES_OF_A_ROW.slice(0, rows).map(
    (names) => Object.fromEntries(names.map(([field, name]) => [field, sql.placeholder(name)])) as Record<Field, Placeholder>,
  );
  return db
    .insert(medicineCatalog)
    .values(places)
    .onConflictDoUpdate({ target: medicineCatalog.id, set: TAKEN_FROM_THE_NEW_ROW })
    .prepare();
}

/** The values of the rows of one statement, each under the name its place in the statement has. */
function valuesOf(rows: readonly StoredCatalogRow[]): Record<string, string | null> {
  const values: Record<string, string | null> = {};
  rows.forEach((row, at) => {
    for (const [field, name] of NAMES_OF_A_ROW[at] ?? []) values[name] = row[field];
  });
  return values;
}

/** The name a row number is bound under, by its place in a statement that takes rows out. */
const rowNumberName = (at: number): string => `row_${at}`;

/**
 * The statement that takes `rows` rows out, by their row numbers (SQLite's
 * `rowid`). A row goes only while it is still a row of the source that the
 * load of this time did not write.
 *
 * The `+` is for SQLite's planner. Without it SQLite goes by the index of the
 * source: every statement then reads every row of the source, and takes as
 * long as the catalogue is big (a PC, 2026-12-27: 54 statements in 342 ms,
 * and in 14 ms with the `+`). With it there is only the row number to go by.
 */
function prepareRemoval(rows: number) {
  const rowNumbers = sql.join(
    Array.from({ length: rows }, (_, at) => sql.placeholder(rowNumberName(at))),
    sql`, `,
  );
  return db
    .delete(medicineCatalog)
    .where(
      sql`rowid in (${rowNumbers})
          and +${medicineCatalog.source} = ${sql.placeholder("source")}
          and ${medicineCatalog.updatedAt} <> ${sql.placeholder("stamp")}`,
    )
    .prepare();
}

/** The values of one statement that takes rows out, each under the name it is bound under. */
function removalValues(rowNumbers: readonly number[], source: string, stamp: string): Record<string, string | number> {
  return {
    ...Object.fromEntries(rowNumbers.map((rowNumber, at) => [rowNumberName(at), rowNumber])),
    source,
    stamp,
  };
}

/**
 * One transaction. Not `db.transaction`: when SQLite has taken a transaction
 * back by itself (no room left on the phone, an I/O error, no memory), the
 * library's own "rollback" finds nothing to roll back, fails, and throws
 * that in place of the first failure (drizzle-orm 0.45.2). The first failure
 * is the one worth knowing, so here a rollback that fails is passed over.
 */
export function inOneTransaction(work: () => void): void {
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

/** One turn of a load, as the loader asks for it. */
export interface CatalogTurn {
  /** The first row of the file that is not in yet. */
  from: number;
  /** How many rows the file has. */
  end: number;
  /**
   * The most rows a turn stores when its time is not used: what bounds a
   * transaction on a phone whose clock does not move. A turn stores one
   * statement whatever this says, so that a load always comes to its end.
   */
  maxRows: number;
  /** Row `index` of the file, ready to store. When it throws, the turn goes back whole. */
  rowAt: (index: number) => StoredCatalogRow;
  /** Called last in a turn that stored rows, inside its transaction, with the row the load has come to. */
  keepPlace: (reached: number) => void;
  turns: Turns;
}

/** One turn in which rows that an earlier file of the source left behind go out, as the loader asks for it. */
export interface CatalogRemoval {
  /** The row numbers (SQLite's `rowid`) of the rows to take out: all that the loader's pass over the table found. */
  rowNumbers: readonly number[];
  /** How many of them the turns before this one have done. */
  from: number;
  /** As for a turn that stores rows: what ends a turn on a phone whose clock does not move. */
  maxRows: number;
  /**
   * A row goes out only while it is still a row of this source that the load
   * of this time did not write: since the pass listed it, another source may
   * have taken its product over.
   */
  source: string;
  stamp: string;
  turns: Turns;
}

/**
 * The writing of one load. A turn that throws has written nothing, and the
 * load is over then: what this holds of the index (is its merging ours, is a
 * merge owed) no longer fits the database, so it must not be used again.
 */
export interface CatalogWrites {
  /**
   * One turn: one transaction. Returns the row the load has come to, which is
   * `from` for a turn that only merged.
   */
  writeTurn(turn: CatalogTurn): number;
  /**
   * One turn that takes rows out: one transaction. Returns how many of the
   * row numbers are done, which is `from` for a turn that only merged.
   */
  removeTurn(turn: CatalogRemoval): number;
  /** True while a merge of the index is owed that a turn had no time for. */
  owesMerges(): boolean;
  /** Gives the index its own merging back. For the last transaction of a load. */
  giveMergingBack(): void;
  /** Asks SQLite to clear its log. Only between two transactions. */
  clearTheLog(): void;
}

/** What a turn does between its merges: rows that go in, or rows that go out. */
interface Work {
  /** How many rows are still to do. */
  left: () => number;
  /** Runs the statement that does the next `count` rows. */
  run: (count: number) => void;
  /** Called last in a turn that did rows, inside its transaction. */
  seal?: () => void;
}

type RemovalStatement = ReturnType<typeof prepareRemoval>;

/** Prepares the statements of one load. */
export function openCatalogWrites(): CatalogWrites {
  const several = prepareRowStatement(ROWS_PER_STATEMENT);
  const single = prepareRowStatement(1);
  const merge = sqliteConnection.prepareSync(indexCommand("merge", FTS_MERGE_PAGES));
  const changes = sqliteConnection.prepareSync("SELECT total_changes() AS n");
  let checkpoint: ReturnType<typeof sqliteConnection.prepareSync> | null = null;
  let removal: { several: RemovalStatement; single: RemovalStatement } | null = null;
  let mergingIsOurs = false;
  let statementsSinceAMerge = 0;
  let isMerging = false;

  /** SQLite's count of every row it has changed on this connection. */
  const countOfChanges = (): number => changes.executeSync<{ n: number }>().getAllSync()[0]?.n ?? 0;

  /**
   * One merge of a few pages. False when it found nothing to merge: SQLite's
   * own way to tell is that a merge which did something changes two rows or
   * more.
   */
  const mergeFoundWork = (): boolean => {
    const before = countOfChanges();
    merge.executeSync();
    return countOfChanges() - before >= 2;
  };

  /**
   * One turn, which is one transaction: statements of a few rows each, and
   * after every few of them merges of the index until one finds nothing to
   * do. It ends when its time is used, when it holds the most rows a turn
   * may, or when no row and no merge is left.
   */
  const aTurn = (work: Work, maxRows: number, turns: Turns): void => {
    inOneTransaction(() => {
      if (!mergingIsOurs) {
        sqliteConnection.execSync(indexCommand("automerge", 0));
        mergingIsOurs = true;
      }
      let done = 0;
      do {
        if (isMerging) {
          if (!mergeFoundWork()) {
            isMerging = false;
            statementsSinceAMerge = 0;
          }
          continue;
        }
        const left = work.left();
        if (left <= 0) break;
        // Only the last few rows go one by one.
        const count = left >= ROWS_PER_STATEMENT ? ROWS_PER_STATEMENT : 1;
        if (done > 0 && done + count > maxRows) break;
        work.run(count);
        done += count;
        statementsSinceAMerge += 1;
        isMerging = statementsSinceAMerge >= FTS_MERGE_AFTER_STATEMENTS;
      } while (!turns.due());
      if (done > 0) work.seal?.();
    });
  };

  return {
    writeTurn(turn) {
      let reached = turn.from;
      aTurn(
        {
          left: () => turn.end - reached,
          run: (count) => {
            const from = reached;
            const rows = Array.from({ length: count }, (_, at) => turn.rowAt(from + at));
            (count === 1 ? single : several).run(valuesOf(rows));
            reached += count;
          },
          seal: () => turn.keepPlace(reached),
        },
        turn.maxRows,
        turn.turns,
      );
      return reached;
    },

    removeTurn(turn) {
      // Prepared when the first row is to go: most loads have none.
      removal ??= { several: prepareRemoval(ROWS_PER_STATEMENT), single: prepareRemoval(1) };
      const statements = removal;
      let reached = turn.from;
      aTurn(
        {
          left: () => turn.rowNumbers.length - reached,
          run: (count) => {
            const rowNumbers = turn.rowNumbers.slice(reached, reached + count);
            (count === 1 ? statements.single : statements.several).run(removalValues(rowNumbers, turn.source, turn.stamp));
            reached += count;
          },
        },
        turn.maxRows,
        turn.turns,
      );
      return reached;
    },

    owesMerges: () => isMerging,

    giveMergingBack() {
      sqliteConnection.execSync(indexCommand("automerge", FTS_AUTOMERGE_OF_THE_APP));
    },

    clearTheLog() {
      try {
        checkpoint ??= sqliteConnection.prepareSync("PRAGMA wal_checkpoint(PASSIVE)");
        checkpoint.executeSync().getAllSync();
      } catch {
        // SQLite does not clear its log while a statement of anybody is open
        // on this connection. The rows matter and the log can wait: SQLite
        // clears it by itself, inside a commit, once it has grown.
      }
    },
  };
}
