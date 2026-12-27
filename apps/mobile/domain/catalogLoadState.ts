// domain/catalogLoadState.ts — what the app knows about the medicine
// catalogue on this phone, and what the search screen says when a search
// finds nothing.
//
// The catalogue is loaded from a file built into the app, once, in the
// background (db/medicineCatalogLoad.ts). "Nothing found" can therefore mean
// three things, and the card has to say which: no catalogue row is on this
// phone, rows are still going in, or the search looked in the rows that are
// there and the medicine is not among them.
//
// Pure: no store, database or native import.

import type { CatalogKey } from "../i18n/catalog";

/**
 * - "not-loaded": no catalogue row is on this phone, or nobody has looked yet.
 * - "loading": the rows of this build's file are going in.
 * - "incomplete": rows are on the phone, but not this build's whole file: its
 *   load was refused or failed. The search looks in the rows that are there.
 * - "loaded": this build's whole file is in.
 */
export type CatalogLoadState =
  | { phase: "not-loaded" }
  | { phase: "loading"; percent: number }
  | { phase: "incomplete" }
  | { phase: "loaded" };

/** How a load ended: what the loader answered, or "failed" when it threw. */
export type CatalogLoadEnd = "already-loaded" | "loaded" | "refused" | "failed";

/** The most a load says while it is at work. */
const MOST_PERCENT_WHILE_LOADING = 99;

/**
 * Whole percent of the rows that are in, rounded down and never 100. When
 * every row is in, the last step of the load is still to come, and once that
 * is done no screen says "loading" any more: "100%" beside "loading" would
 * read as stuck.
 */
export function catalogLoadPercent(rowsIn: number, rowsInAll: number): number {
  if (!(rowsIn > 0) || !(rowsInAll > 0)) return 0;
  if (rowsIn >= rowsInAll) return MOST_PERCENT_WHILE_LOADING;
  return Math.floor((rowsIn / rowsInAll) * 100);
}

/**
 * Where the catalogue stands after a load. A load that did not finish leaves
 * the phone with the rows it had before and the rows that went in, and those
 * can be none at all: `hasRows` is asked only then.
 */
export function catalogStateAfterLoad(end: CatalogLoadEnd, hasRows: () => boolean): CatalogLoadState {
  if (end === "already-loaded" || end === "loaded") return { phase: "loaded" };
  return hasRows() ? { phase: "incomplete" } : { phase: "not-loaded" };
}

/** The two lines of the card that a search with no result shows. */
export interface EmptySearchText {
  title: CatalogKey;
  hint: CatalogKey;
}

export function emptySearchTextOf(state: CatalogLoadState): EmptySearchText {
  switch (state.phase) {
    case "loaded":
    case "incomplete":
      return { title: "medicineNotFound", hint: "medicineNotFoundHint" };
    case "loading":
      return { title: "medicineDatabaseLoading", hint: "medicineDatabaseLoadingHint" };
    case "not-loaded":
      return { title: "medicineDatabaseNotConnected", hint: "medicineDatabaseNotConnectedHint" };
  }
}
