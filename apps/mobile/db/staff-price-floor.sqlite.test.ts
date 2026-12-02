// Decision খ on every path (founder 2026-12-01, "২ গ করো"): Staff never price
// new stock of an existing medicine below its current price, and never lower a
// batch's price by editing it. The Owner is never limited. Real SQLite, real
// ledger trigger; the server agrees (migration 48).

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { asPaisa } from '@muthoy/types';
import { sqlite } from './test/expo-sqlite';
import { ALWAYS_LIVE } from './errors';

const { db } = await import('./client');
const schema = await import('./schema');
const { addBatchToMedicine, updateBatch } = await import('./inventory');
const { BelowCurrentPriceError, StaffCannotLowerPriceError } = await import('./errors');

const NOW = new Date().toISOString();

beforeAll(() => {
  for (const name of [
    '0000_open_senator_kelly.sql', '0001_medicines_fts.sql', '0002_furry_celestials.sql',
    '0003_curious_wild_pack.sql', '0004_deep_boomer.sql', '0005_eminent_legion.sql',
    '0006_inventory_movement_ledger.sql', '0007_staff_device_login.sql', '0008_native_pin_lookup.sql',
    '0009_strong_gargoyle.sql', '0010_known_ares.sql', '0011_black_zarda.sql', '0012_small_meltdown.sql',
    '0013_owner_dashboard_credit_period.sql', '0014_owner_dashboard_credit_period_guard.sql',
    '0015_b3_shop_settings.sql', '0016_payment_note.sql', '0017_cash_reconcile.sql',
    '0018_expense_category_taxonomy.sql', '0019_supplier_archive.sql', '0020_purchase_item_status.sql',
    '0021_purchase_void.sql', '0022_supplier_profile_fields.sql', '0023_purchase_invoice_metadata.sql',
    '0024_b3_report_indexes.sql', '0025_b3_sale_tax_snapshot.sql',
    '0027_h7_local_access_lock.sql', '0028_shop_scoped_pin_lookup.sql',
    '0029_pin_reserved_while_inactive.sql', '0033_medicine_search_key.sql', '0034_recovery_journal.sql',
  ]) sqlite.exec(readFileSync(resolve('apps/mobile/db/migrations', name), 'utf8'));
  db.insert(schema.shops).values({ id: 'shop', ownerId: 'owner', name: 'Floor', phone: '01700000000', createdAt: NOW, updatedAt: NOW }).run();
  db.insert(schema.roles).values({ id: 'owner-role', shopId: 'shop', name: 'owner', isSystem: true, createdAt: NOW, updatedAt: NOW }).run();
  db.insert(schema.roles).values({ id: 'staff-role', shopId: 'shop', name: 'staff', isSystem: true, createdAt: NOW, updatedAt: NOW }).run();
  db.insert(schema.users).values({ id: 'owner', shopId: 'shop', name: 'Owner', pinHash: 'h1', pinSetAt: NOW, roleId: 'owner-role', isActive: true, createdAt: NOW, updatedAt: NOW }).run();
  db.insert(schema.users).values({ id: 'staff', shopId: 'shop', name: 'Staff', pinHash: 'h2', pinSetAt: NOW, roleId: 'staff-role', isActive: true, createdAt: NOW, updatedAt: NOW }).run();
  db.insert(schema.userPermissions).values({ id: 'staff-stock-update', shopId: 'shop', userId: 'staff', key: 'inventory_write', allowed: true, createdAt: NOW, updatedAt: NOW }).run();
});

/**
 * A fresh medicine with one ৳3 batch holding 5 units (stock enters through the
 * ledger) for every test. The ledger is append-only, so tests never clean up:
 * each gets its own ids instead.
 */
let n = 0;
let med = '';
let shelf = '';
beforeEach(() => {
  n += 1;
  med = `med-${n}`;
  shelf = `shelf-${n}`;
  db.insert(schema.medicines).values({ id: med, shopId: 'shop', name: `Floor medicine ${n}`, unitOfMeasure: 'piece', requiresPrescription: false, threshold: 10, createdAt: NOW, updatedAt: NOW }).run();
  db.insert(schema.batches).values({ id: shelf, shopId: 'shop', medicineId: med, batchNo: 'SHELF-1', expiryDate: '2028-01-31', stock: 0, purchasePrice: asPaisa(100), salePrice: asPaisa(300), createdAt: NOW, updatedAt: NOW }).run();
  db.insert(schema.inventoryMovements).values({ id: `shelf-stock-${n}`, shopId: 'shop', batchId: shelf, changeQty: 5, reason: 'adjustment', createdBy: 'owner', createdAt: NOW, updatedAt: NOW }).run();
});

const restock = (actor: string, salePrice: number) => addBatchToMedicine({
  shopId: 'shop', actorUserId: actor, isStillActive: ALWAYS_LIVE, medicineId: med,
  batchNo: 'NEW-1', expiryDate: '2028-06-30', quantity: 4, purchasePrice: asPaisa(100), salePrice: asPaisa(salePrice),
});
const edit = (actor: string, values: Parameters<typeof updateBatch>[0]['values']) => updateBatch({
  shopId: 'shop', actorUserId: actor, batchId: shelf, isStillActive: ALWAYS_LIVE, values,
});
const batchCount = () => db.select().from(schema.batches).where(eq(schema.batches.medicineId, med)).all().length;
const shelfRow = () => db.select().from(schema.batches).where(eq(schema.batches.id, shelf)).get();
const queued = () => db.select().from(schema.syncQueue).all().length;

describe('Add stock to an existing medicine', () => {
  it('refuses Staff below the current price and writes nothing', async () => {
    const before = queued();
    await expect(restock('staff', 200)).rejects.toBeInstanceOf(BelowCurrentPriceError);
    expect(batchCount()).toBe(1);
    expect(queued()).toBe(before);
  });

  it.each([300, 350])('lets Staff add at or above it (%i)', async (price) => {
    await restock('staff', price);
    expect(batchCount()).toBe(2);
  });

  it('never limits the Owner', async () => {
    await restock('owner', 100);
    expect(batchCount()).toBe(2);
  });
});

describe('Edit a batch', () => {
  it('refuses Staff lowering the price and leaves it as it was', async () => {
    const before = queued();
    await expect(edit('staff', { salePrice: asPaisa(250) })).rejects.toBeInstanceOf(StaffCannotLowerPriceError);
    expect(shelfRow()?.salePrice).toBe(300);
    expect(queued()).toBe(before);
  });

  it.each([300, 350])('lets Staff keep or raise it (%i)', async (price) => {
    await edit('staff', { salePrice: asPaisa(price) });
    expect(shelfRow()?.salePrice).toBe(price);
  });

  it('lets Staff edit anything else', async () => {
    await edit('staff', { expiryDate: '2029-01-31' });
    expect(shelfRow()?.expiryDate).toBe('2029-01-31');
  });

  it('lets the Owner lower it', async () => {
    await edit('owner', { salePrice: asPaisa(100) });
    expect(shelfRow()?.salePrice).toBe(100);
  });
});
