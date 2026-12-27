// The write loop of the loader of the catalogue file that an app build
// carries (db/medicineCatalogLoad.ts with db/medicineCatalogWrite.ts), run
// against a real SQLite database: rows go in in turns that end when their
// time is used, the statements of a load are prepared once, the search index
// is merged in small pieces while the rows go in, and a checkpoint has a turn
// of its own.
//
// What a load does with a file as a whole (which file it takes, the ledger,
// the last step, a second file) is in medicine-catalog-load.sqlite.test.ts.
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

describe('The turns in which the rows of the catalogue file go in', () => {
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
      // A place that is seen at two pauses: between them a turn stored no row.
      expect(places.length).toBeGreaterThan(new Set(places).size);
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

      const { answer, watch } = await watching(() =>
        load(prepared('turns-round-hurried', '1', madeUp('Quenta', 1, rows)), {
          now: hurriedClock(),
          pause: () => {
            if (countOf('turns-round-hurried') === rows) restsAfterTheLastRow += 1;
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
