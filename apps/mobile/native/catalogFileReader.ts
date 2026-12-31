// native/catalogFileReader.ts — the bytes of the medicine catalogue file that
// this build carries, and the SHA-256 of those bytes, for the loader
// (db/medicineCatalogLoad.ts). The only reader of that file, and the file
// named in native/catalogAsset.ts is the only one it reads.
//
// The file is inside the app (an Android raw resource; in a development build
// Metro serves it). The asset library copies it into the cache folder, the
// copy is read once as bytes, the phone hashes those bytes, and the copy is
// removed. The loader takes the bytes only when that hash is the manifest's,
// so a file that the read changed in any way is refused there.
//
// Bytes and not text: the hash is then of exactly what the loader goes on to
// decode, whatever the file holds, and nothing has to be said about what a
// text may contain. A text of the whole file would also have to cross from
// native code in one piece, which holds the phone for most of a second; the
// bytes are read outside the app's own thread and cross as one copy.
//
// A failure names the step that failed and nothing of the phone: no address
// and no cause. The caller reports it (services/catalogStart.ts): the step
// chooses the event, and of the error itself monitoring takes the name only
// (domain/errorRedaction.ts).

import { Asset } from "expo-asset";
import { CryptoDigestAlgorithm, digest } from "expo-crypto";
import { File } from "expo-file-system";
import type { CatalogFileContent } from "../db/medicineCatalogLoad";
import { CATALOG_ASSET_MODULE } from "./catalogAsset";

export type CatalogFileReadStep = "asset" | "read" | "digest";

const WHAT_FAILED: Record<CatalogFileReadStep, string> = {
  asset: "The catalogue file of this build could not be made ready",
  read: "The catalogue file of this build could not be opened",
  digest: "The SHA-256 of the catalogue file could not be worked out",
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
const SHA256_BYTES = 32;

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

async function bytesOf(uri: string): Promise<Uint8Array<ArrayBuffer>> {
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = await new File(uri).bytes();
  } catch {
    throw new CatalogFileReadError("read");
  }
  // The loader reads single bytes out of it. Anything else the library might
  // answer with one day would be read as a file of another length.
  if (!(bytes instanceof Uint8Array)) throw new CatalogFileReadError("read");
  return bytes;
}

function inHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

async function sha256Of(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  let hash: unknown;
  try {
    hash = await digest(CryptoDigestAlgorithm.SHA256, bytes);
  } catch {
    throw new CatalogFileReadError("digest");
  }
  // The loader compares two strings. A hash in another form would be a wrong
  // hash on every phone, and nobody could tell why.
  if (!(hash instanceof ArrayBuffer) || hash.byteLength !== SHA256_BYTES) {
    throw new CatalogFileReadError("digest");
  }
  return inHex(new Uint8Array(hash));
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
    const bytes = await bytesOf(file.uri);
    return { sha256: await sha256Of(bytes), bytes };
  } finally {
    // Only a copy made for this read. A file that was there before it (the
    // app's own file, where the platform keeps assets as files) is not ours.
    if (file.isCopy) removeCopy(file);
  }
}
