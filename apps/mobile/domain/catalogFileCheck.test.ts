import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { catalogFileText } from './catalogFile';
import type { CatalogFileRecord } from './catalogFile';
import { CATALOG_LINE_MAX_BYTES, checkCatalogFile } from './catalogFileCheck';
import type { CheckedCatalogFile } from './catalogFileCheck';
import { turnsOf } from './turns';
import type { Turns } from './turns';

// Every product in this file is made up; none is a row of a data file.

type File = Parameters<typeof checkCatalogFile>[0];
type Wanted = Parameters<typeof checkCatalogFile>[1];

interface Candidate {
  file: File;
  wanted: Wanted;
}

const encoder = new TextEncoder();

function madeUp(brand: string, from: number, to: number): CatalogFileRecord[] {
  const records: CatalogFileRecord[] = [];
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

/** A file as the app holds it: its bytes, and a manifest that fits those bytes. */
function ofBytes(bytes: Uint8Array, source: string, sourceVersion: string, rows: number): Candidate {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return { file: { sha256, bytes }, wanted: { source, sourceVersion, rows, sha256 } };
}

function ofText(text: string, source: string, sourceVersion: string, rows: number): Candidate {
  return ofBytes(encoder.encode(text), source, sourceVersion, rows);
}

/** The bytes of `text` with one byte of a line made 0xff, which no UTF-8 holds. Line 0 is the header. */
function withABrokenByte(text: string, lineIndex: number): Uint8Array {
  const linesBefore = text.split('\n').slice(0, lineIndex);
  const lineBegins = encoder.encode(linesBefore.map((line) => `${line}\n`).join('')).length;
  const bytes = encoder.encode(text);
  bytes[lineBegins + 5] = 0xff;
  return bytes;
}

/** A row whose generic was changed after its key and checksum were made. */
function changedAfterItWasMade(line: string): string {
  return line.replace('"Dalin"', '"Dalim"');
}

interface Watched {
  turns: Turns;
  pauses: () => number;
}

/** Turns whose pauses are counted. `budgetMs` 0: every look at the clock says the turn is over. */
function watched(now: () => number, budgetMs: number, pause: () => Promise<void> = () => Promise.resolve()): Watched {
  let pauses = 0;
  const turns = turnsOf({
    now,
    budgetMs,
    pause: () => {
      pauses += 1;
      return pause();
    },
  });
  return { turns, pauses: () => pauses };
}

/** The clock stands still, so no turn ever ends. */
function unhurried(): Turns {
  return watched(() => 0, 12).turns;
}

function check(candidate: Candidate, turns: Turns = unhurried()): Promise<CheckedCatalogFile> {
  return checkCatalogFile(candidate.file, candidate.wanted, turns);
}

describe('checkCatalogFile', () => {
  const records = madeUp('Vendra', 101, 160);
  const good = catalogFileText({ source: 'check', sourceVersion: '2', records });
  // The header, the 60 row lines, and the empty text after the last line feed.
  const goodLines = good.split('\n');

  /** The good file with its lines changed, and a manifest that fits the changed bytes. */
  function goodWith(change: (line: string, index: number) => string | null): Candidate {
    const lines = goodLines.map(change).filter((line): line is string => line !== null);
    return ofText(lines.join('\n'), 'check', '2', 60);
  }

  it('says yes to the file the app was built with, and gives every row line back as it was written', async () => {
    // A second script and a character of four bytes: a line is cut out of
    // bytes, and a cut in the wrong place would show here.
    const mixed: CatalogFileRecord[] = [
      ...madeUp('Qulox', 1, 58),
      { brandName: 'Qulox Bangla', genericName: '\u09a8\u09be\u09aa\u09be \u09eb\u09e6\u09e6', manufacturer: null, strength: null, dosageForm: null, packSize: null },
      { brandName: 'Qulox Pill', genericName: null, manufacturer: 'Caf\u00e9 Labs', strength: null, dosageForm: null, packSize: 'strip \u{1F48A}' },
    ];
    const text = catalogFileText({ source: 'check-mixed', sourceVersion: '1', records: mixed });
    const lines = text.split('\n');

    const checked = await check(ofText(text, 'check-mixed', '1', 60));

    if (!checked.ok) throw new Error(`refused: ${checked.reason}`);
    for (let rowIndex = 0; rowIndex < 60; rowIndex += 1) {
      expect(checked.rowLine(rowIndex)).toBe(lines[rowIndex + 1]);
    }
    expect(checked.rowLine(58)).toContain('\u09a8\u09be\u09aa\u09be');
    expect(checked.rowLine(59)).toContain('\u{1F48A}');
  });

  it('gives no line for a row that the file does not have', async () => {
    const checked = await check(ofText(good, 'check', '2', 60));

    if (!checked.ok) throw new Error(`refused: ${checked.reason}`);
    // Row -1 would be the header, if rows were counted carelessly.
    expect(checked.rowLine(-1)).toBeNull();
    expect(checked.rowLine(60)).toBeNull();
    expect(checked.rowLine(61)).toBeNull();
  });

  const refused: [string, string, () => Candidate][] = [
    ['whose header names another source', 'header', () => {
      const other = ofText(catalogFileText({ source: 'check-other', sourceVersion: '2', records }), 'check-other', '2', 60);
      return { file: other.file, wanted: { ...other.wanted, source: 'check' } };
    }],
    ['whose header names another version', 'header', () => {
      const other = ofText(catalogFileText({ source: 'check', sourceVersion: '3', records }), 'check', '3', 60);
      return { file: other.file, wanted: { ...other.wanted, sourceVersion: '2' } };
    }],
    ['whose header this app cannot read', 'header', () =>
      goodWith((line, index) => (index === 0 ? line.replace('"format":1', '"format":2') : line))],
    ['that is empty', 'header', () => ofText('', 'check', '2', 60)],
    ['whose first line is not UTF-8', 'header', () => ofBytes(withABrokenByte(good, 0), 'check', '2', 60)],
    // The spaces after the header are allowed by JSON: only its length is wrong.
    ['whose first line is longer than a line may be', 'header', () =>
      goodWith((line, index) => (index === 0 ? `${line}${' '.repeat(CATALOG_LINE_MAX_BYTES)}` : line))],
    ['whose header counts other rows than the app was built with', 'row-count', () => {
      const candidate = ofText(good, 'check', '2', 60);
      return { file: candidate.file, wanted: { ...candidate.wanted, rows: 61 } };
    }],
    ['that lacks its last row', 'row-count', () => goodWith((line, index) => (index === 60 ? null : line))],
    ['that does not end in a line feed', 'row-count', () => goodWith((line, index) => (index === 61 ? null : line))],
    ['that has a line after its last row', 'row-count', () => ofText(`${good}\n`, 'check', '2', 60)],
    ['that has a header and no row', 'row-count', () =>
      ofText(catalogFileText({ source: 'check', sourceVersion: '2', records: [] }), 'check', '2', 0)],
    ['whose first row was changed after it was made', 'sample', () =>
      goodWith((line, index) => (index === 1 ? changedAfterItWasMade(line) : line))],
    ['whose last row was changed after it was made', 'sample', () =>
      goodWith((line, index) => (index === 60 ? changedAfterItWasMade(line) : line))],
    ['with changed rows in its middle', 'sample', () =>
      goodWith((line, index) => (index >= 21 && index <= 40 ? changedAfterItWasMade(line) : line))],
    ['whose first row line is not nine values', 'sample', () => goodWith((line, index) => (index === 1 ? '[]' : line))],
    ['of five rows, one of them changed after it was made', 'sample', () => {
      const small = catalogFileText({ source: 'check', sourceVersion: '2', records: madeUp('Vendra', 201, 205) });
      const changed = small.split('\n').map((line, index) => (index === 3 ? changedAfterItWasMade(line) : line));
      return ofText(changed.join('\n'), 'check', '2', 5);
    }],
    ['whose first row line is not UTF-8', 'sample', () => ofBytes(withABrokenByte(good, 1), 'check', '2', 60)],
    // The row is this app's own in every value: only its length is wrong.
    ['whose first row line is longer than a line may be', 'sample', () => {
      const long = { ...madeUp('Vendra', 301, 301)[0], packSize: 'x'.repeat(CATALOG_LINE_MAX_BYTES) } as CatalogFileRecord;
      const text = catalogFileText({ source: 'check', sourceVersion: '2', records: [long, ...madeUp('Vendra', 302, 305)] });
      return ofText(text, 'check', '2', 5);
    }],
  ];

  it.each(refused)('refuses a file %s', async (_what, reason, candidateOf) => {
    const checked = await check(candidateOf());

    expect(checked).toEqual({ ok: false, reason });
  });

  it('asks the SHA-256 first: a file with another one is refused for that, whatever else is wrong with it', async () => {
    const candidate = ofText('not a catalogue file', 'check', '2', 60);
    const otherHash = createHash('sha256').update('another file').digest('hex');

    const checked = await checkCatalogFile({ ...candidate.file, sha256: otherHash }, candidate.wanted, unhurried());

    expect(checked).toEqual({ ok: false, reason: 'hash' });
  });

  it('looks at about 25 rows, not at every row: a row changed between two of them is handed on as it is', async () => {
    // The SHA-256 is what says the file is the right one. Line 2 is the
    // second row, which lies between the first row and the next one looked at.
    const candidate = goodWith((line, index) => (index === 2 ? changedAfterItWasMade(line) : line));

    const checked = await check(candidate);

    if (!checked.ok) throw new Error(`refused: ${checked.reason}`);
    expect(checked.rowLine(1)).toBe(changedAfterItWasMade(goodLines[2] ?? ''));
    expect(checked.rowLine(1)).toContain('"Dalim"');
  });

  it('gives no text for a row line that is not UTF-8, and still hands on the lines around it', async () => {
    const checked = await check(ofBytes(withABrokenByte(good, 2), 'check', '2', 60));

    if (!checked.ok) throw new Error(`refused: ${checked.reason}`);
    expect(checked.rowLine(0)).toBe(goodLines[1]);
    expect(checked.rowLine(1)).toBeNull();
    expect(checked.rowLine(2)).toBe(goodLines[3]);
  });

  it('gives back a row line of the longest length a line may have, and none that is one byte longer', async () => {
    const longest = 'x'.repeat(CATALOG_LINE_MAX_BYTES);
    const atTheLimit = await check(goodWith((line, index) => (index === 2 ? longest : line)));
    const pastTheLimit = await check(goodWith((line, index) => (index === 2 ? `${longest}x` : line)));

    if (!atTheLimit.ok || !pastTheLimit.ok) throw new Error('refused');
    expect(atTheLimit.rowLine(1)).toBe(longest);
    expect(pastTheLimit.rowLine(1)).toBeNull();
    expect(pastTheLimit.rowLine(2)).toBe(goodLines[3]);
  });

  describe('gives way to whatever waits', () => {
    const many = catalogFileText({ source: 'check-many', sourceVersion: '1', records: madeUp('Scanol', 1, 2000) });

    it('never rests while the clock stands still', async () => {
      const calm = watched(() => 0, 12);

      const checked = await check(ofText(many, 'check-many', '1', 2000), calm.turns);

      expect(checked.ok).toBe(true);
      expect(calm.pauses()).toBe(0);
    });

    it('rests while it finds where the lines of a long file begin: some hundred lines at a time', async () => {
      // The first row is refused, so no rest of the rows looked at is counted.
      const lines = many.split('\n').map((line, index) => (index === 1 ? changedAfterItWasMade(line) : line));
      const hurried = watched(() => 0, 0);

      const checked = await check(ofText(lines.join('\n'), 'check-many', '1', 2000), hurried.turns);

      expect(checked).toEqual({ ok: false, reason: 'sample' });
      expect(hurried.pauses()).toBeGreaterThanOrEqual(2);
      expect(hurried.pauses()).toBeLessThanOrEqual(40);
    });

    it('rests after every row it looks at', async () => {
      const hurried = watched(() => 0, 0);

      const checked = await check(ofText(good, 'check', '2', 60), hurried.turns);

      expect(checked.ok).toBe(true);
      expect(hurried.pauses()).toBe(25);
    });

    it('hands on the failure of a pause that fails', async () => {
      const stopped = watched(() => 0, 0, () => Promise.reject(new Error('stopped')));

      await expect(check(ofText(good, 'check', '2', 60), stopped.turns)).rejects.toThrow('stopped');
    });
  });
});
