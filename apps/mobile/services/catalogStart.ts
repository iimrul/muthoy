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
// database threw. A refusal is reported by its reason and a failure of the
// file's reader by its step, each as an event of its own. A phone that already
// has the catalogue reports nothing. A load that did not finish is tried again
// at the next start of the app.
//
// The manifest is a constant of the build and is not checked here:
// domain/bundledCatalogFile.test.ts pins its form on the committed file.

import manifest from "../assets/catalog/medicine-catalog.manifest.json";
import {
  catalogHasRows,
  loadBundledCatalog,
  type CatalogLoadRefusal,
} from "../db/medicineCatalogLoad";
import { reportError, reportEvent, type MonitoringEvent } from "../monitoring";
import {
  CatalogFileReadError,
  readBundledCatalogFile,
  type CatalogFileReadStep,
} from "../native/catalogFileReader";
import { loadCatalogForSearch, type CatalogLoadAnswer } from "./catalogLoad";

let atWork: Promise<void> | null = null;

// Monitoring takes an event from its closed list and no text
// (domain/errorRedaction.ts). So why the loader turned the file down, and the
// step at which the reader of the file failed, each have an event of their own
// in that list. A reason or a step that is added later does not compile until
// it has one here.
const REFUSED_FOR: Readonly<Record<CatalogLoadRefusal, MonitoringEvent>> = {
  hash: "db.medicine_catalog.refused.hash",
  header: "db.medicine_catalog.refused.header",
  "row-count": "db.medicine_catalog.refused.row_count",
  sample: "db.medicine_catalog.refused.sample",
  row: "db.medicine_catalog.refused.row",
};

const FAILED_AT: Readonly<Record<CatalogFileReadStep, MonitoringEvent>> = {
  asset: "db.medicine_catalog.failed.asset",
  read: "db.medicine_catalog.failed.read",
  digest: "db.medicine_catalog.failed.digest",
};

// Looked up in maps and not in the two objects: an object also answers to
// words it was never given ("constructor"), and what it answers with is no
// event, so that report would be dropped. A word without an event of its own
// is reported as the plain refusal or the plain failure.
const REFUSAL_EVENTS = new Map<string, MonitoringEvent>(Object.entries(REFUSED_FOR));
const READER_FAILURE_EVENTS = new Map<string, MonitoringEvent>(Object.entries(FAILED_AT));

function eventOfRefusal(reason: CatalogLoadRefusal): MonitoringEvent {
  return REFUSAL_EVENTS.get(reason) ?? "db.medicine_catalog.refused";
}

/** Names a step for the reader's own error only: any error can carry a field called "step". */
function eventOfFailure(error: unknown): MonitoringEvent {
  if (!(error instanceof CatalogFileReadError)) return "db.medicine_catalog.failed";
  return READER_FAILURE_EVENTS.get(error.step) ?? "db.medicine_catalog.failed";
}

function report(answer: CatalogLoadAnswer): void {
  switch (answer.status) {
    case "loaded":
      reportEvent("db.medicine_catalog.loaded");
      return;
    case "refused":
      reportEvent(eventOfRefusal(answer.reason));
      return;
    case "failed":
      reportError({ event: eventOfFailure(answer.error), error: answer.error, route: "startup" });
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
