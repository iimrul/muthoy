// The catalogue file that the app is built with (apps/mobile/assets/catalog/),
// put through the app's own loader (db/medicineCatalogLoad.ts) into a real
// SQLite database: the committed file and the committed manifest belong
// together, every row goes in, the search finds them, and the next start of
// the app has nothing left to do.
//
// The loader itself is tested with made-up products in
// medicine-catalog-load.sqlite.test.ts, and the file's bytes and rows in
// domain/bundledCatalogFile.test.ts. This file is the two together.
//
// The medicines are not the app's own data: the file was made from a public
// data set and is used by the founder's decision of 2026-12-26; the licence
// condition of docs/plans/medicine-catalog-provenance.md is not met.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { sqlite } from './test/expo-sqlite';

const { catalogHasRows, loadBundledCatalog } = await import('./medicineCatalogLoad');
const { searchCatalog } = await import('./medicineCatalog');

const FOLDER = resolve('apps/mobile/assets/catalog');

/** More than 21,000 rows go in, in about a hundred transactions: seconds on a PC, more on a busy one. */
const WHOLE_FILE_TIMEOUT_MS = 180_000;

function applyMigration(name: string): void {
  sqlite.exec(readFileSync(resolve('apps/mobile/db/migrations', name), 'utf8'));
}

interface BuiltWith {
  source: string;
  sourceVersion: string;
  rows: number;
  sha256: string;
}

/** The four things of the manifest that the app hands to the loader. */
function manifestOfTheBuild(): BuiltWith {
  const { source, sourceVersion, rows, sha256 } = JSON.parse(
    readFileSync(resolve(FOLDER, 'medicine-catalog.manifest.json'), 'utf8'),
  ) as BuiltWith;
  return { source, sourceVersion, rows, sha256 };
}

/**
 * The file as the phone's reader hands it over (native/catalogFileReader.ts):
 * its bytes, and the SHA-256 of those bytes. Plain bytes, as on a phone: what
 * Node reads a file into has search methods of its own.
 */
function fileAsThePhoneReadsIt(): { sha256: string; bytes: Uint8Array } {
  const bytes = new Uint8Array(readFileSync(resolve(FOLDER, 'medicine-catalog.jsonl')));
  return { sha256: createHash('sha256').update(bytes).digest('hex'), bytes };
}

function rowsOf(source: string): number {
  const counted = sqlite.prepare('SELECT count(*) AS rows FROM medicine_catalog WHERE source = ?').get(source) as { rows: number };
  return counted.rows;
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
});

describe('The catalogue file of this build, loaded by the app itself', () => {
  const manifest = manifestOfTheBuild();
  const readFile = vi.fn(() => Promise.resolve(fileAsThePhoneReadsIt()));
  const noWait = (): Promise<void> => Promise.resolve();

  it('finds no catalogue row on a phone that never loaded one', () => {
    expect(catalogHasRows()).toBe(false);
  });

  it('loads every row of the committed file, held to the committed manifest', async () => {
    const result = await loadBundledCatalog({ manifest, readFile, pause: noWait });

    expect(result).toEqual({ status: 'loaded', rows: manifest.rows, resumedFrom: 0 });
    expect(rowsOf(manifest.source)).toBe(manifest.rows);
    expect(catalogHasRows()).toBe(true);
  }, WHOLE_FILE_TIMEOUT_MS);

  it('finds a medicine of the file by the name it is sold under', async () => {
    // The first medicine of the file, whichever that is.
    const text = readFileSync(resolve(FOLDER, 'medicine-catalog.jsonl'), 'utf8');
    const firstRow = JSON.parse(text.split('\n', 2)[1] ?? '[]') as unknown[];
    const brandName = String(firstRow[1]);

    const found = await searchCatalog(brandName);

    expect(found.map((row) => row.name)).toContain(brandName);
  });

  it('has nothing to do at the next start: the file is not read again', async () => {
    readFile.mockClear();

    const result = await loadBundledCatalog({ manifest, readFile, pause: noWait });

    expect(result).toEqual({ status: 'already-loaded' });
    expect(readFile).not.toHaveBeenCalled();
    expect(rowsOf(manifest.source)).toBe(manifest.rows);
  });
});
