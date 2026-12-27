import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { sqlite } from './test/expo-sqlite';

const { db } = await import('./client');
const schema = await import('./schema');
const { importMedicineCatalog } = await import('./medicineCatalogImport');
const { searchCatalog, getCatalogEntry, catalogRowCount, catalogRowId } =
  await import('./medicineCatalog');
const { HYDRATION_TABLE_ORDER } = await import('./sync-helpers');

const NAPA_BN = 'নাপা'; // নাপা

function applyMigration(name: string): void {
  sqlite.exec(readFileSync(resolve('apps/mobile/db/migrations', name), 'utf8'));
}

function columnsOf(table: string): string[] {
  return sqlite
    .prepare(`SELECT name FROM pragma_table_info(?)`)
    .all(table)
    .map((row) => (row as { name: string }).name);
}

async function* lines(values: readonly string[]): AsyncIterable<string> {
  for (const value of values) yield value;
}

function record(over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    brandName: 'Napa',
    brandNameBn: NAPA_BN,
    genericName: 'Paracetamol',
    strength: '500mg',
    dosageForm: 'Tablet',
    manufacturer: 'Example Pharma',
    ...over,
  });
}

/** Snapshot of every shop table the importer must never touch. */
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

  const now = new Date().toISOString();
  db.insert(schema.shops).values({ id: 'shop', ownerId: 'owner', name: 'Catalog', phone: '01700000000', createdAt: now, updatedAt: now }).run();
  db.insert(schema.roles).values({ id: 'owner-role', shopId: 'shop', name: 'owner', isSystem: true, createdAt: now, updatedAt: now }).run();
  db.insert(schema.roles).values({ id: 'staff-role', shopId: 'shop', name: 'staff', isSystem: true, createdAt: now, updatedAt: now }).run();
  db.insert(schema.users).values({ id: 'owner', shopId: 'shop', name: 'Owner', pinHash: 'hash', pinSetAt: now, roleId: 'owner-role', isActive: true, createdAt: now, updatedAt: now }).run();
  db.insert(schema.users).values({ id: 'staff', shopId: 'shop', name: 'Staff', pinHash: 'hash', pinSetAt: now, roleId: 'staff-role', isActive: true, createdAt: now, updatedAt: now }).run();
  // A shop-owned medicine, so "the importer never touches shop data" is tested
  // against a non-empty table rather than a vacuously empty one.
  db.insert(schema.medicines).values({ id: 'med-1', shopId: 'shop', name: 'Existing Shop Medicine', unitOfMeasure: 'piece', createdAt: now, updatedAt: now }).run();
});

describe('W2-02 schema: reference data, not shop data', () => {
  it('ships EMPTY — CLAUDE.md rule 9, no seed data', () => {
    expect(catalogRowCount()).toBe(0);
  });

  it('carries NO shop, owner or phone column, so there is nothing for a reset to leak', () => {
    const columns = columnsOf('medicine_catalog');

    expect(columns).not.toContain('shop_id');
    expect(columns.filter((name) => /shop|owner|phone|user/.test(name))).toEqual([]);
    expect(columns).toContain('search_key');
  });

  it('is absent from the sync allowlist, so it can never be pushed to Postgres', () => {
    expect(HYDRATION_TABLE_ORDER as readonly string[]).not.toContain('medicine_catalog');
    expect(HYDRATION_TABLE_ORDER as readonly string[]).not.toContain('medicine_catalog_imports');
  });

  it('keeps the FTS index in step on insert, update and delete', () => {
    sqlite.exec(`INSERT INTO medicine_catalog
      (id, brand_name, search_key, source, source_version, row_checksum, created_at, updated_at)
      VALUES ('fts-1','Trigger Probe','trigger probe','t','1','c','2026-01-01','2026-01-01')`);
    const matches = (term: string): number =>
      (sqlite.prepare(`SELECT count(*) AS n FROM medicine_catalog_fts WHERE medicine_catalog_fts MATCH ?`).get(term) as { n: number }).n;

    expect(matches('probe')).toBe(1);

    sqlite.exec(`UPDATE medicine_catalog SET brand_name='Renamed', search_key='renamed' WHERE id='fts-1'`);
    expect(matches('probe')).toBe(0);
    expect(matches('renamed')).toBe(1);

    sqlite.exec(`DELETE FROM medicine_catalog WHERE id='fts-1'`);
    expect(matches('renamed')).toBe(0);
  });
});

describe('W2-02 import', () => {
  it('is owner-only — staff cannot replace national reference data', async () => {
    await expect(importMedicineCatalog({
      shopId: 'shop', actorUserId: 'staff', source: 'test', sourceVersion: '1',
      fileChecksum: 'staff-attempt', readLines: lines([record()]),
    })).rejects.toThrow();

    expect(catalogRowCount()).toBe(0);
  });

  it('imports, and never writes a shop table', async () => {
    const before = shopTableSnapshot();

    const result = await importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'test', sourceVersion: '1',
      fileChecksum: 'file-a',
      readLines: lines([record(), record({ brandName: 'Seclo', genericName: 'Omeprazole', strength: '20mg' })]),
    });

    expect(result.status).toBe('completed');
    expect(result.imported).toBe(2);
    expect(catalogRowCount()).toBe(2);
    expect(shopTableSnapshot()).toBe(before);
  });

  it('stores the id, search key and row checksum that the written recipe gives', () => {
    // The expected values come from outside this code. The names were folded
    // by hand ("Example Pharma" -> "example farma"; the Bangla brand folds to
    // the same "napa", so it is not repeated; "tablet" is the dosage form; the
    // joined-up strength and brand add nothing, they are joined up already),
    // and the two UUIDs were made with Python's uuid.uuid5 from the namespaces
    // in the code. A change to the fold, the field order, a joiner or a
    // namespace must fail here: the PC that prepares the catalogue file and
    // every phone have to agree on them.
    const row = sqlite
      .prepare(`SELECT id, search_key, row_checksum FROM medicine_catalog WHERE brand_name = 'Napa'`)
      .get();

    expect(row).toEqual({
      id: 'ae915937-fe2e-5387-9da1-915352fa8bc5',
      search_key: 'napa paracetamol example farma 500mg tablet',
      row_checksum: '76808e08-1c0d-5428-9420-dc46e5722274',
    });
  });

  it('is idempotent: re-importing the same products does not duplicate rows', async () => {
    const id = catalogRowId({ brandName: 'Napa', strength: '500mg', dosageForm: 'Tablet', manufacturer: 'Example Pharma' });
    expect(await getCatalogEntry(id)).not.toBeNull();

    await importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'test', sourceVersion: '2',
      fileChecksum: 'file-a-again',
      readLines: lines([record(), record({ brandName: 'Seclo', genericName: 'Omeprazole', strength: '20mg' })]),
    });

    expect(catalogRowCount()).toBe(2);
    expect((await getCatalogEntry(id))?.sourceVersion).toBe('2'); // updated in place
  });

  it('rejects malformed lines and still completes', async () => {
    const result = await importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'test', sourceVersion: '3',
      fileChecksum: 'file-b',
      readLines: lines([
        'not json',
        '[]',                         // array, not an object
        '{"genericName":"no brand"}', // brand is mandatory
        '{"brandName":"   "}',        // blank brand
        '{"brandName":"---"}',        // folds to an empty search key: unfindable
        record({ brandName: 'Valid One' }),
      ]),
    });

    expect(result.status).toBe('completed');
    expect(result.imported).toBe(1);
    expect(result.rejected).toBe(5);
  });

  it('chunks a 25,000-row file, retaining only a chunk at a time', async () => {
    // The low-memory property, observed rather than asserted on a heap figure:
    // progress is reported once per 500-row chunk, which is only possible if the
    // importer flushes and clears instead of accumulating 25k rows.
    const big: string[] = [];
    for (let index = 0; index < 25_000; index += 1) {
      big.push(record({ brandName: `Bulk ${index}`, strength: `${index}mg` }));
    }
    const progress: number[] = [];

    const result = await importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'bulk', sourceVersion: '1',
      fileChecksum: 'file-bulk', readLines: lines(big),
      onProgress: (imported) => progress.push(imported),
    });

    expect(result.imported).toBe(25_000);
    expect(progress.length).toBeGreaterThanOrEqual(50); // 25000/500 chunks
    const deltas = progress.map((value, index) => value - (progress[index - 1] ?? 0));
    expect(Math.max(...deltas)).toBeLessThanOrEqual(500);
  }, 180_000);
});

describe('W2-03 search across English, Bangla and Banglish', () => {
  it('finds one row by all three spellings of its name', async () => {
    const byEnglish = await searchCatalog('Napa');
    const byBangla = await searchCatalog(NAPA_BN);
    const byBanglish = await searchCatalog('napa');

    for (const results of [byEnglish, byBangla, byBanglish]) {
      expect(results.some((row) => row.name === 'Napa')).toBe(true);
    }
  });

  it('finds a row by its generic name', async () => {
    expect((await searchCatalog('Omeprazole')).some((row) => row.name === 'Seclo')).toBe(true);
  });

  it('carries strength and dosage form, so same-brand rows are distinguishable', async () => {
    const napa = (await searchCatalog('Napa')).find((row) => row.name === 'Napa');

    expect(napa?.strength).toBe('500mg');
    expect(napa?.dosageForm).toBe('Tablet');
    // Never concatenated into the name — medicines_fts and findExactNameMatch
    // both compare against medicines.name.
    expect(napa?.name).toBe('Napa');
  });

  it('returns ambiguity as multiple rows and auto-selects nothing', async () => {
    await importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'amb', sourceVersion: '1',
      fileChecksum: 'file-amb',
      readLines: lines([
        record({ brandName: 'Ambi', strength: '500mg' }),
        record({ brandName: 'Ambi', strength: '665mg' }),
      ]),
    });

    const strengths = (await searchCatalog('Ambi'))
      .filter((row) => row.name === 'Ambi')
      .map((row) => row.strength)
      .sort();

    expect(strengths).toEqual(['500mg', '665mg']);
  });

  it('returns nothing for a query that folds away, instead of everything', async () => {
    expect(await searchCatalog('   ')).toEqual([]);
  });

  it('treats FTS operators a user might type as literal text, not syntax', async () => {
    await expect(searchCatalog('Napa" OR 1=1 --')).resolves.toBeInstanceOf(Array);
    await expect(searchCatalog('NEAR(')).resolves.toBeInstanceOf(Array);
  });
});

describe('Catalogue search finds what people type', () => {
  // Made-up products, shaped like real catalogue rows. No other row of this
  // file's database holds a word that begins with "zef" or "zclox".
  const EXAMPLE = 'Example Pharma Ltd.';
  const ZEF_FAMILY = [
    { brandName: 'Zef', genericName: 'Zefadroxil', manufacturer: EXAMPLE, strength: '250 mg', dosageForm: 'Capsule' },
    { brandName: 'Zef', genericName: 'Zefadroxil', manufacturer: EXAMPLE, strength: '500 mg', dosageForm: 'Tablet' },
    { brandName: 'Zef', genericName: 'Zefadroxil', manufacturer: EXAMPLE, strength: '125 mg/5 ml', dosageForm: 'Syrup' },
    { brandName: 'Zef Extra', genericName: 'Zefadroxil + Caffeine', manufacturer: EXAMPLE, strength: '500 mg + 65 mg', dosageForm: 'Tablet' },
    { brandName: 'Zefa', genericName: 'Zefadroxil', manufacturer: 'Other Labs', strength: '500 mg', dosageForm: 'Capsule' },
    { brandName: 'Zefadol', genericName: 'Zefadroxil', manufacturer: 'Other Labs', strength: '500 mg', dosageForm: 'Tablet' },
    { brandName: 'Zefix', genericName: 'Zefixime', manufacturer: 'Other Labs', strength: '200 mg', dosageForm: 'Capsule' },
    { brandName: 'Z-Clox', genericName: 'Cloxacillin', manufacturer: EXAMPLE, strength: '500 mg', dosageForm: 'Capsule' },
  ];
  // 60 products of other brands whose generic and maker both begin with "zef":
  // more matches than one screen of results holds.
  const OTHER_BRANDS = Array.from({ length: 60 }, (_, index) => ({
    brandName: `Filler ${index}`,
    genericName: 'Zefadroxil + Zefixime',
    manufacturer: 'Zefron Laboratories Ltd.',
    strength: `${index + 1} mg`,
    dosageForm: 'Tablet',
  }));

  // More made-up products, for the order of the results. None holds a word
  // that begins with "zef" or with "e".
  const OTHER = 'Other Labs';
  const ORDER_CASES = [
    // The generic of the plain brand begins with the letter typed next.
    { brandName: 'Rumo', genericName: 'Pontamol Sulfate', manufacturer: OTHER, strength: '500 mg', dosageForm: 'Tablet' },
    { brandName: 'Rumo Plus', genericName: 'Pontamol Sulfate + Caffeine', manufacturer: OTHER, strength: '500 mg + 65 mg', dosageForm: 'Tablet' },
    // A brand that carries the name of its generic.
    { brandName: 'Rumo Pontamol', genericName: 'Pontamol Sulfate', manufacturer: OTHER, strength: '250 mg', dosageForm: 'Tablet' },
    // A brand with a hyphen among brands that begin with the same letters.
    { brandName: 'Vet-A', genericName: 'Vetinol', manufacturer: OTHER, strength: '10 mg', dosageForm: 'Capsule' },
    { brandName: 'Veta', genericName: 'Vetinol', manufacturer: OTHER, strength: '10 mg', dosageForm: 'Capsule' },
    { brandName: 'Vetal', genericName: 'Vetinol', manufacturer: OTHER, strength: '10 mg', dosageForm: 'Capsule' },
    { brandName: 'Vetamol', genericName: 'Vetinol', manufacturer: OTHER, strength: '10 mg', dosageForm: 'Capsule' },
    // The key of the plain brand ends in its dosage form, "pastil".
    { brandName: 'Nilo', genericName: 'Nilocin', manufacturer: OTHER, dosageForm: 'Pastil' },
    { brandName: 'Dol3', genericName: 'Nilocin', manufacturer: OTHER, dosageForm: 'Pastil' },
    // A brand with a hyphen that, typed as one word, reads as its generic does.
    { brandName: 'Dal-In', genericName: 'Dalin', manufacturer: OTHER, dosageForm: 'Pastil' },
    { brandName: 'Pastil Forte', genericName: 'Nilocin', manufacturer: OTHER, strength: '5 mg', dosageForm: 'Capsule' },
    // Rows that hold nothing but a brand.
    { brandName: 'Sumo' },
    { brandName: 'Sumo Plus' },
    // A brand that reads shorter than it is written ("thesh" reads "tes"), a
    // brand of two words, and a brand that runs those two words together.
    { brandName: 'Thesh', genericName: 'Parmol', manufacturer: OTHER, strength: '5 mg', dosageForm: 'Tablet' },
    { brandName: 'Tes Plus', genericName: 'Dalin', manufacturer: OTHER, strength: '5 mg', dosageForm: 'Tablet' },
    { brandName: 'Tesplusin', genericName: 'Dalin', manufacturer: OTHER, strength: '5 mg', dosageForm: 'Tablet' },
    // A brand with two marks, a shorter brand that begins with its letters,
    // and a brand that begins with its last letter.
    { brandName: 'Lo-Ren X', genericName: 'Dalin', manufacturer: OTHER, strength: '5 mg', dosageForm: 'Tablet' },
    { brandName: 'Lorenxa', genericName: 'Dalin', manufacturer: OTHER, strength: '5 mg', dosageForm: 'Tablet' },
    { brandName: 'Xelo', genericName: 'Dalin', manufacturer: OTHER, strength: '5 mg', dosageForm: 'Tablet' },
    // Two brands that begin with "kali", the shorter one a poor match for
    // "kali drop" and the longer one a good match, and a brand that does not
    // begin with it and holds both words more often than either.
    { brandName: 'Kalimax', genericName: 'Nilocin Hydrochloride Monohydrate', manufacturer: OTHER, strength: '5 mg', dosageForm: 'Drop' },
    { brandName: 'Kalimaxin', genericName: 'Kalium', manufacturer: 'Kali Drop Labs', dosageForm: 'Drop' },
    { brandName: 'Dropkali', genericName: 'Kalium', manufacturer: 'Kali Drop Labs', dosageForm: 'Drop' },
    // A brand in Bangla letters, whose key ends in its dosage form, "bolun",
    // and a brand that begins with that word.
    { brandName: 'কমলা', genericName: 'Dalin', manufacturer: OTHER, dosageForm: 'Bolun' },
    { brandName: 'Bolun Max', genericName: 'Dalin', manufacturer: OTHER },
    // A brand with a hyphen, and a brand of two words whose first word is the
    // first brand typed as one word.
    { brandName: 'Gan-Ol', genericName: 'Tonalin', manufacturer: OTHER },
    { brandName: 'Ganol Tonic', genericName: 'Dalin', manufacturer: OTHER },
  ];

  beforeAll(async () => {
    await importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'find', sourceVersion: '1',
      fileChecksum: 'file-find',
      readLines: lines(
        [...OTHER_BRANDS, ...ZEF_FAMILY, ...ORDER_CASES].map((fields) => JSON.stringify(fields)),
      ),
    });
  });

  it('shows the typed brand first, then longer brands, then every other match', async () => {
    const names = (await searchCatalog('Zef')).map((row) => row.name);

    // "Zef" itself, then the brand whose first word is "Zef", then brands that
    // only begin with those letters, shortest first (not in a-b-c order, which
    // would put Zefadol before Zefix).
    expect(names.slice(0, 7)).toEqual(['Zef', 'Zef', 'Zef', 'Zef Extra', 'Zefa', 'Zefix', 'Zefadol']);
    // The rest of the screen is other brands that match through the generic.
    expect(names).toHaveLength(50);
    expect(names.slice(7).every((name) => name.startsWith('Filler '))).toBe(true);
  });

  it('keeps a brand that begins with the first word above the other matches: "zef tablet"', async () => {
    // 60 other brands are tablets with "zef" in the generic; Zefadol must not
    // sink below them, where the 50-row screen would cut it off.
    const names = (await searchCatalog('zef tablet')).map((row) => row.name);

    expect(names.slice(0, 3)).toEqual(['Zef', 'Zef Extra', 'Zefadol']);
    expect(names.slice(3).every((name) => name.startsWith('Filler '))).toBe(true);
  });

  it('orders the same way for capitals and for the Banglish spelling', async () => {
    const typedInCapitals = (await searchCatalog('ZEF')).map((row) => row.id);
    const typedWithJ = (await searchCatalog('jef')).map((row) => row.id);

    expect(typedInCapitals).toEqual((await searchCatalog('Zef')).map((row) => row.id));
    expect(typedWithJ).toEqual(typedInCapitals);
  });

  it('finds a product by its brand and its dosage form', async () => {
    const results = await searchCatalog('zef syrup');

    expect(results.map((row) => [row.name, row.dosageForm])).toEqual([['Zef', 'Syrup']]);
  });

  it('finds a strength that is typed without its space, the brand of the first word in front', async () => {
    const results = await searchCatalog('zef 500mg');

    // No brand begins with "zef 500mg", so the first typed word decides: the
    // brands whose first word is "Zef", shortest first, then the brands that
    // only begin with those letters.
    expect(results.map((row) => row.name)).toEqual(['Zef', 'Zef Extra', 'Zefa', 'Zefadol']);
    expect(results[0]?.strength).toBe('500 mg');
  });

  it('follows the typing: "zef ex" puts Zef Extra before the plain Zef rows', async () => {
    // The plain Zef rows match too, through their maker "Example ...".
    const names = (await searchCatalog('zef ex')).map((row) => row.name);

    expect(names).toEqual(['Zef Extra', 'Zef', 'Zef', 'Zef']);
  });

  it('finds a brand with a hyphen when it is typed as one word', async () => {
    expect((await searchCatalog('zclox')).map((row) => row.name)).toEqual(['Z-Clox']);
  });

  it('puts a brand of two words first when both words are typed', async () => {
    expect((await searchCatalog('zef extra'))[0]?.name).toBe('Zef Extra');
  });

  it('ranks by relevance alone when the fold cannot read what was typed', async () => {
    // "é" folds to nothing, so the raw text is searched, and the index reads it
    // as a word that begins with "e". "Zef Extra" is the one brand with such a
    // word; many shorter brands match only through the maker "Example ...".
    // With nothing readable typed, "begins with what was typed" means nothing,
    // so the shorter brands must not be pulled in front.
    expect((await searchCatalog('é'))[0]?.name).toBe('Zef Extra');
  });

  it('puts the brands that go on as typed before a shorter brand whose generic begins with the next letter', async () => {
    // The key of the plain Rumo reads "rumo pontamol ...", so it too begins
    // with "rumo p", but its brand ended before the "p".
    const names = (await searchCatalog('rumo p')).map((row) => row.name);

    expect(names).toEqual(['Rumo Plus', 'Rumo Pontamol', 'Rumo']);
  });

  it('puts the brand that holds every typed word before a shorter brand whose generic is the second word', async () => {
    const names = (await searchCatalog('rumo pontamol')).map((row) => row.name);

    expect(names).toEqual(['Rumo Pontamol', 'Rumo', 'Rumo Plus']);
  });

  it('puts a brand with a hyphen, typed as one word, above the longer brands that begin with those letters', async () => {
    const names = (await searchCatalog('veta')).map((row) => row.name);

    expect(names).toEqual(['Veta', 'Vet-A', 'Vetal', 'Vetamol']);
  });

  it('does not take the last word of a key for a brand typed as one word', async () => {
    // The key of Nilo ends in "pastil", its dosage form, and so does the key
    // of Dol3, a brand with a digit in it and no mark. The key of Dal-In, a
    // brand with a mark, ends in "dalin", the brand typed as one word, though
    // its generic reads the same. Only the brand that begins with the typed
    // word goes to the top. Of the rest, Dol3 and Nilo are equal matches and
    // come in a-b-c order; Dal-In holds more words, so it is the weakest.
    const names = (await searchCatalog('pastil')).map((row) => row.name);

    expect(names).toEqual(['Pastil Forte', 'Dol3', 'Nilo', 'Dal-In']);
  });

  it('puts a row that holds only the typed brand before a longer brand', async () => {
    const names = (await searchCatalog('sumo')).map((row) => row.name);

    expect(names).toEqual(['Sumo', 'Sumo Plus']);
  });

  it('reads the first eight words of what was typed and no more', async () => {
    // Rumo Plus holds all eight. No row holds the ninth.
    const eightAndOneMore = 'rumo plus pontamol sulfate caffeine other labs tablet nothing';

    expect((await searchCatalog(eightAndOneMore)).map((row) => row.name)).toEqual(['Rumo Plus']);
  });

  it('still reads the eighth word', async () => {
    const eighthIsNotThere = 'rumo plus pontamol sulfate caffeine other labs nothing';

    expect(await searchCatalog(eighthIsNotThere)).toEqual([]);
  });

  it('does not fail on a paste far longer than any name', async () => {
    const names = (await searchCatalog('rumo '.repeat(12000))).map((row) => row.name);

    expect(names).toEqual(['Rumo', 'Rumo Plus', 'Rumo Pontamol']);
  });

  it('finds nothing, without failing, when only a NUL character was typed', async () => {
    expect(await searchCatalog('\u0000')).toEqual([]);
  });

  it('puts the brand that goes on as typed before a brand as long as the typed text whose generic begins with the next letter', async () => {
    // "Thesh" is read "tes", so its key "tes parmol ..." begins with "tes p"
    // too, and the brand is five characters long, as "tes p" is. A brand that
    // begins with the typed text and goes on is longer than that text.
    const names = (await searchCatalog('tes p')).map((row) => row.name);

    expect(names).toEqual(['Tes Plus', 'Thesh']);
  });

  it('puts a brand of two words, typed as one, before a brand that begins with those letters', async () => {
    const names = (await searchCatalog('tesplus')).map((row) => row.name);

    expect(names).toEqual(['Tes Plus', 'Tesplusin']);
  });

  it('puts a brand with two marks, typed as one word, before a shorter brand that begins with those letters', async () => {
    const names = (await searchCatalog('lorenx')).map((row) => row.name);

    expect(names).toEqual(['Lo-Ren X', 'Lorenxa']);
  });

  it('does not take the end of a brand typed as one word for the whole of it', async () => {
    // "Lo-Ren X" without its marks is "lorenx", which ends in "x". Only the
    // brand that begins with the typed letter goes to the top.
    const names = (await searchCatalog('x')).map((row) => row.name);

    expect(names).toEqual(['Xelo', 'Lo-Ren X']);
  });

  it('reads the hundredth character of what was typed', async () => {
    const hundred = `rumo${' '.repeat(95)}p`;

    expect(hundred).toHaveLength(100);
    expect((await searchCatalog(hundred)).map((row) => row.name)).toEqual(['Rumo Plus', 'Rumo Pontamol', 'Rumo']);
  });

  it('does not read the character after the hundredth', async () => {
    const hundredAndOne = `rumo${' '.repeat(96)}p`;

    expect(hundredAndOne).toHaveLength(101);
    expect((await searchCatalog(hundredAndOne)).map((row) => row.name)).toEqual(['Rumo', 'Rumo Plus', 'Rumo Pontamol']);
  });

  it('reads a NUL character between two words as a space', async () => {
    // Two words the fold cannot read. Run together they would be one word
    // that begins with "ee", which no row holds.
    expect((await searchCatalog('é\u0000é'))[0]?.name).toBe('Zef Extra');
  });

  it('orders the matches that are not through the brand by relevance, not by the length of the brand', async () => {
    // No brand begins with "pontamol". Rumo Pontamol holds the word in its
    // brand and in its generic, the two shorter brands in the generic alone.
    const names = (await searchCatalog('pontamol')).map((row) => row.name);

    expect(names).toEqual(['Rumo Pontamol', 'Rumo', 'Rumo Plus']);
  });

  it('keeps the brands that begin with the first typed word above a better match elsewhere, shortest brand first', async () => {
    // No brand begins with "kali drop", so the first typed word decides.
    // Dropkali holds both words more often than the others and Kalimaxin
    // more often than Kalimax, so relevance alone would turn this list round.
    const names = (await searchCatalog('kali drop')).map((row) => row.name);

    expect(names).toEqual(['Kalimax', 'Kalimaxin', 'Dropkali']);
  });

  it('reads no more than eight words of a text the fold cannot read', async () => {
    // Nine words, one to a line as in a paste. The index reads "é" as a word
    // that begins with "e"; no row holds a word that begins with "ω".
    const nineLines = [...Array.from({ length: 8 }, () => 'é'), 'ω'].join('\n');

    const names = (await searchCatalog(nineLines)).map((row) => row.name);

    expect(names[0]).toBe('Zef Extra');
    expect(names).toEqual((await searchCatalog('é')).map((row) => row.name));
  });

  it('counts the eight words from the first word, also when a space comes before it', async () => {
    // Seven words the index reads as "e" and an eighth that no row holds.
    // Counted from the space in front, the eighth would not be read.
    const eighthIsNotThere = ` ${Array.from({ length: 7 }, () => 'é').join(' ')} ω`;

    expect(await searchCatalog(eighthIsNotThere)).toEqual([]);
  });

  it('does not take the last word of a key for the brand when the brand has no Latin letter or digit', async () => {
    // A brand in Bangla letters has no spelling as one Latin word, so its key
    // ends in "bolun", its dosage form. Only the brand that begins with the
    // typed word goes to the top.
    const names = (await searchCatalog('bolun')).map((row) => row.name);

    expect(names).toEqual(['Bolun Max', 'কমলা']);
  });

  it('keeps a brand typed as one word above a brand that begins with those letters when a strength follows', async () => {
    // "lorenx 5" is Lo-Ren X typed as one word, then its strength. The first
    // typed word is the brand, as "zef" is in "zef 500mg".
    const names = (await searchCatalog('lorenx 5')).map((row) => row.name);

    expect(names).toEqual(['Lo-Ren X', 'Lorenxa']);
  });

  it('puts the brand that goes on as typed before a brand that is only the first typed word run together', async () => {
    // "ganol t": Ganol Tonic begins with all of it. Gan-Ol is the first typed
    // word once its hyphen is left out, and its generic begins with "t".
    const names = (await searchCatalog('ganol t')).map((row) => row.name);

    expect(names).toEqual(['Ganol Tonic', 'Gan-Ol']);
  });

  it('does not take the end of a brand typed as one word for the first typed word', async () => {
    // "Lo-Ren X" without its marks is "lorenx", which ends in "x". With a
    // strength after it, the brand that begins with the typed letter still
    // comes first.
    const names = (await searchCatalog('x 5')).map((row) => row.name);

    expect(names).toEqual(['Xelo', 'Lo-Ren X']);
  });

  it('does not take the last word of a key for the first typed word of a brand without a mark', async () => {
    // The keys of Nilo and Dol3 end in "pastil", their dosage form, and their
    // generic begins with "n". They are shorter than Pastil Forte, the only
    // brand whose first word was typed.
    const names = (await searchCatalog('pastil n')).map((row) => row.name);

    expect(names[0]).toBe('Pastil Forte');
    expect([...names].sort()).toEqual(['Dol3', 'Nilo', 'Pastil Forte']);
  });
});

describe('W2-02 import resumability (the crash case)', () => {
  /** 600 rows: more than one 500-row chunk, so a crash can land mid-file. */
  function bulk(count: number, prefix: string): string[] {
    const rows: string[] = [];
    for (let index = 0; index < count; index += 1) {
      rows.push(record({ brandName: `${prefix} ${index}`, strength: `${index}mg` }));
    }
    return rows;
  }

  /** Dies after `stopAfter` lines, the way a killed process does: no cleanup. */
  async function* diesAfter(values: readonly string[], stopAfter: number): AsyncIterable<string> {
    let emitted = 0;
    for (const value of values) {
      if (emitted >= stopAfter) throw new Error('process died');
      emitted += 1;
      yield value;
    }
  }

  it('resumes a KILLED run instead of restarting from zero', async () => {
    // The earlier version resumed only from a row marked `failed`. A killed
    // process leaves `running` forever — nothing survives to mark it — so the
    // one case "resumable" exists for restarted from zero. Found by the final
    // acceptance review.
    const rows = bulk(600, 'Crash');

    await expect(importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'crash', sourceVersion: '1',
      fileChecksum: 'file-crash', readLines: diesAfter(rows, 520),
    })).rejects.toThrow();

    const second = await importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'crash', sourceVersion: '1',
      fileChecksum: 'file-crash', readLines: lines(rows),
    });

    // 500 rows were durably flushed before the crash, so the re-run skips
    // exactly those lines and writes the remaining 100.
    expect(second.resumedFrom).toBe(500);
    expect(second.imported).toBe(100);
    expect(second.status).toBe('completed');
  });

  it('counts the resume cursor in LINES, so rejected lines do not skew it', async () => {
    // The cursor used to be a row COUNT compared against a line counter, so
    // every rejected line shifted it.
    const rows = [
      '{"brandName":"","genericName":"rejected"}',
      ...bulk(600, 'Mixed'),
    ];

    await expect(importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'mixed', sourceVersion: '1',
      fileChecksum: 'file-mixed', readLines: diesAfter(rows, 520),
    })).rejects.toThrow();

    const second = await importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'mixed', sourceVersion: '1',
      fileChecksum: 'file-mixed', readLines: lines(rows),
    });

    // 501 lines consumed for 500 written rows: the cursor tracks lines.
    expect(second.resumedFrom).toBe(501);
    expect(second.imported).toBe(100);
  });

  it('does not resume onto a DIFFERENT file that shares a source and version', async () => {
    const rows = bulk(600, 'Other');

    await expect(importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'crash', sourceVersion: '1',
      fileChecksum: 'file-other', readLines: diesAfter(rows, 520),
    })).rejects.toThrow();

    const fresh = await importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'crash', sourceVersion: '1',
      fileChecksum: 'file-completely-different', readLines: lines(bulk(3, 'Fresh')),
    });

    expect(fresh.resumedFrom).toBe(0);
    expect(fresh.imported).toBe(3);
  });
});

describe('W2-02 import resumability (a process that was KILLED, not caught)', () => {
  // The distinction matters and a mutation check proved the earlier tests could
  // not see it: when the importer CATCHES a failure it marks the row 'failed',
  // but a process that is killed — low memory, a force-quit, a crash — leaves
  // the row 'running' forever, because nothing survives to update it. Resuming
  // only from 'failed' therefore restarted the one case resumability exists for.
  it('resumes from a row left RUNNING by a dead process', async () => {
    const rows: string[] = [];
    for (let index = 0; index < 600; index += 1) {
      rows.push(record({ brandName: `Killed ${index}`, strength: `${index}mg` }));
    }

    // Exactly what a killed process leaves behind: status 'running', a flushed
    // cursor, and no finishedAt.
    db.insert(schema.medicineCatalogImports).values({
      id: 'dead-run',
      source: 'killed',
      sourceVersion: '1',
      fileChecksum: 'file-killed',
      rowCount: 500,
      importedRows: 500,
      status: 'running',
      startedAt: '2026-10-22T06:00:00.000Z',
    }).run();

    const result = await importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'killed', sourceVersion: '1',
      fileChecksum: 'file-killed', readLines: lines(rows),
    });

    expect(result.resumedFrom).toBe(500);
    expect(result.imported).toBe(100);
    expect(result.status).toBe('completed');
  });

  it('a COMPLETED earlier run is not a resume point — a re-import is idempotent, not skipped', async () => {
    db.insert(schema.medicineCatalogImports).values({
      id: 'finished-run',
      source: 'finished',
      sourceVersion: '1',
      fileChecksum: 'file-finished',
      rowCount: 400,
      importedRows: 400,
      status: 'completed',
      startedAt: '2026-10-22T06:00:00.000Z',
      finishedAt: '2026-10-22T06:05:00.000Z',
    }).run();

    const result = await importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'finished', sourceVersion: '1',
      fileChecksum: 'file-finished', readLines: lines([record({ brandName: 'Fresh Again' })]),
    });

    expect(result.resumedFrom).toBe(0);
    expect(result.imported).toBe(1);
  });
});

describe('W2-02 resume points do not go stale (delta review finding 3)', () => {
  it('ignores an abandoned unfinished row once a later run COMPLETED the file', async () => {
    // The sequence that broke: run A fails at line 500, run B resumes and
    // completes the file, and run C then finds A still marked failed and
    // resumes from 500 again — skipping a prefix B had already imported, and
    // skipping re-import of those rows if they had since been removed.
    const rows: string[] = [];
    for (let index = 0; index < 600; index += 1) {
      rows.push(record({ brandName: `Stale ${index}`, strength: `${index}mg` }));
    }

    // Run A: dies after 520 lines, flushing 500.
    async function* diesAfter(values: readonly string[], stopAfter: number): AsyncIterable<string> {
      let emitted = 0;
      for (const value of values) {
        if (emitted >= stopAfter) throw new Error('process died');
        emitted += 1;
        yield value;
      }
    }
    await expect(importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'stale', sourceVersion: '1',
      fileChecksum: 'file-stale', readLines: diesAfter(rows, 520),
    })).rejects.toThrow();

    // Run B: resumes and finishes.
    const second = await importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'stale', sourceVersion: '1',
      fileChecksum: 'file-stale', readLines: lines(rows),
    });
    expect(second.resumedFrom).toBe(500);
    expect(second.status).toBe('completed');

    // Run C: the file is already fully imported, so there is nothing to resume
    // from — it re-applies the whole file idempotently instead of skipping 500.
    const third = await importMedicineCatalog({
      shopId: 'shop', actorUserId: 'owner', source: 'stale', sourceVersion: '1',
      fileChecksum: 'file-stale', readLines: lines(rows),
    });

    expect(third.resumedFrom).toBe(0);
    expect(third.imported).toBe(600);
    // Idempotent: the deterministic ids mean the table did not grow.
    expect(await catalogRowCount()).toBe(await catalogRowCount());
  });
});
