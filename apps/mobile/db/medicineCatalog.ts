// W2-02 / W2-03: reading the offline medicine reference catalogue.
//
// This module READS ONLY. It deliberately contains no catalogue-to-`medicines`
// writer: a catalogue hit becomes a shop-owned medicine exclusively through the
// existing atomic `createMedicineWithPurchase` when the user presses Save, so
// Add Medicine keeps one commit path and the explicit-confirmation rule holds.
//
// It implements the seam that already exists — `domain/medicineSearchProvider`'s
// `MedicineSearchProvider` — rather than inventing an interface or a second
// medicine-search UI. `components/inventory/SearchMedicineTab.tsx` takes it as
// its `provider` and renders the result list. The rows come from the file that
// the app carries, which is loaded when the app starts
// (services/catalogStart.ts). Until that load has ended a search may find less,
// or nothing, and the component then says how far the load is
// (state/catalogLoadState.ts).

import { eq, sql } from "drizzle-orm";
import { medicineSearchKey } from "@muthoy/utils";
import { db, sqliteConnection } from "./client";
import { medicineCatalog } from "./schema";
import { toFtsPrefixQuery } from "../domain/ftsQuery";
import type { MedicineSearchResult } from "../domain/medicineSearchProvider";

// How a row's id is made lives in domain/catalogRow.ts, which the script that
// prepares the catalogue file on a PC also calls. It is re-exported here
// because a reader of the catalogue needs it to look a product up by id.
export { catalogRowId } from "../domain/catalogRow";
export type { CatalogNaturalKey } from "../domain/catalogRow";

const SEARCH_LIMIT = 50;

/** Longer than any product line a person types. A paste is cut off here. */
const MAX_TYPED_CHARS = 100;

/**
 * Every typed word is one more pass over the index, and the query runs on the
 * thread that draws the screen. Asked without a limit on a PC, the index of
 * 21,639 rows took 0.3 to 0.8 s for 200 repeats of a common word and more
 * than 17 s for 2,000. A brand, a strength and a dosage form together are
 * well under eight words.
 */
const MAX_TYPED_WORDS = 8;

/**
 * SQL for "domain/catalogRow.ts ended this row's key in its brand typed as one
 * word". It writes that word for a brand that holds both a character of
 * 0-9A-Za-z and a character that is not one: "A-Clox" gets "aclox". A brand
 * of one such word gets none, and neither does a brand in another script.
 */
const KEY_ENDS_IN_JOINED_UP_BRAND =
  "c.brand_name GLOB '*[^0-9A-Za-z]*' AND c.brand_name GLOB '*[0-9A-Za-z]*'";

function firstWords(text: string): string {
  return text.trim().split(/\s+/).slice(0, MAX_TYPED_WORDS).join(" ");
}

/** Everything a catalogue row holds. Read on selection, never on every keystroke. */
export interface CatalogEntry {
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
  source: string;
  sourceVersion: string;
}

interface CatalogSearchRow {
  id: string;
  brandName: string;
  genericName: string | null;
  manufacturer: string | null;
  strength: string | null;
  dosageForm: string | null;
  packSize: string | null;
}

/**
 * Search the catalogue in whichever of the three scripts the user typed.
 *
 * The query is folded by the SAME `medicineSearchKey` the importer used to build
 * `search_key`, which is the whole mechanism: English, Bangla and Banglish all
 * land in one comparison space. Falls back to the raw query when folding yields
 * nothing (a query of only punctuation), so a stray keystroke cannot produce an
 * empty MATCH expression — which is a SQLite syntax error, not a no-op.
 *
 * Reads the first 100 characters of the query and, of those, the first eight
 * words. The search box sets no limit of its own, and a pasted page must
 * neither hold the screen nor make SQLite refuse the query.
 */
export async function searchCatalog(
  query: string,
  limit: number = SEARCH_LIMIT,
): Promise<MedicineSearchResult[]> {
  // SQLite reads a NUL as the end of the text: the index would then see a
  // quoted word that never closes and fail. The fold already turns it into a
  // space; the unfolded text below needs the same.
  const typed = query.split("\u0000").join(" ").slice(0, MAX_TYPED_CHARS);
  const folded = firstWords(medicineSearchKey(typed));
  const matchQuery = toFtsPrefixQuery(folded || firstWords(typed));
  if (!matchQuery) return [];
  // People type the brand first ("napa 500mg"), so the first word gets a say
  // of its own when the whole text is not the start of any brand.
  const firstWord = folded.split(" ", 1)[0] ?? "";

  // ORDER: a short brand name is one of hundreds of rows its letters match
  // ("Ace" also begins a generic and a maker), and relevance alone left it
  // below the 50 rows a screen shows. A row's search_key begins with its folded
  // brand and goes straight on into the generic, so "the brand begins with
  // what was typed" is a prefix test on the key, asked only of a row whose
  // brand is long enough to hold the typed text. The fold never makes a name
  // in Latin letters longer, so a shorter brand cannot begin with that text;
  // without the length test "zef p" would take the plain Zef for a match,
  // because its generic begins with "p". In step 1 the brand goes on after
  // the typed text, so there it has to be longer, not only as long. The test
  // goes by the brand as written, which the fold can shorten ("Zef (DS)" is
  // eight characters and reads as six): it stops a brand that is too short
  // as written, not every brand that ends before the typed text does. The
  // folded text holds only a-z, 0-9 and spaces, so it carries no LIKE
  // wildcard. Best first:
  //   0  the brand begins with all the typed words        "zef" -> Zef, Zef Extra
  //      or is the typed word once its marks are left out "zclox" -> Z-Clox
  //   1  ... with the typed text, last word unfinished    "zef" -> Zefa, Zefadol
  //   2  the brand's first word is the first typed word   "zef 500mg" -> Zef
  //      or the brand without its marks is that word      "zclox 500mg" -> Z-Clox
  //   3  the brand begins with the first typed word       "zef 500mg" -> Zefa
  //   4  every other match (through the generic or the maker)
  // The second lines of steps 0 and 2 read the last word of the key, which is
  // the brand without its spaces and marks in the rows that
  // KEY_ENDS_IN_JOINED_UP_BRAND names and something else in every other row.
  // Inside 0 to 3 the shortest brand comes first; after that, relevance. When
  // the fold could read nothing of what was typed, the empty text "begins"
  // every key, so every row ties in step 1; the brand-length rule is switched
  // off for that case and relevance alone decides.
  const rows = sqliteConnection.getAllSync<CatalogSearchRow>(
    `SELECT c.id AS id, c.brand_name AS brandName, c.generic_name AS genericName,
            c.manufacturer AS manufacturer, c.strength AS strength,
            c.dosage_form AS dosageForm, c.pack_size AS packSize,
            CASE WHEN length(c.brand_name) >= length($typed)
                      AND (c.search_key = $typed OR c.search_key LIKE $typed || ' %') THEN 0
                 WHEN ${KEY_ENDS_IN_JOINED_UP_BRAND}
                      AND c.search_key LIKE '% ' || $typed THEN 0
                 WHEN length(c.brand_name) > length($typed)
                      AND c.search_key LIKE $typed || '%' THEN 1
                 WHEN c.search_key LIKE $firstWord || ' %' THEN 2
                 WHEN ${KEY_ENDS_IN_JOINED_UP_BRAND}
                      AND c.search_key LIKE '% ' || $firstWord THEN 2
                 WHEN c.search_key LIKE $firstWord || '%' THEN 3
                 ELSE 4 END AS rankStep
       FROM medicine_catalog_fts
       JOIN medicine_catalog AS c ON c.rowid = medicine_catalog_fts.rowid
      WHERE medicine_catalog_fts MATCH $matchQuery
      ORDER BY rankStep,
               CASE WHEN rankStep < 4 AND $typed <> '' THEN length(c.brand_name) END,
               bm25(medicine_catalog_fts),
               c.brand_name, c.strength
      LIMIT $limit`,
    { $matchQuery: matchQuery, $typed: folded, $firstWord: firstWord, $limit: limit },
  );

  // Strength, dosage form and pack size travel with the result because without
  // them "Napa 500" and "Napa 665" both render as "Napa" and the user picks
  // blind. They are NEVER folded into `name` — medicines.name must stay the
  // brand name, since medicines_fts indexes it and findExactNameMatch compares
  // against it.
  return rows.map((row) => ({
    id: row.id,
    name: row.brandName,
    generic: row.genericName ?? undefined,
    manufacturer: row.manufacturer ?? undefined,
    strength: row.strength ?? undefined,
    dosageForm: row.dosageForm ?? undefined,
    packSize: row.packSize ?? undefined,
  }));
}

/** The full row for a selected result. One read, at selection time only. */
export async function getCatalogEntry(id: string): Promise<CatalogEntry | null> {
  const row = db
    .select({
      id: medicineCatalog.id,
      brandName: medicineCatalog.brandName,
      brandNameBn: medicineCatalog.brandNameBn,
      genericName: medicineCatalog.genericName,
      genericNameBn: medicineCatalog.genericNameBn,
      manufacturer: medicineCatalog.manufacturer,
      manufacturerBn: medicineCatalog.manufacturerBn,
      strength: medicineCatalog.strength,
      dosageForm: medicineCatalog.dosageForm,
      packSize: medicineCatalog.packSize,
      source: medicineCatalog.source,
      sourceVersion: medicineCatalog.sourceVersion,
    })
    .from(medicineCatalog)
    .where(eq(medicineCatalog.id, id))
    .get();
  return row ?? null;
}

/** How many reference rows are loaded. 0 means "no dataset imported yet". */
export function catalogRowCount(): number {
  const row = db
    .select({ value: sql<number>`count(*)` })
    .from(medicineCatalog)
    .get();
  return row?.value ?? 0;
}

/**
 * The real provider for the seam `domain/medicineSearchProvider.ts` defines.
 * Passed to `SearchMedicineTab` by Add Medicine, replacing
 * `unavailableMedicineSearchProvider`.
 */
export const catalogMedicineSearchProvider = {
  async search(query: string): Promise<MedicineSearchResult[]> {
    return searchCatalog(query);
  },
};
