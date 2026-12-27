// services/catalogLoad.ts — runs the load of the medicine catalogue and tells
// the screens how far it is (state/catalogLoadState.ts).
//
// The parts come from the caller: the manifest the app was built with, the
// reader of the file (native/), and the loader and the question whether the
// phone holds catalogue rows (both db/medicineCatalogLoad.ts). That keeps
// this module free of the database and of native code, and it is what lets
// the tests play every course of a load without either.

import { catalogLoadPercent, catalogStateAfterLoad } from "../domain/catalogLoadState";
import { setCatalogLoadState } from "../state/catalogLoadState";
import type {
  CatalogFileContent,
  CatalogLoadInput,
  CatalogLoadResult,
  CatalogManifest,
} from "../db/medicineCatalogLoad";

export interface CatalogLoadParts {
  manifest: CatalogManifest;
  readFile: () => Promise<CatalogFileContent>;
  load: (input: CatalogLoadInput) => Promise<CatalogLoadResult>;
  /** Is any catalogue row on this phone? Asked only after a load that did not finish. */
  hasRows: () => boolean;
}

/** What the loader answered, or the failure it ended in. */
export type CatalogLoadAnswer = CatalogLoadResult | { status: "failed"; error: unknown };

async function answerOf(parts: CatalogLoadParts): Promise<CatalogLoadAnswer> {
  try {
    return await parts.load({
      manifest: parts.manifest,
      // The loader asks for the file only when the catalogue is not in yet,
      // so this is the moment "loading" becomes true.
      readFile: () => {
        setCatalogLoadState({ phase: "loading", percent: 0 });
        return parts.readFile();
      },
      onProgress: (rowsIn, rowsInAll) => {
        setCatalogLoadState({ phase: "loading", percent: catalogLoadPercent(rowsIn, rowsInAll) });
      },
    });
  } catch (error: unknown) {
    return { status: "failed", error };
  }
}

/**
 * A phone that cannot say whether it holds rows counts as one without: the
 * screen then says what it said before there was a catalogue. By then the
 * load has ended in a refusal or a failure, and that is what the caller hears.
 */
function rowsAreThere(parts: CatalogLoadParts): boolean {
  try {
    return parts.hasRows();
  } catch {
    return false;
  }
}

/**
 * Never rejects. The catalogue is a help while adding a medicine, not a
 * condition for it. A load that is refused or fails leaves the rows that were
 * on the phone and the rows that went in, and the search goes on looking in
 * them. The refusal or the failure is handed back, and the caller is the one
 * to report it: nothing in here does.
 */
export async function loadCatalogForSearch(parts: CatalogLoadParts): Promise<CatalogLoadAnswer> {
  const answer = await answerOf(parts);
  setCatalogLoadState(catalogStateAfterLoad(answer.status, () => rowsAreThere(parts)));
  return answer;
}
