// Migration 47 (founder 2026-12-01, "১ অনুমোদন"): resumed held sales the server
// refused before the fix ("cross-shop sale draft reference") go out once more —
// the whole operation, once per shop, and only to a backend that has the fix.
// Real SQLite.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sqlite } from './test/expo-sqlite';
import { __resetMMKVStores } from './test/react-native-mmkv';

const serverFeature = vi.hoisted(() => ({ fixed: true }));
vi.mock('../config/serverFeatures', () => ({ serverHasHeldSaleCompletionFix: () => serverFeature.fixed }));

const { db } = await import('./client');
const schema = await import('./schema');
const { requeueRefusedHeldSaleCompletions } = await import('./sync-helpers');
const { requeueHeldSaleCompletionsOnce } = await import('../sync/heldSaleRequeue');

const REFUSED = 'cross-shop sale draft reference';

beforeAll(() => {
  for (const name of [
    '0000_open_senator_kelly.sql', '0001_medicines_fts.sql', '0002_furry_celestials.sql',
    '0003_curious_wild_pack.sql', '0004_deep_boomer.sql', '0005_eminent_legion.sql',
    '0006_inventory_movement_ledger.sql', '0007_staff_device_login.sql', '0008_native_pin_lookup.sql',
    '0009_strong_gargoyle.sql', '0010_known_ares.sql',
  ]) sqlite.exec(readFileSync(resolve('apps/mobile/db/migrations', name), 'utf8'));
});

let seq = 0;
function queue(shopId: string, group: string, kind: string, status: 'pending' | 'sent' | 'failed', lastError: string | null, rows = 1): void {
  for (let i = 0; i < rows; i += 1) {
    seq += 1;
    db.insert(schema.syncQueue).values({
      id: `${group}-${i}`, seq, shopId, tableName: i === 0 ? 'sales' : 'sale_items', rowId: `${group}-row-${i}`,
      op: 'insert', payload: '{}', operationGroupId: group, operationKind: kind, operationSequence: i,
      operationExpectedCount: rows, attempts: 3, lastError, status,
    }).run();
  }
}
const state = () => db.select({ id: schema.syncQueue.id, status: schema.syncQueue.status, attempts: schema.syncQueue.attempts, lastError: schema.syncQueue.lastError })
  .from(schema.syncQueue).all().sort((a, b) => a.id.localeCompare(b.id));

beforeEach(() => {
  sqlite.exec('DELETE FROM sync_queue');
  __resetMMKVStores();
  serverFeature.fixed = true;
});

describe('requeueRefusedHeldSaleCompletions', () => {
  it('puts every row of a refused completion back in the queue, attempts reset', () => {
    queue('shop', 'held', 'draft_complete', 'failed', REFUSED, 3);
    expect(requeueRefusedHeldSaleCompletions('shop')).toBe(3);
    expect(state()).toEqual(['held-0', 'held-1', 'held-2'].map((id) => ({ id, status: 'pending', attempts: 0, lastError: null })));
  });

  it('leaves every other failure, kind and shop alone', () => {
    queue('shop', 'other-error', 'draft_complete', 'failed', 'invalid draft operation');
    queue('shop', 'plain-sale', 'sale', 'failed', REFUSED);
    queue('shop', 'still-pending', 'draft_complete', 'pending', REFUSED);
    queue('other-shop', 'elsewhere', 'draft_complete', 'failed', REFUSED);
    const before = state();
    expect(requeueRefusedHeldSaleCompletions('shop')).toBe(0);
    expect(state()).toEqual(before);
  });
});

describe('requeueHeldSaleCompletionsOnce', () => {
  it('runs once per shop: a later refusal is not re-sent again', () => {
    queue('shop', 'first', 'draft_complete', 'failed', REFUSED, 2);
    expect(requeueHeldSaleCompletionsOnce('shop')).toBe(2);
    queue('shop', 'second', 'draft_complete', 'failed', REFUSED);
    expect(requeueHeldSaleCompletionsOnce('shop')).toBe(0);
    expect(state().find((row) => row.id === 'second-0')?.status).toBe('failed');
  });

  it('does nothing, and keeps its one chance, on a backend without the fix', () => {
    serverFeature.fixed = false;
    queue('shop', 'held', 'draft_complete', 'failed', REFUSED);
    expect(requeueHeldSaleCompletionsOnce('shop')).toBe(0);
    expect(state()[0]?.status).toBe('failed');
    serverFeature.fixed = true;
    expect(requeueHeldSaleCompletionsOnce('shop')).toBe(1);
  });
});
