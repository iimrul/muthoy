// domain/catalogRow.ts — the ONE definition of how a catalogue record becomes
// a `medicine_catalog` row: its id, its search key and its checksum.
//
// Two callers have to agree byte for byte. The importer on the phone
// (db/medicineCatalogImport.ts) computes these values itself. The script that
// prepares the catalogue file on a PC (scripts/medicine-catalog) computes them
// ahead of time, and the phone then stores them as they are. If the two sides
// ran different code, a row could sit under a key that no search produces, or
// under an id that a re-import does not find. So both call this module.
//
// Pure: no database and no native import (mirrors domain/fefo.ts). That is
// what lets a plain Node script load it.

import { medicineSearchKey, medicineSearchKeys } from "@muthoy/utils";
import { uuidV5 } from "./deterministicId";

/** Fixed namespace so a row's id is stable across machines and re-imports. */
const CATALOG_ID_NAMESPACE = "9f1c6e3a-7b4d-5a28-9c10-0a1b2c3d4e5f";

/** Namespace for row checksums — reuses uuidV5 rather than adding a hash. */
const CHECKSUM_NAMESPACE = "3d8f1b6c-2e47-5a90-b1c3-0f9e8d7a6b54";

/**
 * Which recipe `prepareCatalogRow` follows. A prepared catalogue file
 * (domain/catalogFile.ts) carries the number it was made with, so the phone
 * can refuse a file whose ids, search keys or checksums it would not produce
 * itself. Raise it in the same change that makes this module give a different
 * id, key or checksum for the same record.
 *
 * 1: the key held the names and the strength.
 * 2: the key also holds the dosage form, the strength without spaces and the
 *    brand without spaces or marks.
 * 3: where a key holds the brand without spaces or marks, that is always its
 *    last word, also when another name of the row reads the same.
 */
export const CATALOG_KEY_RECIPE = 3;

/** The natural key of a catalogue row, before hashing. */
export interface CatalogNaturalKey {
  brandName: string;
  strength?: string | null;
  dosageForm?: string | null;
  manufacturer?: string | null;
}

/** One catalogue record as a source gives it. Every field but the brand is optional. */
export interface CatalogRowFields extends CatalogNaturalKey {
  brandNameBn?: string | null;
  genericName?: string | null;
  genericNameBn?: string | null;
  manufacturerBn?: string | null;
  packSize?: string | null;
}

/** A record ready to store. It lacks only where it came from and when. */
export interface CatalogRow {
  id: string;
  brandName: string;
  brandNameBn: string | null;
  genericName: string | null;
  genericNameBn: string | null;
  manufacturer: string | null;
  manufacturerBn: string | null;
  strength: string | null;
  dosageForm: string | null;
  packSize: string | null;
  searchKey: string;
  rowChecksum: string;
}

/**
 * Deterministic row id. Two imports of the same product — from the same file or
 * a later revision of it — produce the same id, which is what makes the importer
 * idempotent via `on conflict (id) do update` instead of accumulating duplicates.
 *
 * The key is FOLDED before hashing (`medicineSearchKey`), so "Napa 500mg Tablet"
 * and "napa 500 mg tablet" are one product rather than two. Fields are joined
 * with a separator that cannot appear in a folded key, so ("ab","c") and
 * ("a","bc") cannot collide.
 */
export function catalogRowId(key: CatalogNaturalKey): string {
  const parts = [key.brandName, key.strength, key.dosageForm, key.manufacturer].map(
    (part) => (part ? medicineSearchKey(part) : ""),
  );
  return uuidV5(CATALOG_ID_NAMESPACE, parts.join("|"));
}

/** "500 mg" the way people type it: "500mg". */
function withoutSpaces(value: string | null | undefined): string | null {
  return value ? value.replace(/\s+/g, "") : null;
}

/**
 * "A-Clox" the way people type it, folded: "aclox". Only the characters
 * 0-9A-Za-z of the brand are kept. Empty for a brand that is one word of them
 * already (its key begins with that word) and for a brand that holds none of
 * them, such as a name in Bangla letters. db/medicineCatalog.ts asks the same
 * two things of a row (KEY_ENDS_IN_JOINED_UP_BRAND) before it reads the last
 * word of its key as this spelling.
 */
function joinedUpBrand(brandName: string): string {
  const joined = brandName.replace(/[^0-9A-Za-z]+/g, "");
  return joined === brandName ? "" : medicineSearchKey(joined);
}

/**
 * The row for one record, or null when no search could ever find it.
 *
 * Every name field feeds the one folded key, so an English, Bangla or Banglish
 * query all reach the row. A record whose names fold to nothing is unreachable
 * by search and is refused rather than stored unfindable.
 *
 * The key also holds what people type and the columns do not: the dosage form
 * ("napa syrup"), the strength without its space ("500mg" for "500 mg") and
 * the brand without spaces or marks ("aclox" for "A-Clox"). The joined-up
 * spellings are made from the text as written and THEN folded, the order a
 * typed query goes through, so a doubled letter at a joint becomes one on both
 * sides. The brand stays first: db/medicineCatalog.ts ranks a row by whether
 * its key begins with what was typed. The joined-up brand, where there is
 * one, comes last, and it is written even when another name reads the same:
 * that search reads the last word of such a row's key as the brand typed as
 * one word.
 *
 * The checksum covers every field as written, so a changed pack size or generic
 * shows up as a changed row even though the id and the key stay the same.
 */
export function prepareCatalogRow(fields: CatalogRowFields): CatalogRow | null {
  const names = medicineSearchKeys([
    fields.brandName,
    fields.brandNameBn,
    fields.genericName,
    fields.genericNameBn,
    fields.manufacturer,
    fields.manufacturerBn,
    fields.strength,
    fields.dosageForm,
    withoutSpaces(fields.strength),
  ]);
  if (!names) return null;
  const joined = joinedUpBrand(fields.brandName);
  const searchKey = joined ? `${names} ${joined}` : names;

  const checksumInput = [
    fields.brandName,
    fields.brandNameBn,
    fields.genericName,
    fields.genericNameBn,
    fields.manufacturer,
    fields.manufacturerBn,
    fields.strength,
    fields.dosageForm,
    fields.packSize,
  ]
    .map((part) => part ?? "")
    .join("\u0000");

  return {
    id: catalogRowId(fields),
    brandName: fields.brandName,
    brandNameBn: fields.brandNameBn ?? null,
    genericName: fields.genericName ?? null,
    genericNameBn: fields.genericNameBn ?? null,
    manufacturer: fields.manufacturer ?? null,
    manufacturerBn: fields.manufacturerBn ?? null,
    strength: fields.strength ?? null,
    dosageForm: fields.dosageForm ?? null,
    packSize: fields.packSize ?? null,
    searchKey,
    rowChecksum: uuidV5(CHECKSUM_NAMESPACE, checksumInput),
  };
}
