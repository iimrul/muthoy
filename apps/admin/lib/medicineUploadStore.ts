import 'server-only';

// Migration 51 (founder 2026-12-26) — the ONLY module that asks the database to
// put medicines into a pharmacy.
//
// It holds no authorization of its own, like lib/adminAccountStore.ts: the
// calling action checks the permission and audits, then calls down to here.
//
// WHAT IT CAN DO, by privilege: call two functions, and insert the record that
// a sheet was checked. The service role still may not touch medicines, batches
// or inventory_movements, so admin_upload_medicines is the only way in, and
// that function only ever adds. lib/adminGrants.test.ts pins both calls.
//
// AN ANSWER THAT CANNOT BE READ IS A FAILURE. Read as "nothing there", it
// would add a pharmacy's medicines twice, or call a lost part done.
//
// LOGS name the operation and the driver's error CODE only: a driver message
// can quote the row it refused.

import { AdminDataError } from './errors';
import { type ShopMedicine, type UploadPart } from './medicineSheetPlan';
import { UPLOAD_REFUSALS, type UploadRefusal } from './medicineUploadTypes';
import { getSupabaseAdmin } from './supabaseAdmin';

export type MedicineUploadClient = Pick<ReturnType<typeof getSupabaseAdmin>, 'from' | 'rpc'>;

export interface UploadContext {
  shopName: string | null;
  refusal: UploadRefusal | null;
  /** A sheet was uploaded for this pharmacy before, so nothing is held back now. */
  checkedBefore: boolean;
  medicineCount: number;
  /** Oldest first; empty when they were not asked for. */
  medicines: ShopMedicine[];
}

export interface SheetIdentity {
  shopId: string;
  /** The acting admin's sign-in name. */
  uploadedBy: string;
  /** 64 lower-case hex characters. */
  fileSha256: string;
}

export type PartAnswer =
  | { status: 'added'; medicinesAdded: number; batchesAdded: number; alreadyThere: number[] }
  | { status: 'already_added' | UploadRefusal };

type Row = Readonly<Record<string, unknown>>;

function failed(operation: string, error: unknown): AdminDataError {
  const code = (error as { code?: unknown } | null)?.code;
  const safeCode = typeof code === 'string' && /^[A-Z0-9]{1,12}$/.test(code) ? code : 'unknown';
  console.error('[admin] medicine upload: ' + operation + ' failed: code ' + safeCode);
  return new AdminDataError('medicine upload: ' + operation + ' failed');
}

const unreadable = (what: string): AdminDataError => new AdminDataError('medicine upload: ' + what + ' is not readable');

function toRow(value: unknown, what: string): Row {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw unreadable(what);
  return value as Row;
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const isTextOrNull = (value: unknown): value is string | null => value === null || typeof value === 'string';
const isRefusal = (value: unknown): value is UploadRefusal => (UPLOAD_REFUSALS as readonly unknown[]).includes(value);

function toMedicine(value: unknown): ShopMedicine {
  const [id, name, generic, manufacturer, type] = Array.isArray(value) ? (value as unknown[]) : [];
  if (
    typeof id !== 'string' || typeof name !== 'string'
    || !isTextOrNull(generic) || !isTextOrNull(manufacturer) || !isTextOrNull(type)
  ) {
    throw unreadable('a medicine');
  }
  return { id, name, generic, manufacturer, type };
}

/** @param withInventory true to read every medicine the pharmacy has, for matching. */
export async function readUploadContext(
  shopId: string, withInventory: boolean, client: MedicineUploadClient = getSupabaseAdmin(),
): Promise<UploadContext> {
  const { data, error } = await client.rpc('admin_medicine_upload_context', {
    p_shop_id: shopId, p_with_inventory: withInventory,
  });
  if (error) throw failed('reading the pharmacy', error);
  const row = toRow(data, 'the pharmacy');
  if (!isTextOrNull(row.shop_name) || !(row.refusal === null || isRefusal(row.refusal))) throw unreadable('the pharmacy');
  if (typeof row.checked_before !== 'boolean' || !isCount(row.medicine_count)) throw unreadable('the pharmacy');
  if (withInventory && !Array.isArray(row.medicines)) throw unreadable('the medicine list');
  return {
    shopName: row.shop_name,
    refusal: row.refusal,
    checkedBefore: row.checked_before,
    medicineCount: row.medicine_count,
    medicines: Array.isArray(row.medicines) ? row.medicines.map(toMedicine) : [],
  };
}

/** Records a first sheet that was checked and not added. */
export async function recordCheckedSheet(
  sheet: SheetIdentity & { lineCount: number }, client: MedicineUploadClient = getSupabaseAdmin(),
): Promise<void> {
  const { error } = await client.from('admin_medicine_uploads').insert({
    shop_id: sheet.shopId,
    uploaded_by: sheet.uploadedBy,
    file_sha256: sheet.fileSha256,
    line_count: sheet.lineCount,
  });
  if (error) throw failed('recording the check', error);
}

/** Adds one part, whole or not at all. The same part sent twice adds nothing. */
export async function addUploadPart(
  sheet: SheetIdentity & { part: UploadPart }, client: MedicineUploadClient = getSupabaseAdmin(),
): Promise<PartAnswer> {
  const { data, error } = await client.rpc('admin_upload_medicines', {
    p_shop_id: sheet.shopId,
    p_uploaded_by: sheet.uploadedBy,
    p_file_sha256: sheet.fileSha256,
    p_part: sheet.part.part,
    p_line_count: sheet.part.lineCount,
    p_medicines: sheet.part.medicines,
    p_batches: sheet.part.batches,
  });
  if (error) throw failed('adding a part', error);
  const row = toRow(data, 'the added part');
  if (row.status === 'already_added' || isRefusal(row.status)) return { status: row.status };
  const alreadyThere = row.already_there;
  if (
    row.status !== 'added' || !isCount(row.medicines_added) || !isCount(row.batches_added)
    || !Array.isArray(alreadyThere) || !alreadyThere.every(isCount)
  ) {
    throw unreadable('the added part');
  }
  return {
    status: 'added', medicinesAdded: row.medicines_added, batchesAdded: row.batches_added, alreadyThere,
  };
}
