import { afterEach, describe, expect, it } from 'vitest';
import type { CatalogLoadInput, CatalogLoadResult } from '../db/medicineCatalogLoad';
import {
  getCatalogLoadState,
  setCatalogLoadState,
  subscribeCatalogLoadState,
} from '../state/catalogLoadState';
import { loadCatalogForSearch } from './catalogLoad';

// No file and no database here: the loader is a stand-in that plays one
// course of a load, and the test reads what the screens would be told.

const MANIFEST = { source: 'made-up', sourceVersion: '1', rows: 450, sha256: 'made-up-hash' };
const FILE = { sha256: 'made-up-hash', bytes: new Uint8Array(0) };

type Loader = (input: CatalogLoadInput) => Promise<CatalogLoadResult>;

interface OtherParts {
  readFile?: () => Promise<typeof FILE>;
  /** Left out: the phone holds no catalogue row. */
  hasRows?: () => boolean;
}

/** Runs the service with a stand-in loader and returns every state it told. */
async function statesToldBy(load: Loader, other: OtherParts = {}) {
  const told: unknown[] = [];
  const leave = subscribeCatalogLoadState(() => told.push(getCatalogLoadState()));
  const answer = await loadCatalogForSearch({
    manifest: MANIFEST,
    readFile: other.readFile ?? (() => Promise.resolve(FILE)),
    hasRows: other.hasRows ?? (() => false),
    load,
  });
  leave();
  return { told, answer };
}

afterEach(() => {
  setCatalogLoadState({ phase: 'not-loaded' });
});

describe('loadCatalogForSearch', () => {
  it('says only "loaded" when the catalogue is in already, and does not read the file', async () => {
    let reads = 0;

    const { told, answer } = await statesToldBy(() => Promise.resolve({ status: 'already-loaded' }), {
      readFile: () => {
        reads += 1;
        return Promise.resolve(FILE);
      },
    });

    expect(told).toEqual([{ phase: 'loaded' }]);
    expect(answer).toEqual({ status: 'already-loaded' });
    expect(reads).toBe(0);
  });

  it('says how far a load is, from the moment the file is asked for to the last row', async () => {
    const { told, answer } = await statesToldBy(async (input) => {
      await input.readFile();
      input.onProgress?.(200, 450);
      input.onProgress?.(400, 450);
      input.onProgress?.(450, 450);
      return { status: 'loaded', rows: 450, resumedFrom: 0 };
    });

    expect(told).toEqual([
      { phase: 'loading', percent: 0 },
      { phase: 'loading', percent: 44 },
      { phase: 'loading', percent: 88 },
      { phase: 'loading', percent: 99 },
      { phase: 'loaded' },
    ]);
    expect(answer).toEqual({ status: 'loaded', rows: 450, resumedFrom: 0 });
  });

  it('hands the loader the manifest and the file it was given', async () => {
    let seen: unknown;

    await statesToldBy(async (input) => {
      seen = { manifest: input.manifest, file: await input.readFile() };
      return { status: 'loaded', rows: 450, resumedFrom: 0 };
    });

    expect(seen).toEqual({ manifest: MANIFEST, file: FILE });
  });

  it('says the catalogue is not there when the file is refused and the phone holds no row', async () => {
    const { told, answer } = await statesToldBy(async (input) => {
      await input.readFile();
      return { status: 'refused', reason: 'hash' };
    });

    expect(told).toEqual([{ phase: 'loading', percent: 0 }, { phase: 'not-loaded' }]);
    expect(answer).toEqual({ status: 'refused', reason: 'hash' });
  });

  it('does not throw when the load fails: it says the catalogue is not there and hands the failure back', async () => {
    const failure = new Error('write failed');

    const { told, answer } = await statesToldBy(async (input) => {
      await input.readFile();
      input.onProgress?.(200, 450);
      throw failure;
    });

    expect(told).toEqual([
      { phase: 'loading', percent: 0 },
      { phase: 'loading', percent: 44 },
      { phase: 'not-loaded' },
    ]);
    expect(answer).toEqual({ status: 'failed', error: failure });
  });

  it('does not throw when the file cannot be read', async () => {
    const failure = new Error('no such file');

    const { told, answer } = await statesToldBy(
      async (input) => {
        await input.readFile();
        return { status: 'loaded', rows: 450, resumedFrom: 0 };
      },
      { readFile: () => Promise.reject(failure) },
    );

    expect(told).toEqual([{ phase: 'loading', percent: 0 }, { phase: 'not-loaded' }]);
    expect(answer).toEqual({ status: 'failed', error: failure });
  });

  it('says the catalogue is incomplete, not missing, when the file is refused and rows are on the phone', async () => {
    const { told, answer } = await statesToldBy(
      async (input) => {
        await input.readFile();
        return { status: 'refused', reason: 'hash' };
      },
      { hasRows: () => true },
    );

    expect(told).toEqual([{ phase: 'loading', percent: 0 }, { phase: 'incomplete' }]);
    expect(answer).toEqual({ status: 'refused', reason: 'hash' });
  });

  it('says the catalogue is incomplete when a load fails after rows went in', async () => {
    const failure = new Error('write failed');

    const { told, answer } = await statesToldBy(
      async (input) => {
        await input.readFile();
        input.onProgress?.(200, 450);
        throw failure;
      },
      { hasRows: () => true },
    );

    expect(told).toEqual([
      { phase: 'loading', percent: 0 },
      { phase: 'loading', percent: 44 },
      { phase: 'incomplete' },
    ]);
    expect(answer).toEqual({ status: 'failed', error: failure });
  });

  it('says the catalogue is not there, and still does not throw, when the phone cannot say whether it holds rows', async () => {
    const { told, answer } = await statesToldBy(
      async (input) => {
        await input.readFile();
        return { status: 'refused', reason: 'hash' };
      },
      {
        hasRows: () => {
          throw new Error('database is closed');
        },
      },
    );

    expect(told).toEqual([{ phase: 'loading', percent: 0 }, { phase: 'not-loaded' }]);
    expect(answer).toEqual({ status: 'refused', reason: 'hash' });
  });

  it.each([
    ['is in already', { status: 'already-loaded' }],
    ['was loaded', { status: 'loaded', rows: 450, resumedFrom: 0 }],
  ] as const)('does not ask whether rows are on the phone when the catalogue %s', async (_what, result) => {
    let asked = 0;

    await statesToldBy(() => Promise.resolve(result), {
      hasRows: () => {
        asked += 1;
        return true;
      },
    });

    expect(asked).toBe(0);
  });
});

describe('the catalogue state that screens read', () => {
  it('says "not loaded" until a load has said otherwise', () => {
    expect(getCatalogLoadState()).toEqual({ phase: 'not-loaded' });
  });

  it('tells a screen of every change, and of none after the screen has left', () => {
    let calls = 0;
    const leave = subscribeCatalogLoadState(() => {
      calls += 1;
    });

    setCatalogLoadState({ phase: 'loading', percent: 10 });
    setCatalogLoadState({ phase: 'loaded' });
    leave();
    setCatalogLoadState({ phase: 'not-loaded' });

    expect(calls).toBe(2);
  });

  it('does not tell a screen again when nothing changed', () => {
    setCatalogLoadState({ phase: 'loading', percent: 10 });
    let calls = 0;
    const leave = subscribeCatalogLoadState(() => {
      calls += 1;
    });

    setCatalogLoadState({ phase: 'loading', percent: 10 });
    leave();

    expect(calls).toBe(0);
  });
});
