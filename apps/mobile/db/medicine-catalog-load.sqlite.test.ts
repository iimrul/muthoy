// The loader of the medicine catalogue file that an app build carries
// (db/medicineCatalogLoad.ts), run against a real SQLite database: the
// catalogue tables of migrations 0032 and 0033, and the shop tables beside
// them that a load must leave alone.
//
// The tables themselves, the Owner's importer and the search are tested in
// medicine-catalog.sqlite.test.ts. Every product in this file is made up; no
// row of a data file is used.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { adapter, sqlite } from './test/expo-sqlite';

const { db } = await import('./client');
const schema = await import('./schema');
const { importMedicineCatalog } = await import('./medicineCatalogImport');
const { catalogHasRows, loadBundledCatalog } = await import('./medicineCatalogLoad');
const { catalogFileText } = await import('../domain/catalogFile');
const { searchCatalog } = await import('./medicineCatalog');

function applyMigration(name: string): void {
  sqlite.exec(readFileSync(resolve('apps/mobile/db/migrations', name), 'utf8'));
}

async function* lines(values: readonly string[]): AsyncIterable<string> {
  for (const value of values) yield value;
}

/** Snapshot of every shop table a load must never touch. */
function shopTableSnapshot(): string {
  return JSON.stringify([
    sqlite.prepare('SELECT * FROM medicines ORDER BY id').all(),
    sqlite.prepare('SELECT * FROM batches ORDER BY id').all(),
    sqlite.prepare('SELECT * FROM inventory_movements ORDER BY id').all(),
  ]);
}

beforeAll(() => {
  for (const name of [
    '0000_open_senator_kelly.sql', '0001_medicines_fts.sql', '0002_furry_celestials.sql',
    '0003_curious_wild_pack.sql', '0004_deep_boomer.sql', '0005_eminent_legion.sql',
    '0006_inventory_movement_ledger.sql', '0007_staff_device_login.sql',
    '0008_native_pin_lookup.sql', '0009_strong_gargoyle.sql', '0010_known_ares.sql',
    '0027_h7_local_access_lock.sql', '0028_shop_scoped_pin_lookup.sql',
    '0029_pin_reserved_while_inactive.sql',
    '0032_medicine_catalog.sql',
    '0033_medicine_search_key.sql',
  ]) applyMigration(name);

  // The Owner is here for one test only: the Owner's importer and the loader
  // must store a product as the same row.
  const now = new Date().toISOString();
  db.insert(schema.shops).values({ id: 'shop', ownerId: 'owner', name: 'Catalog', phone: '01700000000', createdAt: now, updatedAt: now }).run();
  db.insert(schema.roles).values({ id: 'owner-role', shopId: 'shop', name: 'owner', isSystem: true, createdAt: now, updatedAt: now }).run();
  db.insert(schema.users).values({ id: 'owner', shopId: 'shop', name: 'Owner', pinHash: 'hash', pinSetAt: now, roleId: 'owner-role', isActive: true, createdAt: now, updatedAt: now }).run();
  // A shop-owned medicine, so "a load never touches shop data" is tested
  // against a non-empty table rather than a vacuously empty one.
  db.insert(schema.medicines).values({ id: 'med-1', shopId: 'shop', name: 'Existing Shop Medicine', unitOfMeasure: 'piece', createdAt: now, updatedAt: now }).run();
});

describe('Catalogue load from the file built into the app', () => {
  // Every product below is made up; none is a row of a data file. Each group
  // of tests has its own source and its own brand, because a row's id comes
  // from its brand, strength, dosage form and maker, whatever its source.
  type FileRecord = Parameters<typeof catalogFileText>[0]['records'][number];
  type LoadInput = Parameters<typeof loadBundledCatalog>[0];
  type LoadResult = Awaited<ReturnType<typeof loadBundledCatalog>>;
  type StoredRow = Record<string, unknown>;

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

  const encoder = new TextEncoder();

  function sha256Of(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex');
  }

  /**
   * The clock of nearly every load here stands still, so none of its turns
   * ever ends: such a load rests only where a load always rests.
   */
  const standingClock = (): number => 0;

  /** A clock that is a second further every time it is read: every turn is over at once. */
  function hurriedClock(): () => number {
    let time = 0;
    return () => {
      time += 1000;
      return time;
    };
  }

  /**
   * A file as the app holds it: its bytes, and the manifest built beside
   * them. The bytes are those of the text, unless a test hands in others.
   */
  function fileOf(
    text: string,
    source: string,
    sourceVersion: string,
    rows: number,
    bytes: Uint8Array = encoder.encode(text),
  ): LoadInput & { text: string } {
    const sha256 = sha256Of(bytes);
    return {
      text,
      manifest: { source, sourceVersion, rows, sha256 },
      readFile: () => Promise.resolve({ sha256, bytes }),
    };
  }

  function prepared(source: string, sourceVersion: string, records: readonly FileRecord[]): LoadInput & { text: string } {
    return fileOf(catalogFileText({ source, sourceVersion, records }), source, sourceVersion, records.length);
  }

  function load(file: LoadInput, extra: Partial<LoadInput> = {}): Promise<LoadResult> {
    return loadBundledCatalog({ manifest: file.manifest, readFile: file.readFile, now: standingClock, ...extra });
  }

  function storedRows(source: string): StoredRow[] {
    return sqlite.prepare('SELECT * FROM medicine_catalog WHERE source = ? ORDER BY id').all(source) as StoredRow[];
  }

  function brandsOf(source: string): string[] {
    return storedRows(source).map((row) => String(row.brand_name)).sort();
  }

  function storedRow(brandName: string): StoredRow | undefined {
    return sqlite.prepare('SELECT * FROM medicine_catalog WHERE brand_name = ?').get(brandName) as StoredRow | undefined;
  }

  function ledgerOf(file: LoadInput): StoredRow[] {
    return sqlite
      .prepare('SELECT * FROM medicine_catalog_imports WHERE file_checksum = ?')
      .all(file.manifest.sha256) as StoredRow[];
  }

  /** A row whose generic was changed after its key and checksum were made. */
  function changedAfterItWasMade(line: string): string {
    return line.replace('"Dalin"', '"Dalim"');
  }

  const stopped = (): Promise<void> => Promise.reject(new Error('stopped'));

  /** What a failure says, and what every failure inside it says. */
  function reasonsOf(failure: unknown): string {
    const texts: string[] = [];
    let at: unknown = failure;
    while (at instanceof Error) {
      texts.push(at.message);
      at = at.cause;
    }
    return texts.join('\n');
  }

  it('says that the phone holds no catalogue row before any file was loaded', () => {
    expect(catalogHasRows()).toBe(false);
  });

  describe('a first load of 450 rows', () => {
    const file = prepared('load-first', '1', madeUp('Qulox', 1, 450));
    const progress: number[][] = [];
    let pauses = 0;
    let ledgerAtFirstPause: StoredRow | undefined;
    let ledgerAtLastPause: StoredRow | undefined;
    let result: LoadResult | undefined;
    let shopTablesBefore = '';

    beforeAll(async () => {
      shopTablesBefore = shopTableSnapshot();
      result = await load(file, {
        onProgress: (rowsIn, rowsInAll) => progress.push([rowsIn, rowsInAll]),
        pause: () => {
          pauses += 1;
          ledgerAtFirstPause ??= ledgerOf(file)[0];
          ledgerAtLastPause = ledgerOf(file)[0];
          return Promise.resolve();
        },
      });
    });

    it('says that it stored every row, from the first', () => {
      expect(result).toEqual({ status: 'loaded', rows: 450, resumedFrom: 0 });
    });

    it('holds every row of the file afterwards', () => {
      expect(brandsOf('load-first')).toEqual(madeUp('Qulox', 1, 450).map((record) => record.brandName).sort());
    });

    it('stores a row as its line gives it, under the source and version of the manifest', () => {
      // Line 0 is the header, so line 17 is the 17th product. The nine values
      // of a row line are read by position, as the file format has them.
      const [id, brandName, genericName, manufacturer, strength, dosageForm, packSize, searchKey, rowChecksum] =
        JSON.parse(file.text.split('\n')[17] ?? '') as unknown[];
      const loadBegan = ledgerOf(file)[0]?.started_at;

      expect(brandName).toBe('Qulox 17');
      expect(loadBegan).toEqual(expect.any(String));
      expect(storedRow('Qulox 17')).toEqual({
        id,
        brand_name: 'Qulox 17',
        brand_name_bn: null,
        generic_name: genericName,
        generic_name_bn: null,
        manufacturer,
        manufacturer_bn: null,
        strength,
        dosage_form: dosageForm,
        pack_size: packSize,
        search_key: searchKey,
        source: 'load-first',
        source_version: '1',
        row_checksum: rowChecksum,
        // Every row of one load carries the time that load began.
        created_at: loadBegan,
        updated_at: loadBegan,
      });
    });

    it('writes at most 200 rows at a time and says how far it is after each write', () => {
      expect(progress).toEqual([[200, 450], [400, 450], [450, 450]]);
    });

    it('gives the screen a turn after every write, and one more after each of the two times it has SQLite clear its log', () => {
      // Three writes (200, 200 and 50 rows). The log is cleared in a turn of
      // its own after each of the first two: medicine-catalog-load-turns.sqlite.test.ts.
      expect(pauses).toBe(5);
    });

    it('takes its last step only after the turn that follows the last write', () => {
      expect(ledgerAtLastPause).toMatchObject({ status: 'running', row_count: 450, finished_at: null });
    });

    it('keeps its place in the ledger while it is at work', () => {
      expect(ledgerAtFirstPause).toMatchObject({
        status: 'running',
        row_count: 200,
        imported_rows: 200,
        finished_at: null,
      });
    });

    it('marks the file complete in the ledger', () => {
      expect(ledgerOf(file)).toMatchObject([{
        source: 'load-first',
        source_version: '1',
        status: 'completed',
        row_count: 450,
        imported_rows: 450,
        error: null,
        finished_at: expect.any(String),
      }]);
    });

    it('never writes a shop table', () => {
      expect(shopTableSnapshot()).toBe(shopTablesBefore);
    });

    it('leaves a phone that says it holds catalogue rows', () => {
      expect(catalogHasRows()).toBe(true);
    });

    it('does nothing the second time, and does not read the file', async () => {
      const before = JSON.stringify(storedRows('load-first'));
      let reads = 0;

      const again = await load(file, {
        readFile: () => {
          reads += 1;
          return file.readFile();
        },
      });

      expect(again).toEqual({ status: 'already-loaded' });
      expect(reads).toBe(0);
      expect(JSON.stringify(storedRows('load-first'))).toBe(before);
    });

    it('loads the file again when one of its rows is gone', async () => {
      sqlite.exec(`DELETE FROM medicine_catalog WHERE source = 'load-first' AND brand_name = 'Qulox 7'`);

      const again = await load(file);

      expect(again).toEqual({ status: 'loaded', rows: 450, resumedFrom: 0 });
      expect(brandsOf('load-first')).toContain('Qulox 7');
      expect(brandsOf('load-first')).toHaveLength(450);
    });

    it('loads the file again when the phone holds a row of this source and version that the file does not', async () => {
      sqlite.exec(`INSERT INTO medicine_catalog
        (id, brand_name, search_key, source, source_version, row_checksum, created_at, updated_at)
        VALUES ('stray-row', 'Wexlo 1', 'vexlo 1', 'load-first', '1', 'c',
                '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`);

      const again = await load(file);

      expect(again).toEqual({ status: 'loaded', rows: 450, resumedFrom: 0 });
      expect(brandsOf('load-first')).not.toContain('Wexlo 1');
      expect(brandsOf('load-first')).toHaveLength(450);
    });

    it('loads the file again when one of its rows sits under another version', async () => {
      sqlite.exec(`UPDATE medicine_catalog SET source_version = '0' WHERE brand_name = 'Qulox 9'`);

      const again = await load(file);

      expect(again).toEqual({ status: 'loaded', rows: 450, resumedFrom: 0 });
      expect(storedRow('Qulox 9')?.source_version).toBe('1');
    });

    it.each([
      ['an earlier', '0'],
      ['a later', '2'],
    ])('loads the file again when the phone holds a row of this source under %s version', async (_which, version) => {
      sqlite.exec(`INSERT INTO medicine_catalog
        (id, brand_name, search_key, source, source_version, row_checksum, created_at, updated_at)
        VALUES ('stray-row-2', 'Wexlo 2', 'vexlo 2', 'load-first', '${version}', 'c',
                '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`);

      const again = await load(file);

      expect(again).toEqual({ status: 'loaded', rows: 450, resumedFrom: 0 });
      expect(brandsOf('load-first')).not.toContain('Wexlo 2');
      expect(brandsOf('load-first')).toHaveLength(450);
    });
  });

  describe('a load that is stopped after its first write', () => {
    const file = prepared('load-stop', '1', madeUp('Pruvo', 1, 450));

    it('keeps the rows that are in, and the ledger holds how far it came', async () => {
      await expect(load(file, { pause: stopped })).rejects.toThrow('stopped');

      expect(brandsOf('load-stop')).toHaveLength(200);
      expect(ledgerOf(file)).toMatchObject([
        { status: 'failed', row_count: 200, imported_rows: 200, error: 'stopped', finished_at: expect.any(String) },
      ]);
    });

    it('goes on from there the next time: no row is lost, doubled or written a second time', async () => {
      // A mark that a second write of the first 200 rows would wipe out.
      sqlite.exec(`UPDATE medicine_catalog SET pack_size = 'kept' WHERE brand_name = 'Pruvo 1'`);
      const progress: number[][] = [];
      let ledgerWhileAtWork: StoredRow | undefined;

      const result = await load(file, {
        onProgress: (rowsIn, rowsInAll) => progress.push([rowsIn, rowsInAll]),
        pause: () => {
          ledgerWhileAtWork ??= ledgerOf(file)[0];
          return Promise.resolve();
        },
      });

      expect(result).toEqual({ status: 'loaded', rows: 450, resumedFrom: 200 });
      expect(progress).toEqual([[400, 450], [450, 450]]);
      expect(ledgerWhileAtWork).toMatchObject({ status: 'running', row_count: 400, error: null, finished_at: null });
      expect(brandsOf('load-stop')).toEqual(madeUp('Pruvo', 1, 450).map((record) => record.brandName).sort());
      expect(storedRow('Pruvo 1')?.pack_size).toBe('kept');
      expect(ledgerOf(file)).toMatchObject([{ status: 'completed', row_count: 450, error: null }]);
    });

    it('is loaded for good after that: the rows of both runs count as one load', async () => {
      expect(await load(file)).toEqual({ status: 'already-loaded' });
    });
  });

  it('lets a timer that is due run after each write when no pause is handed in', async () => {
    const file = prepared('load-turn', '1', madeUp('Wexora', 1, 450));
    const seenByTheTimers: string[] = [];

    await load(file, {
      onProgress: () => {
        setTimeout(() => {
          const ledger = ledgerOf(file)[0];
          seenByTheTimers.push(`${String(ledger?.status)} at ${String(ledger?.row_count)}`);
        }, 0);
      },
    });

    // Each timer ran before the next write, and the last one before the last step.
    expect(seenByTheTimers).toEqual(['running at 200', 'running at 400', 'running at 450']);
  });

  it('goes on from a load that a dead process left marked as running', async () => {
    const file = prepared('load-dead', '1', madeUp('Brinta', 1, 450));
    await expect(load(file, { pause: stopped })).rejects.toThrow('stopped');
    // A process that is killed marks nothing: its ledger row stays "running".
    sqlite
      .prepare(`UPDATE medicine_catalog_imports SET status = 'running', error = NULL, finished_at = NULL
                 WHERE file_checksum = ?`)
      .run(file.manifest.sha256);

    const result = await load(file);

    expect(result).toEqual({ status: 'loaded', rows: 450, resumedFrom: 200 });
    expect(brandsOf('load-dead')).toHaveLength(450);
  });

  it('moves its place in the ledger in the same transaction as the rows it wrote', async () => {
    const file = prepared('load-atomic', '1', madeUp('Halvek', 1, 450));
    // The ledger refuses the place "400": the second write cannot finish.
    sqlite.exec(`CREATE TEMP TRIGGER refuse_second_place BEFORE UPDATE OF row_count ON medicine_catalog_imports
                 WHEN NEW.source = 'load-atomic' AND NEW.row_count = 400
                 BEGIN SELECT RAISE(ABORT, 'ledger refused'); END`);

    try {
      await expect(load(file)).rejects.toThrow();
    } finally {
      sqlite.exec('DROP TRIGGER refuse_second_place');
    }

    // The 200 rows of the second write went back together with its place.
    expect(brandsOf('load-atomic')).toHaveLength(200);
    expect(ledgerOf(file)).toMatchObject([{ status: 'failed', row_count: 200 }]);
    // The ledger says why.
    expect(String(ledgerOf(file)[0]?.error)).toMatch(/^ledger refused/);
  });

  it('tells the ledger what SQLite said first when it is the commit of a write that fails', async () => {
    const file = prepared('load-commit', '1', madeUp('Tibrex', 1, 450));
    // A fault that only shows at the commit: a row that points at nothing, in
    // a table whose check waits until then. The second write makes one.
    sqlite.exec(`CREATE TEMP TABLE pointed_at (id INTEGER PRIMARY KEY);
                 CREATE TEMP TABLE points_at_nothing (
                   target INTEGER REFERENCES pointed_at(id) DEFERRABLE INITIALLY DEFERRED
                 );
                 CREATE TEMP TRIGGER break_the_commit BEFORE UPDATE OF row_count ON medicine_catalog_imports
                 WHEN NEW.source = 'load-commit' AND NEW.row_count = 400
                 BEGIN INSERT INTO points_at_nothing (target) VALUES (1); END`);
    let failure: unknown;

    try {
      failure = await load(file).then(() => undefined, (error: unknown) => error);
    } finally {
      sqlite.exec('DROP TRIGGER break_the_commit; DROP TABLE points_at_nothing; DROP TABLE pointed_at');
    }

    // The library builds a failure of its own around the one SQLite gave.
    expect(reasonsOf(failure)).toMatch(/commit[\s\S]*FOREIGN KEY constraint failed/);
    expect(String(ledgerOf(file)[0]?.error)).toMatch(/^FOREIGN KEY constraint failed \| .*commit/);
    // The write whose commit failed went back whole, and the next load goes on after the first.
    expect(brandsOf('load-commit')).toHaveLength(200);
    expect(await load(file)).toEqual({ status: 'loaded', rows: 450, resumedFrom: 200 });
  });

  it('keeps the first failure when SQLite has already taken the whole write back by itself', async () => {
    const file = prepared('load-full', '1', madeUp('Dunvar', 1, 450));
    // What a full disk does: the failure takes the open transaction with it,
    // so there is nothing left to roll back when the loader hears of it.
    sqlite.exec(`CREATE TEMP TRIGGER take_the_write_back BEFORE INSERT ON medicine_catalog
                 WHEN NEW.brand_name = 'Dunvar 201'
                 BEGIN SELECT RAISE(ROLLBACK, 'no room left'); END`);
    let failure: unknown;

    try {
      failure = await load(file).then(() => undefined, (error: unknown) => error);
    } finally {
      sqlite.exec('DROP TRIGGER take_the_write_back');
    }

    expect(reasonsOf(failure)).toContain('no room left');
    expect(reasonsOf(failure)).not.toContain('rollback');
    expect(brandsOf('load-full')).toHaveLength(200);
    expect(ledgerOf(file)).toMatchObject([{ status: 'failed', row_count: 200, imported_rows: 200 }]);
    expect(String(ledgerOf(file)[0]?.error)).toMatch(/^no room left/);
  });

  describe('a ledger that cannot be told of a failure', () => {
    // The ledger refuses the word "failed", as a disk that is still full would.
    const refuseTheWordFailed = (source: string): void =>
      sqlite.exec(`CREATE TEMP TRIGGER refuse_failed BEFORE UPDATE OF status ON medicine_catalog_imports
                   WHEN NEW.source = '${source}' AND NEW.status = 'failed'
                   BEGIN SELECT RAISE(ABORT, 'ledger refused'); END`);

    it('still hands on why the load stopped, and the load goes on from its last write the next time', async () => {
      const file = prepared('load-mute', '1', madeUp('Corvex', 1, 450));
      refuseTheWordFailed('load-mute');

      try {
        await expect(load(file, { pause: stopped })).rejects.toThrow('stopped');
      } finally {
        sqlite.exec('DROP TRIGGER refuse_failed');
      }

      // As after the death of the process: "running", at the place of the last write.
      expect(ledgerOf(file)).toMatchObject([{ status: 'running', row_count: 200, imported_rows: 200 }]);
      expect(await load(file)).toEqual({ status: 'loaded', rows: 450, resumedFrom: 200 });
    });

    it('still answers that a row was refused', async () => {
      const good = prepared('load-mute-row', '1', madeUp('Talvek', 1, 450));
      const damaged = fileOf(
        good.text.split('\n').map((line, index) => (index === 309 ? '["not","a","row"]' : line)).join('\n'),
        'load-mute-row',
        '1',
        450,
      );
      refuseTheWordFailed('load-mute-row');
      let result: LoadResult | undefined;

      try {
        result = await load(damaged);
      } finally {
        sqlite.exec('DROP TRIGGER refuse_failed');
      }

      expect(result).toEqual({ status: 'refused', reason: 'row' });
    });
  });

  it('goes on to the last step when every row is in and only that step is missing', async () => {
    const file = prepared('load-last-step', '1', madeUp('Rilbex', 1, 3));
    // The ledger refuses the word "completed": the last step cannot finish.
    sqlite.exec(`CREATE TEMP TRIGGER refuse_complete BEFORE UPDATE OF status ON medicine_catalog_imports
                 WHEN NEW.source = 'load-last-step' AND NEW.status = 'completed'
                 BEGIN SELECT RAISE(ABORT, 'ledger refused'); END`);
    try {
      await expect(load(file)).rejects.toThrow();
    } finally {
      sqlite.exec('DROP TRIGGER refuse_complete');
    }
    expect(brandsOf('load-last-step')).toHaveLength(3);
    let reads = 0;

    const result = await load(file, {
      readFile: () => {
        reads += 1;
        return file.readFile();
      },
    });

    // Not "already loaded": the ledger never said the load was complete.
    expect(reads).toBe(1);
    expect(result).toEqual({ status: 'loaded', rows: 3, resumedFrom: 3 });
    expect(ledgerOf(file)).toMatchObject([{ status: 'completed', row_count: 3 }]);
  });

  it('keeps no more than 500 characters of why a load failed', async () => {
    const file = prepared('load-long', '1', madeUp('Tavrin', 1, 201));

    await expect(load(file, { pause: () => Promise.reject(new Error('x'.repeat(600))) })).rejects.toThrow();

    expect(String(ledgerOf(file)[0]?.error)).toHaveLength(500);
  });

  it('tells the ledger the root of a failure first, then what was built around it', async () => {
    const file = prepared('load-root', '1', madeUp('Nemrix', 1, 201));
    const wrapped = new Error('could not go on', { cause: new Error('no room left') });

    await expect(load(file, { pause: () => Promise.reject(wrapped) })).rejects.toBe(wrapped);

    expect(ledgerOf(file)[0]?.error).toBe('no room left | could not go on');
  });

  it('reads no more than five failures deep, so a failure that names itself as its cause ends too', async () => {
    const file = prepared('load-ring', '1', madeUp('Ruvixa', 1, 201));
    const ring = new Error('stopped');
    ring.cause = ring;

    await expect(load(file, { pause: () => Promise.reject(ring) })).rejects.toBe(ring);

    expect(ledgerOf(file)[0]?.error).toBe(new Array(5).fill('stopped').join(' | '));
  });

  it('hands on the failure of the reader itself, and writes nothing of a load that got no file', async () => {
    // What reports a load reads the step of the read off this very error
    // (services/catalogStart.ts). Inside another error, the step would be lost.
    const file = prepared('load-noread', '1', madeUp('Sefrado', 1, 3));
    const failure = new Error('the file could not be read');

    await expect(load(file, { readFile: () => Promise.reject(failure) })).rejects.toBe(failure);

    expect(ledgerOf(file)).toEqual([]);
    expect(storedRows('load-noread')).toEqual([]);
  });

  it('loads a file of one row', async () => {
    const file = prepared('load-one', '1', madeUp('Ombril', 1, 1));

    expect(await load(file)).toEqual({ status: 'loaded', rows: 1, resumedFrom: 0 });
    expect(brandsOf('load-one')).toEqual(['Ombril 1']);
  });

  it('stores the same row as the importer does for the same product', async () => {
    const records = madeUp('Drovak', 1, 3);
    const whatAnImportMakes = (): string =>
      JSON.stringify(
        sqlite
          .prepare(
            `SELECT id, brand_name, brand_name_bn, generic_name, generic_name_bn, manufacturer, manufacturer_bn,
                    strength, dosage_form, pack_size, search_key, row_checksum
               FROM medicine_catalog WHERE brand_name LIKE 'Drovak %' ORDER BY id`,
          )
          .all(),
      );
    await load(prepared('load-compare', '1', records));
    const fromTheFile = whatAnImportMakes();

    await importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'import-compare', sourceVersion: '1',
      fileChecksum: 'import-compare-file',
      readLines: lines(records.map((fields) => JSON.stringify(fields))),
    });

    // The importer wrote the three rows again, now under its own source,
    expect(brandsOf('import-compare')).toEqual(['Drovak 1', 'Drovak 2', 'Drovak 3']);
    expect(brandsOf('load-compare')).toEqual([]);
    // and every value it made itself is the value the file carried.
    expect(whatAnImportMakes()).toBe(fromTheFile);
  });

  it('takes a product that another source holds too, and leaves the other rows of that source alone', async () => {
    const theirs = prepared('load-shared-other', '1', madeUp('Marnol', 1, 3));
    const ours = prepared('load-shared', '1', madeUp('Marnol', 3, 4));
    await load(theirs);

    const result = await load(ours);

    // "Marnol 3" is in both files. One product is one row, so it is this
    // file's row now; the two that only the other source has are as they were.
    expect(result).toEqual({ status: 'loaded', rows: 2, resumedFrom: 0 });
    expect(brandsOf('load-shared')).toEqual(['Marnol 3', 'Marnol 4']);
    expect(brandsOf('load-shared-other')).toEqual(['Marnol 1', 'Marnol 2']);
  });

  describe('a newer file of the same source', () => {
    const older = prepared('load-swap', '1', madeUp('Sorvin', 1, 5));
    const newer = prepared('load-swap', '2', madeUp('Sorvin', 3, 7));
    const bystander = prepared('load-bystander', '1', madeUp('Jurel', 1, 3));
    let bystanderBefore = '';
    let otherRowsBefore = 0;
    let foundBefore: string[] = [];
    let result: LoadResult | undefined;

    const rowsOfOtherSources = (): number =>
      (sqlite.prepare(`SELECT count(*) AS n FROM medicine_catalog WHERE source <> 'load-swap'`).get() as { n: number }).n;

    beforeAll(async () => {
      await load(older);
      await load(bystander);
      bystanderBefore = JSON.stringify(storedRows('load-bystander'));
      otherRowsBefore = rowsOfOtherSources();
      foundBefore = (await searchCatalog('sorvin1')).map((row) => row.name);

      result = await load(newer);
    });

    it('replaces the rows of the older file: a product that is in neither goes, one in both stays', () => {
      expect(result).toEqual({ status: 'loaded', rows: 5, resumedFrom: 0 });
      expect(brandsOf('load-swap')).toEqual(['Sorvin 3', 'Sorvin 4', 'Sorvin 5', 'Sorvin 6', 'Sorvin 7']);
      expect([...new Set(storedRows('load-swap').map((row) => row.source_version))]).toEqual(['2']);
    });

    it('leaves the rows of every other source as they were', () => {
      expect(JSON.stringify(storedRows('load-bystander'))).toBe(bystanderBefore);
      expect(rowsOfOtherSources()).toBe(otherRowsBefore);
    });

    it('takes a product that went out of the search too', async () => {
      expect(foundBefore).toEqual(['Sorvin 1']);
      expect((await searchCatalog('sorvin1')).map((row) => row.name)).toEqual([]);
    });
  });

  describe('a newer file that says something else about a product', () => {
    // One product for the app: a row's id comes from the folded brand,
    // strength, dosage form and maker, and the newer file only writes those in
    // capitals. Its generic and its pack size are other ones.
    const older = prepared('load-rewrite', '1', [{
      brandName: 'Zemprol', genericName: 'Dalin', manufacturer: 'Morvan Labs',
      strength: '5 mg', dosageForm: 'Tablet', packSize: "10's pack",
    }]);
    const newer = prepared('load-rewrite', '2', [{
      brandName: 'ZEMPROL', genericName: 'Dalin Forte', manufacturer: 'MORVAN LABS',
      strength: '5 MG', dosageForm: 'TABLET', packSize: "30's pack",
    }]);
    const rowLineOf = (file: { text: string }): unknown[] => JSON.parse(file.text.split('\n')[1] ?? '') as unknown[];
    let firstLoadBegan: unknown;

    beforeAll(async () => {
      await load(older);
      firstLoadBegan = ledgerOf(older)[0]?.started_at;
      await load(newer);
    });

    it('is one product in both files, and every other value of its line differs', () => {
      const [olderId, ...olderValues] = rowLineOf(older);
      const [newerId, ...newerValues] = rowLineOf(newer);

      expect(newerId).toBe(olderId);
      expect(newerValues).toHaveLength(8);
      newerValues.forEach((value, index) => expect(value).not.toBe(olderValues[index]));
    });

    it('holds the product once, with every value as the newer file gives it', () => {
      const [id, , , , , , , searchKey, rowChecksum] = rowLineOf(newer);
      const secondLoadBegan = ledgerOf(newer)[0]?.started_at;

      expect(secondLoadBegan).not.toBe(firstLoadBegan);
      expect(storedRows('load-rewrite')).toEqual([{
        id,
        brand_name: 'ZEMPROL',
        brand_name_bn: null,
        generic_name: 'Dalin Forte',
        generic_name_bn: null,
        manufacturer: 'MORVAN LABS',
        manufacturer_bn: null,
        strength: '5 MG',
        dosage_form: 'TABLET',
        pack_size: "30's pack",
        search_key: searchKey,
        source: 'load-rewrite',
        source_version: '2',
        row_checksum: rowChecksum,
        // The row of the first load, written again by the second.
        created_at: firstLoadBegan,
        updated_at: secondLoadBegan,
      }]);
    });
  });

  describe('a file that was complete before, loaded again and stopped after its first write', () => {
    const file = prepared('load-again', '1', madeUp('Xanvel', 1, 450));

    it('begins anew in the ledger: another beginning time, and its place after the first write', async () => {
      await load(file);
      const firstLoadBegan = ledgerOf(file)[0]?.started_at;
      // A row of the third write is gone, so the file is loaded again.
      sqlite.exec(`DELETE FROM medicine_catalog WHERE brand_name = 'Xanvel 410'`);

      await expect(load(file, { pause: stopped })).rejects.toThrow('stopped');

      expect(ledgerOf(file)).toMatchObject([
        { status: 'failed', row_count: 200, imported_rows: 200, error: 'stopped' },
      ]);
      expect(ledgerOf(file)[0]?.started_at).not.toBe(firstLoadBegan);
    });

    it('goes on from where it stopped the next time, and is whole then', async () => {
      const result = await load(file);

      expect(result).toEqual({ status: 'loaded', rows: 450, resumedFrom: 200 });
      expect(brandsOf('load-again')).toEqual(madeUp('Xanvel', 1, 450).map((record) => record.brandName).sort());
      expect(ledgerOf(file)).toMatchObject([{ status: 'completed', row_count: 450, imported_rows: 450, error: null }]);
    });
  });

  it('replaces the rows of another file that carries the same source and version, even one loaded in the same millisecond', async () => {
    const first = prepared('load-same', '1', madeUp('Kestam', 1, 4));
    const second = prepared('load-same', '1', madeUp('Kestam', 2, 5));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-05T10:00:00.000Z'));

    try {
      await load(first);
      await load(second);
    } finally {
      vi.useRealTimers();
    }

    expect(brandsOf('load-same')).toEqual(['Kestam 2', 'Kestam 3', 'Kestam 4', 'Kestam 5']);
  });

  it('loads a file again after another file with the same source, version and number of rows took its place', async () => {
    const first = prepared('load-back', '1', madeUp('Yarvon', 1, 3));
    const second = prepared('load-back', '1', madeUp('Yarvon', 4, 6));
    await load(first);
    await load(second);

    const again = await load(first);

    expect(again).toEqual({ status: 'loaded', rows: 3, resumedFrom: 0 });
    expect(brandsOf('load-back')).toEqual(['Yarvon 1', 'Yarvon 2', 'Yarvon 3']);
  });

  it('loads a file again when another file wrote some of its products over and then stopped', async () => {
    // The same 450 products in both files; the second gives each another generic.
    const first = prepared('load-mix', '1', madeUp('Belquin', 1, 450));
    const second = prepared(
      'load-mix',
      '1',
      madeUp('Belquin', 1, 450).map((record) => ({ ...record, genericName: 'Dalin Forte' })),
    );
    await load(first);
    await expect(load(second, { pause: stopped })).rejects.toThrow('stopped');
    // 200 products now read as the second file has them, and none was added.
    expect(storedRow('Belquin 1')?.generic_name).toBe('Dalin Forte');
    expect(brandsOf('load-mix')).toHaveLength(450);

    const again = await load(first);

    expect(again).toEqual({ status: 'loaded', rows: 450, resumedFrom: 0 });
    expect(storedRows('load-mix').map((row) => row.generic_name)).toEqual(new Array(450).fill('Dalin'));
  });

  describe('a file that is not the one this app was built with', () => {
    // A good file of the source is in already, so "the rows stay" says something.
    const current = prepared('load-refuse', '1', madeUp('Vendra', 1, 5));
    const nextRecords = madeUp('Vendra', 101, 160);
    const next = prepared('load-refuse', '2', nextRecords);
    // The header, the 60 row lines, and the empty text after the last line feed.
    const nextLines = next.text.split('\n');

    /** `next` with its lines changed, and a manifest that fits the changed bytes. */
    function nextWith(change: (line: string, index: number) => string | null): LoadInput & { text: string } {
      const lines_ = nextLines.map(change).filter((line): line is string => line !== null);
      return fileOf(lines_.join('\n'), 'load-refuse', '2', 60);
    }

    beforeAll(async () => {
      await load(current);
    });

    const refused: [string, string, () => LoadInput][] = [
      ['whose bytes have another SHA-256 than the app was built with', 'hash', () => ({
        manifest: next.manifest,
        readFile: () => {
          const bytes = encoder.encode(`${next.text} `);
          return Promise.resolve({ sha256: sha256Of(bytes), bytes });
        },
      })],
      ['whose header names another source', 'header', () => {
        const other = prepared('load-refuse-other', '2', nextRecords);
        return { manifest: { ...other.manifest, source: 'load-refuse' }, readFile: other.readFile };
      }],
      ['whose header names another version', 'header', () => {
        const other = prepared('load-refuse', '3', nextRecords);
        return { manifest: { ...other.manifest, sourceVersion: '2' }, readFile: other.readFile };
      }],
      ['whose header this app cannot read', 'header', () =>
        nextWith((line, index) => (index === 0 ? line.replace('"format":1', '"format":2') : line))],
      ['that is empty', 'header', () => fileOf('', 'load-refuse', '2', 60)],
      ['whose header counts other rows than the app was built with', 'row-count', () => ({
        manifest: { ...next.manifest, rows: 61 },
        readFile: next.readFile,
      })],
      ['that lacks its last row', 'row-count', () => nextWith((line, index) => (index === 60 ? null : line))],
      ['that does not end in a line feed', 'row-count', () => nextWith((line, index) => (index === 61 ? null : line))],
      ['that has a line after its last row', 'row-count', () => fileOf(`${next.text}\n`, 'load-refuse', '2', 60)],
      ['whose first row was changed after it was made', 'sample', () =>
        nextWith((line, index) => (index === 1 ? changedAfterItWasMade(line) : line))],
      ['whose last row was changed after it was made', 'sample', () =>
        nextWith((line, index) => (index === 60 ? changedAfterItWasMade(line) : line))],
      ['with changed rows in its middle', 'sample', () =>
        nextWith((line, index) => (index >= 21 && index <= 40 ? changedAfterItWasMade(line) : line))],
      ['whose first row line is not nine values', 'sample', () => nextWith((line, index) => (index === 1 ? '[]' : line))],
      ['of five rows, one of them changed after it was made', 'sample', () => {
        const small = prepared('load-refuse', '2', madeUp('Vendra', 201, 205));
        const changed = small.text
          .split('\n')
          .map((line, index) => (index === 3 ? changedAfterItWasMade(line) : line));
        return fileOf(changed.join('\n'), 'load-refuse', '2', 5);
      }],
      ['that has a header and no row', 'row-count', () => prepared('load-refuse', '2', [])],
    ];

    it.each(refused)('refuses a file %s, and the rows stay as they were', async (_what, reason, candidateOf) => {
      const before = JSON.stringify(storedRows('load-refuse'));
      const candidate = candidateOf();

      const result = await load(candidate);

      expect(result).toEqual({ status: 'refused', reason });
      expect(JSON.stringify(storedRows('load-refuse'))).toBe(before);
      expect(brandsOf('load-refuse')).toHaveLength(5);
      expect(ledgerOf(candidate)).toEqual([]);
    });

    it('looks at about 25 rows before it writes, not at every row: a row changed between two of them is stored as it is', async () => {
      // The SHA-256 is what says the file is the right one. Line 2 is the
      // second row, which lies between the first row and the next one looked at.
      const candidate = nextWith((line, index) => (index === 2 ? changedAfterItWasMade(line) : line));

      const result = await load(candidate);

      expect(result).toEqual({ status: 'loaded', rows: 60, resumedFrom: 0 });
      expect(storedRow('Vendra 102')?.generic_name).toBe('Dalim');
    });
  });

  describe('a load on a phone whose clock says that every turn is over', () => {
    it('lets whatever waited through the reading of the file go first, before it looks at the file', async () => {
      const small = prepared('load-turn-read', '1', madeUp('Ostrel', 1, 5));
      // The first row is refused, so no rest of the rows looked at is counted.
      const changed = small.text.split('\n').map((line, index) => (index === 1 ? changedAfterItWasMade(line) : line));
      const file = fileOf(changed.join('\n'), 'load-turn-read', '1', 5);
      let rests = 0;

      const result = await load(file, {
        now: hurriedClock(),
        pause: () => {
          rests += 1;
          return Promise.resolve();
        },
      });

      expect(result).toEqual({ status: 'refused', reason: 'sample' });
      // One before the ledger is asked for this file, and one after the file was read.
      expect(rests).toBe(2);
    });

    it('rests after every row it looks at, before anything is written', async () => {
      const file = prepared('load-turn-check', '1', madeUp('Tavrin', 1, 60));
      let restsBeforeTheFirstWrite = 0;

      const result = await load(file, {
        now: hurriedClock(),
        pause: () => {
          // The first write of a load is the row of its ledger.
          if (ledgerOf(file).length === 0) restsBeforeTheFirstWrite += 1;
          return Promise.resolve();
        },
      });

      expect(result).toEqual({ status: 'loaded', rows: 60, resumedFrom: 0 });
      // One before the ledger is asked for this file, one after the file was
      // read, and one after each of the 25 rows.
      expect(restsBeforeTheFirstWrite).toBe(27);
    });

    it('stops without a word in the ledger when the rest it takes before the first write fails', async () => {
      const file = prepared('load-turn-stop', '1', madeUp('Welmar', 1, 60));

      await expect(load(file, { now: hurriedClock(), pause: stopped })).rejects.toThrow('stopped');

      expect(ledgerOf(file)).toEqual([]);
      expect(brandsOf('load-turn-stop')).toEqual([]);
    });
  });

  describe('a file with a damaged row that the first look did not reach', () => {
    const good = prepared('load-badrow', '1', madeUp('Gomira', 1, 450));
    // Row 309 is in the second write, well between two of the rows looked at first.
    const damaged = fileOf(
      good.text
        .split('\n')
        .map((line, index) => (index === 309 ? '["only","eight","values",null,null,null,null,"here"]' : line))
        .join('\n'),
      'load-badrow',
      '1',
      450,
    );

    it('stops at that row, keeps the rows of the writes before it, and the ledger says which row', async () => {
      const result = await load(damaged);

      expect(result).toEqual({ status: 'refused', reason: 'row' });
      expect(brandsOf('load-badrow')).toHaveLength(200);
      expect(ledgerOf(damaged)).toMatchObject([{ status: 'failed', row_count: 200, imported_rows: 200 }]);
      expect(String(ledgerOf(damaged)[0]?.error)).toContain('309');
    });

    it('stops at the same row the next time, and does not write the rows before it again', async () => {
      sqlite.exec(`UPDATE medicine_catalog SET pack_size = 'kept' WHERE brand_name = 'Gomira 1'`);

      const result = await load(damaged);

      expect(result).toEqual({ status: 'refused', reason: 'row' });
      expect(storedRow('Gomira 1')?.pack_size).toBe('kept');
      expect(brandsOf('load-badrow')).toHaveLength(200);
    });

    it('takes a line whose bytes are not UTF-8 for a line that is not a row', async () => {
      const text = prepared('load-badbytes', '1', madeUp('Hexoral', 1, 450)).text;
      const bytes = encoder.encode(text);
      // One byte inside line 309 becomes 0xff, which no UTF-8 holds.
      const lineBegins = encoder.encode(text.split('\n').slice(0, 309).map((line) => `${line}\n`).join('')).length;
      bytes[lineBegins + 5] = 0xff;
      const unreadable = fileOf(text, 'load-badbytes', '1', 450, bytes);

      const result = await load(unreadable);

      expect(result).toEqual({ status: 'refused', reason: 'row' });
      expect(brandsOf('load-badbytes')).toHaveLength(200);
      expect(ledgerOf(unreadable)).toMatchObject([{ status: 'failed', row_count: 200, imported_rows: 200 }]);
      expect(String(ledgerOf(unreadable)[0]?.error)).toContain('309');
    });
  });

  it('does not call a load complete when the phone holds fewer rows than the file has lines, and takes no older row away', async () => {
    await load(prepared('load-twice', '0', madeUp('Lupren', 11, 12)));
    // A file no build makes: its third line repeats its second, so two lines
    // are one product. The header and the manifest both say three rows.
    const [header, first, second] = prepared('load-twice', '1', madeUp('Lupren', 1, 3)).text.split('\n');
    const file = fileOf(`${header}\n${first}\n${second}\n${second}\n`, 'load-twice', '1', 3);

    await expect(load(file)).rejects.toThrow(/holds 2 rows .* the file has 3/);

    // Its place goes back to the first row: the next load writes them all again.
    expect(ledgerOf(file)).toMatchObject([{ status: 'failed', row_count: 0, imported_rows: 0 }]);
    // The last step counts before it takes a row out, so the rows of the older file never left.
    expect(brandsOf('load-twice')).toEqual(['Lupren 1', 'Lupren 11', 'Lupren 12', 'Lupren 2']);
  });

  describe('a stopped load whose rows went missing before it went on', () => {
    const file = prepared('load-heal', '1', madeUp('Noxiva', 1, 450));

    it('is not called complete', async () => {
      await expect(load(file, { pause: stopped })).rejects.toThrow('stopped');
      sqlite.exec(`DELETE FROM medicine_catalog WHERE brand_name = 'Noxiva 5'`);

      await expect(load(file)).rejects.toThrow(/holds 449 rows .* the file has 450/);

      expect(ledgerOf(file)).toMatchObject([{ status: 'failed', row_count: 0 }]);
    });

    it('is loaded from the first row the time after, and is whole then', async () => {
      const result = await load(file);

      expect(result).toEqual({ status: 'loaded', rows: 450, resumedFrom: 0 });
      expect(brandsOf('load-heal')).toEqual(madeUp('Noxiva', 1, 450).map((record) => record.brandName).sort());
    });
  });

  describe('a start of the app on a phone that holds the catalogue', () => {
    const file = prepared('load-start', '1', madeUp('Dorvex', 1, 450));

    const isOfTheCatalogue = (question: string): boolean => /"medicine_catalog"/.test(question);

    /**
     * A load on a phone whose clock says that every turn is over, and what it
     * asked of the database in one go: the questions before its first rest,
     * those between two rests, and those after the last one.
     */
    async function questionsOfAStart(input: LoadInput): Promise<{ answer: LoadResult; inOneGo: string[][] }> {
      const inOneGo: string[][] = [[]];
      const prepareSync = adapter.prepareSync;
      const prepare = vi.spyOn(adapter, 'prepareSync').mockImplementation((question) => {
        const statement = prepareSync(question);
        return {
          ...statement,
          executeSync: (values) => {
            inOneGo.at(-1)?.push(question);
            return statement.executeSync(values);
          },
        };
      });
      try {
        const answer = await load(input, {
          now: hurriedClock(),
          pause: () => {
            inOneGo.push([]);
            return Promise.resolve();
          },
        });
        return { answer, inOneGo };
      } finally {
        prepare.mockRestore();
      }
    }

    it('asks the catalogue table only through its index, and reads no row of it', async () => {
      await load(file);
      const prepare = vi.spyOn(adapter, 'prepareSync');
      let asked: string[] = [];
      try {
        expect(await load(file)).toEqual({ status: 'already-loaded' });
        asked = prepare.mock.calls.map(([statement]) => statement);
      } finally {
        prepare.mockRestore();
      }

      // What SQLite would do for each thing that was asked. The ledger is
      // another table (medicine_catalog_imports) and holds a handful of rows.
      const steps = asked.flatMap((statement) =>
        (sqlite.prepare(`EXPLAIN QUERY PLAN ${statement}`).all() as { detail: string }[]).map((step) => step.detail),
      );
      const ofTheCatalogue = steps.filter((detail) => /\bmedicine_catalog\b/.test(detail));

      expect(ofTheCatalogue.length).toBeGreaterThan(0);
      for (const detail of ofTheCatalogue) {
        expect(detail).toMatch(/USING COVERING INDEX medicine_catalog_source_idx/);
      }
      // The index has the rows of a version in the order of their numbers, so nothing is sorted.
      expect(steps.filter((detail) => /TEMP B-TREE/.test(detail))).toEqual([]);
    });

    it('gives way before its first question, and again before it looks at the catalogue, when the time of a turn is used', async () => {
      const { answer, inOneGo } = await questionsOfAStart(file);

      expect(answer).toEqual({ status: 'already-loaded' });
      // Two questions to the ledger, then those to the index of the catalogue:
      // is there a row of another version, how many are there of this one, and
      // are there more after those.
      expect(inOneGo.map((questions) => questions.map(isOfTheCatalogue))).toEqual([[], [false, false], [true, true], [true]]);
    });

    it('asks in words that are written already: it does not wake the query builder for them', async () => {
      // The first use of the builder in a process is most of what these small
      // questions would cost a phone, and a start of the app is when it is first used.
      const select = vi.spyOn(db, 'select');
      try {
        expect(await load(file)).toEqual({ status: 'already-loaded' });
        expect(select).not.toHaveBeenCalled();
      } finally {
        select.mockRestore();
      }
    });

    it('loads the file again when another load of its source began in the same millisecond', async () => {
      const began = String(ledgerOf(file)[0]?.started_at);
      sqlite
        .prepare(`INSERT INTO medicine_catalog_imports
                    (id, source, source_version, file_checksum, row_count, imported_rows, status, started_at)
                  VALUES ('load-start-other', 'load-start', '1', 'another file', 0, 0, 'failed', ?)`)
        .run(began);

      expect(await load(file)).toEqual({ status: 'loaded', rows: 450, resumedFrom: 0 });
      // The load that followed began after both, so it is the one that counts from now on.
      expect(await load(file)).toEqual({ status: 'already-loaded' });
    });

    describe('that has more rows than one window of the count', () => {
      // Two windows that are full to their last row, and nothing after them.
      const long = prepared('load-start-long', '1', madeUp('Kelvora', 1, 4000));

      it('counts them a window at a time and gives way between two windows', async () => {
        await load(long);

        const { answer, inOneGo } = await questionsOfAStart(long);

        expect(answer).toEqual({ status: 'already-loaded' });
        const counted = inOneGo.map((questions) => questions.filter(isOfTheCatalogue).length);
        // The question about other versions goes with the first window, and the
        // third window is the one that finds no row any more.
        expect(counted).toEqual([0, 0, 2, 1, 1]);
      });

      it('sees that a row of the last window went missing, and loads the file again', async () => {
        const lastRow = sqlite
          .prepare(`SELECT max(rowid) AS at FROM medicine_catalog WHERE source = 'load-start-long'`)
          .get() as { at: number };
        // Under another source it is no row of this one any more.
        sqlite.prepare(`UPDATE medicine_catalog SET source = 'load-start-gone' WHERE rowid = ?`).run(lastRow.at);

        expect(await load(long)).toEqual({ status: 'loaded', rows: 4000, resumedFrom: 0 });
        expect(await load(long)).toEqual({ status: 'already-loaded' });
      });
    });
  });

  it('gives a load a later time than every earlier load of its source, also when the clock of the phone was set back', async () => {
    const first = prepared('load-clock', '1', madeUp('Zentar', 1, 4));
    const second = prepared('load-clock', '2', madeUp('Zentar', 3, 6));
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2027-03-01T10:00:00.000Z'));
      await load(first);
      vi.setSystemTime(new Date('2027-03-01T09:00:00.000Z'));
      await load(second);
    } finally {
      vi.useRealTimers();
    }

    expect(ledgerOf(first)[0]?.started_at).toBe('2027-03-01T10:00:00.000Z');
    expect(ledgerOf(second)[0]?.started_at).toBe('2027-03-01T10:00:00.001Z');
    expect(storedRows('load-clock').map((row) => row.updated_at)).toEqual(new Array(4).fill('2027-03-01T10:00:00.001Z'));
    expect(brandsOf('load-clock')).toEqual(['Zentar 3', 'Zentar 4', 'Zentar 5', 'Zentar 6']);
    // The file that was loaded last is the one the phone holds, at every start after it.
    expect(await load(second)).toEqual({ status: 'already-loaded' });
  });

  it('begins a stopped load again from its first row once another file of its source was loaded after it', async () => {
    const overtaken = prepared('load-overtaken', '1', madeUp('Mivran', 1, 450));
    const other = prepared('load-overtaken', '2', madeUp('Mivran', 501, 503));
    await expect(load(overtaken, { pause: stopped })).rejects.toThrow('stopped');
    await load(other);
    // The other file took the 200 rows of the stopped load away in its last step.
    expect(brandsOf('load-overtaken')).toHaveLength(3);

    const result = await load(overtaken);

    expect(result).toEqual({ status: 'loaded', rows: 450, resumedFrom: 0 });
    expect(brandsOf('load-overtaken')).toEqual(madeUp('Mivran', 1, 450).map((record) => record.brandName).sort());
    expect(ledgerOf(overtaken)).toMatchObject([{ status: 'completed', row_count: 450, imported_rows: 450, error: null }]);
  });

  it('runs one load at a time: a call made while a load is at work gets the answer of that load', async () => {
    const file = prepared('load-once', '1', madeUp('Fintrel', 1, 3));
    let reads = 0;
    let handOver: (() => void) | undefined;
    const readFile: LoadInput['readFile'] = () => {
      reads += 1;
      return new Promise((resolveFile) => {
        handOver = () => resolveFile({ sha256: file.manifest.sha256, bytes: encoder.encode(file.text) });
      });
    };

    const first = loadBundledCatalog({ manifest: file.manifest, readFile, now: standingClock });
    const second = loadBundledCatalog({ manifest: file.manifest, readFile, now: standingClock });
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0));
    handOver?.();
    const [firstAnswer, secondAnswer] = await Promise.all([first, second]);

    expect(reads).toBe(1);
    expect(firstAnswer).toEqual({ status: 'loaded', rows: 3, resumedFrom: 0 });
    expect(secondAnswer).toBe(firstAnswer);
    expect(brandsOf('load-once')).toHaveLength(3);
  });
});
