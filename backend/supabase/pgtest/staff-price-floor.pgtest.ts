// Migration 48 (founder 2026-12-01, "২ গ করো"): Staff never set a sale price
// below the shelf, on any path — a new batch below the current price, or an
// edit that lowers a stored batch's price, is refused; the Owner never is.
//
// Device run 2026-12-01: Staff added batch ZT-STAFF1 at ৳1 under a ৳2 medicine
// through "Add stock to existing medicine" (an ungrouped batches + purchase
// movement push) and it synced. Only the transport boundary is replaced here:
// the real push, assertCallerCurrent, sync_row_permitted, sync_apply_row and
// every active migration run unchanged.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Caller } from "../functions/sync/_shared/auth.ts";
import { claimsFor, createHarness, seedShops, SHOP_A, OWNER_A, STAFF_A, T0, type Harness } from "./harness";
import { restDouble } from "./restDouble";

const transport = vi.hoisted(() => ({ client: {} as Record<string | symbol, unknown> }));
vi.mock("../functions/sync/_shared/supabaseAdmin.ts", () => ({
  supabaseAdmin: new Proxy({}, { get: (_target, key) => transport.client[key] }),
}));
const { push } = await import("../functions/sync/push.ts");

const id = (n: number) => `f2180000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const MED = id(1), SHELF = id(2), NEW_BATCH = id(3), MOVE = id(4), GRANT = id(5);
const NOW = "2026-12-01T10:00:00.000Z";
const EARLIER = "2026-08-01T00:00:00.000Z";
/** Newer than the stored batch: every movement stamps the batch with the server's clock. */
const later = () => new Date(Date.now() + 60 * 60_000).toISOString();
let h: Harness;

beforeEach(async () => {
  h = await createHarness(); await seedShops(h);
  await h.exec(`
    insert into medicines(id,shop_id,name,created_at,updated_at) values ('${MED}','${SHOP_A}','Synthetic floor','${T0}','${T0}');
    insert into batches(id,shop_id,medicine_id,batch_no,stock,purchase_price,sale_price,created_at,updated_at)
      values('${SHELF}','${SHOP_A}','${MED}','SHELF-1',0,100,300,'${T0}','${T0}');
    insert into inventory_movements(id,shop_id,batch_id,change_qty,reason,created_by,created_at,updated_at)
      values('${id(6)}','${SHOP_A}','${SHELF}',5,'opening_balance','${OWNER_A}','${T0}','${T0}');
    insert into auth_bindings(app_user_id,auth_user_id) values ('${OWNER_A}','${OWNER_A}'),('${STAFF_A}','${STAFF_A}');
    insert into user_permissions(id,shop_id,user_id,key,allowed,created_at,updated_at)
      values('${GRANT}','${SHOP_A}','${STAFF_A}','inventory_write',true,now(),now());
  `);
  const rest = restDouble(h);
  transport.client = {
    rpc: rest.rpc,
    from(table: string) {
      if (table !== "users") return rest.from(table);
      let userId: unknown;
      return {
        select() { return this; },
        eq(_column: string, value: unknown) { userId = value; return this; },
        async maybeSingle() {
          const data = await h.as("service_role", null, () => h.one(`
            select u.id,u.shop_id,u.permission_version,u.is_active,u.is_deleted,u.plan_suspended_at,
              json_build_object('name',r.name) roles,
              json_build_object('billing_account_id',s.billing_account_id,'commercial_status',s.commercial_status,'archived_at',s.archived_at,'is_deleted',s.is_deleted) shops
            from users u join roles r on r.id=u.role_id join shops s on s.id=u.shop_id where u.id=$1`, [userId]));
          return { data: data ?? null, error: null };
        },
      };
    },
  };
}, 180_000);
afterEach(async () => { await h?.close(); });

async function caller(userId: string): Promise<Caller> {
  const claims = (await claimsFor(h, userId)).app_metadata as { shop_id: string; role: string; permission_version: number };
  return { authUserId: userId, appUserId: userId, principalUserId: userId, billingAccountId: null,
    shopId: claims.shop_id, role: claims.role, permissionVersion: claims.permission_version,
    authSessionId: null, freshPhoneOtp: null, isAnonymous: false, email: null, emailConfirmedAt: null,
    raw: { id: userId } as Caller["raw"] };
}
const base = { shop_id: SHOP_A, created_at: NOW, updated_at: NOW, is_deleted: false };
/** "Add stock to existing medicine": a new batch and its purchase movement. */
function restock(actor: string, salePrice: number) {
  return [
    { queueId: NEW_BATCH, tableName: "batches", rowId: NEW_BATCH, op: "insert", payload: { ...base, id: NEW_BATCH, medicine_id: MED, batch_no: "NEW-1", expiry_date: null, stock: 0, purchase_price: 100, sale_price: salePrice, is_discounted: false, original_price: null, oversold_at: null } },
    { queueId: MOVE, tableName: "inventory_movements", rowId: MOVE, op: "insert", payload: { ...base, id: MOVE, batch_id: NEW_BATCH, change_qty: 4, reason: "purchase", ref_id: null, created_by: actor } },
  ];
}
/** A batch edit: the phone sends the whole row. */
function edit(salePrice: number, updatedAt = later()) {
  return [{ queueId: id(7), tableName: "batches", rowId: SHELF, op: "update", payload: { ...base, created_at: T0, updated_at: updatedAt, id: SHELF, medicine_id: MED, batch_no: "SHELF-1", expiry_date: "2028-01-31", stock: 5, purchase_price: 100, sale_price: salePrice, is_discounted: false, original_price: null, oversold_at: null } }];
}
async function send(actor: string, rows: unknown[]) {
  return (await push(await caller(actor), { shopId: SHOP_A, deviceId: "synthetic-floor", rows } as never)).results.map((row: { status: string }) => row.status);
}
async function ledger() {
  return {
    batches: await h.all("select id::text, sale_price, stock, expiry_date::text from batches order by id"),
    movements: await h.all("select batch_id::text, change_qty, reason from inventory_movements order by id"),
  };
}

describe("a new Staff batch is never below the shelf price (migration 48)", () => {
  it("refuses ৳2 under a ৳3 shelf and writes nothing", async () => {
    const before = await ledger();
    expect(await send(STAFF_A, restock(STAFF_A, 200))).toEqual(["rejected", "rejected"]);
    expect(await ledger()).toEqual(before);
  });
  it.each([300, 350])("accepts %i paisa (at or above the shelf)", async (price) => {
    expect(await send(STAFF_A, restock(STAFF_A, price))).toEqual(["applied", "applied"]);
    expect((await h.one<{ sale_price: number }>("select sale_price from batches where id=$1", [NEW_BATCH])).sale_price).toBe(price);
  });
  it("never limits the Owner", async () => {
    expect(await send(OWNER_A, restock(OWNER_A, 100))).toEqual(["applied", "applied"]);
  });
  it("uses the newest live batch's price once the shelf is sold out", async () => {
    await h.exec(`insert into inventory_movements(id,shop_id,batch_id,change_qty,reason,created_by,created_at,updated_at)
      values('${id(8)}','${SHOP_A}','${SHELF}',-5,'adjustment','${OWNER_A}','${T0}','${T0}')`);
    expect(await send(STAFF_A, restock(STAFF_A, 200))).toEqual(["rejected", "rejected"]);
    expect(await send(STAFF_A, restock(STAFF_A, 300))).toEqual(["applied", "applied"]);
  });
  it("a second delivery of an accepted batch is still applied (idempotent)", async () => {
    await send(STAFF_A, restock(STAFF_A, 300));
    const after = await ledger();
    expect(await send(STAFF_A, restock(STAFF_A, 300))).toEqual(["applied", "applied"]);
    expect(await ledger()).toEqual(after);
  });
});

describe("a Staff edit never lowers a stored price (migration 48)", () => {
  it("refuses lowering ৳3 to ৳2.50, writing nothing", async () => {
    const before = await ledger();
    expect(await send(STAFF_A, edit(250))).toEqual(["rejected"]);
    expect(await ledger()).toEqual(before);
  });
  it.each([300, 350])("applies an edit that keeps or raises it (%i)", async (price) => {
    expect(await send(STAFF_A, edit(price))).toEqual(["applied"]);
    expect(await h.one("select sale_price, expiry_date::text from batches where id=$1", [SHELF]))
      .toEqual({ sale_price: price, expiry_date: "2028-01-31" });
  });
  it("does not refuse an older whole row from a phone that has not pulled yet", async () => {
    await h.exec(`update batches set updated_at='${NOW}' where id='${SHELF}'`);
    const before = await ledger();
    expect(await send(STAFF_A, edit(250, EARLIER))).not.toContain("rejected");
    expect(await ledger()).toEqual(before);
  });
  it("lets the Owner lower it", async () => {
    expect(await send(OWNER_A, edit(100))).toEqual(["applied"]);
    expect((await h.one<{ sale_price: number }>("select sale_price from batches where id=$1", [SHELF])).sale_price).toBe(100);
  });
});

describe("migration 48 keeps the chain's shape", () => {
  const MIGRATION = "backend/supabase/migrations/20261201010000_staff_price_floor_everywhere.sql";
  const shape = () => h.all(`select p.oid::regprocedure::text sig, md5(p.prosrc) body, pg_get_userbyid(p.proowner) owner,
      p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') anon,
      has_function_privilege('authenticated', p.oid, 'EXECUTE') authenticated,
      has_function_privilege('service_role', p.oid, 'EXECUTE') service
    from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('sync_apply_row_pre_b4', 'sync_apply_row_pre_staff_price') order by 1`);

  it("puts the wrapper on the B4 link: service_role only outside, nobody inside", async () => {
    expect((await shape()).map(({ sig, owner, prosecdef, proconfig, anon, authenticated, service }) =>
      ({ sig, owner, prosecdef, proconfig, anon, authenticated, service }))).toEqual([
      { sig: "sync_apply_row_pre_b4(text,text,jsonb,uuid,uuid,text)", owner: "postgres", prosecdef: true,
        proconfig: ["search_path=public"], anon: false, authenticated: false, service: true },
      { sig: "sync_apply_row_pre_staff_price(text,text,jsonb,uuid,uuid,text)", owner: "postgres", prosecdef: true,
        proconfig: ["search_path=public"], anon: false, authenticated: false, service: false },
    ]);
  });

  it("re-applying the migration changes nothing", async () => {
    const before = await shape();
    await h.exec(readFileSync(MIGRATION, "utf8"));
    expect(await shape()).toEqual(before);
    expect(await send(STAFF_A, restock(STAFF_A, 200))).toEqual(["rejected", "rejected"]);
  });

  it("refuses to run over a link it was not written against", async () => {
    await h.exec(`alter function sync_apply_row_pre_staff_price(text,text,jsonb,uuid,uuid,text) rename to sync_apply_row_pre_staff_price_x;
      create or replace function sync_apply_row_pre_staff_price(p_table text, p_op text, p_row jsonb, p_caller_shop_id uuid, p_caller_user_id uuid, p_device_id text)
      returns text language plpgsql security definer set search_path = public as $x$ begin return 'applied'; end $x$;`);
    await expect(h.exec(readFileSync(MIGRATION, "utf8"))).rejects.toThrow(/staff price floor: unknown body/);
  });
});
