// state/catalogLoadState.ts — where the load of the medicine catalogue stands
// in this run of the app, for the search screen to say.
//
// In memory on purpose. SQLite is the truth (the catalogue and its ledger),
// and services/catalogLoad.ts asks it again at every start of the app. Until
// it has answered, a screen says what it said before there was a catalogue.
//
// Free of database imports, like state/liveSyncState.ts, so a screen that
// reads this does not pull the loader into its import graph.

import { useSyncExternalStore } from "react";
import type { CatalogLoadState } from "../domain/catalogLoadState";

let state: CatalogLoadState = { phase: "not-loaded" };
const listeners = new Set<() => void>();

function isSame(a: CatalogLoadState, b: CatalogLoadState): boolean {
  if (a.phase === "loading" && b.phase === "loading") return a.percent === b.percent;
  return a.phase === b.phase;
}

export function getCatalogLoadState(): CatalogLoadState {
  return state;
}

/** A state equal to the one held changes nothing and tells nobody. */
export function setCatalogLoadState(next: CatalogLoadState): void {
  if (isSame(state, next)) return;
  state = next;
  for (const listener of [...listeners]) listener();
}

/** Returns the way to leave. */
export function subscribeCatalogLoadState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCatalogLoadState(): CatalogLoadState {
  return useSyncExternalStore(subscribeCatalogLoadState, getCatalogLoadState, getCatalogLoadState);
}
