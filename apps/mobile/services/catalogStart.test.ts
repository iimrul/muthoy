// The start of the catalogue load (services/catalogStart.ts): it puts the
// manifest of the build, the reader of the file and the loader together, and
// reports how the load ended.
//
// Stand-ins: the loader (no database here) and the phone under the reader
// (no asset library). Real: the reader's own module, the service that tells
// the screens (services/catalogLoad.ts), and monitoring with its redaction,
// read back from its local buffer. So a report seen here is the report a
// phone would keep.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CatalogLoadInput, CatalogLoadRefusal, CatalogLoadResult } from '../db/medicineCatalogLoad';
import { clearReports, readReports } from '../monitoring';
import type { CatalogFileReadStep } from '../native/catalogFileReader';
import {
  getCatalogLoadState,
  setCatalogLoadState,
  subscribeCatalogLoadState,
} from '../state/catalogLoadState';

type Loader = (input: CatalogLoadInput) => Promise<CatalogLoadResult>;

const world = vi.hoisted(() => ({
  load: null as null | ((input: never) => Promise<unknown>),
  inputs: [] as unknown[],
  rowsOnThePhone: false,
  askedForRows: 0,
  assetsAskedFor: [] as unknown[],
}));

vi.mock('../db/medicineCatalogLoad', () => ({
  loadBundledCatalog: (input: never) => {
    world.inputs.push(input);
    if (!world.load) throw new Error('this test set no loader');
    return world.load(input);
  },
  catalogHasRows: () => {
    world.askedForRows += 1;
    return world.rowsOnThePhone;
  },
}));

// The phone under the reader. No asset library answers in a test, so a read
// ends the way it ends on a phone whose copy cannot be made.
vi.mock('../native/catalogAsset', () => ({ CATALOG_ASSET_MODULE: 4711 }));
vi.mock('expo-asset', () => ({
  Asset: {
    fromModule: (moduleId: unknown) => {
      world.assetsAskedFor.push(moduleId);
      throw new Error('no asset library in a test: file:///data/user/0/app/cache/x.jsonl');
    },
  },
}));
vi.mock('expo-file-system', () => ({ File: class {} }));

const { startCatalogLoad } = await import('./catalogStart');
const { CatalogFileReadError } = await import('../native/catalogFileReader');

const COMMITTED = JSON.parse(
  readFileSync(resolve(process.cwd(), 'apps/mobile/assets/catalog/medicine-catalog.manifest.json'), 'utf8'),
) as { source: string; sourceVersion: string; rows: number; sha256: string };

function loaderIs(load: Loader): void {
  world.load = load as never;
}

/** What monitoring kept, without the time it kept it at. */
function reports(): { event: string; errorKind: string; route: string }[] {
  return readReports().map(({ event, errorKind, route }) => ({ event, errorKind, route }));
}

afterEach(() => {
  world.load = null;
  world.inputs.length = 0;
  world.rowsOnThePhone = false;
  world.askedForRows = 0;
  world.assetsAskedFor.length = 0;
  clearReports();
  setCatalogLoadState({ phase: 'not-loaded' });
});

describe('startCatalogLoad', () => {
  it('hands the loader the manifest this build was made with', async () => {
    loaderIs(() => Promise.resolve({ status: 'already-loaded' }));

    await startCatalogLoad();

    expect(world.inputs).toHaveLength(1);
    expect((world.inputs[0] as CatalogLoadInput).manifest).toEqual({
      source: COMMITTED.source,
      sourceVersion: COMMITTED.sourceVersion,
      rows: COMMITTED.rows,
      sha256: COMMITTED.sha256,
    });
  });

  it('hands the loader the reader of the file this build carries, and names the step that reader failed at', async () => {
    loaderIs(async (input) => {
      await input.readFile();
      return { status: 'loaded', rows: 1, resumedFrom: 0 };
    });

    await expect(startCatalogLoad()).resolves.toBeUndefined();

    expect(world.assetsAskedFor).toEqual([4711]);
    expect(reports()).toEqual([
      { event: 'db.medicine_catalog.failed.asset', errorKind: 'CatalogFileReadError', route: 'startup' },
    ]);
    expect(JSON.stringify(readReports())).not.toMatch(/file:|cache|jsonl/);
  });

  it('reports a load that put the rows in, once, and the screens hear "loaded"', async () => {
    loaderIs(() => Promise.resolve({ status: 'loaded', rows: COMMITTED.rows, resumedFrom: 0 }));

    await startCatalogLoad();

    expect(reports()).toEqual([{ event: 'db.medicine_catalog.loaded', errorKind: 'unknown', route: 'unknown' }]);
    expect(getCatalogLoadState()).toEqual({ phase: 'loaded' });
  });

  it('reports nothing when the catalogue was in already', async () => {
    loaderIs(() => Promise.resolve({ status: 'already-loaded' }));

    await startCatalogLoad();

    expect(reports()).toEqual([]);
    expect(getCatalogLoadState()).toEqual({ phase: 'loaded' });
  });

  it('reports a file the loader refused, by the reason, and the screens hear what rows are left', async () => {
    world.rowsOnThePhone = true;
    loaderIs(() => Promise.resolve({ status: 'refused', reason: 'hash' }));

    await startCatalogLoad();

    expect(reports()).toEqual([{ event: 'db.medicine_catalog.refused.hash', errorKind: 'unknown', route: 'unknown' }]);
    expect(world.askedForRows).toBe(1);
    expect(getCatalogLoadState()).toEqual({ phase: 'incomplete' });
  });

  it('reports a load that the database failed, by the kind of the error, and still resolves', async () => {
    loaderIs(() => Promise.reject(new RangeError('row 4821 of +8801712345678 does not fit')));

    await expect(startCatalogLoad()).resolves.toBeUndefined();

    expect(reports()).toEqual([{ event: 'db.medicine_catalog.failed', errorKind: 'RangeError', route: 'startup' }]);
    expect(JSON.stringify(readReports())).not.toMatch(/4821|8801712345678/);
    expect(getCatalogLoadState()).toEqual({ phase: 'not-loaded' });
  });

  it('joins a load that is at work: one load and one report', async () => {
    let finish: (result: CatalogLoadResult) => void = () => undefined;
    loaderIs(() => new Promise<CatalogLoadResult>((done) => (finish = done)));

    const first = startCatalogLoad();
    const second = startCatalogLoad();
    finish({ status: 'loaded', rows: COMMITTED.rows, resumedFrom: 0 });
    await Promise.all([first, second]);

    expect(world.inputs).toHaveLength(1);
    expect(reports()).toEqual([{ event: 'db.medicine_catalog.loaded', errorKind: 'unknown', route: 'unknown' }]);
  });

  it('asks the loader again at a start that comes after a load has ended', async () => {
    loaderIs(() => Promise.resolve({ status: 'loaded', rows: COMMITTED.rows, resumedFrom: 0 }));
    await startCatalogLoad();
    loaderIs(() => Promise.resolve({ status: 'already-loaded' }));

    await startCatalogLoad();

    expect(world.inputs).toHaveLength(2);
    expect(reports()).toEqual([{ event: 'db.medicine_catalog.loaded', errorKind: 'unknown', route: 'unknown' }]);
  });

  it('resolves, reports a failure and can start again when something outside the load throws', async () => {
    // A screen that listens to the load state and breaks when told.
    const leave = subscribeCatalogLoadState(() => {
      throw new TypeError('a listener broke');
    });
    loaderIs(() => Promise.resolve({ status: 'loaded', rows: COMMITTED.rows, resumedFrom: 0 }));

    await expect(startCatalogLoad()).resolves.toBeUndefined();
    leave();

    expect(reports()).toEqual([{ event: 'db.medicine_catalog.failed', errorKind: 'TypeError', route: 'startup' }]);

    loaderIs(() => Promise.resolve({ status: 'already-loaded' }));
    await startCatalogLoad();
    expect(world.inputs).toHaveLength(2);
  });
});

// No screen shows why a load did not finish, so what monitoring keeps is the
// only word of a phone in a shop. Monitoring takes an event from its closed
// list and no text (domain/errorRedaction.ts), so the reason of a refusal and
// the step the reader failed at each travel as an event of their own.
describe('startCatalogLoad: why a load did not finish', () => {
  const REFUSALS: readonly (readonly [CatalogLoadRefusal, string])[] = [
    ['hash', 'db.medicine_catalog.refused.hash'],
    ['header', 'db.medicine_catalog.refused.header'],
    ['row-count', 'db.medicine_catalog.refused.row_count'],
    ['sample', 'db.medicine_catalog.refused.sample'],
    ['row', 'db.medicine_catalog.refused.row'],
  ];

  it.each(REFUSALS)('reports a file refused for "%s" as %s', async (reason, event) => {
    loaderIs(() => Promise.resolve({ status: 'refused', reason }));

    await startCatalogLoad();

    expect(reports()).toEqual([{ event, errorKind: 'unknown', route: 'unknown' }]);
  });

  const STEPS: readonly (readonly [CatalogFileReadStep, string])[] = [
    ['asset', 'db.medicine_catalog.failed.asset'],
    ['read', 'db.medicine_catalog.failed.read'],
    ['digest', 'db.medicine_catalog.failed.digest'],
  ];

  it.each(STEPS)('reports a reader that failed at "%s" as %s', async (step, event) => {
    loaderIs(() => Promise.reject(new CatalogFileReadError(step)));

    await expect(startCatalogLoad()).resolves.toBeUndefined();

    expect(reports()).toEqual([{ event, errorKind: 'CatalogFileReadError', route: 'startup' }]);
  });

  it('reports a refusal it has no event for as a refusal, and loses no report', async () => {
    // A word a later loader might answer with, and three that every object
    // answers to: a look-up must take none of them for an event.
    const reasons = ['a-later-reason', 'constructor', '__proto__', 'toString'];
    for (const reason of reasons) {
      loaderIs(() => Promise.resolve({ status: 'refused', reason: reason as CatalogLoadRefusal }));
      await startCatalogLoad();
    }

    expect(reports()).toEqual(
      reasons.map(() => ({ event: 'db.medicine_catalog.refused', errorKind: 'unknown', route: 'unknown' })),
    );
  });

  it('reports a reader that failed at a step it has no event for as a failure of the reader', async () => {
    const steps = ['a-later-step', 'constructor', '__proto__'];
    for (const step of steps) {
      loaderIs(() => Promise.reject(new CatalogFileReadError(step as CatalogFileReadStep)));
      await startCatalogLoad();
    }

    expect(reports()).toEqual(
      steps.map(() => ({ event: 'db.medicine_catalog.failed', errorKind: 'CatalogFileReadError', route: 'startup' })),
    );
  });

  it('names a step only for the error of the reader itself', async () => {
    // Any error can carry a field called "step". Only the reader's own error
    // says which step of the read it was.
    loaderIs(() => Promise.reject(Object.assign(new RangeError('not the reader'), { step: 'digest' })));

    await startCatalogLoad();

    expect(reports()).toEqual([{ event: 'db.medicine_catalog.failed', errorKind: 'RangeError', route: 'startup' }]);
  });
});
