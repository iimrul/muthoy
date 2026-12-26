// domain/stockLimits.ts — the largest numbers one batch may carry.
//
// They live in packages/utils/src/stockLimits.ts since 2026-12-26: the admin
// panel's medicine upload keeps to the same numbers.

export { MAX_BATCH_QUANTITY, MAX_LOW_STOCK_THRESHOLD, MAX_UNIT_PRICE_PAISA } from "@muthoy/utils";
