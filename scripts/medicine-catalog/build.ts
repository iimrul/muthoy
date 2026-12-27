// scripts/medicine-catalog/build.ts — makes the prepared catalogue file. PC only.
//
// From the repo root:
//
//   npx tsx scripts/medicine-catalog/build.ts <medicine.csv> <output folder>
//
// <medicine.csv> is the file of that name inside archive.zip (Kaggle dataset
// 1978382, a 2022 copy of medex.com.bd). Neither it nor the zip is committed.
// The script refuses any other file by its SHA-256, because the rules in
// apps/mobile/domain/medexCatalogSource.ts were fitted to that one file.
//
// It writes two files into <output folder> and prints the second one:
//
//   medicine-catalog.jsonl          the prepared file (domain/catalogFile.ts)
//   medicine-catalog.manifest.json  its size, SHA-256 and row count, and what
//                                   each rule did
//
// The same input gives the same bytes. Every rule lives in apps/mobile/domain,
// where the app's type check, lint and tests cover it. This file only reads,
// calls and writes, and nothing checks it but running it.
//
// The data is loaded by the founder's decision of 2026-12-26. The licence
// condition of docs/plans/medicine-catalog-provenance.md is not met.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CATALOG_FILE_FORMAT, catalogFileText } from "../../apps/mobile/domain/catalogFile";
import { CATALOG_KEY_RECIPE } from "../../apps/mobile/domain/catalogRow";
import { medexCatalogRecords } from "../../apps/mobile/domain/medexCatalogSource";

const INPUT_SHA256 = "fa0767285719e093b124a2e68958e86afab9619e499a79e466024f095b0b8791";

// Both are stored on every row of the catalogue, so both are short.
const SOURCE = "medex";
const SOURCE_VERSION = "1";

const FILE_NAME = "medicine-catalog.jsonl";
const MANIFEST_NAME = "medicine-catalog.manifest.json";

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function main(): void {
  const [csvPath, outputFolder] = process.argv.slice(2);
  if (!csvPath || !outputFolder) {
    throw new Error(
      "Usage: npx tsx scripts/medicine-catalog/build.ts <medicine.csv> <output folder>",
    );
  }

  const input = readFileSync(csvPath);
  const inputSha256 = sha256(input);
  if (inputSha256 !== INPUT_SHA256) {
    throw new Error(
      "This is not the file the rules were made for.\n" +
        `  SHA-256 wanted: ${INPUT_SHA256}\n` +
        `  SHA-256 given:  ${inputSha256}`,
    );
  }

  const csvText = new TextDecoder("utf-8", { fatal: true }).decode(input);
  const { records, counts } = medexCatalogRecords(csvText);
  const file = Buffer.from(
    catalogFileText({ source: SOURCE, sourceVersion: SOURCE_VERSION, records }),
    "utf8",
  );
  const manifest = {
    format: CATALOG_FILE_FORMAT,
    source: SOURCE,
    sourceVersion: SOURCE_VERSION,
    keyRecipe: CATALOG_KEY_RECIPE,
    rows: records.length,
    bytes: file.length,
    sha256: sha256(file),
    inputSha256,
    counts,
  };
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;

  mkdirSync(outputFolder, { recursive: true });
  writeFileSync(join(outputFolder, FILE_NAME), file);
  writeFileSync(join(outputFolder, MANIFEST_NAME), manifestText, "utf8");
  process.stdout.write(manifestText);
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
