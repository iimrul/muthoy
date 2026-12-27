// The reader of the catalogue file that the app was built with.
//
// It hands the loader (db/medicineCatalogLoad.ts) the file's text and the
// SHA-256 of that very text. The phone's parts are stand-ins here: the asset
// library that copies the file out of the app into the cache folder, the file
// system that reads and removes the copy, and the hash. What is pinned is
// what the reader does with them: one read, the hash of what it read, no copy
// left behind, and a failure that names its step and nothing of the phone.

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ASSET_MODULE = 4711;
const METRO_ADDRESS = 'http://10.0.2.2:8081/assets/catalog/medicine-catalog.jsonl?hash=abc';
const CACHE_COPY = 'file:///data/user/0/app/cache/ExponentAsset-abc.jsonl';
const FILE_IN_THE_APP = 'file:///var/containers/Bundle/app/assets/medicine-catalog.jsonl';

/** Two scripts and a sign outside ASCII: the hash is of bytes, not of characters. */
const TEXT = '{"format":1}\n["a","Napa","নাপা","500 µg"]\n';

interface AssetOfThePhone {
  uri: string;
  localUri: string | null;
  downloaded: boolean;
}

const phone = vi.hoisted(() => ({
  // The asset library.
  askedFor: [] as unknown[],
  notInTheAssetList: false,
  /** Where the library already keeps the asset as a file; '' when it does not. */
  alreadyAFileAt: '',
  addressInTheApp: '',
  copyFails: false,
  addressAfterCopy: '' as string | null,
  copies: 0,
  asset: null as AssetOfThePhone | null,
  // The file system.
  files: new Map<string, string>(),
  fileText: '',
  reads: [] as string[],
  readFails: false,
  removed: [] as string[],
  removeFails: false,
  // The hash.
  hashed: [] as { algorithm: string; text: string }[],
  digest: null as null | ((text: string) => Promise<string>),
}));

vi.mock('./catalogAsset', () => ({ CATALOG_ASSET_MODULE: 4711 }));

vi.mock('expo-asset', () => {
  class Asset {
    uri: string;
    localUri: string | null = null;
    downloaded = false;

    constructor(uri: string) {
      this.uri = uri;
    }

    static fromModule(moduleId: unknown): Asset {
      phone.askedFor.push(moduleId);
      if (phone.notInTheAssetList) {
        throw new Error(`Module "${String(moduleId)}" is missing from the asset registry`);
      }
      // The stricter of the library's two ways: one object for an asset,
      // answered again at every call (an app that takes updates over the
      // air). This app's builds get a new object at every call, and for
      // those the reader's "forget the copy" step is not needed.
      if (!phone.asset) {
        const asset = new Asset(phone.addressInTheApp);
        if (phone.alreadyAFileAt) {
          asset.localUri = phone.alreadyAFileAt;
          asset.downloaded = true;
        }
        phone.asset = asset;
      }
      return phone.asset as Asset;
    }

    async downloadAsync(): Promise<this> {
      if (this.downloaded) return this;
      phone.copies += 1;
      if (phone.copyFails) throw new Error(`ENOSPC: no space left, copy to ${phone.addressAfterCopy}`);
      if (phone.addressAfterCopy && phone.addressAfterCopy !== this.uri) {
        phone.files.set(phone.addressAfterCopy, phone.fileText);
      }
      this.localUri = phone.addressAfterCopy;
      this.downloaded = true;
      return this;
    }
  }
  return { Asset };
});

vi.mock('expo-file-system', () => {
  class File {
    readonly uri: string;

    constructor(uri: string) {
      this.uri = uri;
    }

    async text(): Promise<string> {
      phone.reads.push(this.uri);
      const text = phone.files.get(this.uri);
      if (phone.readFails || text === undefined) throw new Error(`ENOENT: cannot read ${this.uri}`);
      return text;
    }

    delete(): void {
      phone.removed.push(this.uri);
      if (phone.removeFails) throw new Error(`EACCES: cannot delete ${this.uri}`);
      if (!phone.files.delete(this.uri)) throw new Error(`ENOENT: no file at ${this.uri}`);
    }
  }
  return { File };
});

vi.mock('expo-crypto', async () => {
  const { createHash } = await import('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    digestStringAsync: (algorithm: string, text: string): Promise<string> => {
      phone.hashed.push({ algorithm, text });
      if (phone.digest) return phone.digest(text);
      return Promise.resolve(createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex'));
    },
  };
});

const { CatalogFileReadError, readBundledCatalogFile } = await import('./catalogFileReader');

beforeEach(() => {
  phone.askedFor.length = 0;
  phone.notInTheAssetList = false;
  phone.alreadyAFileAt = '';
  phone.addressInTheApp = METRO_ADDRESS;
  phone.copyFails = false;
  phone.addressAfterCopy = CACHE_COPY;
  phone.copies = 0;
  phone.asset = null;
  phone.files.clear();
  phone.fileText = TEXT;
  phone.reads.length = 0;
  phone.readFails = false;
  phone.removed.length = 0;
  phone.removeFails = false;
  phone.hashed.length = 0;
  phone.digest = null;
});

/** The error a read ends in; fails the test when the read does not fail. */
async function failureOf(read: Promise<unknown>): Promise<Error & { step?: unknown; cause?: unknown }> {
  try {
    await read;
  } catch (error: unknown) {
    return error as Error;
  }
  throw new Error('the read was expected to fail and did not');
}

/** Nothing of the phone may be in what monitoring or a log could be handed. */
const WORDS_OF_THE_PHONE = /file:|http|content:|cache|ExponentAsset|jsonl|4711|ENO|EACCES|registry/i;

function expectReadError(error: Error & { step?: unknown; cause?: unknown }, step: string): void {
  expect(error).toBeInstanceOf(CatalogFileReadError);
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe('CatalogFileReadError');
  expect(error.step).toBe(step);
  expect(error.cause).toBeUndefined();
  expect(error.message).not.toBe('');
  expect(error.message).not.toMatch(WORDS_OF_THE_PHONE);
}

describe('readBundledCatalogFile', () => {
  it('hands over the text of the file and the SHA-256 of that text', async () => {
    const file = await readBundledCatalogFile();

    expect(file.text).toBe(TEXT);
    expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(phone.hashed).toEqual([{ algorithm: 'SHA-256', text: TEXT }]);
  });

  it('answers with the hash the phone worked out, and with nothing stored', async () => {
    phone.digest = () => Promise.resolve('ab'.repeat(32));

    const file = await readBundledCatalogFile();

    expect(file.sha256).toBe('ab'.repeat(32));
  });

  it('asks the asset library for the one asset named in catalogAsset.ts', async () => {
    await readBundledCatalogFile();

    expect(phone.askedFor).toEqual([ASSET_MODULE]);
  });

  it('reads the copy once', async () => {
    await readBundledCatalogFile();

    expect(phone.reads).toEqual([CACHE_COPY]);
  });

  it('leaves no copy in the cache folder', async () => {
    await readBundledCatalogFile();

    expect(phone.removed).toEqual([CACHE_COPY]);
    expect(phone.files.has(CACHE_COPY)).toBe(false);
  });

  it('leaves no copy behind when the read ends in a failure', async () => {
    phone.digest = () => Promise.reject(new Error('digest is unavailable'));

    await failureOf(readBundledCatalogFile());

    expect(phone.files.has(CACHE_COPY)).toBe(false);
  });

  it('still hands the file over when the copy cannot be removed', async () => {
    phone.removeFails = true;

    const file = await readBundledCatalogFile();

    expect(file.text).toBe(TEXT);
    expect(phone.removed).toEqual([CACHE_COPY]);
  });

  it('has the file copied again for a later read', async () => {
    await readBundledCatalogFile();
    const second = await readBundledCatalogFile();

    expect(second.text).toBe(TEXT);
    expect(phone.copies).toBe(2);
    expect(phone.reads).toEqual([CACHE_COPY, CACHE_COPY]);
    expect(phone.files.has(CACHE_COPY)).toBe(false);
  });

  it('removes nothing when the library already keeps the asset as a file and made no copy', async () => {
    phone.alreadyAFileAt = FILE_IN_THE_APP;
    phone.files.set(FILE_IN_THE_APP, TEXT);

    const file = await readBundledCatalogFile();

    expect(file.text).toBe(TEXT);
    expect(phone.copies).toBe(0);
    expect(phone.removed).toEqual([]);
    expect(phone.files.has(FILE_IN_THE_APP)).toBe(true);
    expect(phone.asset).toMatchObject({ downloaded: true, localUri: FILE_IN_THE_APP });
  });

  it('removes nothing when the library answers with the address the asset already had', async () => {
    phone.addressInTheApp = FILE_IN_THE_APP;
    phone.addressAfterCopy = FILE_IN_THE_APP;
    phone.files.set(FILE_IN_THE_APP, TEXT);

    const file = await readBundledCatalogFile();

    expect(file.text).toBe(TEXT);
    expect(phone.removed).toEqual([]);
    expect(phone.files.has(FILE_IN_THE_APP)).toBe(true);
  });
});

describe('a read that fails', () => {
  it('names the step "asset" when the asset is not in the app', async () => {
    phone.notInTheAssetList = true;

    expectReadError(await failureOf(readBundledCatalogFile()), 'asset');
    expect(phone.reads).toEqual([]);
  });

  it('names the step "asset" when the copy cannot be made', async () => {
    phone.copyFails = true;

    expectReadError(await failureOf(readBundledCatalogFile()), 'asset');
    expect(phone.reads).toEqual([]);
  });

  it('names the step "asset" when the library answers with no address', async () => {
    phone.addressAfterCopy = null;

    expectReadError(await failureOf(readBundledCatalogFile()), 'asset');
    expect(phone.reads).toEqual([]);
  });

  it.each(['content://media/external/file/12', 'http://10.0.2.2:8081/assets/x.jsonl', '/data/cache/x.jsonl', ''])(
    'names the step "asset" when the address is not a file of the phone: %j',
    async (address) => {
      phone.addressAfterCopy = address;

      expectReadError(await failureOf(readBundledCatalogFile()), 'asset');
      expect(phone.reads).toEqual([]);
      expect(phone.removed).toEqual([]);
    },
  );

  it('names the step "read" when the copy cannot be read', async () => {
    phone.readFails = true;

    expectReadError(await failureOf(readBundledCatalogFile()), 'read');
    expect(phone.hashed).toEqual([]);
  });

  it.each([
    ['half of a pair', '["a","\uD83D"]\n'],
    ['a whole pair, a character outside the Basic Multilingual Plane', '["a","\uD83D\uDC8A"]\n'],
    // On Android the text reaches the hash as a C string, which ends at the
    // first NUL: the phone would hash only what stands before it.
    ['a NUL, behind which the phone would hash nothing', `${TEXT}\u0000["b","more"]\n`],
  ])('names the step "text" for a text with %s, and asks for no hash', async (_what, text) => {
    phone.fileText = text;

    expectReadError(await failureOf(readBundledCatalogFile()), 'text');
    expect(phone.hashed).toEqual([]);
  });

  it('names the step "digest" when the hash cannot be worked out', async () => {
    phone.digest = () => Promise.reject(new Error(`digest failed for ${CACHE_COPY}`));

    expectReadError(await failureOf(readBundledCatalogFile()), 'digest');
  });

  it.each([
    ['upper case', 'AB'.repeat(32)],
    ['base64', 'q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJA='],
    ['too short', 'ab'.repeat(31)],
    ['too long', 'ab'.repeat(33)],
    ['empty', ''],
    ['with a line end', `${'ab'.repeat(32)}\n`],
  ])('names the step "digest" for a hash that is not 64 lower-case hex characters: %s', async (_what, digest) => {
    phone.digest = () => Promise.resolve(digest);

    expectReadError(await failureOf(readBundledCatalogFile()), 'digest');
  });

  it('says the same thing for a step, whatever the phone said', async () => {
    phone.notInTheAssetList = true;
    const missing = await failureOf(readBundledCatalogFile());
    phone.notInTheAssetList = false;
    phone.copyFails = true;
    const noRoom = await failureOf(readBundledCatalogFile());

    expect(noRoom.message).toBe(missing.message);
  });

  it('says a different thing for each step', async () => {
    const messages = new Set(
      (['asset', 'read', 'text', 'digest'] as const).map((step) => new CatalogFileReadError(step).message),
    );

    expect(messages.size).toBe(4);
  });
});

describe('the asset the reader asks for', () => {
  const FOLDER = resolve(process.cwd(), 'apps/mobile/native');
  const source = readFileSync(resolve(FOLDER, 'catalogAsset.ts'), 'utf8');

  it('is the catalogue file committed with the app, and the only asset the file names', () => {
    const named = [...source.matchAll(/require\(\s*"([^"]+)"\s*\)/g)].map((match) => match[1]);

    expect(named).toEqual(['../assets/catalog/medicine-catalog.jsonl']);
    expect(existsSync(resolve(FOLDER, named[0] ?? 'no asset is named'))).toBe(true);
  });
});
