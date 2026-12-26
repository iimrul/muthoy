// The largest numbers one batch may carry.
//
// The server stores quantities and thresholds as int4 (max 2,147,483,647). A
// larger number used to pass on the phone, then the whole sync group was
// refused and its rows stuck in the failed-sync list with phantom local stock
// (review, 2026-11-28). These caps sit far above any real pharmacy batch and
// far below int4, and migration 46 enforces the same numbers server-side for
// the staff opening-stock path and migration 51 for the admin panel's upload.
//
// Pure: no React, native or DB imports.

/** Units in one batch: ten lakh. */
export const MAX_BATCH_QUANTITY = 1_000_000;

/** A low-stock alert level can never exceed what one batch may hold. */
export const MAX_LOW_STOCK_THRESHOLD = MAX_BATCH_QUANTITY;

/** One unit's price in paisa: ৳10,00,000. */
export const MAX_UNIT_PRICE_PAISA = 100_000_000;
