// The catalogue file that every build of the app carries
// (apps/mobile/assets/catalog/), and the manifest beside it.
//
// The phone loads the file only when its SHA-256 is the one in the manifest
// (db/medicineCatalogLoad.ts), and it checks that hash on the file's text:
// native/catalogFileReader.ts reads the file as text and has the text's own
// UTF-8 bytes hashed. That is the hash of the file exactly when the file is
// UTF-8 without a byte-order mark and without a character that the encoding
// back could change. This file is where that is shown, on the committed
// bytes, together with what the loader looks at in 25 rows only: here every
// row is read and made again with the app's own code.
//
// The medicines are not the app's own data: the file was made from a public
// data set and is used by the founder's decision of 2026-12-26; the licence
// condition of docs/plans/medicine-catalog-provenance.md is not met.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CATALOG_FILE_COLUMNS,
  CATALOG_FILE_FORMAT,
  isOwnCatalogRow,
  readCatalogFileHeader,
  readCatalogFileRow,
} from "./catalogFile";
import { CATALOG_KEY_RECIPE } from "./catalogRow";

const FOLDER = resolve(process.cwd(), "apps/mobile/assets/catalog");

/** Far above the longest line (449 characters) and value (187) of the first file. */
const MOST_LINE_CHARACTERS = 1000;
const MOST_VALUE_CHARACTERS = 255;

/**
 * Making one row again takes about a millisecond (its id, its search key in
 * three scripts, its checksum), and the file has more than 21,000 rows.
 */
const EVERY_ROW_TIMEOUT_MS = 180_000;

interface Manifest {
  format: unknown;
  source: unknown;
  sourceVersion: unknown;
  keyRecipe: unknown;
  rows: unknown;
  bytes: unknown;
  sha256: unknown;
}

const bytes = readFileSync(resolve(FOLDER, "medicine-catalog.jsonl"));
const manifest = JSON.parse(
  readFileSync(resolve(FOLDER, "medicine-catalog.manifest.json"), "utf8"),
) as Manifest;

function sha256Of(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Strict: a byte sequence that is not UTF-8 throws. A byte-order mark is kept, so it would show. */
function strictText(): string {
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}

/** The lines after the header, without the empty piece behind the last line feed. */
function rowLines(): string[] {
  return strictText().split("\n").slice(1, -1);
}

describe("the manifest of the catalogue file built into the app", () => {
  it("names the format and the key recipe this app reads", () => {
    expect(manifest.format).toBe(CATALOG_FILE_FORMAT);
    expect(manifest.keyRecipe).toBe(CATALOG_KEY_RECIPE);
  });

  it("names a source, a version and a row count the loader can hold a file to", () => {
    expect(typeof manifest.source === "string" && manifest.source.length > 0).toBe(true);
    expect(typeof manifest.sourceVersion === "string" && manifest.sourceVersion.length > 0).toBe(true);
    expect(Number.isSafeInteger(manifest.rows) && (manifest.rows as number) > 0).toBe(true);
  });

  it("writes the SHA-256 as 64 lower-case hex digits, the form the phone compares", () => {
    expect(manifest.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("the catalogue file built into the app", () => {
  it("has the size and the SHA-256 that the manifest names", () => {
    expect(bytes.length).toBe(manifest.bytes);
    expect(sha256Of(bytes)).toBe(manifest.sha256);
  });

  it("has no byte-order mark, no carriage return and no NUL byte", () => {
    expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes.includes(0x0d)).toBe(false);
    expect(bytes.includes(0x00)).toBe(false);
  });

  it("is UTF-8 all the way through", () => {
    expect(() => strictText()).not.toThrow();
  });

  it("holds no replacement character and no control character but the line feed", () => {
    const text = strictText();

    expect(text.includes("\uFFFD")).toBe(false);
    expect(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/.test(text)).toBe(false);
  });

  it("holds no character outside the Basic Multilingual Plane, so the phone's reader lets it through", () => {
    // native/catalogFileReader.ts refuses a text with a surrogate in it: only
    // without one is "the SHA-256 of the text" the SHA-256 of the file on
    // every phone. A file that needs such a character needs another reader.
    expect(/[\uD800-\uDFFF]/.test(strictText())).toBe(false);
  });

  it("hashes the same as text as it does as bytes, which is how the phone checks it", () => {
    const again = new TextEncoder().encode(strictText());

    expect(sha256Of(again)).toBe(manifest.sha256);
  });

  it("ends in one line feed, with no empty line before it", () => {
    const text = strictText();

    expect(text.endsWith("\n")).toBe(true);
    expect(text.endsWith("\n\n")).toBe(false);
  });

  it("opens with a header this app reads, saying what the manifest says", () => {
    const header = readCatalogFileHeader(strictText().split("\n", 1)[0] ?? "");

    expect(header).toEqual({
      source: manifest.source,
      sourceVersion: manifest.sourceVersion,
      rows: manifest.rows,
    });
  });

  it("holds as many rows as the manifest counts", () => {
    expect(rowLines().length).toBe(manifest.rows);
  });

  it("holds only rows that this app reads and would make the same way itself", () => {
    // Line numbers as an editor shows them: the header is line 1.
    const notOurs: number[] = [];
    rowLines().forEach((line, index) => {
      const row = readCatalogFileRow(line);
      if (!row || !isOwnCatalogRow(row)) notOurs.push(index + 2);
    });

    expect(notOurs).toEqual([]);
  }, EVERY_ROW_TIMEOUT_MS);

  it("gives every row its own id", () => {
    const ids = rowLines().map((line) => readCatalogFileRow(line)?.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it("keeps every line and every value short", () => {
    const longLines: number[] = [];
    const longValues: number[] = [];
    rowLines().forEach((line, index) => {
      if (line.length > MOST_LINE_CHARACTERS) longLines.push(index + 2);
      const values = JSON.parse(line) as unknown[];
      const tooLong = values.some((value) => typeof value === "string" && value.length > MOST_VALUE_CHARACTERS);
      if (values.length !== CATALOG_FILE_COLUMNS.length || tooLong) longValues.push(index + 2);
    });

    expect(longLines).toEqual([]);
    expect(longValues).toEqual([]);
  });
});

describe("how git keeps the catalogue file", () => {
  // With core.autocrlf on, git on Windows checks a text file out with CRLF.
  // The app would then be built with bytes that do not have the manifest's
  // SHA-256, and every phone would refuse the file.
  it("is told, in the folder itself, never to convert the file", () => {
    const rules = readFileSync(resolve(FOLDER, ".gitattributes"), "utf8")
      .split(/\r?\n/)
      .filter((line) => line.length > 0 && !line.startsWith("#"));

    expect(rules).toContain("medicine-catalog.jsonl -text");
  });
});
