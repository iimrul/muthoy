// db/currentSalePrice.ts — the lowest sale price Staff may give new stock of an
// existing medicine (founder decision খ, 2026-11-28: "২. খ").
//
// Price lives on the batch, so a medicine's "current price" is:
//   - the highest sale price among its live batches that still hold stock —
//     new stock never undercuts what is on the shelf;
//   - when every batch is sold out, the newest live batch's price;
//   - no batch at all: no floor.
// The server enforces the same rule (migration 46,
// 20261130000000_staff_opening_stock_hardening.sql); this copy lets the form
// say so before anything reaches the outbox. The Owner is never limited.

import { and, desc, eq, gt, max } from "drizzle-orm";
import type { db } from "./client";
import { batches } from "./schema";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The floor in paisa, or null when the medicine has no batch yet. */
export function currentSalePriceFloor(tx: Transaction, shopId: string, medicineId: string): number | null {
  const live = and(eq(batches.shopId, shopId), eq(batches.medicineId, medicineId), eq(batches.isDeleted, false));
  const onShelf = tx
    .select({ price: max(batches.salePrice) })
    .from(batches)
    .where(and(live, gt(batches.stock, 0)))
    .get();
  if (onShelf?.price != null) return Number(onShelf.price);
  const newest = tx
    .select({ price: batches.salePrice })
    .from(batches)
    .where(live)
    .orderBy(desc(batches.createdAt), desc(batches.id))
    .limit(1)
    .get();
  return newest ? Number(newest.price) : null;
}
