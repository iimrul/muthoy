// db/errors.ts — typed errors for db/ write failures. Pure (no Drizzle/
// expo-sqlite import) so it can be unit-tested directly. First of its kind in
// the repo: every prior db/ write threw a bare `new Error(...)`.

import { ACCESS_DENIED_MESSAGE } from '../domain/permissions';

// Thrown by db/inventory.ts's addBatchToMedicine when the batch number is
// already used for this medicine — the UNIQUE(shop_id, medicine_id, batch_no)
// constraint at db/schema.ts's batches_shop_medicine_batchno_unique index.
// Screens catch this and render the message inline under the batch-number
// field (Volume 0 Day 8: "a friendly error, not a crash") — never an Alert.
/**
 * Decision খ (founder, 2026-11-28): Staff never give new stock of an existing
 * medicine a sale price below its current one (db/currentSalePrice.ts).
 */
export class BelowCurrentPriceError extends Error {
  /** The current price, in paisa. */
  readonly currentPrice: number;

  constructor(currentPrice: number) {
    super("Sale price is below this medicine's current sale price.");
    this.name = 'BelowCurrentPriceError';
    this.currentPrice = currentPrice;
  }
}

/**
 * Decision খ on every path (founder, 2026-12-01, "গ"): Staff may keep or raise
 * a batch's sale price, never lower it. The Owner may.
 */
export class StaffCannotLowerPriceError extends Error {
  /** The batch's price before the edit, in paisa. */
  readonly currentPrice: number;

  constructor(currentPrice: number) {
    super('Staff cannot lower a sale price.');
    this.name = 'StaffCannotLowerPriceError';
    this.currentPrice = currentPrice;
  }
}

/** This build's backend does not yet accept Staff opening stock (config/serverFeatures.ts). */
export class StaffOpeningStockUnavailableError extends Error {
  constructor() {
    super('Adding stock without a supplier is not available for staff yet.');
    this.name = 'StaffOpeningStockUnavailableError';
  }
}

export class DuplicateBatchError extends Error {
  readonly medicineId: string;
  readonly batchNo: string;

  constructor(medicineId: string, batchNo: string) {
    super(`Batch number "${batchNo}" already exists for this medicine.`);
    this.name = 'DuplicateBatchError';
    this.medicineId = medicineId;
    this.batchNo = batchNo;
  }
}

export class BatchExpiryMismatchError extends Error {
  readonly medicineId: string;
  readonly batchNo: string;
  constructor(medicineId: string, batchNo: string) {
    super(`Batch "${batchNo}" already exists with a different expiry date.`);
    this.name = 'BatchExpiryMismatchError';
    this.medicineId = medicineId;
    this.batchNo = batchNo;
  }
}

// Thrown by db/staff.ts's createStaff when the phone number is already used by
// another live user — the partial UNIQUE index at db/schema.ts's
// users_phone_unique (migration 0007). Phone is the login identifier a FRESH
// device types before it holds any local rows, so it has to resolve to exactly
// one account; a duplicate is refused at entry rather than discovered later as
// an ambiguous login. Screens render this inline under the phone field, like
// DuplicateBatchError above — never an Alert.
export class DuplicatePhoneError extends Error {
  readonly phone: string;

  constructor(phone: string) {
    super('That phone number is already used by someone at this shop.');
    this.name = 'DuplicatePhoneError';
    this.phone = phone;
  }
}

/**
 * Thrown when a PIN is already in use by another live user of this device.
 *
 * PIN Login has no "who are you" step — Volume 4 scopes Beta to one shop per
 * device, so db/auth.ts's verifyPin compares the typed PIN against EVERY live
 * user's hash and returns the FIRST match. Two people sharing a PIN therefore
 * means one of them silently signs in as the other; if the collision is with
 * the owner, a staff member is handed owner access by typing their own PIN.
 *
 * Refused at the point the PIN is CHOSEN — the only place it can be refused
 * without locking somebody out later. Screens render this inline under the PIN
 * field, like DuplicatePhoneError above. It deliberately carries no digits:
 * CLAUDE.md rule 8 keeps a raw PIN out of every message and log.
 */
export class DuplicatePinError extends Error {
  constructor() {
    super('That PIN is already used by someone at this shop. Choose another.');
    this.name = 'DuplicatePinError';
  }
}

/**
 * Thrown by db/auth.ts's verifyPin when the offline attempt budget is spent.
 *
 * PIN Login needs no network, so the server's per-phone lockout in
 * sync/deviceLogin never sees these attempts — on a stolen handset that left
 * 10,000 values open to unlimited guessing. db/pinAttemptLock.ts counts them;
 * this is how the refusal reaches the screen.
 *
 * Distinct from "wrong PIN" (which stays a `null` return) because the user has
 * to be told something different: waiting is the only thing that helps, and
 * carrying on typing is not. Like DuplicatePinError it holds no digits —
 * CLAUDE.md rule 8 — and the remaining time is the only detail it discloses,
 * which the person holding the phone can measure anyway.
 */
export class PinLockedOutError extends Error {
  readonly retryAfterMs: number;

  constructor(retryAfterMs: number) {
    super('Too many incorrect PIN attempts. Try again shortly.');
    this.name = 'PinLockedOutError';
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * A2.3. The PIN was RIGHT, and this installation is still refused.
 *
 * Distinct from a wrong PIN on purpose, and reported as such. Without it a
 * revoked staff member types their correct PIN and is told "Incorrect PIN"
 * forever — a refusal they can neither understand nor act on, and one that
 * looks exactly like the app being broken.
 *
 * It is not an oracle: reaching this requires already knowing a live account's
 * exact PIN, so it discloses nothing an attacker did not have. And because the
 * credential matched, no H-4 attempt budget was spent producing it.
 */
export class DeviceAccessRevokedError extends Error {
  readonly objection: 'device_revoked' | 'binding_revoked' | 'read_failed';

  constructor(objection: 'device_revoked' | 'binding_revoked' | 'read_failed') {
    super(
      objection === 'device_revoked'
        ? 'This device has been removed from the shop.'
        : objection === 'binding_revoked'
          ? 'This account has been removed from this device.'
          // The mirror would not answer, so device standing is unknown and the
          // login fails closed. Worded as a fault rather than a refusal,
          // because that is what it is: nobody has been removed from
          // anything, and telling a shopkeeper otherwise would send them
          // looking for a revocation that never happened.
          : 'This device could not confirm its access. Sign in with your phone number.',
    );
    this.name = 'DeviceAccessRevokedError';
    this.objection = objection;
  }
}

/**
 * The PIN was RIGHT, and this account still cannot open a session: its role
 * row is gone, or it sits beyond the plan's staff limit.
 *
 * The same reasoning as DeviceAccessRevokedError above, for the two
 * commercial refusals that used to read as "Incorrect PIN". Reaching it
 * requires a live account's exact PIN, the matched credential spends no H-4
 * budget, and verifyPin still raises it inside its quantised timing, so the
 * answer arrives no faster than any other.
 */
export class PinAccountRefusedError extends Error {
  readonly refusal: 'role_unavailable' | 'staff_limit';

  constructor(refusal: 'role_unavailable' | 'staff_limit') {
    super(
      refusal === 'staff_limit'
        ? 'This account is over the plan staff limit.'
        : 'This account has no usable role in this shop.',
    );
    this.name = 'PinAccountRefusedError';
    this.refusal = refusal;
  }
}

// Thrown by db/auth.ts's requirePermission/requireOwner when the actor's role
// — re-read from SQLite, never trusted from the session store — does not grant
// the action. Screens render the same friendly denial text, so a blocked
// action and a blocked route read identically to the user.
export class NotAuthorizedError extends Error {
  constructor() {
    super(ACCESS_DENIED_MESSAGE);
    this.name = 'NotAuthorizedError';
  }
}

export class CommercialReadOnlyError extends Error {
  constructor() {
    super('This shop is read-only under the current plan. No data was changed.');
    this.name = 'CommercialReadOnlyError';
  }
}

// Thrown by db/cash.ts's assertBusinessDateOpen, and by any write path that
// calls it (sales, customer credit collections, purchases) before touching a
// business date whose cash_drawer.closed_at is already set. Volume 0 Day 10:
// a closed day's locked EOD snapshot (closing_expected/counted/variance) must
// never be invalidated by a later write — the guard is a read-only check, so
// it never reopens or rewrites the drawer itself.
export class DayClosedError extends Error {
  readonly businessDate: string;

  constructor(businessDate: string) {
    super('This day is already closed — reopening is not supported.');
    this.name = 'DayClosedError';
    this.businessDate = businessDate;
  }
}

// Thrown by db/suppliers.ts's archiveSupplier when EITHER side of the
// canonical supplier position (domain/supplierPosition.ts) is open — founder
// decision D-9, contract §5.24, extended by the B3 Group 7 founder decision:
// archiving while outstandingPayable > 0 would hide a real debt the shop
// owes; archiving while supplierCredit > 0 would just as surely hide a real
// debt the SUPPLIER owes the shop (e.g. an unconsumed purchase-return
// credit). Named, not silently no-op'd, so the screen can show the exact
// amount(s) blocking the action.
export class SupplierPayableOutstandingError extends Error {
  readonly outstandingPayable: number;
  readonly supplierCredit: number;
  constructor(outstandingPayable: number, supplierCredit: number) {
    super('Cannot archive a supplier with an outstanding payable balance or supplier credit owed to the shop.');
    this.name = 'SupplierPayableOutstandingError';
    this.outstandingPayable = outstandingPayable;
    this.supplierCredit = supplierCredit;
  }
}

// Thrown by db/purchases.ts's voidPurchase (contract §5.13): a purchase may
// be voided only when it produced no stock movement and carries no payment.
// Otherwise the reversal path is a purchase return (db/purchaseReturns.ts,
// B3 Group 7), not a void.
export class PurchaseNotVoidableError extends Error {
  readonly reason: 'has_stock_movement' | 'has_payment';
  constructor(reason: 'has_stock_movement' | 'has_payment') {
    super(
      reason === 'has_stock_movement'
        ? 'This purchase already changed stock and cannot be voided — use a purchase return instead.'
        : 'This purchase already has a payment recorded and cannot be voided — use a purchase return instead.',
    );
    this.name = 'PurchaseNotVoidableError';
    this.reason = reason;
  }
}

// Thrown by db/purchaseReturns.ts's createPurchaseReturn (B3 Group 7,
// contract: "cannot return more than received-minus-already-returned") when
// a purchase line is not (or no longer) 'received' — a pending line was
// never stocked, so there is nothing to return.
export class PurchaseLineNotReceivedError extends Error {
  constructor() {
    super('This line has not been received yet and cannot be returned.');
    this.name = 'PurchaseLineNotReceivedError';
  }
}

// Thrown when a requested return quantity exceeds the smaller of (a)
// received-minus-already-returned and (b) the batch's current actual stock
// (locked founder decision 5 — never allow a return to create negative
// stock). Named with the true ceiling so the screen can show it.
export class PurchaseReturnExceedsAvailableError extends Error {
  readonly maxReturnable: number;
  constructor(maxReturnable: number) {
    super('Return quantity exceeds what can be returned for this line.');
    this.name = 'PurchaseReturnExceedsAvailableError';
    this.maxReturnable = maxReturnable;
  }
}

// Locked founder decision 4: every return requires a reason (a preset slug,
// or free text when "Other" is chosen) — never silently defaulted.
export class PurchaseReturnReasonRequiredError extends Error {
  constructor() {
    super('A reason is required to record a purchase return.');
    this.name = 'PurchaseReturnReasonRequiredError';
  }
}

// Thrown when the device changed hands between the moment an async write was
// started and the moment it would have committed (Volume 0 Days 5/11 device
// handover; state/switchUser.ts). A screen handler closes over the session
// that rendered it, and that closure outlives the switch — so every write that
// stamps an actor id carries a liveness callback and this is what it throws.
// Distinct from NotAuthorizedError: the actor was fully entitled, they just are
// not the person holding the phone any more.
export class StaleSessionError extends Error {
  constructor() {
    super('The active user changed. This action was not saved.');
    this.name = 'StaleSessionError';
  }
}

/**
 * Guard for every write that stamps an actor id.
 *
 * FAILS CLOSED. The parameter is required, and a missing or non-callable one
 * throws exactly like a stale session: a mutation boundary that cannot say
 * whose session it belongs to must not run. Leaving it optional would mean a
 * caller who simply forgot silently lost the protection.
 *
 * Placement:
 *  - SYNCHRONOUS db.transaction callbacks (cash, customers, purchases, sales):
 *    call it as the FIRST statement. The whole body then runs in one
 *    uninterruptible turn and switchUser() cannot land inside it.
 *  - ASYNC db.transaction callbacks (inventory, staff, settings, suppliers):
 *    call it first AND last. Those bodies await between writes, so a handover
 *    can land mid-transaction; the trailing check turns that into a throw,
 *    which rolls the whole transaction back.
 *
 * This is the ATTRIBUTION backstop, and deliberately not the AUTHORIZATION
 * one — db/auth.ts's requirePermission/requireOwner still re-derive the
 * actor's role from SQLite on every one of these paths.
 */
export function assertSessionLive(isStillActive: () => boolean): void {
  if (typeof isStillActive !== 'function' || !isStillActive()) {
    throw new StaleSessionError();
  }
}

/**
 * The liveness callback for callers that are NOT tied to an interactive
 * session: unit tests, and any deliberately session-independent path. Naming
 * the exemption makes it visible at the call site, instead of letting an
 * omitted argument quietly mean the same thing.
 */
export const ALWAYS_LIVE = (): boolean => true;

// expo-sqlite surfaces a plain Error with no `.code` — detection is by
// message text. SQLite's own wording: 'UNIQUE constraint failed:
// batches.shop_id, batches.medicine_id, batches.batch_no'. Used as a backstop
// behind addBatchToMedicine's pre-check SELECT (see db/inventory.ts).
export function isUniqueConstraintViolation(err: unknown, table: string, columns: string[]): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  if (!err.message.includes('UNIQUE constraint failed')) {
    return false;
  }
  return columns.every((column) => err.message.includes(`${table}.${column}`));
}

// ── H-3: local database encryption ──────────────────────────────────────

/**
 * The device key protecting the local SQLite database is gone or unusable
 * while an ENCRYPTED database is still on disk.
 *
 * This is the one failure that must never be "recovered" by opening a fresh
 * database: doing so presents an empty shop to an owner whose real data is
 * sitting right there, still encrypted, and the first sync would then push
 * that emptiness. The database files are left untouched; recovery is a
 * server-side re-hydration (H-11), not a local repair.
 */
export class DatabaseKeyUnrecoverableError extends Error {
  readonly reason: string;

  constructor(reason: string, options?: { cause?: unknown }) {
    super(
      'The local database is encrypted but this device can no longer unlock it. ' +
        'Your data has not been deleted. Sign in again to restore this shop from the server.',
    );
    this.name = 'DatabaseKeyUnrecoverableError';
    this.reason = reason;
    if (options?.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

/**
 * The key store itself could not answer — no key was minted, and nothing was
 * encrypted or migrated. Distinct from DatabaseKeyUnrecoverableError: that one
 * means data exists and is locked, this one means we never got far enough to
 * know. Both fail closed; only this one is worth retrying.
 */
export class DatabaseKeyUnavailableError extends Error {
  constructor(detail: string, options?: { cause?: unknown }) {
    super(`The secure key store is unavailable: ${detail}`);
    this.name = 'DatabaseKeyUnavailableError';
    if (options?.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

/** A server-authenticated restore started but did not finish. */
export class DatabaseRecoveryPendingError extends Error {
  constructor() {
    super(
      'Database recovery is incomplete. Sign in again to safely finish restoring this device.',
    );
    this.name = 'DatabaseRecoveryPendingError';
  }
}

/** Retryable live connection/setup failure with no SQL or key-bearing cause. */
export class DatabaseInitializationError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super('The encrypted local database could not be initialized. Retry secure storage.');
    this.name = 'DatabaseInitializationError';
    this.reason = reason;
  }
}

/**
 * The one-time plaintext → SQLCipher migration could not be completed safely.
 *
 * Always thrown BEFORE the original database is renamed: the encrypted
 * candidate is only ever promoted after every verification passes, so this
 * error means the original plaintext database is still intact and still the
 * live file.
 */
export class DatabaseEncryptionMigrationError extends Error {
  readonly step: string;

  constructor(step: string, detail: string, options?: { cause?: unknown }) {
    super(`Database encryption failed during ${step}: ${detail}`);
    this.name = 'DatabaseEncryptionMigrationError';
    this.step = step;
    if (options?.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

/**
 * Something reached `db` or `sqliteConnection` before
 * `ensureDatabaseReady()` resolved.
 *
 * Since H-3 the connection cannot be built at module-import time — the
 * SQLCipher key arrives asynchronously from the Keystore — so the handles
 * db/ exports are lazy. Hitting this is a wiring bug (a new entry point that
 * does not await readiness), never a user-facing condition, which is why it
 * reads like a developer message.
 */
export class DatabaseNotReadyError extends Error {
  constructor() {
    super(
      'The local database was used before ensureDatabaseReady() completed. ' +
        'Every entry point — app boot and headless tasks — must await it first.',
    );
    this.name = 'DatabaseNotReadyError';
  }
}
