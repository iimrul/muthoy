// native/catalogFileReader.ts — the text of the medicine catalogue file that
// this build carries, and the SHA-256 of that text, for the loader
// (db/medicineCatalogLoad.ts). The only reader of that file, and the file
// named in native/catalogAsset.ts is the only one it reads.
//
// The file is inside the app (an Android raw resource; in a development build
// Metro serves it). The asset library copies it into the cache folder, the
// copy is read once as text, the phone hashes that text's own UTF-8 bytes,
// and the copy is removed. The loader takes the text only when that hash is
// the manifest's, so a text that the read changed in any way is refused there.
//
// Why the hash of the text is the hash of the file: the committed file is
// UTF-8 without a byte-order mark, and holds no NUL and no character outside
// the Basic Multilingual Plane (domain/bundledCatalogFile.test.ts shows it on
// the committed bytes), so encoding its text gives back the bytes that were
// read. Two things are not hashed the same way everywhere. Half of a
// surrogate pair has no single encoding. And on Android the text reaches the
// hash as a C string, which ends at the first NUL: the hash would then be of
// the part before it and not of the text. A text that holds either is
// therefore not that file, and is refused here under its own step, before
// any hash is asked for.
//
// A failure names the step that failed and nothing of the phone: no address
// and no cause. The caller reports it (services/catalogStart.ts), and
// monitoring takes the error's name only (domain/errorRedaction.ts).

import { Asset } from "expo-asset";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import { File } from "expo-file-system";
import type { CatalogFileContent } from "../db/medicineCatalogLoad";
import { CATALOG_ASSET_MODULE } from "./catalogAsset";

export type CatalogFileReadStep = "asset" | "read" | "text" | "digest";

const WHAT_FAILED: Record<CatalogFileReadStep, string> = {
  asset: "The catalogue file of this build could not be made ready",
  read: "The catalogue file of this build could not be opened",
  text: "The catalogue text is not the text of this build",
  digest: "The SHA-256 of the catalogue text could not be worked out",
};

export class CatalogFileReadError extends Error {
  readonly step: CatalogFileReadStep;

  constructor(step: CatalogFileReadStep) {
    super(WHAT_FAILED[step]);
    this.name = "CatalogFileReadError";
    this.step = step;
  }
}

const A_FILE_OF_THE_PHONE = "file://";
const A_NUL = "\u0000";
const A_SURROGATE = /[\uD800-\uDFFF]/;
const SHA256_IN_HEX = /^[0-9a-f]{64}$/;

interface FileOfTheAsset {
  asset: Asset;
  uri: string;
  /** True when the asset library made this file for this read. */
  isCopy: boolean;
}

async function fileOfTheAsset(): Promise<FileOfTheAsset> {
  try {
    const asset = Asset.fromModule(CATALOG_ASSET_MODULE);
    const wasAFileAlready = asset.downloaded;
    const addressBefore = asset.uri;
    await asset.downloadAsync();
    const uri = asset.localUri;
    if (typeof uri !== "string" || !uri.startsWith(A_FILE_OF_THE_PHONE)) {
      throw new CatalogFileReadError("asset");
    }
    return { asset, uri, isCopy: !wasAFileAlready && uri !== addressBefore };
  } catch {
    throw new CatalogFileReadError("asset");
  }
}

async function textOf(uri: string): Promise<string> {
  try {
    return await new File(uri).text();
  } catch {
    throw new CatalogFileReadError("read");
  }
}

async function sha256Of(text: string): Promise<string> {
  let digest: unknown;
  try {
    digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, text);
  } catch {
    throw new CatalogFileReadError("digest");
  }
  // The loader compares two strings. A hash in another form would be a wrong
  // hash on every phone, and nobody could tell why.
  if (typeof digest !== "string" || !SHA256_IN_HEX.test(digest)) {
    throw new CatalogFileReadError("digest");
  }
  return digest;
}

/**
 * Removes the copy and makes the library forget it. Where the library keeps
 * one object for an asset (an app that takes updates over the air), it would
 * otherwise answer the next read with the address of a file that is gone.
 * This app's builds get a new object at every call, so there the second part
 * changes nothing. A copy that cannot be removed is left to the phone, which
 * empties its cache folder itself.
 */
function removeCopy(file: FileOfTheAsset): void {
  try {
    new File(file.uri).delete();
  } catch {
    // Nothing depends on it: the next read has the file copied again.
  }
  file.asset.downloaded = false;
  file.asset.localUri = null;
}

/**
 * Rejects with a CatalogFileReadError and with nothing else. Reads the file
 * once and keeps nothing: every call copies and reads again.
 */
export async function readBundledCatalogFile(): Promise<CatalogFileContent> {
  const file = await fileOfTheAsset();
  try {
    const text = await textOf(file.uri);
    if (text.includes(A_NUL) || A_SURROGATE.test(text)) throw new CatalogFileReadError("text");
    return { sha256: await sha256Of(text), text };
  } finally {
    // Only a copy made for this read. A file that was there before it (the
    // app's own file, where the platform keeps assets as files) is not ours.
    if (file.isCopy) removeCopy(file);
  }
}
