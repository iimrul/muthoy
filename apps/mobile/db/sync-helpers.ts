import { appendRecoveryJournal } from "./recoveryJournal";
import { and, asc, count, desc, eq, gte, isNull, like, max, or } from "drizzle-orm";
import { canonicalizeExpenseCategory } from "@muthoy/validation";
import { medicineSearchKeys } from "@muthoy/utils";
import {
  comparableFields,
  isConflictExemptTable,
} from "../domain/serverOwnedFields";
import { purgeConflictsForTables, recordConflict } from "./conflicts";
import type { UndeliveredSyncRow } from "../domain/syncFailures";
import { reportError } from "../monitoring";
import { db, sqliteConnection } from "./client";
import {
  auditLogs,
  batchPromotions,
  batches,
  cashDrawer,
  creditPaymentAllocations,
  creditReconciliationStates,
  credits,
  customers,
  expenses,
  entitlementCache,
  inventoryImports,
  inventoryMovements,
  medicines,
  payments,
  permissions,
  purchaseItems,
  purchaseReturns,
  purchases,
  refundTenders,
  roles,
  saleAttachments,
  saleDraftItems,
  saleDrafts,
  saleItems,
  saleRefunds,
  sales,
  salesReturns,
  shopB2Settings,
  shopDirectory,
  shops,
  subscriptions,
  suppliers,
  syncQueue,
  userPermissions,
  users,
} from "./schema";
import { generateId } from "../native/id";
import { CommercialReadOnlyError } from "./errors";
import { planLimits, resolveEntitlement } from "../domain/entitlements";

export const TABLE_REGISTRY = {
  shops,
  subscriptions,
  roles,
  permissions,
  users,
  user_permissions: userPermissions,
  shop_b2_settings: shopB2Settings,
  medicines,
  batches,
  batch_promotions: batchPromotions,
  inventory_movements: inventoryMovements,
  customers,
  sales,
  sale_items: saleItems,
  sale_drafts: saleDrafts,
  sale_draft_items: saleDraftItems,
  sale_attachments: saleAttachments,
  sale_refunds: saleRefunds,
  sales_returns: salesReturns,
  refund_tenders: refundTenders,
  suppliers,
  purchases,
  purchase_items: purchaseItems,
  purchase_returns: purchaseReturns,
  credits,
  credit_payment_allocations: creditPaymentAllocations,
  credit_reconciliation_states: creditReconciliationStates,
  expenses,
  payments,
  cash_drawer: cashDrawer,
  inventory_imports: inventoryImports,
  audit_logs: auditLogs,
} as const;

export type SyncTableName = keyof typeof TABLE_REGISTRY;

// FK-safe apply order: every parent table precedes the tables that reference
// it. `applyRemoteRows` sorts by this before writing, so BOTH pull paths get
// it — full hydration and incremental alike. It used to be applied only to
// hydration, which is how a movement could reach the incremental path ahead of
// its own batch and wedge the pull on a foreign key it could never satisfy.
export const HYDRATION_TABLE_ORDER = [
  "shops",
  "subscriptions",
  "roles",
  "permissions",
  "users",
  // After `users` — every row points at one, so a fresh device that applied an
  // override before its user would hit the foreign key and roll the page back.
  "user_permissions",
  "shop_b2_settings",
  "medicines",
  "suppliers",
  "customers",
  "batches",
  "batch_promotions",
  "purchases",
  "purchase_items",
  "sales",
  "sale_drafts",
  "sale_draft_items",
  "sale_items",
  "sale_attachments",
  "sale_refunds",
  "sales_returns",
  "refund_tenders",
  "purchase_returns",
  "inventory_movements",
  "credits",
  "payments",
  "credit_payment_allocations",
  "credit_reconciliation_states",
  "expenses",
  "cash_drawer",
  "inventory_imports",
  "audit_logs",
] as const satisfies readonly SyncTableName[];
export type SyncOperation = "insert" | "update" | "delete";
export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * What became of one pulled row.
 *
 * `deferred` means the row's parent has not arrived yet, so nothing was
 * written and the caller must present it again alongside a later page. It is
 * NOT a failure and NOT a drop: the pull cursor is held back until every
 * deferred row has landed, so the pages carrying the parent are re-fetched
 * rather than skipped past.
 */
export type RemoteRowResult = "applied" | "skipped_stale" | "deferred";

export interface ApplyRemoteRowsOptions {
  /** The requested tenant, including permissions whose tenant comes from roles. */
  expectedShopId?: string;
  /**
   * True when the caller is mid-pagination and more pages are still coming,
   * so a row whose parent has not arrived can wait for one of them.
   *
   * False — the default — means this is the COMPLETE set. A missing parent is
   * then a real inconsistency, and it is raised inside the transaction so the
   * whole batch rolls back rather than committing a shop that is missing part
   * of its history.
   */
  moreToCome?: boolean;
  /** Access-context hydration only: reconstruct a clean credit FK pruned locally. */
  restoreAccessPrunedCreditLinks?: boolean;
  /** Access-context hydration only: reconstruct a clean completed-draft FK. */
  restoreAccessPrunedDraftLinks?: boolean;
}

const HYDRATION_TABLE_RANK = new Map<SyncTableName, number>(
  HYDRATION_TABLE_ORDER.map((tableName, index) => [tableName, index]),
);

export interface PendingSyncRow {
  id: string;
  seq: number;
  shopId: string;
  tableName: SyncTableName;
  rowId: string;
  op: SyncOperation;
  payload: string;
  attempts: number;
  operationGroupId: string | null;
  operationKind: string | null;
  operationSequence: number | null;
  operationExpectedCount: number | null;
}

export interface SyncOperationGroup {
  id: string;
  kind:
    | "sale"
    | "refund"
    | "inventory_import"
    | "draft_complete"
    | "credit_collection"
    | "withdrawal"
    | "expense_create"
    | "expense_delete"
    | "draft_hold"
    | "draft_cancel"
    | "draft_cancel_create"
    // B3 Group 5/6 review fix: supplier_payment/purchase_receive_line/
    // purchase_void/purchase_create now ALSO have a matching
    // `sync_apply_operation` Postgres branch and pushGroup.ts KINDS entry
    // (local migration file only — not executed against the remote project
    // in this batch; see docs/plans/phase-b3-exact-prototype-parity.md §7.2
    // and the B3 Groups 4-6 review-fix plan §4).
    | "supplier_payment"
    | "purchase_receive_line"
    | "purchase_void"
    | "purchase_create"
    | "inventory_add_purchase"
    // B3 Group 7: purchase_returns insert + inventory_movements negative
    // row + audit_logs row, atomically. Purely additive — see the Postgres
    // dispatcher migration for the matching `sync_apply_operation` branch
    // (local file only, same rollout caveat as the Groups 4-6 kinds above).
    | "purchase_return";
  sequence: number;
  expectedCount: number;
}

export function stampUpdatedAt<T extends object>(
  values: T,
): T & { updatedAt: string } {
  return { ...values, updatedAt: new Date().toISOString() };
}

function camelToSnake(key: string): string {
  return key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

function snakeToCamel(key: string): string {
  return key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

export function toSnakeCasePayload(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(payload).map(([key, value]) => [camelToSnake(key), value]),
  );
}

export function toCamelCaseRow(
  row: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [snakeToCamel(key), value]),
  );
}

function canonicalizeRemoteRow(
  tableName: SyncTableName,
  row: Record<string, unknown>,
): Record<string, unknown> {
  if (tableName !== "expenses" || !("category" in row)) return row;
  return { ...row, category: canonicalizeExpenseCategory(row.category) };
}

export function nextSeq(tx: DbTransaction): number {
  const current =
    tx
      .select({ value: max(syncQueue.seq) })
      .from(syncQueue)
      .get()?.value ?? 0;
  return current + 1;
}

function readCompleteRow(
  tx: DbTransaction,
  tableName: SyncTableName,
  rowId: string,
): Record<string, unknown> {
  switch (tableName) {
    case "shops":
      return (
        tx.select().from(shops).where(eq(shops.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "subscriptions":
      return (
        tx
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.id, rowId))
          .get() ?? missingRow(tableName, rowId)
      );
    case "roles":
      return (
        tx.select().from(roles).where(eq(roles.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "permissions":
      return (
        tx.select().from(permissions).where(eq(permissions.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "users":
      return (
        tx.select().from(users).where(eq(users.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "user_permissions":
      return (
        tx
          .select()
          .from(userPermissions)
          .where(eq(userPermissions.id, rowId))
          .get() ?? missingRow(tableName, rowId)
      );
    case "shop_b2_settings":
      return (
        tx
          .select()
          .from(shopB2Settings)
          .where(eq(shopB2Settings.id, rowId))
          .get() ?? missingRow(tableName, rowId)
      );
    case "medicines":
      return (
        tx.select().from(medicines).where(eq(medicines.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "batches":
      return (
        tx.select().from(batches).where(eq(batches.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "batch_promotions":
      return (
        tx
          .select()
          .from(batchPromotions)
          .where(eq(batchPromotions.id, rowId))
          .get() ?? missingRow(tableName, rowId)
      );
    case "inventory_movements":
      return (
        tx
          .select()
          .from(inventoryMovements)
          .where(eq(inventoryMovements.id, rowId))
          .get() ?? missingRow(tableName, rowId)
      );
    case "customers":
      return (
        tx.select().from(customers).where(eq(customers.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "sales":
      return (
        tx.select().from(sales).where(eq(sales.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "sale_items":
      return (
        tx.select().from(saleItems).where(eq(saleItems.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "sale_drafts":
      return (
        tx.select().from(saleDrafts).where(eq(saleDrafts.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "sale_draft_items":
      return (
        tx
          .select()
          .from(saleDraftItems)
          .where(eq(saleDraftItems.id, rowId))
          .get() ?? missingRow(tableName, rowId)
      );
    case "sale_attachments":
      return (
        tx
          .select()
          .from(saleAttachments)
          .where(eq(saleAttachments.id, rowId))
          .get() ?? missingRow(tableName, rowId)
      );
    case "sale_refunds":
      return (
        tx.select().from(saleRefunds).where(eq(saleRefunds.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "sales_returns":
      return (
        tx
          .select()
          .from(salesReturns)
          .where(eq(salesReturns.id, rowId))
          .get() ?? missingRow(tableName, rowId)
      );
    case "refund_tenders":
      return (
        tx
          .select()
          .from(refundTenders)
          .where(eq(refundTenders.id, rowId))
          .get() ?? missingRow(tableName, rowId)
      );
    case "suppliers":
      return (
        tx.select().from(suppliers).where(eq(suppliers.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "purchases":
      return (
        tx.select().from(purchases).where(eq(purchases.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "purchase_items":
      return (
        tx
          .select()
          .from(purchaseItems)
          .where(eq(purchaseItems.id, rowId))
          .get() ?? missingRow(tableName, rowId)
      );
    case "purchase_returns":
      return (
        tx
          .select()
          .from(purchaseReturns)
          .where(eq(purchaseReturns.id, rowId))
          .get() ?? missingRow(tableName, rowId)
      );
    case "credits":
      return (
        tx.select().from(credits).where(eq(credits.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "credit_payment_allocations":
      return (
        tx
          .select()
          .from(creditPaymentAllocations)
          .where(eq(creditPaymentAllocations.id, rowId))
          .get() ?? missingRow(tableName, rowId)
      );
    case "credit_reconciliation_states":
      return (
        tx
          .select()
          .from(creditReconciliationStates)
          .where(eq(creditReconciliationStates.id, rowId))
          .get() ?? missingRow(tableName, rowId)
      );
    case "expenses":
      return (
        tx.select().from(expenses).where(eq(expenses.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "payments":
      return (
        tx.select().from(payments).where(eq(payments.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "cash_drawer":
      return (
        tx.select().from(cashDrawer).where(eq(cashDrawer.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
    case "inventory_imports":
      return (
        tx
          .select()
          .from(inventoryImports)
          .where(eq(inventoryImports.id, rowId))
          .get() ?? missingRow(tableName, rowId)
      );
    case "audit_logs":
      return (
        tx.select().from(auditLogs).where(eq(auditLogs.id, rowId)).get() ??
        missingRow(tableName, rowId)
      );
  }
}

function missingRow(tableName: SyncTableName, rowId: string): never {
  throw new Error(`Cannot enqueue missing ${tableName} row ${rowId}`);
}

function buildDeletePayload(
  tx: DbTransaction,
  params: {
    shopId: string;
    table: SyncTableName;
    rowId: string;
    payload: Record<string, unknown>;
    operation?: SyncOperationGroup;
  },
): Record<string, unknown> {
  const markers = {
    id: params.rowId,
    isDeleted: true,
    deletedAt: params.payload.deletedAt,
    deletedBy: params.payload.deletedBy,
    updatedAt: params.payload.updatedAt,
  };
  if (params.table === "shops") return markers;
  if (params.table === "permissions") {
    const roleId = tx
      .select({ roleId: permissions.roleId })
      .from(permissions)
      .where(eq(permissions.id, params.rowId))
      .get()?.roleId;
    if (!roleId)
      throw new Error(
        `Cannot authorize missing permissions row ${params.rowId}`,
      );
    return { ...markers, roleId };
  }
  return { ...markers, shopId: params.shopId };
}
/** The two server-owned shop fields a local row carries (camelCase, as read). */
const SHOP_COMMERCIAL_FIELDS = ["plan", "trialEndsAt"] as const;
/** The same two on the wire (snake_case, as queued). */
const SHOP_COMMERCIAL_WIRE_FIELDS = ["plan", "trial_ends_at"] as const;
/** The server's permanent refusal for a shop row that carried them (sync/push.ts). */
export const SHOP_COMMERCIAL_REJECTION = "Commercial fields are server-owned";

function toSyncPayload(
  tableName: SyncTableName,
  row: Record<string, unknown>,
): Record<string, unknown> {
  const payload = { ...row };
  if (tableName === "medicines") {
    // W2-03. `search_key` is DEVICE-LOCAL: the Postgres `medicines` table has
    // no such column, so pushing it would be rejected by the schema. The
    // established pattern — shops.cloudLinkedAt and the six users fields.
    delete payload.searchKey;
  }
  if (tableName === "shops") {
    delete payload.cloudLinkedAt;
    // Server-owned since B4 (20260831000000): the server sets the plan and the
    // trial date itself, right after the shop's first push. A device that sent
    // its local defaults (plan 'free', trial null) had every later re-send of
    // the shop refused as "Commercial fields are server-owned" — the first PROD
    // shop's stuck row, 2026-11-25. They are read back from the server, never
    // sent; repairShopCommercialPayloads cleans rows queued before this.
    for (const field of SHOP_COMMERCIAL_FIELDS) delete payload[field];
  }
  if (tableName === "users") {
    delete payload.permissionVersion;
    delete payload.pinLookupTag;
    delete payload.pinLookupPinSetAt;
    delete payload.planSuspendedAt;
    delete payload.planSuspensionReason;
    // H-7. Device-local revocation marker. The server has no such column, and
    // one device's lock must never become another device's.
    delete payload.accessLockedAt;
  }
  if (tableName === "sale_attachments") {
    delete payload.localUri;
    delete payload.uploadStatus;
    delete payload.uploadError;
  }
  return payload;
}
function readCommercialWriteState(tx: DbTransaction, shopId: string) {
  return tx.select({
    status: shopDirectory.commercialStatus,
    archivedAt: shopDirectory.archivedAt,
    billingAccountId: shopDirectory.billingAccountId,
    tier: entitlementCache.tier,
    entitlementStatus: entitlementCache.status,
    trialEndsAt: entitlementCache.trialEndsAt,
    paidThrough: entitlementCache.paidThrough,
    graceEndsAt: entitlementCache.graceEndsAt,
    verifiedAt: entitlementCache.verifiedAt,
    lastObservedAt: entitlementCache.lastObservedAt,
    version: entitlementCache.version,
  }).from(shopDirectory).leftJoin(
    entitlementCache,
    eq(shopDirectory.billingAccountId, entitlementCache.billingAccountId),
  ).where(eq(shopDirectory.shopId, shopId)).get();
}

export function recordChange(
  tx: DbTransaction,
  params: {
    shopId: string;
    table: SyncTableName;
    rowId: string;
    op: SyncOperation;
    payload: Record<string, unknown>;
    operation?: SyncOperationGroup;
  },
): void {
  let commercial: ReturnType<typeof readCommercialWriteState>;
  let commercialSchemaInstalled = true;
  try {
    commercial = readCommercialWriteState(tx, params.shopId);
  } catch (error) {
    // During an in-place upgrade the JS bundle can load before migration 0026
    // finishes. Only that known missing-column state bypasses the B4 gate; all
    // other read failures remain fail-closed.
    if (error instanceof Error && /no such table.*?(shop_directory|entitlement_cache)/i.test(error.message)) {
      commercial = undefined;
      commercialSchemaInstalled = false;
    } else {
      throw error;
    }
  }
  if (commercialSchemaInstalled && commercial && (commercial.status !== 'active' || commercial.archivedAt)) {
    throw new CommercialReadOnlyError();
  }
  if (commercialSchemaInstalled && commercial?.billingAccountId && commercial.tier && commercial.entitlementStatus
    && commercial.verifiedAt && commercial.version !== null) {
    const highWater = Date.parse(commercial.lastObservedAt ?? '');
    const effectiveNow = new Date(Math.max(Date.now(), Number.isFinite(highWater) ? highWater : Date.now()));
    if (effectiveNow.getTime() > highWater) {
      tx.update(entitlementCache).set({ lastObservedAt: effectiveNow.toISOString() })
        .where(eq(entitlementCache.billingAccountId, commercial.billingAccountId)).run();
    }
    const entitlement = resolveEntitlement({
      billingAccountId: commercial.billingAccountId,
      tier: commercial.tier,
      status: commercial.entitlementStatus,
      trialEndsAt: commercial.trialEndsAt,
      paidThrough: commercial.paidThrough,
      graceEndsAt: commercial.graceEndsAt,
      verifiedAt: commercial.verifiedAt,
      version: commercial.version,
    }, effectiveNow);
    const limit = planLimits(entitlement.effectiveTier).maxActiveShops;
    if (limit !== null) {
      let ranked = tx.select({ id: shopDirectory.shopId }).from(shopDirectory).where(and(
        eq(shopDirectory.billingAccountId, commercial.billingAccountId),
        isNull(shopDirectory.archivedAt),
      )).orderBy(shopDirectory.createdAt, shopDirectory.shopId).all();
      if (ranked.findIndex((row) => row.id === params.shopId) >= limit) {
        throw new CommercialReadOnlyError();
      }
    }
  }
  const outgoingPayload =
    params.op === "delete"
      ? buildDeletePayload(tx, params)
      : toSyncPayload(
          params.table,
          readCompleteRow(tx, params.table, params.rowId),
        );

  const queueRow = {
      id: generateId(),
      seq: nextSeq(tx),
      shopId: params.shopId,
      tableName: params.table,
      rowId: params.rowId,
      op: params.op,
      payload: JSON.stringify(toSnakeCasePayload(outgoingPayload)),
      operationGroupId: params.operation?.id ?? null,
      operationKind: params.operation?.kind ?? null,
      operationSequence: params.operation?.sequence ?? null,
      operationExpectedCount: params.operation?.expectedCount ?? null,
      status: "pending",
  } satisfies typeof syncQueue.$inferInsert;
  tx.insert(syncQueue).values(queueRow).run();
  appendRecoveryJournal(tx, queueRow);
}

function timestampMs(value: unknown, label: string): number {
  if (typeof value !== "string") {
    throw new Error(`${label} updatedAt is missing`);
  }
  const parsed = new Date(value).getTime();
  if (!Number.isFinite(parsed)) {
    throw new Error(`${label} updatedAt is invalid`);
  }
  return parsed;
}

/**
 * The fields applyToTable REFUSES to take from the wire, read off the local row.
 *
 * Extracted so W3-02's conflict force-apply reuses the same rule instead of a
 * second copy that could drift. `batches.stock`/`oversoldAt` are derived from
 * this device's own movement ledger; `users.accessLockedAt` is this device's
 * revocation decision and the server has no such column.
 */
export function preservedLocalFields(
  tx: DbTransaction,
  tableName: SyncTableName,
  rowId: string,
): Record<string, unknown> {
  if (tableName === "batches") {
    const local = readCompleteRowOrNull(tx, tableName, rowId);
    return local
      ? { stock: local.stock, oversoldAt: local.oversoldAt }
      : { stock: 0, oversoldAt: null };
  }
  if (tableName === "users") {
    const local = readCompleteRowOrNull(tx, tableName, rowId);
    return { accessLockedAt: local ? local.accessLockedAt : null };
  }
  return {};
}

/**
 * H-6/W3-02. Writes a remote snapshot DELIBERATELY BYPASSING the LWW gate.
 *
 * applyRemoteRow cannot do this job: applyToTable returns "skipped_stale" the
 * moment `local.updatedAt >= remote.updatedAt`, which is true of every row a
 * conflict detector flags — so routing "keep the server's copy" through it
 * would have been a silent no-op on 100% of real conflicts.
 *
 * The LWW bypass is the point, and it is safe only because an Owner has
 * explicitly chosen this side on this row. Server-derived and device-local
 * fields are still preserved, through the same preservedLocalFields above.
 */
/**
 * H-6/W3-02. Pushes one row's `updated_at` strictly forward.
 *
 * The mechanism behind `keep_local`. sync_apply_row's upsert predicate is
 * `<table>.updated_at < excluded.updated_at`, a STRICT comparison, so
 * re-queueing a row at its existing timestamp is dropped by exactly the rule
 * that caused the conflict — and the server still answers 'applied'. The caller
 * computes a value above the local row, the server's copy and now; this writes
 * it without going near the LWW gate.
 */
export function bumpRowUpdatedAt(
  tx: DbTransaction,
  tableName: SyncTableName,
  rowId: string,
  updatedAt: string,
): void {
  const existing = readCompleteRowOrNull(tx, tableName, rowId);
  if (!existing) {
    throw new Error(`Cannot bump a missing ${tableName} row ${rowId}`);
  }
  upsertRemoteRow(tx, tableName, {
    ...existing,
    updatedAt,
    ...preservedLocalFields(tx, tableName, rowId),
  });
}

export function applyConflictRemoteRow(
  tx: DbTransaction,
  tableName: SyncTableName,
  snakeCaseRow: Record<string, unknown>,
  expected?: { shopId: string; rowId: string },
): void {
  const row = canonicalizeRemoteRow(tableName, toCamelCaseRow(snakeCaseRow));
  const rowId = row.id;
  if (typeof rowId !== "string") {
    throw new Error(`Conflict snapshot for ${tableName} has no id`);
  }
  if (expected && rowId !== expected.rowId) {
    throw new Error("Conflict snapshot does not match its row identity");
  }
  assertRemoteRowTenant(tx, tableName, row, expected?.shopId);
  upsertRemoteRow(tx, tableName, {
    ...row,
    ...preservedLocalFields(tx, tableName, rowId),
  });
}

/**
 * H-6's detector, FAIL-SOFT by construction.
 *
 * Called from applyToTable before its LWW decision. Never throws: a throw here
 * would roll back the apply, and because an incremental pull does not advance
 * its cursor on failure it would re-fetch the identical page forever. The
 * payload it reads (`sync_queue.payload`) is unvalidated TEXT, so a legacy or
 * corrupt value is reachable and must degrade to a reported miss rather than a
 * wedged sync.
 */
function tryRecordConflict(
  tx: DbTransaction,
  tableName: SyncTableName,
  rowId: string,
  local: Record<string, unknown> | null,
  remote: Record<string, unknown>,
): void {
  try {
    if (isConflictExemptTable(tableName)) return;
    if (!local) return;
    const shopId = typeof local.shopId === "string"
      ? local.shopId
      : typeof remote.shopId === "string"
        ? remote.shopId
        : null;
    // `shops` keys on id rather than shop_id; anything else without a shop is
    // not attributable to a tenant and is left alone.
    const tenantId = tableName === "shops" ? rowId : shopId;
    if (!tenantId) return;

    const outbox = tx
      .select({
        status: syncQueue.status,
        payload: syncQueue.payload,
        seq: syncQueue.seq,
      })
      .from(syncQueue)
      .where(
        and(
          eq(syncQueue.shopId, tenantId),
          eq(syncQueue.tableName, tableName),
          eq(syncQueue.rowId, rowId),
        ),
      )
      .orderBy(desc(syncQueue.seq))
      .limit(1)
      .all();
    const newest = outbox[0];
    if (!newest) return;

    const remoteWire = toSnakeCasePayload(remote);

    if (newest.status === "pending" || newest.status === "failed") {
      // Unpushed local work exists. Whichever side LWW picks, the other side's
      // change is at risk — that is the conflict, regardless of which way the
      // timestamps fall.
      //
      // Compared against the QUEUED PAYLOAD, not the local row. The row is
      // merely whichever side LWW wrote last, so once a remote change has been
      // applied the row equals the remote and the disagreement looks resolved
      // while the outbox still holds an edit that will overwrite it on the next
      // push. The payload is what this device actually intends to send, which
      // is the thing in conflict. There is deliberately NO fallback to the row
      // when the payload is unreadable: see below.
      const queued = safeParsePayload(newest.payload);
      if (!queued) {
        // Falling back to the local row here would invent a conflict: the row is
        // whatever LWW last wrote, so comparing it against the remote produces a
        // difference that no queued intent actually claims. A corrupt payload
        // means the detector cannot know what this device meant to send, and the
        // honest answer is to report that and record nothing.
        reportError({
          event: "sync.conflict_detector.failed",
          syncPhase: "apply",
          context: { tableName, rowId },
        });
        return;
      }
      if (!differsOnComparableField(tableName, queued, remoteWire)) return;
      recordConflict(tx, {
        shopId: tenantId,
        tableName,
        rowId,
        reason: "pull_local_pending",
        localValue: queued,
        remoteValue: remoteWire,
        localUpdatedAt: asIsoOrNull(queued.updated_at) ?? asIsoOrNull(local.updatedAt),
        remoteUpdatedAt: asIsoOrNull(remote.updatedAt),
      });
      return;
    }

    // status === "sent". The provable silent-drop case, and ONLY that case:
    // sync_apply_row's predicate is a strict `<`, so an EQUAL timestamp wrote
    // nothing while the function still answered 'applied'. A remote row older
    // than our push proves nothing (it is a pull page fetched before the push
    // landed), and a newer one is ordinary LWW.
    const pushed = safeParsePayload(newest.payload);
    if (!pushed) return;
    const pushedUpdatedAt = asIsoOrNull(pushed.updated_at);
    const remoteUpdatedAt = asIsoOrNull(remote.updatedAt);
    if (!pushedUpdatedAt || !remoteUpdatedAt) return;
    if (pushedUpdatedAt !== remoteUpdatedAt) return;
    if (!differsOnComparableField(tableName, pushed, remoteWire)) return;

    recordConflict(tx, {
      shopId: tenantId,
      tableName,
      rowId,
      reason: "push_superseded",
      localValue: pushed,
      remoteValue: remoteWire,
      localUpdatedAt: pushedUpdatedAt,
      remoteUpdatedAt,
    });
  } catch (error) {
    // The detector is advisory. Report its failure and let the row apply.
    reportError({
      event: "sync.conflict_detector.failed",
      error,
      syncPhase: "apply",
      context: { tableName, rowId },
    });
  }
}

function asIsoOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Guarded read of the unvalidated TEXT payload column. */
function safeParsePayload(value: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function differsOnComparableField(
  tableName: SyncTableName,
  left: Record<string, unknown>,
  right: Record<string, unknown>,
): boolean {
  for (const field of comparableFields(tableName, left, right)) {
    if (!Object.is(normalizeScalar(left[field]), normalizeScalar(right[field]))) {
      return true;
    }
  }
  return false;
}

/**
 * SQLite stores booleans as 0/1 and the wire carries true/false, so a raw
 * comparison would flag every boolean column as a difference.
 */
function normalizeScalar(value: unknown): unknown {
  if (value === true) return 1;
  if (value === false) return 0;
  if (value === undefined) return null;
  return value;
}

function remoteRowTenant(
  tx: DbTransaction,
  tableName: SyncTableName,
  row: Record<string, unknown>,
): string {
  const tenant = tableName === "shops" ? row.id
    : tableName === "permissions"
      ? typeof row.roleId === "string"
        ? tx.select({ shopId: roles.shopId }).from(roles)
          .where(eq(roles.id, row.roleId)).get()?.shopId
        : undefined
      : row.shopId;
  if (typeof tenant !== "string" || !tenant) {
    throw new Error(`Remote ${tableName} row has no shop identity`);
  }
  return tenant;
}

/** A UUID already held by one shop can never be reassigned by a remote row. */
function assertRemoteRowTenant(
  tx: DbTransaction,
  tableName: SyncTableName,
  row: Record<string, unknown>,
  expectedShopId?: string,
): void {
  const tenant = remoteRowTenant(tx, tableName, row);
  const local = typeof row.id === "string"
    ? readCompleteRowOrNull(tx, tableName, row.id) : null;
  if (
    (expectedShopId !== undefined && tenant !== expectedShopId) ||
    (local && remoteRowTenant(tx, tableName, local) !== tenant)
  ) {
    throw new Error(`Remote ${tableName} row does not belong to this shop`);
  }
}

/** Reconstruct only a projection-pruned FK, never other business values. */
function restoreAccessPrunedSaleLink(
  tx: DbTransaction,
  tableName: "credits" | "sale_drafts",
  local: Record<string, unknown>,
  remote: Record<string, unknown>,
  protectedIds: ReadonlySet<string>,
): boolean {
  const link = tableName === "credits" ? "saleId" : "completedSaleId";
  const remoteSaleId = remote[link];
  if (
    local[link] !== null ||
    typeof remoteSaleId !== "string" || !remoteSaleId ||
    typeof local.id !== "string" || protectedIds.has(local.id) ||
    (tableName === "sale_drafts" && local.status !== "completed")
  ) {
    return false;
  }
  // Every persisted local business column participates, including future fields.
  // Dirty is local-only; creation/deletion timestamps compare by instant below.
  for (const key of Object.keys(local)) {
    if ([link, "isDirty", "updatedAt", "createdAt", "deletedAt"].includes(key)) continue;
    const remoteValue = typeof local[key] === "boolean" && (remote[key] === 0 || remote[key] === 1)
      ? Boolean(remote[key]) : remote[key];
    if (!Object.prototype.hasOwnProperty.call(remote, key) || local[key] !== remoteValue) {
      return false;
    }
  }
  for (const key of ["createdAt", "deletedAt"] as const) {
    if (!Object.prototype.hasOwnProperty.call(remote, key)) return false;
    if (local[key] === null && remote[key] === null) continue;
    const localValue = local[key];
    const remoteValue = remote[key];
    if (typeof localValue !== "string" || typeof remoteValue !== "string") return false;
    const localTime = Date.parse(localValue);
    const remoteTime = Date.parse(remoteValue);
    if (!Number.isFinite(localTime) || !Number.isFinite(remoteTime) || localTime !== remoteTime) {
      return false;
    }
  }
  const parent = tx.select({ id: sales.id }).from(sales).where(and(
    eq(sales.id, remoteSaleId), eq(sales.shopId, local.shopId as string),
  )).get();
  if (!parent) return false;

  if (tableName === "credits") {
    tx.update(credits).set({ saleId: remoteSaleId }).where(and(
      eq(credits.id, local.id), eq(credits.shopId, local.shopId as string),
    )).run();
  } else {
    const alreadyLinked = tx.select({ id: saleDrafts.id }).from(saleDrafts)
      .where(eq(saleDrafts.completedSaleId, remoteSaleId)).get();
    if (alreadyLinked && alreadyLinked.id !== local.id) return false;
    tx.update(saleDrafts).set({ completedSaleId: remoteSaleId }).where(and(
      eq(saleDrafts.id, local.id), eq(saleDrafts.shopId, local.shopId as string),
    )).run();
  }
  return true;
}

function applyToTable<T extends SyncTableName>(
  tx: DbTransaction,
  tableName: T,
  row: Record<string, unknown>,
  expectedShopId?: string,
  protectedCreditIds?: ReadonlySet<string>,
  protectedDraftIds?: ReadonlySet<string>,
): RemoteRowResult {
  const rowId = row.id;
  if (typeof rowId !== "string") {
    throw new Error(`Remote ${tableName} row has no id`);
  }
  // Before conflict recording and stale-row exits, not merely before upsert.
  assertRemoteRowTenant(tx, tableName, row, expectedShopId);

  if (tableName === "inventory_movements") {
    // A movement whose batch is not here YET, rather than not here at all.
    //
    // The server returns `order by updated_at, table_name, row_id`, and its
    // apply trigger stamps a batch at `greatest(updated_at, now())` every time
    // a movement lands — so a batch row is always timestamped at or after the
    // movement that touched it, and sorts AFTER it on the wire. A brand-new
    // batch therefore reaches this device behind its own opening movement,
    // which used to hit the batch_id foreign key and roll the whole page back.
    // The page never changes, so the retry failed identically: the device was
    // wedged on that page for good.
    //
    // Ordering the rows we hold fixes it inside one page (see
    // applyRemoteRows). It cannot fix a page BOUNDARY falling between the two,
    // which is what this handles: report the row, let the caller carry it to
    // the next page's apply, and hold the cursor until it lands.
    const batchId = row.batchId;
    if (typeof batchId !== "string") {
      throw new Error(
        `Remote inventory_movements row ${rowId} has no batch_id`,
      );
    }
    const parent = tx
      .select({ id: batches.id })
      .from(batches)
      .where(eq(batches.id, batchId))
      .get();
    if (!parent) {
      return "deferred";
    }
  }

  if (tableName === "user_permissions") {
    // Same page-boundary hazard as inventory_movements above, one table over: a
    // staff member and the overrides the owner set for them are written in the
    // same breath, so they carry near-identical timestamps and can land either
    // side of a page split. HYDRATION_TABLE_ORDER fixes it WITHIN a page; this
    // carries the row to the next page's apply instead of failing the foreign
    // key and wedging the pull on a page that will never change.
    const userId = row.userId;
    if (typeof userId !== "string") {
      throw new Error(`Remote user_permissions row ${rowId} has no user_id`);
    }
    const parent = tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .get();
    if (!parent) {
      return "deferred";
    }
  }

  if (tableName === "audit_logs") {
    const exists = readCompleteRowOrNull(tx, tableName, rowId);
    upsertRemoteRow(tx, tableName, row);
    return exists ? "skipped_stale" : "applied";
  }

  const local = readCompleteRowOrNull(tx, tableName, rowId);
  // H-6. BEFORE the LWW decision, because both outcomes can lose a write: a
  // "skipped_stale" discards the remote change, and an "applied" overwrites a
  // local one. Fail-soft — see tryRecordConflict.
  tryRecordConflict(tx, tableName, rowId, local, row);
  if (local) {
    const localTime = timestampMs(local.updatedAt, "Local");
    const remoteTime = timestampMs(row.updatedAt, "Remote");
    if (localTime >= remoteTime) {
      if (
        localTime === remoteTime && (
          (tableName === "credits" && protectedCreditIds &&
            restoreAccessPrunedSaleLink(tx, tableName, local, row, protectedCreditIds)) ||
          (tableName === "sale_drafts" && protectedDraftIds &&
            restoreAccessPrunedSaleLink(tx, tableName, local, row, protectedDraftIds))
        )
      ) {
        return "applied";
      }
      return "skipped_stale";
    }
  }

  if (tableName === "users") {
    // H-7. `access_locked_at` is this DEVICE's revocation decision. The server
    // has no such column, so a remote row never carries one — but relying on
    // that absence is exactly the mistake this fixes. The lock used to BE
    // `is_active`, which the server does own: revoking a plan-suspended or
    // permission-churned staff member never flips the server's `is_active`, so
    // the next newer `users` row wrote `true` back over the lock and silently
    // returned offline access. On a shared till the owner's own login did it.
    //
    // Preserved explicitly, like `batches.stock` below, so the guarantee is
    // stated rather than inherited from a column that happens not to exist.
    upsertRemoteRow(tx, tableName, {
      ...row,
      ...preservedLocalFields(tx, tableName, rowId),
    });
    return "applied";
  }

  if (tableName === "batches") {
    // A batch's METADATA (price, expiry, batch_no) is last-write-wins like
    // everything else. Its `stock` is not, and is never accepted from the
    // wire: this device derives it from its own copy of the movement ledger,
    // via the apply trigger.
    //
    // Taking the remote absolute here would double-count on hydration —
    // HYDRATION_TABLE_ORDER applies `batches` before `inventory_movements`, so
    // a batch seeded with the server's already-summed figure would then have
    // every one of those same movements replayed on top of it. Preserving the
    // local figure (0 for a batch this device has not seen) lets the movements
    // that follow build the correct sum exactly once, and keeps unpushed local
    // deltas from being erased by a server figure that cannot include them yet.
    upsertRemoteRow(tx, tableName, {
      ...row,
      ...preservedLocalFields(tx, tableName, rowId),
    });
    return "applied";
  }

  // Strict LWW, except the access-pruned sale FK repairs handled above.
  upsertRemoteRow(tx, tableName, row);
  if (tableName === "inventory_movements") {
    reactivateArchivedMovementAncestors(tx, row);
  }
  return "applied";
}

function reactivateArchivedMovementAncestors(
  tx: DbTransaction,
  movement: Record<string, unknown>,
): void {
  const movementId = movement.id;
  const batchId = movement.batchId;
  const actorId = movement.createdBy;
  const updatedAt = movement.updatedAt;
  if (
    typeof movementId !== "string" ||
    typeof batchId !== "string" ||
    typeof actorId !== "string" ||
    typeof updatedAt !== "string"
  ) {
    throw new Error(
      "Remote inventory movement is missing archive-reactivation metadata",
    );
  }
  const batch = tx
    .select({
      id: batches.id,
      shopId: batches.shopId,
      medicineId: batches.medicineId,
      isDeleted: batches.isDeleted,
    })
    .from(batches)
    .where(eq(batches.id, batchId))
    .get();
  if (!batch?.isDeleted) return;

  tx.update(batches)
    .set({
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
      updatedAt,
      isDirty: false,
    })
    .where(eq(batches.id, batch.id))
    .run();
  tx.update(medicines)
    .set({
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
      updatedAt,
      isDirty: false,
    })
    .where(
      and(
        eq(medicines.id, batch.medicineId),
        eq(medicines.shopId, batch.shopId),
      ),
    )
    .run();

  const auditId = movementId;
  tx.insert(auditLogs)
    .values({
      id: auditId,
      shopId: batch.shopId,
      actorId,
      action: "archived_batch_reactivated",
      target: batch.id,
      meta: JSON.stringify({ movementId, medicineId: batch.medicineId }),
      createdAt: updatedAt,
      updatedAt,
      isDirty: false,
    })
    .onConflictDoNothing({ target: auditLogs.id })
    .run();
}

function readCompleteRowOrNull(
  tx: DbTransaction,
  tableName: SyncTableName,
  rowId: string,
): Record<string, unknown> | null {
  try {
    return readCompleteRow(tx, tableName, rowId);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith("Cannot enqueue missing ")
    )
      return null;
    throw error;
  }
}

function upsertRemoteRow(
  tx: DbTransaction,
  tableName: SyncTableName,
  row: Record<string, unknown>,
): void {
  const update = (table: typeof shops, values: typeof shops.$inferInsert) => {
    tx.insert(table)
      .values(values)
      .onConflictDoUpdate({ target: table.id, set: values })
      .run();
  };
  // Tables differ structurally; each branch narrows the validated registry key.
  switch (tableName) {
    case "shops":
      update(shops, row as typeof shops.$inferInsert);
      break;
    case "subscriptions":
      tx.insert(subscriptions)
        .values(row as typeof subscriptions.$inferInsert)
        .onConflictDoUpdate({ target: subscriptions.id, set: row })
        .run();
      break;
    case "shop_b2_settings":
      tx.insert(shopB2Settings)
        .values(row as typeof shopB2Settings.$inferInsert)
        .onConflictDoUpdate({ target: shopB2Settings.id, set: row })
        .run();
      break;
    case "roles":
      tx.insert(roles)
        .values(row as typeof roles.$inferInsert)
        .onConflictDoUpdate({ target: roles.id, set: row })
        .run();
      break;
    case "permissions":
      tx.insert(permissions)
        .values(row as typeof permissions.$inferInsert)
        .onConflictDoUpdate({ target: permissions.id, set: row })
        .run();
      break;
    case "users":
      tx.insert(users)
        .values(row as typeof users.$inferInsert)
        .onConflictDoUpdate({ target: users.id, set: row })
        .run();
      break;
    case "user_permissions":
      tx.insert(userPermissions)
        .values(row as typeof userPermissions.$inferInsert)
        .onConflictDoUpdate({ target: userPermissions.id, set: row })
        .run();
      break;
    case "medicines": {
      // W2-03. The server has no `search_key`, so a pulled row arrives without
      // one — and inserting it as NULL would make a Bangla-named medicine
      // pulled from another device unreachable by a folded query until the next
      // cold start's backfill. So it is computed HERE, on arrival, from the
      // row's own name and generic, by the SAME fold the index uses.
      //
      // Included in BOTH `values` and the conflict `set`: an UPDATE that left
      // the old key in place would keep a renamed medicine findable under its
      // previous name, which is the bug this column exists to prevent.
      const medicineRow = {
        ...(row as typeof medicines.$inferInsert),
        searchKey: medicineSearchKeys([
          (row as Record<string, unknown>).name as string | null,
          (row as Record<string, unknown>).generic as string | null,
        ]),
      };
      tx.insert(medicines)
        .values(medicineRow)
        .onConflictDoUpdate({ target: medicines.id, set: medicineRow })
        .run();
      break;
    }
    case "batches":
      tx.insert(batches)
        .values(row as typeof batches.$inferInsert)
        .onConflictDoUpdate({ target: batches.id, set: row })
        .run();
      break;
    case "batch_promotions":
      tx.insert(batchPromotions)
        .values(row as typeof batchPromotions.$inferInsert)
        .onConflictDoUpdate({ target: batchPromotions.id, set: row })
        .run();
      break;
    case "inventory_movements":
      // DO NOTHING, not DO UPDATE: the ledger is append-only and a movement's
      // id is its operation id. A row redelivered by a retry, a crash-replay,
      // or an overlapping pull page conflicts here and inserts nothing, so the
      // `inventory_movement_applies_delta` trigger (INSERT-only) cannot apply
      // the same delta twice. That is the entire idempotency mechanism — there
      // is no separate dedupe table to keep in step.
      tx.insert(inventoryMovements)
        .values(row as typeof inventoryMovements.$inferInsert)
        .onConflictDoNothing({ target: inventoryMovements.id })
        .run();
      break;
    case "customers":
      tx.insert(customers)
        .values(row as typeof customers.$inferInsert)
        .onConflictDoUpdate({ target: customers.id, set: row })
        .run();
      break;
    case "sales":
      tx.insert(sales)
        .values(row as typeof sales.$inferInsert)
        .onConflictDoUpdate({ target: sales.id, set: row })
        .run();
      break;
    case "sale_items":
      tx.insert(saleItems)
        .values(row as typeof saleItems.$inferInsert)
        .onConflictDoUpdate({ target: saleItems.id, set: row })
        .run();
      break;
    case "sale_drafts":
      tx.insert(saleDrafts)
        .values(row as typeof saleDrafts.$inferInsert)
        .onConflictDoUpdate({ target: saleDrafts.id, set: row })
        .run();
      break;
    case "sale_draft_items":
      tx.insert(saleDraftItems)
        .values(row as typeof saleDraftItems.$inferInsert)
        .onConflictDoUpdate({ target: saleDraftItems.id, set: row })
        .run();
      break;
    case "sale_attachments":
      tx.insert(saleAttachments)
        .values(row as typeof saleAttachments.$inferInsert)
        .onConflictDoUpdate({ target: saleAttachments.id, set: row })
        .run();
      break;
    case "sale_refunds":
      tx.insert(saleRefunds)
        .values(row as typeof saleRefunds.$inferInsert)
        .onConflictDoNothing({ target: saleRefunds.id })
        .run();
      break;
    case "sales_returns":
      tx.insert(salesReturns)
        .values(row as typeof salesReturns.$inferInsert)
        .onConflictDoUpdate({ target: salesReturns.id, set: row })
        .run();
      break;
    case "refund_tenders":
      tx.insert(refundTenders)
        .values(row as typeof refundTenders.$inferInsert)
        .onConflictDoNothing({ target: refundTenders.id })
        .run();
      break;
    case "suppliers":
      tx.insert(suppliers)
        .values(row as typeof suppliers.$inferInsert)
        .onConflictDoUpdate({ target: suppliers.id, set: row })
        .run();
      break;
    case "purchases":
      tx.insert(purchases)
        .values(row as typeof purchases.$inferInsert)
        .onConflictDoUpdate({ target: purchases.id, set: row })
        .run();
      break;
    case "purchase_items":
      tx.insert(purchaseItems)
        .values(row as typeof purchaseItems.$inferInsert)
        .onConflictDoUpdate({ target: purchaseItems.id, set: row })
        .run();
      break;
    case "purchase_returns":
      tx.insert(purchaseReturns)
        .values(row as typeof purchaseReturns.$inferInsert)
        .onConflictDoUpdate({ target: purchaseReturns.id, set: row })
        .run();
      break;
    case "credits":
      tx.insert(credits)
        .values(row as typeof credits.$inferInsert)
        .onConflictDoUpdate({ target: credits.id, set: row })
        .run();
      break;
    case "credit_payment_allocations":
      tx.insert(creditPaymentAllocations)
        .values(row as typeof creditPaymentAllocations.$inferInsert)
        .onConflictDoNothing({ target: creditPaymentAllocations.id })
        .run();
      break;
    case "credit_reconciliation_states":
      tx.insert(creditReconciliationStates)
        .values(row as typeof creditReconciliationStates.$inferInsert)
        .onConflictDoUpdate({ target: creditReconciliationStates.id, set: row })
        .run();
      break;
    case "expenses":
      tx.insert(expenses)
        .values(row as typeof expenses.$inferInsert)
        .onConflictDoUpdate({ target: expenses.id, set: row })
        .run();
      break;
    case "payments":
      tx.insert(payments)
        .values(row as typeof payments.$inferInsert)
        .onConflictDoUpdate({ target: payments.id, set: row })
        .run();
      break;
    case "cash_drawer":
      tx.insert(cashDrawer)
        .values(row as typeof cashDrawer.$inferInsert)
        .onConflictDoUpdate({ target: cashDrawer.id, set: row })
        .run();
      break;
    case "inventory_imports":
      tx.insert(inventoryImports)
        .values(row as typeof inventoryImports.$inferInsert)
        .onConflictDoNothing({ target: inventoryImports.id })
        .run();
      break;
    case "audit_logs":
      tx.insert(auditLogs)
        .values(row as typeof auditLogs.$inferInsert)
        .onConflictDoNothing({ target: auditLogs.id })
        .run();
      break;
  }
}

export function applyRemoteRow(
  tableName: SyncTableName,
  snakeCaseRow: Record<string, unknown>,
  expectedShopId?: string,
): RemoteRowResult {
  return db.transaction((tx) =>
    applyToTable(
      tx,
      tableName,
      canonicalizeRemoteRow(tableName, toCamelCaseRow(snakeCaseRow)),
      expectedShopId,
    ),
  );
}

/**
 * Applies a batch of pulled rows in ONE transaction, parents before dependents.
 *
 * The ordering lives HERE, not in the caller. It used to live in sync/pull.ts
 * and was applied only to full hydration, so the incremental pull applied rows
 * in wire order — and wire order routinely puts an inventory movement ahead of
 * the batch it references. Every caller now gets a foreign-key-safe order it
 * cannot opt out of, and there is one place to keep correct instead of one per
 * call site.
 *
 * Rows of the SAME table keep the order they were given, so last-write-wins
 * still resolves the way the server sent it. The returned array is aligned
 * with the CALLER's order, not the apply order.
 */
export function applyRemoteRows(
  changes: readonly {
    tableName: SyncTableName;
    row: Record<string, unknown>;
  }[],
  options: ApplyRemoteRowsOptions = {},
): RemoteRowResult[] {
  const applyOrder = changes
    .map((change, index) => ({ change, index }))
    .sort(
      (left, right) =>
        HYDRATION_TABLE_RANK.get(left.change.tableName)! -
          HYDRATION_TABLE_RANK.get(right.change.tableName)! ||
        left.index - right.index,
    );

  const results = new Array<RemoteRowResult>(changes.length);
  db.transaction((tx) => {
    // Snapshot dependencies before any apply. A later row must not erase the
    // pending/failed graph that protects a row from relationship repair.
    const protectedGraph = options.expectedShopId &&
      (options.restoreAccessPrunedCreditLinks || options.restoreAccessPrunedDraftLinks)
      ? protectedOutboxGraph(options.expectedShopId) : undefined;
    const protectedCreditIds = options.restoreAccessPrunedCreditLinks && protectedGraph
      ? protectedIdsFor(protectedGraph, "credits") : undefined;
    const protectedDraftIds = options.restoreAccessPrunedDraftLinks && protectedGraph
      ? protectedIdsFor(protectedGraph, "sale_drafts") : undefined;
    for (const { change, index } of applyOrder) {
      const result = applyToTable(
        tx,
        change.tableName,
        canonicalizeRemoteRow(
          change.tableName,
          toCamelCaseRow(change.row),
        ),
        options.expectedShopId,
        protectedCreditIds,
        protectedDraftIds,
      );
      if (result === "deferred" && !options.moreToCome) {
        // Thrown from INSIDE the transaction, deliberately: every row applied
        // so far rolls back with it. Committing them and reporting the problem
        // afterwards is what left a half-hydrated shop on disk.
        throw new Error(
          `Remote ${change.tableName} row ${String(change.row.id)} references a parent that never arrived`,
        );
      }
      results[index] = result;
    }
  });
  return results;
}

/**
 * Tables this device DROPS once the server stops sending them.
 *
 * H-7 H-1 narrowed the Edge pull so it sends only what the caller's permissions
 * cover. That fixes new devices, but it cannot un-send what is already on disk:
 * a cashier who once held `cash_management` keeps every expense row they were
 * ever given, and a pull that simply stops mentioning the table leaves them
 * there forever. `sync_readable_tables` tells the device what it may still
 * hold, and this is the other half of that contract.
 *
 * DELIBERATELY NOT THE WHOLE MIRROR. `medicines`, `batches`,
 * `inventory_movements`, `customers`, `sales` and `sale_items` are excluded:
 * losing read access to those means the app cannot function at all, so the
 * correct recovery is a full re-hydration on the next login, not a partial wipe
 * that leaves a half-empty catalogue behind. What remains here is the set whose
 * absence is a permission change rather than a broken session, and whose rows
 * are pure server mirrors with no local-only meaning.
 */
const PURGEABLE_ON_REVOKE = [
  "expenses",
  "payments",
  "purchases",
  "purchase_items",
  "purchase_returns",
  "suppliers",
  "credits",
  "credit_payment_allocations",
  "credit_reconciliation_states",
  "cash_drawer",
  "batch_promotions",
  "sale_drafts",
  "sale_draft_items",
  "inventory_imports",
  "audit_logs",
] as const satisfies readonly SyncTableName[];
type PurgeableTableName = (typeof PURGEABLE_ON_REVOKE)[number];

const PURGEABLE_TABLE_REGISTRY = {
  expenses,
  payments,
  purchases,
  purchase_items: purchaseItems,
  purchase_returns: purchaseReturns,
  suppliers,
  credits,
  credit_payment_allocations: creditPaymentAllocations,
  credit_reconciliation_states: creditReconciliationStates,
  cash_drawer: cashDrawer,
  batch_promotions: batchPromotions,
  sale_drafts: saleDrafts,
  sale_draft_items: saleDraftItems,
  inventory_imports: inventoryImports,
  audit_logs: auditLogs,
} as const satisfies Record<PurgeableTableName, (typeof TABLE_REGISTRY)[PurgeableTableName]>;

export interface PurgeResult {
  /** Tables that had at least one row removed. */
  purged: SyncTableName[];
  /** Rows left in place because pending/failed outbox work depends on them. */
  retainedPending: number;
}

export interface AccessReconciliation {
  shopId: string;
  actorUserId: string;
  readableTables: readonly string[];
  saleHistoryScope: "all" | "own";
}

interface ForeignKeyDescription {
  table: string;
  from: string;
  to: string;
}

interface ProtectedQueueRow {
  tableName: string;
  rowId: string;
  payload: string;
}

const isKnownSyncTable = (value: string): value is SyncTableName =>
  Object.prototype.hasOwnProperty.call(TABLE_REGISTRY, value);

function quotedIdentifier(value: string): string {
  // All callers pass schema-owned names. Quoting is still kept here so a
  // future column/table name cannot accidentally become SQL syntax.
  return `"${value.replaceAll('"', '""')}"`;
}

function parseProtectedPayload(payload: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(payload);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

/**
 * Computes the transitive parent closure for pending AND failed outbox rows.
 * A retained purchase_item therefore retains its purchase and supplier; a
 * retained refund_tender retains its refund and sale. This runs before any
 * delete, so ON DELETE CASCADE/RESTRICT can never consume queued local work.
 */
function protectedOutboxGraph(shopId: string): Map<SyncTableName, Set<string>> {
  const queued = db
    .select({
      tableName: syncQueue.tableName,
      rowId: syncQueue.rowId,
      payload: syncQueue.payload,
    })
    .from(syncQueue)
    .where(
      and(
        eq(syncQueue.shopId, shopId),
        or(eq(syncQueue.status, "pending"), eq(syncQueue.status, "failed")),
      ),
    )
    .all() as ProtectedQueueRow[];

  const protectedIds = new Map<SyncTableName, Set<string>>();
  const payloads = new Map<string, Record<string, unknown>>();
  const work: { tableName: SyncTableName; rowId: string }[] = [];

  const protect = (tableName: SyncTableName, rowId: string): void => {
    const ids = protectedIds.get(tableName) ?? new Set<string>();
    if (ids.has(rowId)) return;
    ids.add(rowId);
    protectedIds.set(tableName, ids);
    work.push({ tableName, rowId });
  };

  for (const row of queued) {
    if (!isKnownSyncTable(row.tableName)) continue;
    protect(row.tableName, row.rowId);
    payloads.set(`${row.tableName}\u0000${row.rowId}`, parseProtectedPayload(row.payload));
  }

  for (let index = 0; index < work.length; index += 1) {
    const current = work[index];
    if (!current) continue;
    const foreignKeys = sqliteConnection.getAllSync<ForeignKeyDescription>(
      `PRAGMA foreign_key_list(${quotedIdentifier(current.tableName)})`,
    );
    const local = sqliteConnection.getFirstSync<Record<string, unknown>>(
      `SELECT * FROM ${quotedIdentifier(current.tableName)} WHERE id = $rowId LIMIT 1`,
      { $rowId: current.rowId },
    );
    const source = local ?? payloads.get(`${current.tableName}\u0000${current.rowId}`) ?? {};

    for (const foreignKey of foreignKeys) {
      if (foreignKey.to !== "id" || !isKnownSyncTable(foreignKey.table)) continue;
      const parentId = source[foreignKey.from];
      if (typeof parentId === "string" && parentId.length > 0) {
        protect(foreignKey.table, parentId);
      }
    }
  }

  return protectedIds;
}

function protectedIdsFor(
  graph: Map<SyncTableName, Set<string>>,
  tableName: SyncTableName,
): ReadonlySet<string> {
  return graph.get(tableName) ?? new Set<string>();
}

/**
 * Removes locally-held rows for tables the server will no longer send.
 *
 * Three guards, because the blast radius of getting this wrong is a device that
 * silently loses a pharmacy's records:
 *
 *  1. `readableTables` must look like a real answer. An empty array is what a
 *     revoked or cross-shop caller gets, and acting on it would wipe the device
 *     on any transient authorization hiccup — so an array that does not contain
 *     `shops` (which every live caller can read) is treated as no answer at all.
 *  2. Pending/failed outbox rows and their complete FK-parent closure are never
 *     deleted. Dropping a parent could otherwise cascade away retained work.
 *  3. Deletion runs child-before-parent in reverse hydration order, inside ONE
 *     transaction, with foreign keys ON. A constraint we did not anticipate
 *     rolls the whole purge back rather than leaving a partial mirror.
 */
export function purgeUnreadableTables(
  access: AccessReconciliation,
): PurgeResult {
  const { shopId, actorUserId, readableTables, saleHistoryScope } = access;
  const readable = new Set(readableTables);
  if (!shopId || !actorUserId || !readable.has("shops")) {
    return { purged: [], retainedPending: 0 };
  }
  const targets = new Set<PurgeableTableName>(
    PURGEABLE_ON_REVOKE.filter((table) => !readable.has(table)),
  );
  if (targets.size === 0 && saleHistoryScope === "all") {
    return { purged: [], retainedPending: 0 };
  }
  // Reverse hydration order is exactly child-before-parent, which is what the
  // apply path already relies on in the other direction.
  const ordered = [...HYDRATION_TABLE_ORDER]
    .reverse()
    .filter((table): table is PurgeableTableName =>
      (PURGEABLE_ON_REVOKE as readonly SyncTableName[]).includes(table)
      && targets.has(table as PurgeableTableName));

  const purged: SyncTableName[] = [];
  let retainedPending = 0;
  const protectedGraph = protectedOutboxGraph(shopId);

  db.transaction((tx) => {
    // H-6. Conflict notices carry row PAYLOADS, so a conflict about a table the
    // server has stopped sending is a way to read data this reconciliation is
    // removing. Dropped for every table the caller may no longer hold — not
    // only the purgeable ones, since a notice can exist for any LWW table.
    const unreadable = HYDRATION_TABLE_ORDER.filter(
      (table) => !readable.has(table),
    );
    purgeConflictsForTables(tx, shopId, unreadable);

    for (const tableName of ordered) {
      const pendingIds = protectedIdsFor(protectedGraph, tableName);

      const table = PURGEABLE_TABLE_REGISTRY[tableName];
      const removable = tx
        .select({ id: table.id, shopId: table.shopId })
        .from(table)
        .where(eq(table.shopId, shopId))
        .all()
        .filter((row) => {
          if (!pendingIds.has(row.id)) return true;
          retainedPending += 1;
          return false;
        })
        .map((row) => row.id);
      if (removable.length === 0) {
        continue;
      }
      for (const id of removable) {
        tx.delete(table).where(and(eq(table.id, id), eq(table.shopId, shopId))).run();
      }
      purged.push(tableName);
    }

    if (saleHistoryScope === "own") {
      const protectedSales = protectedIdsFor(protectedGraph, "sales");
      const removableSales = tx
        .select({ id: sales.id, staffId: sales.staffId })
        .from(sales)
        .where(eq(sales.shopId, shopId))
        .all()
        .filter((sale) => sale.staffId !== actorUserId)
        .filter((sale) => {
          if (!protectedSales.has(sale.id)) return true;
          retainedPending += 1;
          return false;
        });

      for (const sale of removableSales) {
        const completedDrafts = tx
          .select({ id: saleDrafts.id })
          .from(saleDrafts)
          .where(and(eq(saleDrafts.shopId, shopId), eq(saleDrafts.completedSaleId, sale.id)))
          .all();
        for (const draft of completedDrafts) {
          tx.delete(saleDraftItems).where(and(
            eq(saleDraftItems.shopId, shopId),
            eq(saleDraftItems.draftId, draft.id),
          )).run();
          tx.delete(saleDrafts).where(and(
            eq(saleDrafts.shopId, shopId),
            eq(saleDrafts.id, draft.id),
          )).run();
        }
        tx.delete(salesReturns).where(and(
          eq(salesReturns.shopId, shopId),
          eq(salesReturns.saleId, sale.id),
        )).run();
        const refunds = tx.select({ id: saleRefunds.id }).from(saleRefunds)
          .where(and(eq(saleRefunds.shopId, shopId), eq(saleRefunds.saleId, sale.id))).all();
        for (const refund of refunds) {
          tx.delete(refundTenders).where(and(
            eq(refundTenders.shopId, shopId),
            eq(refundTenders.refundId, refund.id),
          )).run();
        }
        tx.delete(saleRefunds).where(and(
          eq(saleRefunds.shopId, shopId),
          eq(saleRefunds.saleId, sale.id),
        )).run();
        tx.delete(saleAttachments).where(and(
          eq(saleAttachments.shopId, shopId),
          eq(saleAttachments.saleId, sale.id),
        )).run();
        tx.delete(saleItems).where(and(
          eq(saleItems.shopId, shopId),
          eq(saleItems.saleId, sale.id),
        )).run();
        tx.delete(sales).where(and(eq(sales.shopId, shopId), eq(sales.id, sale.id))).run();
      }
      if (removableSales.length > 0) {
        for (const tableName of [
          "sale_draft_items", "sale_drafts", "refund_tenders", "sales_returns",
          "sale_refunds", "sale_attachments", "sale_items", "sales",
        ] as const satisfies readonly SyncTableName[]) {
          if (!purged.includes(tableName)) purged.push(tableName);
        }
      }
    }
  });

  return { purged, retainedPending };
}

export function listPendingSyncRows(
  shopId: string,
  limit: number,
): PendingSyncRow[] {
  return db
    .select({
      id: syncQueue.id,
      seq: syncQueue.seq,
      shopId: syncQueue.shopId,
      tableName: syncQueue.tableName,
      rowId: syncQueue.rowId,
      op: syncQueue.op,
      payload: syncQueue.payload,
      attempts: syncQueue.attempts,
      operationGroupId: syncQueue.operationGroupId,
      operationKind: syncQueue.operationKind,
      operationSequence: syncQueue.operationSequence,
      operationExpectedCount: syncQueue.operationExpectedCount,
    })
    .from(syncQueue)
    .where(and(eq(syncQueue.shopId, shopId), eq(syncQueue.status, "pending")))
    .orderBy(asc(syncQueue.seq))
    .limit(limit)
    .all()
    .map((row) => ({ ...row, tableName: row.tableName as SyncTableName }));
}

/**
 * Repairs shop rows queued before toSyncPayload stopped sending the plan and
 * trial date (founder-approved fix, 2026-11-25). Runs before every push.
 *
 * - A pending shop row loses the two fields, so it can no longer be refused.
 * - A shop row the server refused for exactly that reason loses them too and
 *   goes back to pending with a fresh attempt count. Nothing newer on the
 *   server is overwritten: the push is last-write-wins by updated_at, so the
 *   old row is dropped as stale if the server's shop has moved on since.
 * - Rows refused for any other reason, and every other table, are untouched.
 *
 * Returns how many rows it changed; a second run changes none.
 */
export function repairShopCommercialPayloads(shopId: string): number {
  return db.transaction((tx) => {
    const rows = tx
      .select({
        id: syncQueue.id,
        payload: syncQueue.payload,
        status: syncQueue.status,
        lastError: syncQueue.lastError,
      })
      .from(syncQueue)
      .where(and(eq(syncQueue.shopId, shopId), eq(syncQueue.tableName, "shops")))
      .all();
    let changed = 0;
    for (const row of rows) {
      const refusedForFields =
        row.status === "failed" && row.lastError === SHOP_COMMERCIAL_REJECTION;
      if (row.status !== "pending" && !refusedForFields) continue;
      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(row.payload) as Record<string, unknown>;
      } catch {
        continue;
      }
      const carried = SHOP_COMMERCIAL_WIRE_FIELDS.filter((field) => field in payload);
      if (carried.length === 0 && !refusedForFields) continue;
      const cleaned = { ...payload };
      for (const field of carried) delete cleaned[field];
      tx.update(syncQueue)
        .set(
          refusedForFields
            ? { payload: JSON.stringify(cleaned), status: "pending", attempts: 0, lastError: null }
            : { payload: JSON.stringify(cleaned) },
        )
        .where(eq(syncQueue.id, row.id))
        .run();
      changed += 1;
    }
    return changed;
  });
}

export function markSyncRowSent(id: string): void {
  db.update(syncQueue)
    .set({ status: "sent", lastError: null })
    .where(eq(syncQueue.id, id))
    .run();
}

/** The server's words for the refusal migration 47 removes (MU003). */
export const HELD_SALE_REFUSAL = "sale draft reference";

/**
 * Migration 47 (founder 2026-12-01, "১ অনুমোদন"). Until then the server refused
 * every resumed held sale ("cross-shop sale draft reference"): it applied the
 * draft before the sale it names. The phone marked the whole operation failed
 * and never sent it again, so the sale lived only on that phone.
 *
 * Puts each such refused `draft_complete` operation back in the queue — every
 * row of the group, attempts reset — and nothing else. Safe to resend: the
 * refused attempt rolled back completely on the server, and every row keeps
 * its id. Returns how many rows were re-queued.
 */
export function requeueRefusedHeldSaleCompletions(shopId: string): number {
  return db.transaction((tx) => {
    const groups = tx
      .selectDistinct({ group: syncQueue.operationGroupId })
      .from(syncQueue)
      .where(and(
        eq(syncQueue.shopId, shopId),
        eq(syncQueue.status, "failed"),
        eq(syncQueue.operationKind, "draft_complete"),
        like(syncQueue.lastError, `%${HELD_SALE_REFUSAL}%`),
      ))
      .all()
      .map((row) => row.group)
      .filter((group): group is string => typeof group === "string" && group.length > 0);
    let rows = 0;
    for (const group of groups) {
      const inGroup = and(
        eq(syncQueue.shopId, shopId),
        eq(syncQueue.operationGroupId, group),
        eq(syncQueue.status, "failed"),
      );
      rows += tx.select({ id: syncQueue.id }).from(syncQueue).where(inGroup).all().length;
      tx.update(syncQueue).set({ status: "pending", attempts: 0, lastError: null }).where(inGroup).run();
    }
    return rows;
  });
}

export function markSyncRowPermanentFailure(id: string, error: string): void {
  db.update(syncQueue)
    .set({ status: "failed", lastError: error })
    .where(eq(syncQueue.id, id))
    .run();
}

export function markSyncRowTransientFailure(
  id: string,
  error: string,
): void {
  db.transaction((tx) => {
    const row = tx
      .select({ attempts: syncQueue.attempts, status: syncQueue.status })
      .from(syncQueue)
      .where(eq(syncQueue.id, id))
      .get();
    if (!row || row.status !== "pending") return;
    // An outage cannot retire durable work; only an ACK or permanent refusal can.
    const attempts = Math.min(row.attempts + 1, Number.MAX_SAFE_INTEGER);
    tx.update(syncQueue)
      .set({
        attempts,
        lastError: error,
      })
      .where(eq(syncQueue.id, id))
      .run();
  });
}

/**
 * Attempts after which a still-pending row is reported as stuck. It is the
 * point at which the queue used to give up; it now only changes what the Owner
 * is told. The row stays pending and keeps retrying, because an outage must
 * never retire durable work.
 */
export const STUCK_SYNC_ATTEMPTS = 8;

/** Pending rows that have kept failing for STUCK_SYNC_ATTEMPTS tries. */
export function countStuckSyncRows(shopId: string): number {
  return (
    db
      .select({ value: count() })
      .from(syncQueue)
      .where(and(
        eq(syncQueue.shopId, shopId),
        eq(syncQueue.status, "pending"),
        gte(syncQueue.attempts, STUCK_SYNC_ATTEMPTS),
      ))
      .get()?.value ?? 0
  );
}

/** Queue exposure only; a sent/empty queue does not establish backup coverage. */
export function getSyncExposure(shopId: string): { pending: number; failed: number; stuck: number } {
  const rows = db.select({ status: syncQueue.status, value: count() })
    .from(syncQueue).where(and(eq(syncQueue.shopId, shopId),
      or(eq(syncQueue.status, "pending"), eq(syncQueue.status, "failed"))))
    .groupBy(syncQueue.status).all();
  return {
    pending: rows.find((row) => row.status === "pending")?.value ?? 0,
    failed: rows.find((row) => row.status === "failed")?.value ?? 0,
    stuck: countStuckSyncRows(shopId),
  };
}

export function countFailedSyncRows(shopId: string): number {
  return (
    db
      .select({ value: count() })
      .from(syncQueue)
      .where(and(eq(syncQueue.shopId, shopId), eq(syncQueue.status, "failed")))
      .get()?.value ?? 0
  );
}

/** At most this many undelivered rows are read for the owner's details sheet. */
export const UNDELIVERED_LIST_LIMIT = 100;

/**
 * The rows that have not reached the server, oldest first: every refused
 * (`failed`) row and every row still retrying after STUCK_SYNC_ATTEMPTS tries.
 * Metadata only. The payload is never read, so nothing here can carry a
 * customer, a phone number or an amount into the UI or a support report.
 */
export function listUndeliveredSyncRows(shopId: string): UndeliveredSyncRow[] {
  return db
    .select({
      id: syncQueue.id,
      tableName: syncQueue.tableName,
      op: syncQueue.op,
      operationKind: syncQueue.operationKind,
      operationGroupId: syncQueue.operationGroupId,
      createdAt: syncQueue.createdAt,
      lastError: syncQueue.lastError,
      status: syncQueue.status,
      attempts: syncQueue.attempts,
    })
    .from(syncQueue)
    .where(and(
      eq(syncQueue.shopId, shopId),
      or(
        eq(syncQueue.status, "failed"),
        and(eq(syncQueue.status, "pending"), gte(syncQueue.attempts, STUCK_SYNC_ATTEMPTS)),
      ),
    ))
    .orderBy(asc(syncQueue.seq), asc(syncQueue.createdAt))
    .limit(UNDELIVERED_LIST_LIMIT)
    .all()
    .map((row) => ({ ...row, status: row.status === "failed" ? "failed" : "stuck" }));
}
