// services/catalogStart.ts — starts the load of the medicine catalogue that
// the app carries, and reports how it ended. Called by the root layout once
// the database is ready (app/_layout.tsx), at every start of the app and
// again after a restore of the database.
//
// It only puts the parts together: the manifest of this build
// (assets/catalog/), the reader of the file (native/catalogFileReader.ts),
// the loader (db/medicineCatalogLoad.ts) and the service that tells the
// screens how far the load is (services/catalogLoad.ts). On a phone that has
// the catalogue, the loader answers from its ledger and one count that an
// index alone answers: the file is not read, and no row of the catalogue.
//
// No screen shows how a load ended. The search screen says where the
// catalogue stands (state/catalogLoadState.ts), and monitoring gets one event:
// "loaded" when rows went in, "refused" when the loader turned the file down,
// "failed" with the kind of the error when the file could not be read or the
// database threw. A phone that already has the catalogue reports nothing. A
// load that did not finish is tried again at the next start of the app.
//
// The manifest is a constant of the build and is not checked here:
// domain/bundledCatalogFile.test.ts pins its form on the committed file.

import manifest from "../assets/catalog/medicine-catalog.manifest.json";
import { catalogHasRows, loadBundledCatalog } from "../db/medicineCatalogLoad";
import { reportError, reportEvent } from "../monitoring";
import { readBundledCatalogFile } from "../native/catalogFileReader";
import { loadCatalogForSearch, type CatalogLoadAnswer } from "./catalogLoad";

let atWork: Promise<void> | null = null;

function report(answer: CatalogLoadAnswer): void {
  switch (answer.status) {
    case "loaded":
      reportEvent("db.medicine_catalog.loaded");
      return;
    case "refused":
      reportEvent("db.medicine_catalog.refused");
      return;
    case "failed":
      reportError({ event: "db.medicine_catalog.failed", error: answer.error, route: "startup" });
      return;
    case "already-loaded":
      // Every start of the app after the first ends here.
      return;
  }
}

async function loadAndReport(): Promise<void> {
  try {
    const answer = await loadCatalogForSearch({
      manifest: {
        source: manifest.source,
        sourceVersion: manifest.sourceVersion,
        rows: manifest.rows,
        sha256: manifest.sha256,
      },
      readFile: readBundledCatalogFile,
      load: loadBundledCatalog,
      hasRows: catalogHasRows,
    });
    report(answer);
  } catch (error: unknown) {
    // The service above does not reject. Should it ever, the start of the app
    // still must not: the layout does not wait for this and catches nothing.
    reportError({ event: "db.medicine_catalog.failed", error, route: "startup" });
  }
}

/**
 * Never rejects. A start while a load is at work joins that load, so one load
 * is reported once; a start after it has ended asks the loader again.
 */
export function startCatalogLoad(): Promise<void> {
  atWork ??= loadAndReport().finally(() => {
    atWork = null;
  });
  return atWork;
}
