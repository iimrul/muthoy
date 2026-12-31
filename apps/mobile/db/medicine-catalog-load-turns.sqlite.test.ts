// The turns of the loader of the catalogue file that an app build carries
// (db/medicineCatalogLoad.ts with db/medicineCatalogWrite.ts), run against a
// real SQLite database: rows go in in turns that end when their time is
// used, the statements of a load are prepared once, the search index is
// merged in small pieces while the rows go in, a checkpoint has a turn of
// its own, and the last step is done in turns as well: a pass over the
// table, and then the rows that an earlier file of the source left go out.
//
// What a load does with a file as a whole (which file it takes, the ledger,
// what its last step decides, a second file) is in
// medicine-catalog-load.sqlite.test.ts.
// Every product in this file is made up; no row of a data file is used.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getTableColumns } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { adapter, sqlite } from './test/expo-sqlite';

const { db } = await import('./client');
const schema = await import('./schema');
const importer = await import('./medicineCatalogImport');
const { loadBundledCatalog } = await import('./medicineCatalogLoad');
const { openCatalogWrites } = await import('./medicineCatalogWrite');
const { catalogFileText, readCatalogFileRow } = await import('../domain/catalogFile');
const { searchCatalog } = await import('./medicineCatalog');

type FileRecord = Parameters<typeof catalogFileText>[0]['records'][number];
type LoadInput = Parameters<typeof loadBundledCatalog>[0];
type LoadResult = Awaited<ReturnType<typeof loadBundledCatalog>>;
type StoredRow = Record<string, unknown>;
type Statement = ReturnType<typeof adapter.prepareSync>;
type PreparedFile = LoadInput & { text: string };

const APP = resolve('apps/mobile');

beforeAll(() => {
  // The catalogue tables stand alone: no other table of the app is needed.
  sqlite.exec(readFileSync(resolve(APP, 'db/migrations/0032_medicine_catalog.sql'), 'utf8'));
});

// ── Files ────────────────────────────────────────────────────────────────
// Each group of tests has its own source and its own brand, because a row's
// id comes from its brand, strength, dosage form and maker, whatever its
// source.

function madeUp(brand: string, from: number, to: number): FileRecord[] {
  const records: FileRecord[] = [];
  for (let number = from; number <= to; number += 1) {
    records.push({
      brandName: `${brand} ${number}`,
      genericName: 'Dalin',
      manufacturer: 'Morvan Labs',
      strength: `${number} mg`,
      dosageForm: 'Tablet',
      packSize: null,
    });
  }
  return records;
}

/** Products that differ from each other in every value a file can carry. */
function unlikeEachOther(brand: string, count: number, mark: string): FileRecord[] {
  return Array.from({ length: count }, (_, at) => ({
    brandName: `${brand} ${at + 1}`,
    genericName: `Dalin ${at + 1}${mark}`,
    manufacturer: `Morvan Labs ${at + 1}`,
    strength: `${at + 1} mg`,
    dosageForm: `Tablet ${at + 1}`,
    packSize: at % 3 === 0 ? null : `${at + 1}'s pack${mark}`,
  }));
}

const encoder = new TextEncoder();

function fileOf(text: string, source: string, sourceVersion: string, rows: number): PreparedFile {
  const bytes = encoder.encode(text);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return {
    text,
    manifest: { source, sourceVersion, rows, sha256 },
    readFile: () => Promise.resolve({ sha256, bytes }),
  };
}

function prepared(source: string, sourceVersion: string, records: readonly FileRecord[]): PreparedFile {
  return fileOf(catalogFileText({ source, sourceVersion, records }), source, sourceVersion, records.length);
}

// ── Clocks ───────────────────────────────────────────────────────────────

/** A clock that stands still: no turn of such a load ever ends by its time. */
const standingClock = (): number => 0;

/** A clock that is `stepMs` further every time it is read. */
function tickingClock(stepMs: number): () => number {
  let time = 0;
  return () => {
    time += stepMs;
    return time;
  };
}

/** Every turn is over at once: one piece of work, then a rest. */
const hurriedClock = (): (() => number) => tickingClock(1000);

function load(file: LoadInput, extra: Partial<LoadInput> = {}): Promise<LoadResult> {
  return loadBundledCatalog({ manifest: file.manifest, readFile: file.readFile, now: standingClock, ...extra });
}

// ── What the database holds ──────────────────────────────────────────────

function countOf(source: string): number {
  return (sqlite.prepare('SELECT count(*) AS n FROM medicine_catalog WHERE source = ?').get(source) as { n: number }).n;
}

function brandsOf(source: string): string[] {
  const rows = sqlite.prepare('SELECT brand_name FROM medicine_catalog WHERE source = ?').all(source) as StoredRow[];
  return rows.map((row) => String(row.brand_name)).sort();
}

/** Every row of a source, with every value it holds. */
function rowsOf(source: string): StoredRow[] {
  return sqlite.prepare('SELECT * FROM medicine_catalog WHERE source = ? ORDER BY id').all(source) as StoredRow[];
}

function storedRow(brandName: string): StoredRow | undefined {
  return sqlite.prepare('SELECT * FROM medicine_catalog WHERE brand_name = ?').get(brandName) as StoredRow | undefined;
}

function ledgerOf(file: LoadInput): StoredRow | undefined {
  return sqlite
    .prepare('SELECT * FROM medicine_catalog_imports WHERE file_checksum = ?')
    .get(file.manifest.sha256) as StoredRow | undefined;
}

/** The row the ledger says the load has come to; no row of the ledger yet is no row in. */
function placeOf(file: LoadInput): number {
  return Number(ledgerOf(file)?.row_count ?? 0);
}

/** How the search index is set to merge its pieces by itself: 0 is "not at all". */
function automergeOfTheIndex(): unknown {
  const setting = sqlite
    .prepare(`SELECT v FROM medicine_catalog_fts_config WHERE k = 'automerge'`)
    .get() as { v: unknown } | undefined;
  return setting?.v;
}

function piecesOfTheIndex(): number {
  return (sqlite.prepare('SELECT count(DISTINCT segid) AS n FROM medicine_catalog_fts_idx').get() as { n: number }).n;
}

function checkTheIndex(): void {
  sqlite.exec(`INSERT INTO medicine_catalog_fts(medicine_catalog_fts, rank) VALUES('integrity-check', 1)`);
}

/** SQLite's count of every row it has changed on this connection. */
function totalChanges(): number {
  return (sqlite.prepare('SELECT total_changes() AS n').get() as { n: number }).n;
}

async function namesFound(typed: string): Promise<string[]> {
  return (await searchCatalog(typed)).map((row) => row.name);
}

// ── What the loader asks of SQLite ───────────────────────────────────────

interface Ran {
  sql: string;
  /** By how much SQLite's count of changes grew while the statement ran. */
  grew: number;
  insideATransaction: boolean;
  /** For a statement that answers with rows: were they all read? One that was not stays open. */
  readToItsEnd: boolean;
}

interface Watch {
  /** The text of every statement that was prepared, in that order. */
  prepared: string[];
  /** Every run of a prepared statement, in that order. */
  ran: Ran[];
  /** The text of all that SQLite was handed to run, prepared or not, in that order. */
  asked: string[];
}

type Fault = 'prepare' | 'run';

const answersWithRows = (sql: string): boolean => /^\s*(select|pragma|with)\b/i.test(sql);

/**
 * Runs `work` and notes every statement it prepares and runs; `work` may look
 * at the notes while it runs. A statement that `faultOf` names fails where it
 * says, as SQLite would.
 */
async function watching<T>(
  work: (seen: Watch) => Promise<T>,
  faultOf: (sql: string) => Fault | null = () => null,
): Promise<{ answer: T; watch: Watch }> {
  const watch: Watch = { prepared: [], ran: [], asked: [] };
  const prepare = adapter.prepareSync.bind(adapter);
  const execute = adapter.execSync.bind(adapter);
  const executeSpy = vi.spyOn(adapter, 'execSync').mockImplementation((sql: string): void => {
    watch.asked.push(sql);
    execute(sql);
  });
  const spy = vi.spyOn(adapter, 'prepareSync').mockImplementation((sql: string): Statement => {
    watch.prepared.push(sql);
    const fault = faultOf(sql);
    if (fault === 'prepare') throw new Error('database table is locked');
    const statement = prepare(sql);
    const noted = <R extends { getAllSync: () => unknown[] }>(run: () => R): R => {
      const insideATransaction = sqlite.isTransaction;
      const before = totalChanges();
      if (fault === 'run') throw new Error('database table is locked');
      watch.asked.push(sql);
      const result = run();
      const ran: Ran = { sql, grew: totalChanges() - before, insideATransaction, readToItsEnd: !answersWithRows(sql) };
      watch.ran.push(ran);
      const readAll = result.getAllSync;
      result.getAllSync = () => {
        ran.readToItsEnd = true;
        return readAll();
      };
      return result;
    };
    return {
      executeSync: (params) => noted(() => statement.executeSync(params)),
      executeForRawResultSync: (params) => noted(() => statement.executeForRawResultSync(params)),
    };
  });
  try {
    return { answer: await work(watch), watch };
  } finally {
    spy.mockRestore();
    executeSpy.mockRestore();
  }
}

const COLUMNS_OF_A_ROW = Object.keys(getTableColumns(schema.medicineCatalog)).length;

const storesRows = (sql: string): boolean => /^insert into "medicine_catalog" /.test(sql);
const movesThePlace = (sql: string): boolean =>
  /^update "medicine_catalog_imports" set "row_count" = \?, "imported_rows" = \? where /.test(sql);
const mergesTheIndex = (sql: string): boolean => /'merge'/.test(sql);
const isACheckpoint = (sql: string): boolean => /wal_checkpoint/i.test(sql);
const removesRows = (sql: string): boolean => /^delete from "medicine_catalog" /.test(sql);
/** One window of the pass that the last step makes over the table: the rows after a row number. */
const isAWindowOfThePass = (sql: string): boolean => /^\s*select\b[\s\S]*\browid\s*>/i.test(sql);

/** What SQLite would do for a statement, step by step. */
function planOf(sql: string): string[] {
  return (sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((step) => step.detail);
}

/** The statements of each transaction that ended in a commit, in the order the transactions ran. */
function transactionsOf(watch: Watch): Ran[][] {
  const transactions: Ran[][] = [];
  let open: Ran[] | null = null;
  for (const ran of watch.ran) {
    if (/^begin\b/i.test(ran.sql)) open = [];
    else if (/^commit\b/i.test(ran.sql)) {
      if (open) transactions.push(open);
      open = null;
    } else open?.push(ran);
  }
  return transactions;
}

/** How many rows one run of a row statement stores: it binds one value for each column of each row. */
function rowsOfAStatement(sql: string): number {
  return (sql.match(/\?/g) ?? []).length / COLUMNS_OF_A_ROW;
}

/** The sizes of the row statements that were prepared, smallest first. */
function sizesOfRowStatements(watch: Watch): number[] {
  return watch.prepared.filter(storesRows).map(rowsOfAStatement).sort((a, b) => a - b);
}

function runsOfSize(watch: Watch, size: number): number {
  return watch.ran.filter((ran) => storesRows(ran.sql) && rowsOfAStatement(ran.sql) === size).length;
}

/** The columns a row statement writes again when the product is there already. */
function columnsWrittenAgain(sql: string): string[] {
  const again = sql.split(' do update set ')[1] ?? '';
  return [...again.matchAll(/"(\w+)" = /g)].map((match) => String(match[1])).sort();
}

describe('The turns of a load of the catalogue file', () => {
  describe('a load of 2,003 rows on a phone whose clock moves', () => {
    // The clock is 5 ms further every time it is read: a turn is over after a
    // few statements, long before 200 rows are in.
    const ROWS = 2003;
    const file = prepared('turns-clock', '1', madeUp('Quvera', 1, ROWS));
    const atPauses: { stored: number; place: number; automerge: unknown }[] = [];
    let watch: Watch = { prepared: [], ran: [], asked: [] };
    let result: LoadResult | undefined;

    beforeAll(async () => {
      const watched = await watching(() =>
        load(file, {
          now: tickingClock(5),
          pause: () => {
            atPauses.push({ stored: countOf('turns-clock'), place: placeOf(file), automerge: automergeOfTheIndex() });
            return Promise.resolve();
          },
        }),
      );
      result = watched.answer;
      watch = watched.watch;
    });

    it('stores every row', () => {
      expect(result).toEqual({ status: 'loaded', rows: ROWS, resumedFrom: 0 });
      expect(countOf('turns-clock')).toBe(ROWS);
    });

    it('ends a turn when its time is used, long before 200 rows are in', () => {
      const rowsOfATurn = atPauses.map((pause, index) => pause.stored - (atPauses[index - 1]?.stored ?? 0));

      expect(Math.max(...rowsOfATurn)).toBeGreaterThan(0);
      expect(Math.max(...rowsOfATurn)).toBeLessThan(100);
    });

    it('holds, at every pause, exactly the rows its ledger says', () => {
      expect(atPauses.length).toBeGreaterThan(20);
      for (const pause of atPauses) expect(pause.stored).toBe(pause.place);
    });

    it('prepares one statement for several rows and one for a single row, however many rows go in', () => {
      const sizes = sizesOfRowStatements(watch);
      const several = sizes[1] ?? 0;

      expect(sizes).toHaveLength(2);
      expect(sizes[0]).toBe(1);
      expect(several).toBeGreaterThan(1);
      // The rows go in several at a time; only the last few go in alone.
      expect(runsOfSize(watch, several)).toBe(Math.floor(ROWS / several));
      expect(runsOfSize(watch, 1)).toBe(ROWS % several);
    });

    it('prepares the statement that moves its place in the ledger once, and runs it in every turn that stored rows', () => {
      const turnsThatStoredRows = new Set(atPauses.map((pause) => pause.stored).filter((stored) => stored > 0)).size;

      expect(watch.prepared.filter(movesThePlace)).toHaveLength(1);
      expect(watch.ran.filter((ran) => movesThePlace(ran.sql))).toHaveLength(turnsThatStoredRows);
    });

    it('takes the merging of the search index over while it writes, and gives it back at the end', () => {
      const whileItWrote = atPauses.filter((pause) => pause.stored > 0);

      expect(whileItWrote.length).toBeGreaterThan(0);
      for (const pause of whileItWrote) expect(pause.automerge).toBe(0);
      // 4 is what SQLite sets for an index nobody has set.
      expect(automergeOfTheIndex()).toBe(4);
    });

    it('tells the index once that the load does its merging, and once that the merging is its own again', () => {
      const told = watch.asked
        .map((sql) => /'automerge',\s*(\d+)\)/.exec(sql)?.[1])
        .filter((value) => value !== undefined)
        .map(Number);

      expect(told).toEqual([0, 4]);
    });

    it('merges the index itself, a few pages at a time, after every few statements', () => {
      const merge = watch.prepared.filter(mergesTheIndex);
      const pages = Number(/'merge',\s*(\d+)\)/.exec(merge[0] ?? '')?.[1]);
      // How many row statements ran before each round of merges.
      const beforeARound: number[] = [];
      let sinceAMerge = 0;
      for (const ran of watch.ran) {
        if (mergesTheIndex(ran.sql) && sinceAMerge > 0) {
          beforeARound.push(sinceAMerge);
          sinceAMerge = 0;
        }
        if (storesRows(ran.sql)) sinceAMerge += 1;
      }

      expect(merge).toHaveLength(1);
      expect(pages).toBeGreaterThanOrEqual(1);
      expect(pages).toBeLessThanOrEqual(16);
      expect(beforeARound.length).toBeGreaterThan(10);
      // Not after every statement: a merge makes the index write what it still
      // holds in memory as a piece of its own. And not so seldom that the pieces pile up.
      expect(Math.min(...beforeARound)).toBeGreaterThan(1);
      expect(Math.max(...beforeARound)).toBeLessThanOrEqual(8);
      // What went in after the last round is less than a round.
      expect(sinceAMerge).toBeLessThan(Math.max(...beforeARound));
    });

    it('goes on merging until a merge finds nothing left to do, and only then stores rows again', () => {
      const work = watch.ran.filter((ran) => storesRows(ran.sql) || mergesTheIndex(ran.sql));
      const merges = work
        .map((ran, index) => ({ ran, next: work[index + 1] }))
        .filter(({ ran }) => mergesTheIndex(ran.sql));

      expect(merges.length).toBeGreaterThan(10);
      for (const { ran, next } of merges) {
        // SQLite's own way to tell: a merge that did something changes at least two rows.
        const foundNothing = ran.grew < 2;
        const wasTheLastOfItsRound = next === undefined || storesRows(next.sql);
        expect(foundNothing).toBe(wasTheLastOfItsRound);
      }
    });

    it('reads every answer of SQLite to its end, so that no statement stays open between two turns', () => {
      const answers = watch.ran.filter((ran) => answersWithRows(ran.sql));

      expect(answers.length).toBeGreaterThan(0);
      expect(answers.filter((ran) => !ran.readToItsEnd)).toEqual([]);
    });

    it('leaves a search index that is whole, and in a few pieces', () => {
      expect(checkTheIndex).not.toThrow();
      expect(piecesOfTheIndex()).toBeLessThanOrEqual(12);
    });

    it('finds a row that went in together with others, and one that went in alone', async () => {
      expect(await namesFound('Quvera 1500')).toContain('Quvera 1500');
      expect(await namesFound(`Quvera ${ROWS}`)).toContain(`Quvera ${ROWS}`);
    });
  });

  describe('a file of 17 products that differ in every value', () => {
    const older = prepared('turns-rows', '1', unlikeEachOther('Ruvolan', 17, ''));
    const newer = prepared('turns-rows', '2', unlikeEachOther('Ruvolan', 17, ' Forte'));

    /** What the catalogue must hold for every row line of `file`, by the brand of the row. */
    function expectEveryRowAsItsLineGivesIt(file: PreparedFile, madeAt: unknown, writtenAt: unknown): void {
      const rowLines = file.text.split('\n').slice(1, -1);
      expect(rowLines).toHaveLength(17);
      for (const line of rowLines) {
        // The nine values of a row line are read by position, as the file format has them.
        const [id, brandName, genericName, manufacturer, strength, dosageForm, packSize, searchKey, rowChecksum] =
          JSON.parse(line) as unknown[];
        expect(storedRow(String(brandName))).toEqual({
          id,
          brand_name: brandName,
          brand_name_bn: null,
          generic_name: genericName,
          generic_name_bn: null,
          manufacturer,
          manufacturer_bn: null,
          strength,
          dosage_form: dosageForm,
          pack_size: packSize,
          search_key: searchKey,
          source: file.manifest.source,
          source_version: file.manifest.sourceVersion,
          row_checksum: rowChecksum,
          created_at: madeAt,
          updated_at: writtenAt,
        });
      }
    }

    it('stores each row as its line gives it, whether it went in with others or alone', async () => {
      const { answer, watch } = await watching(() => load(older));
      const several = sizesOfRowStatements(watch)[1] ?? 0;
      const began = ledgerOf(older)?.started_at;

      expect(answer).toEqual({ status: 'loaded', rows: 17, resumedFrom: 0 });
      // Some of the 17 went in several at a time and the rest one by one.
      expect(several).toBeGreaterThan(1);
      expect(runsOfSize(watch, several)).toBe(Math.floor(17 / several));
      expect(runsOfSize(watch, 1)).toBe(17 % several);
      expect(began).toEqual(expect.any(String));
      expectEveryRowAsItsLineGivesIt(older, began, began);
    });

    it('writes each of them again as a newer file gives it, and keeps the time a row was made', async () => {
      const firstBegan = ledgerOf(older)?.started_at;

      const answer = await load(newer);
      const secondBegan = ledgerOf(newer)?.started_at;

      expect(answer).toEqual({ status: 'loaded', rows: 17, resumedFrom: 0 });
      expect(secondBegan).not.toBe(firstBegan);
      expect(countOf('turns-rows')).toBe(17);
      expectEveryRowAsItsLineGivesIt(newer, firstBegan, secondBegan);
    });

    it('writes the same columns again as the importer of the Owner does: every column but the id and the time a row was made', async () => {
      const columns = getTableColumns(schema.medicineCatalog);
      const everyOtherField = Object.keys(columns).filter((field) => field !== 'id' && field !== 'createdAt');
      const everyOtherColumn = Object.entries(columns)
        .filter(([field]) => everyOtherField.includes(field))
        .map(([, column]) => column.name)
        .sort();
      const line = prepared('turns-columns', '1', madeUp('Selvar', 100, 100)).text.split('\n')[1] ?? '';
      const row = readCatalogFileRow(line);
      const time = '2027-02-01T10:00:00.000Z';

      expect(importer.CATALOG_FIELDS_WRITTEN_AGAIN).toBeDefined();
      expect([...(importer.CATALOG_FIELDS_WRITTEN_AGAIN ?? [])].sort()).toEqual([...everyOtherField].sort());
      expect(row).not.toBeNull();
      if (!row) return;

      // What each of the two tells SQLite to write again for a product that is there already.
      const ofTheLoader = (await watching(() => load(prepared('turns-columns', '1', madeUp('Selvar', 1, 9))))).watch;
      const ofTheImporter = (
        await watching(() => {
          importer.upsertCatalogRows(db, [
            { ...row, source: 'turns-columns-import', sourceVersion: '1', createdAt: time, updatedAt: time },
          ]);
          return Promise.resolve();
        })
      ).watch;

      const statements = [...ofTheLoader.prepared, ...ofTheImporter.prepared].filter(storesRows);
      expect(ofTheLoader.prepared.filter(storesRows).length).toBeGreaterThan(0);
      expect(ofTheImporter.prepared.filter(storesRows)).toHaveLength(1);
      for (const sql of statements) expect(columnsWrittenAgain(sql)).toEqual(everyOtherColumn);
    });
  });

  describe('a load of 200 rows on a phone whose clock says that every turn is over at once', () => {
    const file = prepared('turns-hurried', '1', madeUp('Morlix', 1, 200));
    const places: number[] = [];
    const progress: number[][] = [];
    let everyPauseAgreed = true;
    let watch: Watch = { prepared: [], ran: [], asked: [] };
    let result: LoadResult | undefined;

    beforeAll(async () => {
      const watched = await watching(() =>
        load(file, {
          now: hurriedClock(),
          onProgress: (rowsIn, rowsInAll) => progress.push([rowsIn, rowsInAll]),
          pause: () => {
            const stored = countOf('turns-hurried');
            if (stored !== placeOf(file)) everyPauseAgreed = false;
            // The pauses before the first row are those of the look at the file.
            if (stored > 0) places.push(stored);
            return Promise.resolve();
          },
        }),
      );
      result = watched.answer;
      watch = watched.watch;
    });

    it('stores every row, a piece of work at a time', () => {
      expect(result).toEqual({ status: 'loaded', rows: 200, resumedFrom: 0 });
      expect(new Set(places).size).toBeGreaterThanOrEqual(10);
      expect([...places].sort((a, b) => a - b)).toEqual(places);
      expect(everyPauseAgreed).toBe(true);
    });

    it('gives a merge that its turn had no time for a turn of its own, before more rows go in', () => {
      // A turn is a transaction. (A place seen at two pauses would not say it:
      // a load also rests twice at one place when it has SQLite clear its log.)
      const turns = transactionsOf(watch);
      const storedRows = (turn: Ran[]): boolean => turn.some((ran) => storesRows(ran.sql));
      const onlyMerged = turns.findIndex((turn) => turn.some((ran) => mergesTheIndex(ran.sql)) && !storedRows(turn));

      expect(onlyMerged).toBeGreaterThan(0);
      expect(turns.slice(0, onlyMerged).some(storedRows)).toBe(true);
      expect(turns.slice(onlyMerged + 1).some(storedRows)).toBe(true);
    });

    it('says how far it is once for every turn that stored rows, and not for a turn that only merged', () => {
      expect(progress.map(([rowsIn]) => rowsIn)).toEqual([...new Set(places)]);
      expect(new Set(progress.map(([, rowsInAll]) => rowsInAll))).toEqual(new Set([200]));
    });

    it('moves its place in the ledger in a turn that stored rows, and not in one that only merged', () => {
      expect(watch.ran.filter((ran) => movesThePlace(ran.sql))).toHaveLength(new Set(places).size);
    });

    it('leaves a search index that is whole, with its own merging back', async () => {
      expect(checkTheIndex).not.toThrow();
      expect(automergeOfTheIndex()).toBe(4);
      expect(await namesFound('Morlix 200')).toContain('Morlix 200');
    });
  });

  describe('the work of a load before its first row, on a phone whose clock says that every turn is over at once', () => {
    /** The statements a load makes once, for all its turns: those that store rows, the merge, the one that moves its place. */
    const isOfTheTurns = (sql: string): boolean => storesRows(sql) || mergesTheIndex(sql) || movesThePlace(sql);

    it('gives way once the ledger says that the load has begun, and once more when its statements are made', async () => {
      const file = prepared('turns-first', '1', madeUp('Nolvara', 1, 40));
      const atRests: { ledger: unknown; statementsMade: number; stored: number }[] = [];

      const { answer, watch } = await watching((seen) =>
        load(file, {
          now: hurriedClock(),
          pause: () => {
            atRests.push({
              ledger: ledgerOf(file)?.status,
              statementsMade: seen.prepared.filter(isOfTheTurns).length,
              stored: countOf('turns-first'),
            });
            return Promise.resolve();
          },
        }),
      );
      const statementsOfTheTurns = watch.prepared.filter(isOfTheTurns).length;
      // While the file is looked at, the ledger has no row of it yet.
      const beforeTheFirstRow = atRests.filter((rest) => rest.ledger === 'running' && rest.stored === 0);

      expect(answer).toEqual({ status: 'loaded', rows: 40, resumedFrom: 0 });
      expect(statementsOfTheTurns).toBeGreaterThan(2);
      // The write that begins a load, the making of its statements and its
      // first turn of rows are three pieces of work, not one: whatever waited
      // through one of them goes before the next.
      expect(beforeTheFirstRow).toEqual([
        { ledger: 'running', statementsMade: 0, stored: 0 },
        { ledger: 'running', statementsMade: statementsOfTheTurns, stored: 0 },
      ]);
    });

    it.each([
      ['the ledger says that the load has begun', 'Nelmora', false],
      ['its statements are made', 'Orvanta', true],
    ] as const)(
      'tells the ledger why it stopped when the rest it takes once %s fails, and loads the file the time after',
      async (_when, brand, theStatementsAreMade) => {
        const source = `turns-first-${brand}`;
        const file = prepared(source, '1', madeUp(brand, 1, 40));
        let asked: string[] = [];

        const stoppedLoad = watching((seen) => {
          asked = seen.asked;
          return load(file, {
            now: hurriedClock(),
            pause: () => {
              const hasBegun = ledgerOf(file)?.status === 'running';
              const isThatRest = hasBegun && seen.prepared.some(isOfTheTurns) === theStatementsAreMade;
              return isThatRest ? Promise.reject(new Error('stopped')) : Promise.resolve();
            },
          });
        });

        await expect(stoppedLoad).rejects.toThrow('stopped');
        // No row is in, and the index was not told that the load does its merging.
        expect(countOf(source)).toBe(0);
        expect(asked.filter((sql) => /'automerge'/.test(sql))).toEqual([]);
        expect(ledgerOf(file)).toMatchObject({ status: 'failed', row_count: 0, imported_rows: 0, error: 'stopped' });

        expect(await load(file)).toEqual({ status: 'loaded', rows: 40, resumedFrom: 0 });
        expect(countOf(source)).toBe(40);
      },
    );
  });

  describe('a load that is stopped between two turns, in the middle of the file', () => {
    const file = prepared('turns-stop', '1', madeUp('Brivan', 1, 500));
    let placeWhenStopped = 0;

    it('holds exactly the rows its ledger says, and the ledger says why it stopped', async () => {
      let pausesSinceTheFirstRow = 0;
      const stoppedAtTheSeventh = (): Promise<void> => {
        if (countOf('turns-stop') === 0) return Promise.resolve();
        pausesSinceTheFirstRow += 1;
        return pausesSinceTheFirstRow === 7 ? Promise.reject(new Error('stopped')) : Promise.resolve();
      };

      await expect(load(file, { now: tickingClock(5), pause: stoppedAtTheSeventh })).rejects.toThrow('stopped');

      placeWhenStopped = countOf('turns-stop');
      expect(placeWhenStopped).toBeGreaterThan(0);
      expect(placeWhenStopped).toBeLessThan(200);
      expect(ledgerOf(file)).toMatchObject({
        status: 'failed',
        row_count: placeWhenStopped,
        imported_rows: placeWhenStopped,
        error: 'stopped',
      });
    });

    it('goes on from that row the next time: no row is lost, doubled or written a second time', async () => {
      // A mark that a second write of the first rows would wipe out.
      sqlite.exec(`UPDATE medicine_catalog SET pack_size = 'kept' WHERE brand_name = 'Brivan 1'`);

      const result = await load(file, { now: tickingClock(5) });

      expect(result).toEqual({ status: 'loaded', rows: 500, resumedFrom: placeWhenStopped });
      expect(brandsOf('turns-stop')).toEqual(madeUp('Brivan', 1, 500).map((record) => record.brandName).sort());
      expect(storedRow('Brivan 1')?.pack_size).toBe('kept');
      expect(ledgerOf(file)).toMatchObject({ status: 'completed', row_count: 500, imported_rows: 500, error: null });
    });

    it('leaves a search index that is whole, with its own merging back', async () => {
      expect(checkTheIndex).not.toThrow();
      expect(automergeOfTheIndex()).toBe(4);
      expect(await namesFound('Brivan 500')).toContain('Brivan 500');
    });
  });

  describe('a file with a line that is not a row, met by a turn that has stored rows', () => {
    // Line 61 is the 61st row. The look at the file before the first write
    // takes 25 rows of 100, and the 61st is not one of them.
    const good = prepared('turns-badrow', '1', madeUp('Gomira', 1, 100));
    const damaged = fileOf(
      good.text.split('\n').map((line, index) => (index === 61 ? '["not","a","row"]' : line)).join('\n'),
      'turns-badrow',
      '1',
      100,
    );

    it('takes the turn that met it back whole, and keeps the rows of the turn before it', async () => {
      // The clock stands still, but for one jump once 16 rows are in: the first
      // turn ends there. The second goes on, statement after statement, until
      // it meets the line.
      let jumped = false;
      const jumpsOnce = (): number => {
        if (countOf('turns-badrow') >= 16) jumped = true;
        return jumped ? 1000 : 0;
      };
      let afterTheFirstTurn = 0;

      const { answer, watch } = await watching(() =>
        load(damaged, {
          now: jumpsOnce,
          pause: () => {
            if (afterTheFirstTurn === 0) afterTheFirstTurn = countOf('turns-badrow');
            return Promise.resolve();
          },
        }),
      );
      const stored = countOf('turns-badrow');
      const rowsThatStatementsStored = watch.ran
        .filter((ran) => storesRows(ran.sql))
        .reduce((sum, ran) => sum + rowsOfAStatement(ran.sql), 0);

      expect(answer).toEqual({ status: 'refused', reason: 'row' });
      expect(afterTheFirstTurn).toBeGreaterThanOrEqual(16);
      expect(afterTheFirstTurn).toBeLessThan(60);
      // The second turn had stored rows of its own when it met the line, and none of them is in.
      expect(rowsThatStatementsStored).toBeGreaterThan(afterTheFirstTurn);
      expect(stored).toBe(afterTheFirstTurn);
      expect(ledgerOf(damaged)).toMatchObject({ status: 'failed', row_count: stored, imported_rows: stored });
      expect(String(ledgerOf(damaged)?.error)).toContain('61');
    });
  });

  describe('a load of 450 rows on a phone whose clock stands still', () => {
    it('asks SQLite to clear its log in a turn of its own: a rest before it and a rest after it, and no transaction open', async () => {
      const file = prepared('turns-log', '1', madeUp('Halvek', 1, 450));
      const atPauses: { place: number; logCleared: number }[] = [];

      const { answer, watch } = await watching((seen) =>
        load(file, {
          pause: () => {
            atPauses.push({
              place: placeOf(file),
              logCleared: seen.ran.filter((ran) => isACheckpoint(ran.sql)).length,
            });
            return Promise.resolve();
          },
        }),
      );
      const checkpoints = watch.ran.filter((ran) => isACheckpoint(ran.sql));

      expect(answer).toEqual({ status: 'loaded', rows: 450, resumedFrom: 0 });
      expect(watch.prepared.filter(isACheckpoint)).toEqual(['PRAGMA wal_checkpoint(PASSIVE)']);
      expect(checkpoints.map((ran) => ran.insideATransaction)).toEqual([false, false]);
      // What it answers is read to its end: a statement left open would itself stand in the way next time.
      expect(checkpoints.map((ran) => ran.readToItsEnd)).toEqual([true, true]);
      // Two turns of 200 rows and one of 50. The log is cleared after each of the first two.
      expect(atPauses).toEqual([
        { place: 200, logCleared: 0 },
        { place: 200, logCleared: 1 },
        { place: 400, logCleared: 1 },
        { place: 400, logCleared: 2 },
        { place: 450, logCleared: 2 },
      ]);
    });

    it.each(['prepare', 'run'] as const)(
      'goes on when SQLite will not clear its log (the %s fails): the rows matter, the log can wait',
      async (fault) => {
        const file = prepared(`turns-log-${fault}`, '1', madeUp(`Tibrex${fault}`, 1, 450));

        const { answer, watch } = await watching(() => load(file), (sql) => (isACheckpoint(sql) ? fault : null));

        expect(answer).toEqual({ status: 'loaded', rows: 450, resumedFrom: 0 });
        expect(countOf(`turns-log-${fault}`)).toBe(450);
        // It was asked, it failed, and nothing of it ran.
        expect(watch.prepared.filter(isACheckpoint).length).toBeGreaterThan(0);
        expect(watch.ran.filter((ran) => isACheckpoint(ran.sql))).toEqual([]);
      },
    );
  });

  describe('a file whose last rows are the ones after which the index is merged', () => {
    // How many rows a statement stores, and after how many statements the
    // index is merged, is the loader's to choose: a load is watched first.
    let rowsOfARound = 0;

    beforeAll(async () => {
      const { watch } = await watching(() => load(prepared('turns-round-probe', '1', madeUp('Ostrel', 1, 400))));
      const several = sizesOfRowStatements(watch)[1] ?? 0;
      const firstMerge = watch.ran.findIndex((ran) => mergesTheIndex(ran.sql));
      const statementsBeforeIt = watch.ran.slice(0, Math.max(firstMerge, 0)).filter((ran) => storesRows(ran.sql));
      rowsOfARound = several * statementsBeforeIt.length;
    });

    /** The last thing a load did to the catalogue or its index: a row statement, or a merge. */
    function lastWorkOf(watch: Watch): Ran | undefined {
      const work = watch.ran.filter((ran) => storesRows(ran.sql) || mergesTheIndex(ran.sql));
      return work[work.length - 1];
    }

    it('merges in the turn that stored them when that turn has the time, and asks the file for no row past its last', async () => {
      const rows = rowsOfARound * 2;
      expect(rows).toBeGreaterThan(2);

      const { answer, watch } = await watching(() => load(prepared('turns-round-still', '1', madeUp('Pelvor', 1, rows))));

      expect(answer).toEqual({ status: 'loaded', rows, resumedFrom: 0 });
      // The last thing done is a merge that found nothing left to do.
      expect(mergesTheIndex(lastWorkOf(watch)?.sql ?? '')).toBe(true);
      expect(lastWorkOf(watch)?.grew).toBeLessThan(2);
    });

    it('gives the merge turns of its own after the last rows when the turn that stored them has no time left', async () => {
      const rows = rowsOfARound * 2;
      expect(rows).toBeGreaterThan(2);
      let restsAfterTheLastRow = 0;

      const { answer, watch } = await watching((seen) =>
        load(prepared('turns-round-hurried', '1', madeUp('Quenta', 1, rows)), {
          now: hurriedClock(),
          pause: () => {
            // The pass over the table, which comes after the last merge, rests too: those rests are not these.
            const thePassHasBegun = seen.ran.some((ran) => isAWindowOfThePass(ran.sql));
            if (countOf('turns-round-hurried') === rows && !thePassHasBegun) restsAfterTheLastRow += 1;
            return Promise.resolve();
          },
        }),
      );

      expect(answer).toEqual({ status: 'loaded', rows, resumedFrom: 0 });
      expect(mergesTheIndex(lastWorkOf(watch)?.sql ?? '')).toBe(true);
      expect(lastWorkOf(watch)?.grew).toBeLessThan(2);
      // A rest after the turn of the last rows, and one after every turn that only merged.
      expect(restsAfterTheLastRow).toBeGreaterThan(1);
      expect(automergeOfTheIndex()).toBe(4);
    });

    it('gives the merge turns of its own after the last rows that went out, too, when the turn that took them out has no time left', async () => {
      // The newer file is one round of rows, and the older one leaves one round of rows
      // behind: the last statement that takes rows out is one after which the index is merged.
      const round = rowsOfARound;
      expect(round).toBeGreaterThan(1);
      await load(prepared('turns-round-out', '1', madeUp('Rivona', 1, round * 2)));

      const { answer, watch } = await watching(() =>
        load(prepared('turns-round-out', '2', madeUp('Rivona', round + 1, round * 2)), { now: hurriedClock() }),
      );
      const work = watch.ran.filter((ran) => storesRows(ran.sql) || removesRows(ran.sql) || mergesTheIndex(ran.sql));
      const lastRowsOut = work.map((ran) => removesRows(ran.sql)).lastIndexOf(true);
      const afterThem = work.slice(lastRowsOut + 1);

      expect(answer).toEqual({ status: 'loaded', rows: round, resumedFrom: 0 });
      expect(lastRowsOut).toBeGreaterThanOrEqual(0);
      // Merges follow, until one finds nothing left to do.
      expect(afterThem.length).toBeGreaterThan(0);
      expect(afterThem.filter((ran) => !mergesTheIndex(ran.sql))).toEqual([]);
      expect(afterThem[afterThem.length - 1]?.grew).toBeLessThan(2);
      expect(countOf('turns-round-out')).toBe(round);
      expect(automergeOfTheIndex()).toBe(4);
    });
  });

  describe('a turn that may hold fewer rows than one statement stores', () => {
    it('stores one statement all the same, so that a load always comes to its end', () => {
      const lines = prepared('turns-small', '1', madeUp('Nerivo', 1, 40)).text.split('\n').slice(1, -1);
      const time = '2027-02-01T10:00:00.000Z';
      const places: number[] = [];
      const writes = openCatalogWrites();
      let reached = 0;

      try {
        reached = writes.writeTurn({
          from: 0,
          end: 40,
          maxRows: 1,
          rowAt: (index) => {
            const row = readCatalogFileRow(lines[index] ?? '');
            if (!row) throw new Error(`line ${index} is not a row`);
            return { ...row, source: 'turns-small', sourceVersion: '1', createdAt: time, updatedAt: time };
          },
          keepPlace: (place) => {
            places.push(place);
          },
          // A clock that does not move: only the most rows of a turn can end it.
          turns: { due: () => false, rest: () => Promise.resolve() },
        });
      } finally {
        writes.giveMergingBack();
      }

      expect(reached).toBeGreaterThan(0);
      expect(reached).toBeLessThan(40);
      expect(countOf('turns-small')).toBe(reached);
      expect(places).toEqual([reached]);
    });
  });

  describe('a turn that takes rows out, handed the row numbers of rows that are not to go', () => {
    it('takes out only a row that is still of the source, and that the load of this time did not write', async () => {
      await load(prepared('turns-out', '1', madeUp('Raxim', 1, 10)));
      const time = '2027-03-01T10:00:00.000Z';
      // Two rows carry the time of the load that takes rows out, and two are another
      // source's by now: one of each among the rows that go in one statement, and one of
      // each among the rows that go one by one.
      sqlite.prepare(`UPDATE medicine_catalog SET updated_at = ? WHERE brand_name IN ('Raxim 2', 'Raxim 10')`).run(time);
      sqlite.prepare(`UPDATE medicine_catalog SET source = 'turns-out-other' WHERE brand_name IN ('Raxim 5', 'Raxim 9')`).run();
      const numbered = sqlite
        .prepare(`SELECT rowid AS at, brand_name FROM medicine_catalog WHERE brand_name LIKE 'Raxim %' ORDER BY rowid`)
        .all() as { at: number; brand_name: string }[];
      const writes = openCatalogWrites();
      let done = 0;

      const { watch } = await watching(() => {
        try {
          done = writes.removeTurn({
            rowNumbers: numbered.map((row) => row.at),
            from: 0,
            maxRows: 200,
            source: 'turns-out',
            stamp: time,
            turns: { due: () => false, rest: () => Promise.resolve() },
          });
        } finally {
          writes.giveMergingBack();
        }
        return Promise.resolve();
      });

      // The rows went in in the order of the file: the first statement was handed the
      // first eight, and the last two went one by one.
      expect(numbered.map((row) => row.brand_name)).toEqual(madeUp('Raxim', 1, 10).map((record) => record.brandName));
      expect(done).toBe(10);
      expect(watch.ran.filter((ran) => removesRows(ran.sql))).toHaveLength(3);
      expect(brandsOf('turns-out')).toEqual(['Raxim 10', 'Raxim 2']);
      expect(brandsOf('turns-out-other')).toEqual(['Raxim 5', 'Raxim 9']);
      expect(checkTheIndex).not.toThrow();
      expect(automergeOfTheIndex()).toBe(4);
    });
  });

  describe('a newer file of a source, on a phone whose clock moves', () => {
    // The older file holds the products 1 to 100 and the newer one 81 to 120:
    // eighty rows are left behind, twenty are in both, twenty are new.
    const older = prepared('turns-last', '1', madeUp('Velmar', 1, 100));
    const newer = prepared('turns-last', '2', madeUp('Velmar', 81, 120));
    const bystander = prepared('turns-last-other', '1', madeUp('Corvane', 1, 5));
    const atPauses: { held: number; aTransactionIsOpen: boolean }[] = [];
    let bystanderBefore = '';
    let foundBefore: string[] = [];
    let watch: Watch = { prepared: [], ran: [], asked: [] };
    let result: LoadResult | undefined;

    beforeAll(async () => {
      await load(older);
      await load(bystander);
      bystanderBefore = JSON.stringify(rowsOf('turns-last-other'));
      foundBefore = await namesFound('Velmar 12');
      const watched = await watching(() =>
        load(newer, {
          now: tickingClock(5),
          pause: () => {
            atPauses.push({ held: countOf('turns-last'), aTransactionIsOpen: sqlite.isTransaction });
            return Promise.resolve();
          },
        }),
      );
      result = watched.answer;
      watch = watched.watch;
    });

    it('holds the rows of the newer file and no other row of the source', () => {
      expect(result).toEqual({ status: 'loaded', rows: 40, resumedFrom: 0 });
      expect(brandsOf('turns-last')).toEqual(madeUp('Velmar', 81, 120).map((record) => record.brandName).sort());
      expect(new Set(rowsOf('turns-last').map((row) => row.source_version))).toEqual(new Set(['2']));
    });

    it('takes the rows the older file left out over several turns, and rests with no transaction open', () => {
      // 120 rows once the newer file is in (its own 40 and the 80 left behind), 40 at the end.
      const held = atPauses.map((pause) => pause.held);
      const sinceTheNewerFileWasIn = held.slice(Math.max(held.indexOf(120), 0));
      const whileTheyWentOut = new Set(sinceTheNewerFileWasIn.filter((count) => count < 120 && count > 40));

      expect(Math.max(...held)).toBe(120);
      expect(whileTheyWentOut.size).toBeGreaterThanOrEqual(2);
      expect(atPauses.filter((pause) => pause.aTransactionIsOpen)).toEqual([]);
    });

    it('takes them out a few rows a statement, with statements it prepares once, each run inside a transaction', () => {
      const removals = watch.ran.filter((ran) => removesRows(ran.sql));

      expect(watch.prepared.filter(removesRows).length).toBeGreaterThan(0);
      expect(watch.prepared.filter(removesRows).length).toBeLessThanOrEqual(2);
      // Eighty rows are not one statement.
      expect(removals.length).toBeGreaterThan(4);
      expect(removals.filter((ran) => !ran.insideATransaction)).toEqual([]);
    });

    it('merges the index while the rows go out, and gives it its own merging back at the end', () => {
      const firstRemoval = watch.ran.findIndex((ran) => removesRows(ran.sql));
      const mergesAfterIt = watch.ran.slice(Math.max(firstRemoval, 0)).filter((ran) => mergesTheIndex(ran.sql));

      expect(firstRemoval).toBeGreaterThanOrEqual(0);
      expect(mergesAfterIt.length).toBeGreaterThan(0);
      expect(checkTheIndex).not.toThrow();
      expect(automergeOfTheIndex()).toBe(4);
    });

    it('counts the rows of the source, gives the index its merging back and says "complete" in one last transaction', () => {
      const lastBegin = watch.asked.map((sql) => /^begin\b/i.test(sql)).lastIndexOf(true);
      const lastTransaction = watch.asked.slice(Math.max(lastBegin, 0));
      const saysComplete = /^update "medicine_catalog_imports" set "status" = \?, "finished_at" = \? where /;

      expect(lastBegin).toBeGreaterThanOrEqual(0);
      // Nothing is asked of SQLite after its commit.
      expect(lastTransaction[lastTransaction.length - 1]).toMatch(/^commit\b/i);
      expect(lastTransaction.filter((sql) => /^select count\(\*\) from "medicine_catalog" /.test(sql))).toHaveLength(1);
      expect(lastTransaction.filter((sql) => /'automerge', 4\)/.test(sql))).toHaveLength(1);
      expect(lastTransaction.filter((sql) => saysComplete.test(sql))).toHaveLength(1);
      expect(watch.asked.filter((sql) => saysComplete.test(sql))).toHaveLength(1);
      // No row goes in or out in it.
      expect(lastTransaction.filter((sql) => storesRows(sql) || removesRows(sql))).toEqual([]);
    });

    it('leaves the rows of another source as they were', () => {
      expect(rowsOf('turns-last-other')).toHaveLength(5);
      expect(JSON.stringify(rowsOf('turns-last-other'))).toBe(bystanderBefore);
    });

    it('no longer finds a product that went out, and finds one that stayed', async () => {
      expect(foundBefore).toContain('Velmar 12');
      expect(await namesFound('Velmar 12')).not.toContain('Velmar 12');
      expect(await namesFound('Velmar 117')).toContain('Velmar 117');
    });
  });

  describe('the pass over the table before a load is called complete', () => {
    it('reads the table a window of rows at a time, by row number, and rests more than once for 2,000 rows', async () => {
      const file = prepared('turns-pass', '1', madeUp('Dexira', 1, 2000));
      const windowsAtEachRest: number[] = [];

      const { answer, watch } = await watching((seen) =>
        load(file, {
          now: tickingClock(5),
          pause: () => {
            windowsAtEachRest.push(seen.ran.filter((ran) => isAWindowOfThePass(ran.sql)).length);
            return Promise.resolve();
          },
        }),
      );
      const windows = watch.ran.filter((ran) => isAWindowOfThePass(ran.sql));
      const asked = watch.prepared.filter(isAWindowOfThePass);
      // A rest between two windows: some of the table is read by then, and some is not.
      const restsInsideThePass = windowsAtEachRest.filter((read) => read > 0 && read < windows.length).length;

      expect(answer).toEqual({ status: 'loaded', rows: 2000, resumedFrom: 0 });
      expect(asked).toHaveLength(1);
      // A window begins after the row number the one before it ended at: no row is read twice.
      expect(planOf(asked[0] ?? 'SELECT 1').filter((detail) => /\bmedicine_catalog\b/.test(detail))).toEqual([
        expect.stringMatching(/USING INTEGER PRIMARY KEY \(rowid>\?\)/),
      ]);
      expect(windows.length).toBeGreaterThan(4);
      expect(restsInsideThePass).toBeGreaterThan(1);
      expect(windows.filter((ran) => !ran.readToItsEnd)).toEqual([]);
      expect(windows.filter((ran) => ran.insideATransaction)).toEqual([]);
    });

    it('rests after its last window when the time of a turn is used: the transaction that ends the load is not work of that turn', async () => {
      const file = prepared('turns-pass-end', '1', madeUp('Wexlar', 1, 20));
      const windowsAtEachRest: number[] = [];

      const { answer, watch } = await watching((seen) =>
        load(file, {
          now: hurriedClock(),
          pause: () => {
            windowsAtEachRest.push(seen.ran.filter((ran) => isAWindowOfThePass(ran.sql)).length);
            return Promise.resolve();
          },
        }),
      );
      const windows = watch.ran.filter((ran) => isAWindowOfThePass(ran.sql)).length;

      expect(answer).toEqual({ status: 'loaded', rows: 20, resumedFrom: 0 });
      expect(windows).toBeGreaterThan(0);
      // No row was left behind, so nothing but this rest is between the pass and the end.
      expect(watch.ran.filter((ran) => removesRows(ran.sql))).toEqual([]);
      expect(windowsAtEachRest.filter((read) => read === windows)).toHaveLength(1);
    });

    it('asks nothing of the catalogue that walks the whole table, or every row of a source, in one go', async () => {
      const older = prepared('turns-plans', '1', madeUp('Kestral', 1, 60));
      const newer = prepared('turns-plans', '2', madeUp('Kestral', 41, 80));
      await load(older);

      const { watch } = await watching(() => load(newer));
      const questions = [...new Set(watch.prepared.filter((sql) => /^\s*select\b/i.test(sql)))];
      const ofTheCatalogue = questions.flatMap(planOf).filter((detail) => /\bmedicine_catalog\b/.test(detail));
      const removals = [...new Set(watch.prepared.filter(removesRows))];

      // The pass goes by row number, a window at a time; a count is read from an index alone.
      expect(ofTheCatalogue.length).toBeGreaterThan(1);
      for (const detail of ofTheCatalogue) {
        expect(detail).toMatch(/USING INTEGER PRIMARY KEY \(rowid>\?\)|USING COVERING INDEX medicine_catalog_source_idx/);
      }
      // A row goes out by its row number. Left to choose, SQLite went by the index of the
      // source instead, and read every row of the source for each statement.
      expect(removals.length).toBeGreaterThan(0);
      for (const sql of removals) {
        expect(planOf(sql).filter((detail) => /\bmedicine_catalog\b/.test(detail))).toEqual([
          expect.stringMatching(/USING INTEGER PRIMARY KEY \(rowid=\?\)/),
        ]);
      }
    });
  });

  describe('a load that is stopped while it takes the rows of an older file out', () => {
    const older = prepared('turns-last-stop', '1', madeUp('Garvin', 1, 60));
    const newer = prepared('turns-last-stop', '2', madeUp('Garvin', 41, 80));

    it('keeps its place at the end of the file, with some of the older rows out and the rest still in', async () => {
      await load(older);
      // Every row of the newer file is in (its place is 40) and rows have gone out.
      const stoppedOnceRowsWentOut = (): Promise<void> =>
        placeOf(newer) === 40 && countOf('turns-last-stop') < 80 ? Promise.reject(new Error('stopped')) : Promise.resolve();

      await expect(load(newer, { now: tickingClock(5), pause: stoppedOnceRowsWentOut })).rejects.toThrow('stopped');

      expect(countOf('turns-last-stop')).toBeGreaterThan(40);
      expect(countOf('turns-last-stop')).toBeLessThan(80);
      expect(ledgerOf(newer)).toMatchObject({ status: 'failed', row_count: 40, imported_rows: 40, error: 'stopped' });
    });

    it('goes on with that step the next time, and is whole then', async () => {
      const result = await load(newer, { now: tickingClock(5) });

      expect(result).toEqual({ status: 'loaded', rows: 40, resumedFrom: 40 });
      expect(brandsOf('turns-last-stop')).toEqual(madeUp('Garvin', 41, 80).map((record) => record.brandName).sort());
      expect(ledgerOf(newer)).toMatchObject({ status: 'completed', row_count: 40, imported_rows: 40, error: null });
      expect(checkTheIndex).not.toThrow();
      expect(automergeOfTheIndex()).toBe(4);
    });
  });

  describe('a newer file that leaves 450 rows behind, on a phone whose clock stands still', () => {
    // Without a clock that moves it is the most rows of a turn that ends one.
    const older = prepared('turns-last-still', '1', madeUp('Morvek', 1, 460));
    const newer = prepared('turns-last-still', '2', madeUp('Morvek', 451, 470));
    const heldAtPauses: number[] = [];
    let watch: Watch = { prepared: [], ran: [], asked: [] };
    let result: LoadResult | undefined;

    beforeAll(async () => {
      await load(older);
      const watched = await watching(() =>
        load(newer, {
          pause: () => {
            heldAtPauses.push(countOf('turns-last-still'));
            return Promise.resolve();
          },
        }),
      );
      result = watched.answer;
      watch = watched.watch;
    });

    it('takes no more rows out in one turn than a turn may store', () => {
      // 470 rows once the newer file is in, and 450 of them are to go: 200, 200 and 50.
      expect(result).toEqual({ status: 'loaded', rows: 20, resumedFrom: 0 });
      expect([...new Set(heldAtPauses)]).toEqual([470, 270, 70, 20]);
    });

    it('has SQLite clear its log between the turns in which rows go out, and with no transaction open', () => {
      const firstRemoval = watch.ran.findIndex((ran) => removesRows(ran.sql));
      const beforeIt = watch.ran.slice(0, Math.max(firstRemoval, 0)).filter((ran) => isACheckpoint(ran.sql));
      const afterIt = watch.ran.slice(Math.max(firstRemoval, 0)).filter((ran) => isACheckpoint(ran.sql));

      expect(firstRemoval).toBeGreaterThanOrEqual(0);
      // Twenty rows went in: too few for the log to be cleared before the first row went out.
      expect(beforeIt).toEqual([]);
      expect(afterIt.length).toBeGreaterThan(0);
      expect(afterIt.filter((ran) => ran.insideATransaction)).toEqual([]);
    });

    it('leaves a search index that is whole, with its own merging back', async () => {
      expect(checkTheIndex).not.toThrow();
      expect(automergeOfTheIndex()).toBe(4);
      expect(await namesFound('Morvek 300')).not.toContain('Morvek 300');
      expect(await namesFound('Morvek 470')).toContain('Morvek 470');
    });
  });

  describe('what the last step does not do', () => {
    it('takes no row out when the load does not hold the rows of its file: it counts before it removes', async () => {
      await load(prepared('turns-short', '0', madeUp('Hestra', 11, 12)));
      // A file no build makes: its third line repeats its second, so two lines are one product.
      const [header, first, second] = prepared('turns-short', '1', madeUp('Hestra', 1, 3)).text.split('\n');
      const file = fileOf(`${header}\n${first}\n${second}\n${second}\n`, 'turns-short', '1', 3);

      const { answer: failure, watch } = await watching(() =>
        load(file).then(
          () => undefined,
          (error: unknown) => error,
        ),
      );

      expect(String(failure)).toMatch(/holds 2 rows .* the file has 3/);
      expect(watch.ran.filter((ran) => removesRows(ran.sql))).toEqual([]);
      expect(brandsOf('turns-short')).toEqual(['Hestra 1', 'Hestra 11', 'Hestra 12', 'Hestra 2']);
      expect(ledgerOf(file)).toMatchObject({ status: 'failed', row_count: 0, imported_rows: 0 });
    });

    it('asks SQLite to take nothing out when no earlier file of the source left a row behind', async () => {
      // Rows of another source are in the table, and they are nothing to this load.
      await load(prepared('turns-none-other', '1', madeUp('Tarvin', 1, 5)));

      const { answer, watch } = await watching(() => load(prepared('turns-none', '1', madeUp('Uvela', 1, 30))));

      expect(answer).toEqual({ status: 'loaded', rows: 30, resumedFrom: 0 });
      expect(countOf('turns-none-other')).toBe(5);
      expect(watch.prepared.filter(removesRows)).toEqual([]);
      expect(watch.ran.filter((ran) => removesRows(ran.sql))).toEqual([]);
    });

    it('does not count a row of another source as its own, though it carries the time of this load', async () => {
      await load(prepared('turns-time-other', '1', madeUp('Kalvo', 1, 3)));
      const file = prepared('turns-time', '1', madeUp('Lorvex', 1, 20));
      let given = false;

      const result = await load(file, {
        now: hurriedClock(),
        pause: () => {
          // Once the load has begun, the rows of the other source get the time it began.
          const began = ledgerOf(file)?.started_at;
          if (!given && typeof began === 'string') {
            sqlite.prepare(`UPDATE medicine_catalog SET updated_at = ? WHERE source = 'turns-time-other'`).run(began);
            given = true;
          }
          return Promise.resolve();
        },
      });

      expect(given).toBe(true);
      expect(result).toEqual({ status: 'loaded', rows: 20, resumedFrom: 0 });
      expect(countOf('turns-time-other')).toBe(3);
    });

    it('does not take out a row that another source took over after the pass', async () => {
      await load(prepared('turns-taken', '1', madeUp('Ilvara', 1, 60)));
      const newer = prepared('turns-taken', '2', madeUp('Ilvara', 41, 80));
      let taken: string | undefined;

      const result = await load(newer, {
        now: tickingClock(5),
        pause: () => {
          // The first rest after rows went out: the pass is over, and it listed every row the older file left.
          if (taken === undefined && placeOf(newer) === 40 && countOf('turns-taken') < 80) {
            // One of them that is still in: a row of the source that the newer file did not write.
            const stillIn = sqlite
              .prepare(`SELECT brand_name FROM medicine_catalog WHERE source = 'turns-taken' AND source_version = '1' LIMIT 1`)
              .get() as { brand_name: string } | undefined;
            taken = stillIn?.brand_name;
            sqlite
              .prepare(`UPDATE medicine_catalog SET source = 'turns-taken-by-another' WHERE brand_name = ?`)
              .run(taken ?? '');
          }
          return Promise.resolve();
        },
      });

      expect(taken).toEqual(expect.any(String));
      expect(result).toEqual({ status: 'loaded', rows: 40, resumedFrom: 0 });
      expect(storedRow(taken ?? '')?.source).toBe('turns-taken-by-another');
      expect(countOf('turns-taken')).toBe(40);
    });

    it('does not call a load complete when its source holds a row too many at the very end, and is whole the time after', async () => {
      await load(prepared('turns-stray', '1', madeUp('Jolvex', 1, 60)));
      const newer = prepared('turns-stray', '2', madeUp('Jolvex', 41, 80));
      let added = false;
      const addsARowAfterThePass = (): Promise<void> => {
        if (!added && placeOf(newer) === 40 && countOf('turns-stray') < 80) {
          sqlite.exec(`INSERT INTO medicine_catalog
                         (id, brand_name, brand_name_bn, generic_name, generic_name_bn, manufacturer, manufacturer_bn,
                          strength, dosage_form, pack_size, search_key, source, source_version, row_checksum,
                          created_at, updated_at)
                       SELECT 'a-row-nobody-loaded', 'Jolvex stray', brand_name_bn, generic_name, generic_name_bn,
                              manufacturer, manufacturer_bn, strength, dosage_form, pack_size, search_key, source,
                              source_version, row_checksum, created_at, 'another time'
                       FROM medicine_catalog WHERE brand_name = 'Jolvex 80'`);
          added = true;
        }
        return Promise.resolve();
      };

      await expect(load(newer, { now: tickingClock(5), pause: addsARowAfterThePass })).rejects.toThrow(
        /holds 41 rows .* the file has 40/,
      );
      expect(added).toBe(true);
      expect(ledgerOf(newer)).toMatchObject({ status: 'failed', row_count: 0, imported_rows: 0 });

      // The next load begins at the first row, and its pass sees the row nobody loaded.
      const result = await load(newer, { now: tickingClock(5) });

      expect(result).toEqual({ status: 'loaded', rows: 40, resumedFrom: 0 });
      expect(storedRow('Jolvex stray')).toBeUndefined();
      expect(countOf('turns-stray')).toBe(40);
      expect(automergeOfTheIndex()).toBe(4);
    });
  });

  describe('what the turns rest on', () => {
    /** Every source file of the app that is not a test, with its path from the app's folder. */
    function sourceFilesOfTheApp(folder = ''): string[] {
      const skipped = new Set(['node_modules', 'android', 'ios', 'dist', 'assets', 'tests']);
      const files: string[] = [];
      for (const entry of readdirSync(join(APP, folder), { withFileTypes: true })) {
        const path = folder ? `${folder}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (entry.name.startsWith('.') || skipped.has(entry.name) || path === 'db/test') continue;
          files.push(...sourceFilesOfTheApp(path));
        } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
          files.push(path);
        }
      }
      return files;
    }

    function withoutComments(source: string): string {
      return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    }

    it('finds no place where the app asks SQLite off the JS thread, but the one that closes a database before it is opened for use', () => {
      // A turn is a whole transaction of statements run one after another on
      // the JS thread. A statement sent to SQLite's own thread could run in
      // the middle of it and would be part of it.
      const offTheThread =
        /\b(?:openDatabaseAsync|deleteDatabaseAsync|deserializeDatabaseAsync|backupDatabaseAsync|serializeAsync|closeAsync|execAsync|runAsync|getFirstAsync|getAllAsync|getEachAsync|prepareAsync|withTransactionAsync|withExclusiveTransactionAsync|isInTransactionAsync|executeAsync|executeForRawResultAsync|resetAsync|finalizeAsync)\b/g;
      const files = sourceFilesOfTheApp();
      const found = files.flatMap((path) =>
        [...withoutComments(readFileSync(join(APP, path), 'utf8')).matchAll(offTheThread)].map((match) => `${path}: ${match[0]}`),
      );

      // A real set of files was looked at.
      expect(files.length).toBeGreaterThan(200);
      expect(files).toContain('db/medicineCatalogLoad.ts');
      expect(found).toEqual(['db/encryptionEnvironment.ts: closeAsync']);
    });

    it('reads no answer of SQLite by its first row only, in the loader and in its writer', () => {
      // A statement read that way is left open when it has more to say, and
      // SQLite will not clear its log while a statement is open.
      for (const path of ['db/medicineCatalogLoad.ts', 'db/medicineCatalogWrite.ts']) {
        expect(existsSync(join(APP, path)), path).toBe(true);
        if (!existsSync(join(APP, path))) continue;
        expect(withoutComments(readFileSync(join(APP, path), 'utf8')), path).not.toMatch(/getFirstSync/);
      }
    });
  });
});
