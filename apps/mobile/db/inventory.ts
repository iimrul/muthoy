// db/inventory.ts — the ONLY file that will touch Drizzle/SQLite for
// Inventory (DEVELOPMENT_RULES.md).
//
// sync_queue: writes here do NOT yet enqueue an outbox row. Matches the
// existing db/auth.ts / db/staff.ts precedent — the shared enqueue helper is
// built once on Day 13 and every write site (including this one) is
// backfilled together (see db/README.md).

import { and, eq, gt, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import type { Paisa } from "@muthoy/types";
import {
  assertIsoDate,
  businessDateDifference,
  daysUntilExpiry,
  dhakaBusinessDate,
} from "@muthoy/utils";
import { db, sqliteConnection } from "./client";
import { requirePremiumFeature } from "./commercial";
import {
  auditLogs,
  batchPromotions,
  batches,
  medicines,
  purchaseItems,
  purchases,
  roles,
  shopB2Settings,
  shops,
  userPermissions,
  users,
} from "./schema";
import { generateId } from "../native/id";
import {
  activeSellableBatch,
  isBatchSellable,
  sortByExpiry,
  type Batch,
} from "../domain/fefo";
import {
  fromStoragePermissionKey,
  resolvePermission,
  toRole,
  type PermissionOverrides,
} from "../domain/permissions";
import type { PurchasePaymentType } from "../domain/purchases";
import { requirePermission } from "./auth";
import { permissionForDataGate } from "./dataAccessGates";
import {
  assertSessionLive,
  BelowCurrentPriceError,
  DuplicateBatchError,
  isUniqueConstraintViolation,
  NotAuthorizedError,
  StaffCannotLowerPriceError,
} from "./errors";
import { currentSalePriceFloor } from "./currentSalePrice";
import { actorRoleInTransaction } from "./inventoryAddGate";
import { writePurchaseEffects } from "./purchases";
import { addStock, adjustStock } from "./stockLedger";
import { recordChange, stampUpdatedAt } from "./sync-helpers";
import {
  DEFAULT_FAR_EXPIRY_DAYS,
  DEFAULT_NEAR_EXPIRY_DAYS,
  effectiveLowStockThreshold,
  expiryBand,
} from "../domain/inventoryRules";
import { effectiveUnitPrice } from "../domain/pricing";
import { searchKeyFor } from "./medicineSearchKeyBackfill";

const BATCH_UNIQUE_COLUMNS = ["shop_id", "medicine_id", "batch_no"];

export interface MedicineListRow {
  medicineId: string;
  name: string;
  generic: string | null;
  manufacturer: string | null;
  /** Dosage form as stored (domain/dosageForm.ts reads it). */
  type: string | null;
  strength: string | null;
  threshold: number;
  totalStock: number;
  sellableStock: number;
  /**
   * Sum of the batches that went below zero (0 when none did): offline
   * sales on two phones that together sold more than a batch held. Both
   * sales are kept; this is what the shelf count is short by (F13).
   */
  oversoldStock: number;
  batchCount: number;
  batchSearchText: string;
  hasExpiringStock: boolean;
  activePromotionBps: number | null;
  activeBatch: Batch | undefined;
}

// Lists a shop's medicines with current total stock, batch count, and the
// FEFO active batch (Volume 4 INVENTORY). Two queries, not N+1: all
// medicines, then all their batches, grouped in JS — mirrors db/staff.ts's
// query style. Never reads a soft-deleted medicine or batch.
export async function listMedicines(
  shopId: string,
): Promise<MedicineListRow[]> {
  const medicineRows = await db
    .select({
      id: medicines.id,
      name: medicines.name,
      generic: medicines.generic,
      manufacturer: medicines.manufacturer,
      type: medicines.type,
      strength: medicines.strength,
      threshold: medicines.threshold,
      override: medicines.lowStockThresholdOverride,
    })
    .from(medicines)
    .where(and(eq(medicines.shopId, shopId), eq(medicines.isDeleted, false)))
    .orderBy(medicines.name);

  const batchRows = await db
    .select({
      id: batches.id,
      medicineId: batches.medicineId,
      expiryDate: batches.expiryDate,
      batchNo: batches.batchNo,
      stock: batches.stock,
      salePrice: batches.salePrice,
    })
    .from(batches)
    .where(and(eq(batches.shopId, shopId), eq(batches.isDeleted, false)));

  // domain/fefo.ts's Batch names the field quantityAvailable; the schema
  // column is stock — the rename is confined to this one mapping.
  const allBatches: Batch[] = batchRows.map((row) => ({
    id: row.id,
    medicineId: row.medicineId,
    expiryDate: row.expiryDate,
    quantityAvailable: row.stock,
    salePrice: row.salePrice,
  }));

  const settings = db
    .select({
      lowStockDefault: shopB2Settings.lowStockDefault,
      farDays: shopB2Settings.expiryFarDays,
    })
    .from(shopB2Settings)
    .where(
      and(
        eq(shopB2Settings.shopId, shopId),
        eq(shopB2Settings.isDeleted, false),
      ),
    )
    .get();
  const promotions = db
    .select({
      batchId: batchPromotions.batchId,
      discountBps: batchPromotions.discountBps,
    })
    .from(batchPromotions)
    .where(
      and(
        eq(batchPromotions.shopId, shopId),
        eq(batchPromotions.isActive, true),
        eq(batchPromotions.isDeleted, false),
      ),
    )
    .all();
  const promotionByBatch = new Map(
    promotions.map((row) => [row.batchId, row.discountBps]),
  );
  const businessDate = dhakaBusinessDate(new Date());
  return medicineRows.map((medicine) => {
    const medicineBatches = allBatches.filter(
      (b) => b.medicineId === medicine.id,
    );
    const sellableBatches = medicineBatches.filter((batch) =>
      isBatchSellable(batch, businessDate),
    );
    const activeBatch = activeSellableBatch(
      medicine.id,
      medicineBatches,
      businessDate,
    );
    return {
      medicineId: medicine.id,
      name: medicine.name,
      generic: medicine.generic,
      manufacturer: medicine.manufacturer,
      type: medicine.type,
      strength: medicine.strength,
      threshold: effectiveLowStockThreshold(
        medicine.override,
        settings?.lowStockDefault,
      ),
      totalStock: medicineBatches.reduce(
        (sum, b) => sum + b.quantityAvailable,
        0,
      ),
      sellableStock: sellableBatches.reduce(
        (sum, b) => sum + b.quantityAvailable,
        0,
      ),
      oversoldStock: medicineBatches.reduce(
        (sum, b) => sum + Math.min(0, b.quantityAvailable),
        0,
      ),
      batchCount: medicineBatches.length,
      batchSearchText: batchRows
        .filter((row) => row.medicineId === medicine.id)
        .map((row) => row.batchNo)
        .join(" "),
      hasExpiringStock: sellableBatches.some(
        (batch) =>
          batch.expiryDate !== null &&
          businessDateDifference(batch.expiryDate, businessDate) <=
            (settings?.farDays ?? 60),
      ),
      activePromotionBps: activeBatch
        ? (promotionByBatch.get(activeBatch.id) ?? null)
        : null,
      activeBatch,
    };
  });
}

export interface OversoldBatchRow {
  batchId: string;
  medicineId: string;
  medicineName: string;
  batchNo: string;
  /** Always negative: units sold beyond what the batch held. */
  stock: number;
}

/**
 * Every batch whose ledger went below zero, most oversold first (F13). The
 * test is `stock < 0`, not `oversold_at`: the server sets oversold_at once
 * and never clears it, so a batch the owner has already recounted would keep
 * alarming. A shop holds a handful of these at most, so no paging.
 */
export function listOversoldBatches(shopId: string): OversoldBatchRow[] {
  return sqliteConnection.getAllSync<OversoldBatchRow>(
    `SELECT b.id AS batchId, m.id AS medicineId, m.name AS medicineName,
            b.batch_no AS batchNo, b.stock AS stock
       FROM batches AS b
       JOIN medicines AS m ON m.id = b.medicine_id AND m.shop_id = b.shop_id
      WHERE b.shop_id = $shopId AND b.is_deleted = 0 AND m.is_deleted = 0
        AND b.stock < 0
      ORDER BY b.stock ASC, m.name ASC, b.batch_no ASC`,
    { $shopId: shopId },
  );
}

export interface CreateMedicineInput {
  shopId: string;
  /** Logged-in user performing the write — checked against `inventory_write`. */
  actorUserId: string;
  /** Liveness of the login this write belongs to (state/sessionGuard.ts). */
  isStillActive: () => boolean;
  name: string;
  generic?: string;
  manufacturer?: string;
  strength?: string;
  category?: string;
  unitOfMeasure: string;
  requiresPrescription: boolean;
  threshold?: number;
  barcode?: string;
  firstBatch: {
    batchNo: string;
    expiryDate?: string;
    quantity: number;
    purchasePrice: Paisa;
    salePrice: Paisa;
  };
}

// Creates a medicine + its first batch in one transaction. The first batch
// can never collide with the UNIQUE(shop_id, medicine_id, batch_no)
// constraint — medicineId is freshly generated below, so there is no
// existing row to duplicate against. Adding a SECOND batch to an existing
// medicine is addBatchToMedicine, which is where that constraint actually
// applies.
export async function createMedicineWithBatch(
  input: CreateMedicineInput,
): Promise<{ medicineId: string; batchId: string }> {
  // Volume 0 Day 11: Staff is inventory-VIEW only. Reads below stay open to
  // both roles; every stock-changing write is gated here, before the
  // transaction, so a denial writes nothing.
  await requirePermission(input.shopId, input.actorUserId, permissionForDataGate("inventoryEdit"));

  const medicineId = generateId();
  const batchId = generateId();

  await db.transaction((tx) => {
    // The synchronous callback keeps all writes and both session checks in one commit.
    assertSessionLive(input.isStillActive);
    const now = new Date().toISOString();
    const medicineValues = {
      id: medicineId,
      shopId: input.shopId,
      name: input.name,
      generic: input.generic ?? null,
      // W2-03: folded on the way in, by the one shared definition, so a new
      // medicine is searchable in every script IMMEDIATELY rather than after
      // the next cold start's backfill (Gate 5 finding 3).
      searchKey: searchKeyFor({ name: input.name, generic: input.generic ?? null }),
      manufacturer: input.manufacturer ?? null,
      strength: input.strength ?? null,
      category: input.category ?? null,
      unitOfMeasure: input.unitOfMeasure,
      requiresPrescription: input.requiresPrescription,
      threshold: input.threshold ?? 10,
      lowStockThresholdOverride: input.threshold ?? null,
      barcode: input.barcode ?? null,
      createdAt: now,
      updatedAt: now,
    };
    tx.insert(medicines).values(medicineValues).run();
    recordChange(tx, {
      shopId: input.shopId,
      table: "medicines",
      rowId: medicineId,
      op: "insert",
      payload: medicineValues,
    });

    const batchValues = {
      id: batchId,
      shopId: input.shopId,
      medicineId,
      batchNo: input.firstBatch.batchNo,
      expiryDate: input.firstBatch.expiryDate ?? null,
      // Opening quantity arrives as a movement, never as a seeded absolute —
      // `batches.stock` is the ledger's projection everywhere (schema.ts).
      stock: 0,
      purchasePrice: input.firstBatch.purchasePrice,
      salePrice: input.firstBatch.salePrice,
      createdAt: now,
      updatedAt: now,
    };
    tx.insert(batches).values(batchValues).run();
    recordChange(tx, {
      shopId: input.shopId,
      table: "batches",
      rowId: batchId,
      op: "insert",
      payload: batchValues,
    });
    addStock(tx, {
      shopId: input.shopId,
      batchId,
      quantity: input.firstBatch.quantity,
      reason: "purchase",
      createdBy: input.actorUserId,
    });
    assertSessionLive(input.isStillActive);
  });

  return { medicineId, batchId };
}

export interface CreateMedicineWithPurchaseInput {
  /** Explicit shop medicine id; identity fields are ignored when restocking. */
  existingMedicineId?: string;
  /** Explicit acknowledgement after reviewing same-name shop medicines. */
  confirmDistinctMedicine?: boolean;
  shopId: string;
  actorUserId: string;
  isStillActive: () => boolean;
  name: string;
  generic?: string;
  manufacturer?: string;
  /** medicines.type — the dosage form. W2-02's catalogue prefills it. */
  type?: string;
  strength?: string;
  category?: string;
  unitOfMeasure: string;
  requiresPrescription: boolean;
  threshold?: number;
  barcode?: string;
  supplierId: string;
  paymentType: PurchasePaymentType;
  firstBatch: {
    batchNo: string;
    expiryDate?: string;
    quantity: number;
    purchasePrice: Paisa;
    salePrice: Paisa;
  };
}

// Founder decision (Sales+Inventory prototype-parity recovery): Add
// Medicine's Search/Manual flow gained a required Supplier + Payment Method
// step, so the medicine, its first batch, the purchase invoice, and (for
// COD) the supplier-payment/cash-drawer ledger effect must commit or roll
// back TOGETHER — not medicine-create-then-separate-purchase-call. This
// reuses db/purchases.ts's writePurchaseEffects (the exact mechanics
// createPurchase itself runs) inside ONE transaction with the medicine
// insert, instead of duplicating invoice numbering / COD Supplier-Credit
// resolution / stock-movement logic here.
//
// Gated on inventory_add, NOT requireOwner and NOT inventory_edit: this is
// deliberately the one non-owner-eligible path into purchase/payment/ledger
// effects, scoped to a staff member the Owner has explicitly granted
// inventory_add — never blanket purchase-creation access (that stays
// owner-only via createPurchase/app/suppliers/purchase-create.tsx).
export async function createMedicineWithPurchase(
  input: CreateMedicineWithPurchaseInput,
): Promise<{
  medicineId: string;
  batchId: string;
  purchaseId: string;
  invoiceNo: string;
}> {
  if (input.existingMedicineId !== undefined && !input.existingMedicineId.trim()) {
    throw new Error("Medicine selection is required");
  }
  await requirePermission(
    input.shopId,
    input.actorUserId,
    permissionForDataGate("inventoryAdd"),
  );
  if (input.existingMedicineId) {
    // A restock stages as `purchase_create` (see the writePurchaseEffects call
    // below), and B4 row authorization requires premium for `purchases` and
    // `purchase_items` -- its exemption is enabled only for the
    // `inventory_add_purchase` kind
    // (20260831000000_b4_commercial_platform.sql:429). Without this gate a FREE
    // owner commits the receipt locally and then gets MU010 back from DEV:
    // offline success, online failure, the same defect class this whole change
    // exists to remove. New-medicine creation keeps its deliberate Free
    // eligibility because it stages under the exempt kind.
    await requirePremiumFeature(input.shopId, "supplier_invoices");
  }

  const medicineId = input.existingMedicineId ?? generateId();

  return db.transaction((tx) => {
    assertSessionLive(input.isStillActive);

    // Recheck inside the write transaction — same rationale as
    // createPurchase's owner recheck (db/purchases.ts): a stale caller whose
    // inventory_add grant was revoked between the public guard above and
    // this write must not slip through. Synchronous, not a re-call of the
    // async requirePermission above: this transaction, like createPurchase's,
    // never awaits mid-write, so the check re-reads the same two tables
    // requirePermission itself reads (role, then permission overrides) and
    // feeds them through the identical pure resolvePermission function —
    // one source of truth for the grant decision, just read synchronously.
    const roleRow = tx
      .select({ role: roles.name })
      .from(users)
      .innerJoin(
        shops,
        and(eq(shops.id, users.shopId), eq(shops.isDeleted, false)),
      )
      .innerJoin(
        roles,
        and(eq(roles.id, users.roleId), eq(roles.shopId, users.shopId), eq(roles.isDeleted, false)),
      )
      .where(
        and(
          eq(users.id, input.actorUserId),
          eq(users.shopId, input.shopId),
          eq(users.isActive, true),
          eq(users.isDeleted, false),
        ),
      )
      .get();
    const role = toRole(roleRow?.role ?? null);
    if (!role) {
      throw new NotAuthorizedError();
    }
    const overrideRows = tx
      .select({ key: userPermissions.key, allowed: userPermissions.allowed })
      .from(userPermissions)
      .where(
        and(
          eq(userPermissions.userId, input.actorUserId),
          eq(userPermissions.shopId, input.shopId),
          eq(userPermissions.isDeleted, false),
        ),
      )
      .all();
    const overrides: PermissionOverrides = {};
    for (const row of overrideRows) {
      const permission = fromStoragePermissionKey(row.key);
      if (permission) {
        overrides[permission] = row.allowed;
      }
    }
    if (!resolvePermission(role, "inventory_add", overrides)) {
      throw new NotAuthorizedError();
    }

    if (input.existingMedicineId) {
      // Owner-only while the sync contract extension is HELD. A restock emits
      // `purchase_create` (see writePurchaseEffects call below), and that kind
      // is owner-only server-side -- queueing it for an inventory_add-only
      // staff member would stage a graph the server refuses, stranding their
      // outbox. Staff restocking becomes available in the same change that
      // applies backend/supabase/held-migrations/20261101000000_*.sql and
      // flips `inventoryRestock` to true; not before.
      if (role !== "owner") throw new NotAuthorizedError();
      const existing = tx.select({ id: medicines.id }).from(medicines).where(and(
        eq(medicines.id, medicineId), eq(medicines.shopId, input.shopId),
        eq(medicines.isDeleted, false),
      )).get();
      if (!existing) throw new Error("Medicine does not belong to this shop");
      // This affordance creates a NEW batch. Reusing an existing batch belongs
      // to the supplier-purchase flow; never book an accidental second receipt.
      if (tx.select({ id: batches.id }).from(batches).where(and(
        eq(batches.shopId, input.shopId), eq(batches.medicineId, medicineId),
        eq(batches.batchNo, input.firstBatch.batchNo),
      )).get()) throw new DuplicateBatchError(medicineId, input.firstBatch.batchNo);
    }
    // A name is a warning, never proof of identity. The user must select an
    // existing id or explicitly confirm a distinct product before creating it.
    const sameName = tx.select({ id: medicines.id }).from(medicines).where(and(
      eq(medicines.shopId, input.shopId), eq(medicines.isDeleted, false),
      sql`lower(trim(${medicines.name})) = lower(trim(${input.name}))`,
    )).get();
    if (!input.existingMedicineId && sameName && !input.confirmDistinctMedicine) {
      throw new Error("Review existing medicines before creating a distinct product");
    }

    const now = new Date().toISOString();
    const medicineValues = {
      id: medicineId,
      shopId: input.shopId,
      name: input.name,
      generic: input.generic ?? null,
      // W2-03, as above: folded on the way in.
      searchKey: searchKeyFor({ name: input.name, generic: input.generic ?? null }),
      manufacturer: input.manufacturer ?? null,
      type: input.type ?? null,
      strength: input.strength ?? null,
      category: input.category ?? null,
      unitOfMeasure: input.unitOfMeasure,
      requiresPrescription: input.requiresPrescription,
      threshold: input.threshold ?? 10,
      lowStockThresholdOverride: input.threshold ?? null,
      barcode: input.barcode ?? null,
      createdAt: now,
      updatedAt: now,
    };
    if (!input.existingMedicineId) tx.insert(medicines).values(medicineValues).run();

    const { purchaseId, invoiceNo } = writePurchaseEffects(tx, {
      shopId: input.shopId,
      supplierId: input.supplierId,
      staffId: input.actorUserId,
      paymentType: input.paymentType,
      source: "manual",
      inventoryAddMedicine: input.existingMedicineId ? undefined : { id: medicineId, payload: medicineValues },
      // DELIBERATELY NOT `Boolean(input.existingMedicineId)`. Under the
      // `inventory_add_purchase` kind DEV rejects a restock on TWO independent
      // grounds, and the second is the decisive one:
      //   1. the row-count constraint
      //        check (operation_kind<>'inventory_add_purchase'
      //               or expected_row_count in (5,7,8))
      //      (20260825000000_inventory_add_purchase_sync.sql:25). A restock
      //      carries no medicines row, so it counts 4 (credit), 6 (COD onto an
      //      existing drawer) or 7 (COD creating one). 4 and 6 fail here; 7
      //      slips through, so this check alone is NOT sufficient.
      //   2. the graph validator at the same file's line ~179 requires
      //      EXACTLY ONE `medicines` row. A restock has none, so every shape --
      //      4, 6 and 7 alike -- is refused. This is what actually closes it.
      // The widening to (4,5,6,7,8) plus a restock-shaped graph lives in
      // backend/supabase/held-migrations/ and the hosted chain is HELD, so it
      // is not applied and must not be assumed.
      // `purchase_create` carries no row-count constraint and already expresses
      // "add a batch to an existing medicine" (it is what the supplier-purchase
      // flow emits), so restocking syncs correctly today under the owner-only
      // contract. Flip this to true ONLY in the same change that applies the
      // held extension. Pinned by b2-restock.sqlite.test.ts.
      inventoryRestock: false,
      lineItems: [
        {
          medicineId,
          batchNo: input.firstBatch.batchNo,
          expiryDate: input.firstBatch.expiryDate ?? null,
          quantity: input.firstBatch.quantity,
          purchasePrice: input.firstBatch.purchasePrice,
          salePrice: input.firstBatch.salePrice,
        },
      ],
    });

    // New medicine or explicitly selected existing medicine: this entry point
    // always creates a new batch; duplicate batch numbers are rejected above.
    const batchRow = tx
      .select({ id: batches.id })
      .from(batches)
      .where(
        and(
          eq(batches.shopId, input.shopId),
          eq(batches.medicineId, medicineId),
          eq(batches.batchNo, input.firstBatch.batchNo),
        ),
      )
      .get();
    if (!batchRow) {
      throw new Error("Batch was not created for the selected medicine");
    }

    return { medicineId, batchId: batchRow.id, purchaseId, invoiceNo };
  });
}

export interface CreateMedicineOnlyInput {
  shopId: string;
  actorUserId: string;
  isStillActive: () => boolean;
  name: string;
  generic?: string;
  manufacturer?: string;
}

// Medicine-only creation — deliberately NOT createMedicineWithBatch, which
// always creates a first batch carrying real stock (an addStock movement).
// This is for the purchase-create OCR match-picker's "Add as New Medicine":
// the batch and its stock are created by the purchase's own line-item write
// (db/purchases.ts's createPurchase/markPurchaseLineReceived), so creating a
// batch here too would double-count the same physical receipt.
export async function createMedicineOnly(
  input: CreateMedicineOnlyInput,
): Promise<{ medicineId: string }> {
  await requirePermission(input.shopId, input.actorUserId, permissionForDataGate("inventoryEdit"));
  const medicineId = generateId();
  await db.transaction((tx) => {
    assertSessionLive(input.isStillActive);
    const now = new Date().toISOString();
    const medicineValues = {
      id: medicineId,
      shopId: input.shopId,
      name: input.name,
      generic: input.generic ?? null,
      // W2-03, as above: folded on the way in.
      searchKey: searchKeyFor({ name: input.name, generic: input.generic ?? null }),
      manufacturer: input.manufacturer ?? null,
      unitOfMeasure: "piece",
      requiresPrescription: false,
      threshold: 10,
      createdAt: now,
      updatedAt: now,
    };
    tx.insert(medicines).values(medicineValues).run();
    recordChange(tx, {
      shopId: input.shopId,
      table: "medicines",
      rowId: medicineId,
      op: "insert",
      payload: medicineValues,
    });
    assertSessionLive(input.isStillActive);
  });
  return { medicineId };
}

export interface AddBatchInput {
  shopId: string;
  /** Logged-in user performing the write — checked against `inventory_write`. */
  actorUserId: string;
  /** Liveness of the login this write belongs to (state/sessionGuard.ts). */
  isStillActive: () => boolean;
  medicineId: string;
  batchNo: string;
  expiryDate?: string;
  quantity: number;
  purchasePrice: Paisa;
  salePrice: Paisa;
}

// Adds a batch to an EXISTING medicine — the path that can actually hit the
// UNIQUE(shop_id, medicine_id, batch_no) constraint (Volume 3). Volume 0 Day
// 8: "Duplicate batch number for the same medicine shows a friendly error" —
// never a raw crash.
export async function addBatchToMedicine(
  input: AddBatchInput,
): Promise<{ batchId: string }> {
  await requirePermission(input.shopId, input.actorUserId, permissionForDataGate("inventoryEdit"));

  const batchId = generateId();
  try {
    db.transaction((tx) => {
      // Expo SQLite transactions are synchronous; async callbacks commit before awaiting.
      assertSessionLive(input.isStillActive);
      const medicine = tx.select({ id: medicines.id }).from(medicines).where(and(
        eq(medicines.id, input.medicineId), eq(medicines.shopId, input.shopId),
        eq(medicines.isDeleted, false),
      )).get();
      if (!medicine) throw new NotAuthorizedError();
      // Decision খ on every path (founder 2026-12-01, "গ"): Staff never price
      // new stock of an existing medicine below its current price. The server
      // refuses it too (migration 48); the Owner is never limited.
      if (actorRoleInTransaction(tx, input.shopId, input.actorUserId) !== "owner") {
        const floor = currentSalePriceFloor(tx, input.shopId, input.medicineId);
        if (floor !== null && input.salePrice < floor) throw new BelowCurrentPriceError(floor);
      }
      const existing = tx
        .select({ id: batches.id })
        .from(batches)
        .where(
          and(
            eq(batches.shopId, input.shopId),
            eq(batches.medicineId, input.medicineId),
            eq(batches.batchNo, input.batchNo),
          ),
        )
        .get();
      if (existing)
        throw new DuplicateBatchError(input.medicineId, input.batchNo);
      const now = new Date().toISOString();
      const values = {
        id: batchId,
        shopId: input.shopId,
        medicineId: input.medicineId,
        batchNo: input.batchNo,
        expiryDate: input.expiryDate ?? null,
        // See createMedicineWithBatch: the movement below is the only source
        // of this batch's opening quantity.
        stock: 0,
        purchasePrice: input.purchasePrice,
        salePrice: input.salePrice,
        createdAt: now,
        updatedAt: now,
      };
      tx.insert(batches).values(values).run();
      recordChange(tx, {
        shopId: input.shopId,
        table: "batches",
        rowId: batchId,
        op: "insert",
        payload: values,
      });
      addStock(tx, {
        shopId: input.shopId,
        batchId,
        quantity: input.quantity,
        reason: "purchase",
        createdBy: input.actorUserId,
      });
      assertSessionLive(input.isStillActive);
    });
  } catch (err) {
    if (
      err instanceof DuplicateBatchError ||
      isUniqueConstraintViolation(err, "batches", BATCH_UNIQUE_COLUMNS)
    ) {
      throw new DuplicateBatchError(input.medicineId, input.batchNo);
    }
    throw err;
  }
  return { batchId };
}
export interface MedicineDetail {
  id: string;
  name: string;
  generic: string | null;
  manufacturer: string | null;
  strength: string | null;
  type: string | null;
  category: string | null;
  unitOfMeasure: string;
  requiresPrescription: boolean;
  threshold: number;
  barcode: string | null;
}

/** Local shop identity picker. Catalogue ids must never enter this path. */
export async function searchRestockMedicines(shopId: string, query: string) {
  const term = `%${query.trim().replace(/[\\%_]/g, "\\$&")}%`;
  return db.select({
    id: medicines.id, name: medicines.name, generic: medicines.generic,
    manufacturer: medicines.manufacturer, strength: medicines.strength,
    type: medicines.type, unitOfMeasure: medicines.unitOfMeasure,
    barcode: medicines.barcode,
    // The outer row is named in full on purpose. `${medicines.id}` renders as
    // a bare "id" here, which inside `from batches b` binds to b.id, so the
    // subquery compared b.medicine_id = b.id and never matched: every medicine
    // read "No batches yet" on device (2026-11-26).
    batchContext: sql<string>`coalesce((select group_concat(b.batch_no || ' / ' || coalesce(b.expiry_date, '—') || ' / ' || b.stock, '; ') from batches b where b.shop_id = "medicines"."shop_id" and b.medicine_id = "medicines"."id" and b.is_deleted = 0), '')`,
  }).from(medicines).where(and(
    eq(medicines.shopId, shopId), eq(medicines.isDeleted, false),
    or(
      sql`${medicines.name} like ${term} escape '\\'`,
      sql`${medicines.generic} like ${term} escape '\\'`,
      sql`${medicines.barcode} like ${term} escape '\\'`,
    ),
  )).orderBy(medicines.name, medicines.id).limit(50).all();
}

// Uses the inventory_add receipt capability, not standalone purchase access.
// Release prerequisite: held B3 existing-medicine sync contract extension.
export async function addBatchWithPurchase(input: {
  shopId: string; actorUserId: string; isStillActive: () => boolean;
  medicineId: string; supplierId: string; paymentType: PurchasePaymentType;
  batch: CreateMedicineWithPurchaseInput["firstBatch"];
}) {
  if (!input.medicineId.trim()) throw new Error("Medicine selection is required");
  return createMedicineWithPurchase({
    shopId: input.shopId, actorUserId: input.actorUserId,
    isStillActive: input.isStillActive, supplierId: input.supplierId,
    paymentType: input.paymentType, existingMedicineId: input.medicineId,
    // Identity is read and verified in the transaction; these are never written.
    name: "", unitOfMeasure: "piece", requiresPrescription: false,
    firstBatch: input.batch,
  });
}

export async function getMedicine(
  shopId: string,
  medicineId: string,
): Promise<MedicineDetail | null> {
  const [row] = await db
    .select({
      id: medicines.id,
      name: medicines.name,
      generic: medicines.generic,
      manufacturer: medicines.manufacturer,
      strength: medicines.strength,
      type: medicines.type,
      category: medicines.category,
      unitOfMeasure: medicines.unitOfMeasure,
      requiresPrescription: medicines.requiresPrescription,
      threshold: medicines.threshold,
      barcode: medicines.barcode,
    })
    .from(medicines)
    .where(
      and(
        eq(medicines.shopId, shopId),
        eq(medicines.id, medicineId),
        eq(medicines.isDeleted, false),
      ),
    );

  return row ?? null;
}

// domain/fefo.ts's Batch deliberately omits batchNo (FEFO logic never needs
// it); the batch-detail screen does, since it's the field the UNIQUE
// constraint is fought over — this row type adds it back for display only.
export interface BatchDetailRow extends Batch {
  batchNo: string;
  purchasePrice: Paisa;
}

// Returns a medicine's batches in FEFO order (earliest real expiry first,
// null-expiry last) for the batch-detail screen. Sort logic lives once, in
// domain/fefo.ts's sortByExpiry — never duplicated here.
export async function listBatchesForMedicine(
  shopId: string,
  medicineId: string,
): Promise<BatchDetailRow[]> {
  const rows = await db
    .select({
      id: batches.id,
      medicineId: batches.medicineId,
      batchNo: batches.batchNo,
      expiryDate: batches.expiryDate,
      stock: batches.stock,
      purchasePrice: batches.purchasePrice,
      salePrice: batches.salePrice,
    })
    .from(batches)
    .where(
      and(
        eq(batches.shopId, shopId),
        eq(batches.medicineId, medicineId),
        eq(batches.isDeleted, false),
      ),
    );

  const mapped: BatchDetailRow[] = rows.map((row) => ({
    id: row.id,
    medicineId: row.medicineId,
    batchNo: row.batchNo,
    expiryDate: row.expiryDate,
    quantityAvailable: row.stock,
    purchasePrice: row.purchasePrice,
    salePrice: row.salePrice,
  }));

  return sortByExpiry(mapped);
}

/** The bands the Expiry screen shows; everything else is not "expiring". */
export type ExpiringBand = "expired" | "near" | "far";

// One row of the Expiry Management screen: domain/fefo.ts's Batch plus what
// the card shows. Days and band are derived at read time from the REAL
// expiry date (CLAUDE.md rule 3), never stored.
export interface ExpiringBatchRow extends Batch {
  medicineName: string;
  generic: string | null;
  manufacturer: string | null;
  /** Dosage form (tablet, syrup, injection...) - picks the card's icon. */
  form: string | null;
  batchNo: string;
  expiryDate: string;
  daysUntilExpiry: number;
  band: ExpiringBand;
  /** The live promotion on this batch, 0 when none. */
  promotionBps: number;
  /** The received supplier invoice this batch came in on, when one exists. */
  purchaseId: string | null;
}

export interface ExpiringBatches {
  rows: ExpiringBatchRow[];
  nearDays: number;
  farDays: number;
}

/** SQLite's bound-parameter ceiling is 999 on older builds; stay well under. */
const PURCHASE_LOOKUP_CHUNK = 400;

/** The Dhaka calendar date `days` after today, as YYYY-MM-DD. */
function dhakaDatePlusDays(now: Date, days: number): string {
  const dhakaToday = new Date(now.getTime() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return new Date(Date.parse(`${dhakaToday}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The batches the Expiry screen acts on - founder-approved 2026-11-22 (rule
 * 10): only batches with stock on the shelf whose real expiry date is past or
 * within the shop's Far window, nearest first. Read-only.
 *
 * The window is applied IN SQL so a shop with thousands of far-dated batches
 * pays for the few dozen it shows, not for every row it owns. The cutoff is
 * the same Dhaka calendar arithmetic as @muthoy/utils daysUntilExpiry, so a
 * batch exactly `far` days out is included, and the band is still recomputed
 * per row with the shared expiryBand - SQL narrows, it does not decide.
 *
 * Shop isolation (rule 7) holds on BOTH sides of the join: the ON clause pins
 * the medicine to this shop, so a batch pointing at another shop's medicine (a
 * corrupted or hostile sync payload) matches nothing.
 *
 * `includePurchaseLinks` adds one batched lookup for the invoice each batch
 * arrived on (medicine + batch number, received lines only, latest invoice) -
 * only the owner can open an invoice, so other callers skip the query.
 */
export async function listExpiringBatches(
  shopId: string,
  options: { now?: Date; includePurchaseLinks?: boolean } = {},
): Promise<ExpiringBatches> {
  const now = options.now ?? new Date();
  const settings = db
    .select({ near: shopB2Settings.expiryNearDays, far: shopB2Settings.expiryFarDays })
    .from(shopB2Settings)
    .where(and(eq(shopB2Settings.shopId, shopId), eq(shopB2Settings.isDeleted, false)))
    .get();
  const nearDays = settings?.near ?? DEFAULT_NEAR_EXPIRY_DAYS;
  const farDays = settings?.far ?? DEFAULT_FAR_EXPIRY_DAYS;
  const cutoff = dhakaDatePlusDays(now, farDays);

  const found = db
    .select({
      id: batches.id,
      medicineId: batches.medicineId,
      medicineName: medicines.name,
      generic: medicines.generic,
      manufacturer: medicines.manufacturer,
      form: medicines.type,
      batchNo: batches.batchNo,
      expiryDate: batches.expiryDate,
      stock: batches.stock,
      salePrice: batches.salePrice,
      promotionBps: batchPromotions.discountBps,
    })
    .from(batches)
    .innerJoin(
      medicines,
      and(eq(batches.medicineId, medicines.id), eq(medicines.shopId, shopId)),
    )
    .leftJoin(
      batchPromotions,
      and(
        eq(batchPromotions.batchId, batches.id),
        eq(batchPromotions.shopId, shopId),
        eq(batchPromotions.isActive, true),
        eq(batchPromotions.isDeleted, false),
      ),
    )
    .where(
      and(
        eq(batches.shopId, shopId),
        eq(batches.isDeleted, false),
        eq(medicines.isDeleted, false),
        gt(batches.stock, 0),
        isNotNull(batches.expiryDate),
        lte(batches.expiryDate, cutoff),
      ),
    )
    .all();

  const rows: ExpiringBatchRow[] = [];
  for (const batch of sortByExpiry(
    found.map((row) => ({ ...row, quantityAvailable: row.stock })),
  )) {
    const days = daysUntilExpiry(batch.expiryDate, now);
    const band = expiryBand(days, nearDays, farDays);
    if (days === null || (band !== "expired" && band !== "near" && band !== "far")) continue;
    rows.push({
      id: batch.id,
      medicineId: batch.medicineId,
      medicineName: batch.medicineName,
      generic: batch.generic,
      manufacturer: batch.manufacturer,
      form: batch.form,
      batchNo: batch.batchNo,
      expiryDate: batch.expiryDate as string,
      quantityAvailable: batch.quantityAvailable,
      salePrice: batch.salePrice,
      daysUntilExpiry: days,
      band,
      promotionBps: batch.promotionBps ?? 0,
      purchaseId: null,
    });
  }

  if (options.includePurchaseLinks && rows.length > 0) {
    const links = latestPurchaseByBatch(shopId, [...new Set(rows.map((row) => row.medicineId))]);
    for (const row of rows) {
      row.purchaseId = links.get(purchaseLinkKey(row.medicineId, row.batchNo)) ?? null;
    }
  }
  return { rows, nearDays, farDays };
}

function purchaseLinkKey(medicineId: string, batchNo: string): string {
  return `${medicineId}\u0000${batchNo}`;
}

/** medicine+batch -> the latest non-deleted invoice that RECEIVED that batch. */
function latestPurchaseByBatch(shopId: string, medicineIds: string[]): Map<string, string> {
  const latest = new Map<string, { purchaseId: string; createdAt: string }>();
  for (let start = 0; start < medicineIds.length; start += PURCHASE_LOOKUP_CHUNK) {
    const lines = db
      .select({
        medicineId: purchaseItems.medicineId,
        batchNo: purchaseItems.batchNo,
        purchaseId: purchaseItems.purchaseId,
        createdAt: purchases.createdAt,
      })
      .from(purchaseItems)
      .innerJoin(
        purchases,
        and(eq(purchases.id, purchaseItems.purchaseId), eq(purchases.shopId, shopId)),
      )
      .where(
        and(
          eq(purchaseItems.shopId, shopId),
          eq(purchaseItems.isDeleted, false),
          eq(purchases.isDeleted, false),
          isNull(purchases.voidedAt),
          eq(purchaseItems.status, "received"),
          inArray(purchaseItems.medicineId, medicineIds.slice(start, start + PURCHASE_LOOKUP_CHUNK)),
        ),
      )
      .all();
    for (const line of lines) {
      const key = purchaseLinkKey(line.medicineId, line.batchNo);
      const seen = latest.get(key);
      if (!seen || line.createdAt > seen.createdAt) {
        latest.set(key, { purchaseId: line.purchaseId, createdAt: line.createdAt });
      }
    }
  }
  return new Map([...latest].map(([key, value]) => [key, value.purchaseId]));
}

export async function listManufacturerSuggestions(
  shopId: string,
  query = "",
): Promise<string[]> {
  const needle = query.trim().toLocaleLowerCase();
  const rows = db
    .select({ manufacturer: medicines.manufacturer })
    .from(medicines)
    .where(and(eq(medicines.shopId, shopId), eq(medicines.isDeleted, false)))
    .all();
  return [
    ...new Set(
      rows
        .map((row) => row.manufacturer?.trim())
        .filter((value): value is string => Boolean(value)),
    ),
  ]
    .filter((value) => !needle || value.toLocaleLowerCase().includes(needle))
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 20);
}

export interface BarcodeCandidate {
  medicineId: string;
  name: string;
  barcode: string;
  sellableStock: number;
  activeBatchId: string | null;
  effectiveUnitPrice: Paisa | null;
  disabledReason: string | null;
}

export async function searchBarcodeCandidates(
  shopId: string,
  barcode: string,
  now: Date = new Date(),
): Promise<BarcodeCandidate[]> {
  const normalized = barcode.trim();
  if (!normalized) return [];
  const medicineRows = db
    .select({
      id: medicines.id,
      name: medicines.name,
      barcode: medicines.barcode,
      isDeleted: medicines.isDeleted,
    })
    .from(medicines)
    .where(and(eq(medicines.shopId, shopId), eq(medicines.barcode, normalized)))
    .all();
  const batchRows = db
    .select({
      id: batches.id,
      medicineId: batches.medicineId,
      expiryDate: batches.expiryDate,
      quantityAvailable: batches.stock,
      salePrice: batches.salePrice,
      isDeleted: batches.isDeleted,
    })
    .from(batches)
    .where(eq(batches.shopId, shopId))
    .all();
  const promotions = db
    .select({
      batchId: batchPromotions.batchId,
      discountBps: batchPromotions.discountBps,
    })
    .from(batchPromotions)
    .where(
      and(
        eq(batchPromotions.shopId, shopId),
        eq(batchPromotions.isActive, true),
        eq(batchPromotions.isDeleted, false),
      ),
    )
    .all();
  const promotionByBatch = new Map(
    promotions.map((row) => [row.batchId, row.discountBps]),
  );
  const businessDate = dhakaBusinessDate(now);
  const farDays =
    db
      .select({ far: shopB2Settings.expiryFarDays })
      .from(shopB2Settings)
      .where(
        and(
          eq(shopB2Settings.shopId, shopId),
          eq(shopB2Settings.isDeleted, false),
        ),
      )
      .get()?.far ?? 60;
  return medicineRows
    .map((medicine) => {
      const owned = batchRows.filter(
        (batch) => batch.medicineId === medicine.id && !batch.isDeleted,
      );
      const active = activeSellableBatch(medicine.id, owned, businessDate);
      const sellableStock = owned
        .filter((batch) => isBatchSellable(batch, businessDate))
        .reduce((sum, batch) => sum + batch.quantityAvailable, 0);
      const hasPhysical = owned.some((batch) => batch.quantityAvailable > 0);
      const disabledReason = medicine.isDeleted
        ? "Medicine is archived"
        : !hasPhysical
          ? "Out of stock"
          : !active
            ? "Only expired stock available"
            : null;
      return {
        medicineId: medicine.id,
        name: medicine.name,
        barcode: medicine.barcode ?? normalized,
        sellableStock,
        activeBatchId: active?.id ?? null,
        effectiveUnitPrice: active
          ? effectiveUnitPrice(
              active.salePrice,
              active.expiryDate !== null &&
                businessDateDifference(active.expiryDate, businessDate) <=
                  farDays
                ? (promotionByBatch.get(active.id) ?? 0)
                : 0,
            )
          : null,
        disabledReason,
      };
    })
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        a.medicineId.localeCompare(b.medicineId),
    );
}

export interface UpdateMedicineInput {
  shopId: string;
  actorUserId: string;
  medicineId: string;
  isStillActive: () => boolean;
  values: Partial<
    Pick<
      CreateMedicineInput,
      | "name"
      | "generic"
      | "manufacturer"
      | "strength"
      | "category"
      | "unitOfMeasure"
      | "requiresPrescription"
      | "barcode"
    >
  > & {
    lowStockThresholdOverride?: number | null;
  };
}

export async function updateMedicine(
  input: UpdateMedicineInput,
): Promise<void> {
  await requirePermission(input.shopId, input.actorUserId, permissionForDataGate("inventoryEdit"));
  if (input.values.name !== undefined && input.values.name.trim().length < 2) {
    throw new Error("Medicine name is too short");
  }
  if (
    input.values.lowStockThresholdOverride !== undefined &&
    input.values.lowStockThresholdOverride !== null &&
    (!Number.isInteger(input.values.lowStockThresholdOverride) ||
      input.values.lowStockThresholdOverride < 0)
  ) {
    throw new Error("Low-stock override must be a non-negative integer");
  }
  db.transaction((tx) => {
    assertSessionLive(input.isStillActive);
    // W2-03 (Gate 5 finding 3). A rename must refold the key, and `values` is
    // PARTIAL — a caller may change the name without touching the generic — so
    // the key is recomputed from the MERGED row rather than from the patch.
    // Without this a renamed medicine kept its old key and went on answering to
    // its previous name, which the backfill never repaired because the key was
    // not NULL.
    const renamesSearchable =
      input.values.name !== undefined || input.values.generic !== undefined;
    const current = renamesSearchable
      ? tx
          .select({ name: medicines.name, generic: medicines.generic })
          .from(medicines)
          .where(and(eq(medicines.id, input.medicineId), eq(medicines.shopId, input.shopId)))
          .get()
      : undefined;
    const refolded = renamesSearchable
      ? {
          searchKey: searchKeyFor({
            name: input.values.name ?? current?.name ?? null,
            generic:
              input.values.generic !== undefined
                ? input.values.generic
                : (current?.generic ?? null),
          }),
        }
      : {};
    const values = stampUpdatedAt({ ...input.values, ...refolded, isDirty: true });
    const result = tx
      .update(medicines)
      .set(values)
      .where(
        and(
          eq(medicines.id, input.medicineId),
          eq(medicines.shopId, input.shopId),
          eq(medicines.isDeleted, false),
        ),
      )
      .run();
    if (result.changes !== 1) throw new Error("Medicine not found");
    recordChange(tx, {
      shopId: input.shopId,
      table: "medicines",
      rowId: input.medicineId,
      op: "update",
      payload: values,
    });
  });
}

export interface UpdateBatchInput {
  shopId: string;
  actorUserId: string;
  batchId: string;
  isStillActive: () => boolean;
  values: Partial<{
    batchNo: string;
    expiryDate: string | null;
    purchasePrice: Paisa;
    salePrice: Paisa;
  }>;
}

export async function updateBatch(input: UpdateBatchInput): Promise<void> {
  await requirePermission(input.shopId, input.actorUserId, permissionForDataGate("inventoryEdit"));
  if (input.values.batchNo !== undefined && !input.values.batchNo.trim())
    throw new Error("Batch number is required");
  if (input.values.expiryDate) assertIsoDate(input.values.expiryDate);
  if (
    input.values.purchasePrice !== undefined &&
    (!Number.isSafeInteger(input.values.purchasePrice) ||
      input.values.purchasePrice < 0)
  ) {
    throw new Error(
      "Purchase price must be a non-negative integer paisa amount",
    );
  }
  if (
    input.values.salePrice !== undefined &&
    (!Number.isSafeInteger(input.values.salePrice) ||
      input.values.salePrice < 0)
  ) {
    throw new Error("Sale price must be a non-negative integer paisa amount");
  }
  db.transaction((tx) => {
    assertSessionLive(input.isStillActive);
    // Decision খ on every path (founder 2026-12-01, "গ"): Staff may keep or
    // raise a batch's price, never lower it (the server agrees: migration 48).
    if (input.values.salePrice !== undefined
        && actorRoleInTransaction(tx, input.shopId, input.actorUserId) !== "owner") {
      const stored = tx.select({ salePrice: batches.salePrice }).from(batches).where(and(
        eq(batches.id, input.batchId), eq(batches.shopId, input.shopId), eq(batches.isDeleted, false),
      )).get();
      if (stored && input.values.salePrice < stored.salePrice) {
        throw new StaffCannotLowerPriceError(stored.salePrice);
      }
    }
    const values = stampUpdatedAt({ ...input.values, isDirty: true });
    const result = tx
      .update(batches)
      .set(values)
      .where(
        and(
          eq(batches.id, input.batchId),
          eq(batches.shopId, input.shopId),
          eq(batches.isDeleted, false),
        ),
      )
      .run();
    if (result.changes !== 1) throw new Error("Batch not found");
    recordChange(tx, {
      shopId: input.shopId,
      table: "batches",
      rowId: input.batchId,
      op: "update",
      payload: values,
    });
  });
}

export async function adjustBatchStock(input: {
  shopId: string;
  actorUserId: string;
  batchId: string;
  changeQty: number;
  reason: string;
  kind?: "adjustment" | "expiry_disposal" | "reconciliation";
  isStillActive: () => boolean;
}): Promise<void> {
  await requirePermission(input.shopId, input.actorUserId, permissionForDataGate("inventoryEdit"));
  if (input.kind === "expiry_disposal")
    await requirePermission(input.shopId, input.actorUserId, permissionForDataGate("expiryManage"));
  if (!input.reason.trim())
    throw new Error("Stock adjustment reason is required");
  if (!Number.isInteger(input.changeQty) || input.changeQty === 0)
    throw new Error("Stock adjustment must be a non-zero integer");
  db.transaction((tx) => {
    assertSessionLive(input.isStillActive);
    const batch = tx
      .select({ stock: batches.stock, oversoldAt: batches.oversoldAt })
      .from(batches)
      .where(
        and(
          eq(batches.id, input.batchId),
          eq(batches.shopId, input.shopId),
          eq(batches.isDeleted, false),
        ),
      )
      .get();
    if (!batch) throw new Error("Batch not found");
    if (batch.stock + input.changeQty < 0)
      throw new Error("Adjustment cannot make local stock negative");
    const movementId = adjustStock(tx, {
      shopId: input.shopId,
      batchId: input.batchId,
      changeQty: input.changeQty,
      reason: input.kind ?? "adjustment",
      createdBy: input.actorUserId,
    });
    if (
      input.kind === "reconciliation" &&
      batch.stock + input.changeQty >= 0 &&
      batch.oversoldAt
    ) {
      const values = stampUpdatedAt({ oversoldAt: null, isDirty: true });
      tx.update(batches).set(values).where(eq(batches.id, input.batchId)).run();
      recordChange(tx, {
        shopId: input.shopId,
        table: "batches",
        rowId: input.batchId,
        op: "update",
        payload: values,
      });
    }
    const auditId = generateId();
    const now = new Date().toISOString();
    const values = {
      id: auditId,
      shopId: input.shopId,
      actorId: input.actorUserId,
      action: "stock_adjusted",
      target: input.batchId,
      meta: JSON.stringify({
        movementId,
        changeQty: input.changeQty,
        reason: input.reason,
      }),
      createdAt: now,
      updatedAt: now,
    };
    tx.insert(auditLogs).values(values).run();
    recordChange(tx, {
      shopId: input.shopId,
      table: "audit_logs",
      rowId: auditId,
      op: "insert",
      payload: values,
    });
  });
}

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function assertBatchArchivable(
  tx: DbTransaction,
  shopId: string,
  batchId: string,
): void {
  const batch = tx
    .select({ stock: batches.stock, oversoldAt: batches.oversoldAt })
    .from(batches)
    .where(and(eq(batches.id, batchId), eq(batches.shopId, shopId)))
    .get();
  if (!batch) throw new Error("Batch not found");
  const promotion = tx
    .select({ id: batchPromotions.id })
    .from(batchPromotions)
    .where(
      and(
        eq(batchPromotions.shopId, shopId),
        eq(batchPromotions.batchId, batchId),
        eq(batchPromotions.isActive, true),
        eq(batchPromotions.isDeleted, false),
      ),
    )
    .get();
  if (batch.stock !== 0 || batch.oversoldAt || promotion)
    throw new Error(
      "Batch must have zero stock, no oversell, and no active promotion",
    );
}

export async function archiveBatch(
  shopId: string,
  actorUserId: string,
  batchId: string,
  isStillActive: () => boolean,
): Promise<void> {
  await requirePermission(shopId, actorUserId, permissionForDataGate("inventoryEdit"));
  db.transaction((tx) => {
    assertSessionLive(isStillActive);
    assertBatchArchivable(tx, shopId, batchId);
    const values = stampUpdatedAt({
      isDeleted: true,
      deletedAt: new Date().toISOString(),
      deletedBy: actorUserId,
      isDirty: true,
    });
    tx.update(batches)
      .set(values)
      .where(and(eq(batches.id, batchId), eq(batches.shopId, shopId)))
      .run();
    recordChange(tx, {
      shopId,
      table: "batches",
      rowId: batchId,
      op: "delete",
      payload: values,
    });
  });
}

export async function archiveMedicine(
  shopId: string,
  actorUserId: string,
  medicineId: string,
  isStillActive: () => boolean,
): Promise<void> {
  await requirePermission(shopId, actorUserId, permissionForDataGate("inventoryEdit"));
  db.transaction((tx) => {
    assertSessionLive(isStillActive);
    const children = tx
      .select({ id: batches.id })
      .from(batches)
      .where(
        and(eq(batches.shopId, shopId), eq(batches.medicineId, medicineId)),
      )
      .all();
    children.forEach((child) => assertBatchArchivable(tx, shopId, child.id));
    const values = stampUpdatedAt({
      isDeleted: true,
      deletedAt: new Date().toISOString(),
      deletedBy: actorUserId,
      isDirty: true,
    });
    const result = tx
      .update(medicines)
      .set(values)
      .where(
        and(
          eq(medicines.id, medicineId),
          eq(medicines.shopId, shopId),
          eq(medicines.isDeleted, false),
        ),
      )
      .run();
    if (result.changes !== 1) throw new Error("Medicine not found");
    recordChange(tx, {
      shopId,
      table: "medicines",
      rowId: medicineId,
      op: "delete",
      payload: values,
    });
  });
}

export async function setBatchPromotion(input: {
  shopId: string;
  actorUserId: string;
  batchId: string;
  discountBps: number;
  isStillActive: () => boolean;
  now?: Date;
}): Promise<{ promotionId: string }> {
  await requirePermission(input.shopId, input.actorUserId, permissionForDataGate("expiryManage"));
  await requirePermission(input.shopId, input.actorUserId, "sale_discount");
  if (
    !Number.isInteger(input.discountBps) ||
    input.discountBps <= 0 ||
    input.discountBps > 10_000
  )
    throw new Error("Promotion must be 1–10000 basis points");
  const row = db
    .select({ expiryDate: batches.expiryDate })
    .from(batches)
    .where(
      and(
        eq(batches.id, input.batchId),
        eq(batches.shopId, input.shopId),
        eq(batches.isDeleted, false),
      ),
    )
    .get();
  if (!row?.expiryDate) throw new Error("Promotion requires a dated batch");
  const settings = db
    .select({
      near: shopB2Settings.expiryNearDays,
      far: shopB2Settings.expiryFarDays,
    })
    .from(shopB2Settings)
    .where(
      and(
        eq(shopB2Settings.shopId, input.shopId),
        eq(shopB2Settings.isDeleted, false),
      ),
    )
    .get();
  const band = expiryBand(
    businessDateDifference(
      row.expiryDate,
      dhakaBusinessDate(input.now ?? new Date()),
    ),
    settings?.near,
    settings?.far,
  );
  if (band !== "near" && band !== "far")
    throw new Error(
      "Promotion is allowed only for non-expired Near/Far batches",
    );
  const promotionId = generateId();
  db.transaction((tx) => {
    assertSessionLive(input.isStillActive);
    const existing = tx
      .select({ id: batchPromotions.id })
      .from(batchPromotions)
      .where(
        and(
          eq(batchPromotions.shopId, input.shopId),
          eq(batchPromotions.batchId, input.batchId),
          eq(batchPromotions.isActive, true),
          eq(batchPromotions.isDeleted, false),
        ),
      )
      .get();
    const now = new Date().toISOString();
    if (existing) {
      const values = stampUpdatedAt({
        isActive: false,
        reversedAt: now,
        reversedBy: input.actorUserId,
        isDirty: true,
      });
      tx.update(batchPromotions)
        .set(values)
        .where(eq(batchPromotions.id, existing.id))
        .run();
      recordChange(tx, {
        shopId: input.shopId,
        table: "batch_promotions",
        rowId: existing.id,
        op: "update",
        payload: values,
      });
    }
    const values = {
      id: promotionId,
      shopId: input.shopId,
      batchId: input.batchId,
      discountBps: input.discountBps,
      isActive: true,
      createdBy: input.actorUserId,
      createdAt: now,
      updatedAt: now,
    };
    tx.insert(batchPromotions).values(values).run();
    recordChange(tx, {
      shopId: input.shopId,
      table: "batch_promotions",
      rowId: promotionId,
      op: "insert",
      payload: values,
    });
  });
  return { promotionId };
}

export async function reverseBatchPromotion(
  shopId: string,
  actorUserId: string,
  batchId: string,
  isStillActive: () => boolean,
): Promise<void> {
  await requirePermission(shopId, actorUserId, permissionForDataGate("expiryManage"));
  await requirePermission(shopId, actorUserId, "sale_discount");
  db.transaction((tx) => {
    assertSessionLive(isStillActive);
    const promotion = tx
      .select({ id: batchPromotions.id })
      .from(batchPromotions)
      .where(
        and(
          eq(batchPromotions.shopId, shopId),
          eq(batchPromotions.batchId, batchId),
          eq(batchPromotions.isActive, true),
          eq(batchPromotions.isDeleted, false),
        ),
      )
      .get();
    if (!promotion) throw new Error("Active promotion not found");
    const values = stampUpdatedAt({
      isActive: false,
      reversedAt: new Date().toISOString(),
      reversedBy: actorUserId,
      isDirty: true,
    });
    tx.update(batchPromotions)
      .set(values)
      .where(eq(batchPromotions.id, promotion.id))
      .run();
    recordChange(tx, {
      shopId,
      table: "batch_promotions",
      rowId: promotion.id,
      op: "update",
      payload: values,
    });
  });
}

export async function setBulkBatchPromotion(input: {
  shopId: string;
  actorUserId: string;
  batchIds: string[];
  discountBps: number;
  isStillActive: () => boolean;
  now?: Date;
}): Promise<number> {
  await requirePermission(input.shopId, input.actorUserId, permissionForDataGate("expiryManage"));
  await requirePermission(input.shopId, input.actorUserId, "sale_discount");
  if (
    !Number.isInteger(input.discountBps) ||
    input.discountBps <= 0 ||
    input.discountBps > 10_000
  )
    throw new Error("Promotion must be 1–10000 basis points");
  const uniqueIds = [...new Set(input.batchIds)];
  if (!uniqueIds.length) throw new Error("No eligible batches selected");
  const settings = db
    .select({
      near: shopB2Settings.expiryNearDays,
      far: shopB2Settings.expiryFarDays,
    })
    .from(shopB2Settings)
    .where(
      and(
        eq(shopB2Settings.shopId, input.shopId),
        eq(shopB2Settings.isDeleted, false),
      ),
    )
    .get();
  const businessDate = dhakaBusinessDate(input.now ?? new Date());
  db.transaction((tx) => {
    assertSessionLive(input.isStillActive);
    for (const batchId of uniqueIds) {
      const row = tx
        .select({ expiryDate: batches.expiryDate })
        .from(batches)
        .where(
          and(
            eq(batches.id, batchId),
            eq(batches.shopId, input.shopId),
            eq(batches.isDeleted, false),
          ),
        )
        .get();
      const band = row?.expiryDate
        ? expiryBand(
            businessDateDifference(row.expiryDate, businessDate),
            settings?.near,
            settings?.far,
          )
        : "unknown";
      if (band !== "near" && band !== "far")
        throw new Error("Bulk promotion contains an ineligible batch");
      const existing = tx
        .select({ id: batchPromotions.id })
        .from(batchPromotions)
        .where(
          and(
            eq(batchPromotions.shopId, input.shopId),
            eq(batchPromotions.batchId, batchId),
            eq(batchPromotions.isActive, true),
            eq(batchPromotions.isDeleted, false),
          ),
        )
        .get();
      const timestamp = new Date().toISOString();
      if (existing) {
        const reversed = stampUpdatedAt({
          isActive: false,
          reversedAt: timestamp,
          reversedBy: input.actorUserId,
          isDirty: true,
        });
        tx.update(batchPromotions)
          .set(reversed)
          .where(eq(batchPromotions.id, existing.id))
          .run();
        recordChange(tx, {
          shopId: input.shopId,
          table: "batch_promotions",
          rowId: existing.id,
          op: "update",
          payload: reversed,
        });
      }
      const id = generateId();
      const values = {
        id,
        shopId: input.shopId,
        batchId,
        discountBps: input.discountBps,
        isActive: true,
        createdBy: input.actorUserId,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      tx.insert(batchPromotions).values(values).run();
      recordChange(tx, {
        shopId: input.shopId,
        table: "batch_promotions",
        rowId: id,
        op: "insert",
        payload: values,
      });
    }
  });
  return uniqueIds.length;
}
