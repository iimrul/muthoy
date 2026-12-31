// W2-02: importing the offline medicine reference catalogue.
//
// JSONL, streamed line by line — NOT CSV via @muthoy/utils' parseCsv.
// That was the plan's first choice and it is impossible: parseCsv enforces
// MAX_INVENTORY_CSV_ROWS = 1000 and MAX_INVENTORY_CSV_BYTES = 2 MiB
// (packages/utils/src/csv.ts:1-5), and a ~21,000-row national catalogue is 21x
// that row cap. Raising the cap would weaken a guard protecting the SHOP
// INVENTORY import path, which is not an acceptable trade for reference data.
// JSONL also needs no quote-aware buffering, so one line is one record and
// retained memory is bounded by the chunk rather than by the file.
//
// Lines arrive through an injected `readLines` async iterable. That keeps this
// module free of native imports (native/README.md: native/ is the ONLY code
// that touches the filesystem) and lets the tests feed 25,000 synthetic rows
// without writing a file.
//
// INVARIANT: this module writes `medicine_catalog` and
// `medicine_catalog_imports` and NOTHING else. It imports no shop table, so a
// shop's medicines, batches and stock cannot be touched even by mistake.

import { sql } from "drizzle-orm";
import { db } from "./client";
import { requireOwner } from "./auth";
import { medicineCatalog, medicineCatalogImports } from "./schema";
import { prepareCatalogRow } from "../domain/catalogRow";
import type { CatalogRow, CatalogRowFields } from "../domain/catalogRow";
import { generateId } from "../native/id";

/** Rows per transaction. Bounds both retained objects and transaction size. */
const CHUNK_SIZE = 500;

/** One record as it appears in the JSONL file. Every field but the brand is optional. */
export type MedicineCatalogRecord = CatalogRowFields;

export interface MedicineCatalogImportResult {
  importId: string;
  /** Rows written this run. Excludes rows skipped by a resume. */
  imported: number;
  /** Lines skipped because a previous run had already written them. */
  resumedFrom: number;
  /** Lines rejected as malformed. The import still completes. */
  rejected: number;
  status: "completed";
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** null for anything that is not a usable record — a brand name is mandatory. */
function toRecord(value: unknown): MedicineCatalogRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const brandName = text(raw.brandName);
  if (!brandName) return null;
  return {
    brandName,
    brandNameBn: text(raw.brandNameBn),
    genericName: text(raw.genericName),
    genericNameBn: text(raw.genericNameBn),
    manufacturer: text(raw.manufacturer),
    manufacturerBn: text(raw.manufacturerBn),
    strength: text(raw.strength),
    dosageForm: text(raw.dosageForm),
    packSize: text(raw.packSize),
  };
}

/** A catalogue row plus where it came from and when it was written. */
export interface StoredCatalogRow extends CatalogRow {
  source: string;
  sourceVersion: string;
  createdAt: string;
  updatedAt: string;
}

/** What rows are written through: a transaction, or the database inside one the caller opened. */
export type CatalogWriter = Pick<typeof db, "insert">;

/**
 * The id, search key and checksum come from domain/catalogRow.ts, the same
 * code the PC script runs when it prepares a catalogue file. null means the
 * record's names fold to nothing, so no search could find it.
 */
function prepare(
  record: MedicineCatalogRecord,
  source: string,
  sourceVersion: string,
  now: string,
): StoredCatalogRow | null {
  const row = prepareCatalogRow(record);
  if (!row) return null;
  return { ...row, source, sourceVersion, createdAt: now, updatedAt: now };
}

/**
 * The fields of a row that are written again when its product is there
 * already: every field but its id, which says which product it is, and the
 * time it was made, which it keeps. One list for the two writers of the
 * catalogue: `upsertCatalogRows` below, and the loader of the file built into
 * the app, which prepares statements of its own (db/medicineCatalogWrite.ts).
 */
export const CATALOG_FIELDS_WRITTEN_AGAIN = [
  "brandName",
  "brandNameBn",
  "genericName",
  "genericNameBn",
  "manufacturer",
  "manufacturerBn",
  "strength",
  "dosageForm",
  "packSize",
  "searchKey",
  "source",
  "sourceVersion",
  "rowChecksum",
  "updatedAt",
] as const satisfies readonly (keyof StoredCatalogRow)[];

export type CatalogFieldWrittenAgain = (typeof CATALOG_FIELDS_WRITTEN_AGAIN)[number];

function writtenAgain(row: StoredCatalogRow): Pick<StoredCatalogRow, CatalogFieldWrittenAgain> {
  return Object.fromEntries(CATALOG_FIELDS_WRITTEN_AGAIN.map((field) => [field, row[field]])) as Pick<
    StoredCatalogRow,
    CatalogFieldWrittenAgain
  >;
}

/**
 * Writes rows inside the caller's transaction. Idempotent by deterministic id:
 * a row that is there already is updated in place and keeps its `created_at`.
 * The loader of the file built into the app (db/medicineCatalogLoad.ts) writes
 * its rows with statements of its own, made from the same list of fields, so
 * both paths store a row the same way. That loader tells the rows of one load
 * from older rows by `updated_at`, so a row that is written again must get
 * the new `updated_at`.
 */
export function upsertCatalogRows(tx: CatalogWriter, rows: readonly StoredCatalogRow[]): void {
  for (const row of rows) {
    tx.insert(medicineCatalog)
      .values(row)
      .onConflictDoUpdate({ target: medicineCatalog.id, set: writtenAgain(row) })
      .run();
  }
}

/** One chunk, one transaction. */
function writeChunk(rows: readonly StoredCatalogRow[]): void {
  if (rows.length === 0) return;
  db.transaction((tx) => upsertCatalogRows(tx, rows));
}

interface PreviousProgress {
  /** Nonblank LINES the earlier run durably consumed. */
  lineCursor: number;
  /** Rows it durably wrote. Smaller than the cursor when lines were rejected. */
  importedRows: number;
}

/**
 * How far an earlier interrupted run of the SAME file got, so a re-run resumes
 * instead of restarting a 21k-row file from zero. Keyed on the file checksum, so
 * a different file sharing a source/version cannot resume onto a stale offset.
 *
 * Two things this gets right that an earlier version did not:
 *
 *  - it counts a `running` row as a resume point. A process KILLED mid-import
 *    leaves `running` forever, because nothing survives to mark it failed — and
 *    that is the whole case "resumable" is supposed to cover. Only an
 *    unfinished run of this exact file can match, and a live run would be this
 *    process itself, which has not written a cursor yet;
 *  - it reads `row_count` (lines consumed), not `imported_rows` (rows written).
 *    The loop below skips by LINE, so resuming on a row count would re-read
 *    every rejected line's worth of offset. Harmless but wrong, and it made the
 *    cursor drift further with every malformed line.
 */
function previousProgress(fileChecksum: string): PreviousProgress {
  // A COMPLETED run of this file supersedes every unfinished one before it.
  // Without this, an abandoned 'failed' or 'running' row outlived the
  // successful run that followed it, and a THIRD import of the same file
  // resumed from the stale cursor — skipping a prefix that a later run had
  // already imported, and would skip re-importing it if those rows had since
  // been removed. Found by the delta review.
  const completed = db
    .select({ id: medicineCatalogImports.id })
    .from(medicineCatalogImports)
    .where(sql`${medicineCatalogImports.fileChecksum} = ${fileChecksum}
               and ${medicineCatalogImports.status} = 'completed'`)
    .limit(1)
    .get();
  if (completed) return { lineCursor: 0, importedRows: 0 };

  const row = db
    .select({
      lineCursor: medicineCatalogImports.rowCount,
      importedRows: medicineCatalogImports.importedRows,
    })
    .from(medicineCatalogImports)
    .where(sql`${medicineCatalogImports.fileChecksum} = ${fileChecksum}
               and ${medicineCatalogImports.status} in ('failed','running')`)
    .orderBy(sql`${medicineCatalogImports.rowCount} desc`)
    .limit(1)
    .get();
  return { lineCursor: row?.lineCursor ?? 0, importedRows: row?.importedRows ?? 0 };
}

/**
 * Import a catalogue. Owner-only, chunked, idempotent and resumable.
 *
 * Re-running the same file is safe: ids are deterministic, so rows are updated
 * in place and the row count does not grow.
 */
export async function importMedicineCatalog(input: {
  shopId: string;
  actorUserId: string;
  source: string;
  sourceVersion: string;
  /** Stable checksum of the whole file, computed by the caller. */
  fileChecksum: string;
  readLines: AsyncIterable<string>;
  onProgress?: (imported: number) => void;
}): Promise<MedicineCatalogImportResult> {
  // Same gate db/inventoryImport.ts uses. A catalogue replaces national
  // reference data for the whole installation; staff must not trigger it.
  await requireOwner(input.shopId, input.actorUserId);

  const resumed = previousProgress(input.fileChecksum);
  const importId = generateId();

  db.insert(medicineCatalogImports)
    .values({
      id: importId,
      source: input.source,
      sourceVersion: input.sourceVersion,
      fileChecksum: input.fileChecksum,
      rowCount: resumed.lineCursor,
      importedRows: resumed.importedRows,
      status: "running",
      startedAt: new Date().toISOString(),
    })
    .run();

  let seen = 0;
  let imported = resumed.importedRows;
  // The last line that is DURABLY written, which is not the same as the last
  // line read: the lines after it sit in the pending chunk. Recording `seen`
  // as the cursor on failure would skip them on resume — 20 rows silently lost
  // in the 600-row crash test, which is how this was found.
  let flushedLines = resumed.lineCursor;
  let rejected = 0;
  let chunk: StoredCatalogRow[] = [];

  const flush = (): void => {
    writeChunk(chunk);
    imported += chunk.length;
    // Only the chunk is ever retained: 21k rows never coexist in memory.
    chunk = [];
    flushedLines = seen;
    db.update(medicineCatalogImports)
      .set({ importedRows: imported, rowCount: flushedLines })
      .where(sql`${medicineCatalogImports.id} = ${importId}`)
      .run();
    input.onProgress?.(imported);
  };

  try {
    for await (const line of input.readLines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      seen += 1;
      if (seen <= resumed.lineCursor) continue; // already consumed by the earlier run

      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        rejected += 1;
        continue;
      }
      const record = toRecord(parsed);
      if (!record) {
        rejected += 1;
        continue;
      }
      const row = prepare(record, input.source, input.sourceVersion, new Date().toISOString());
      if (!row) {
        rejected += 1;
        continue;
      }
      chunk.push(row);
      if (chunk.length >= CHUNK_SIZE) flush();
    }
    flush();

    db.update(medicineCatalogImports)
      .set({
        status: "completed",
        rowCount: flushedLines,
        importedRows: imported,
        finishedAt: new Date().toISOString(),
      })
      .where(sql`${medicineCatalogImports.id} = ${importId}`)
      .run();

    return {
      importId,
      imported: imported - resumed.importedRows,
      resumedFrom: resumed.lineCursor,
      rejected,
      status: "completed",
    };
  } catch (error: unknown) {
    // A failure keeps `imported_rows` so the next run resumes from here rather
    // than re-reading everything.
    db.update(medicineCatalogImports)
      .set({
        status: "failed",
        rowCount: flushedLines,
        importedRows: imported,
        error: error instanceof Error ? error.message.slice(0, 500) : "import failed",
        finishedAt: new Date().toISOString(),
      })
      .where(sql`${medicineCatalogImports.id} = ${importId}`)
      .run();
    throw error;
  }
}
