// domain/manufacturerName.ts — one company, however a sheet spells it.
//
// The rule lives in packages/utils/src/manufacturerName.ts since 2026-12-26: the
// admin panel's medicine upload joins companies by the same rule, and a second
// copy would drift.

export { isSimilarManufacturer, manufacturerKey } from "@muthoy/utils";
