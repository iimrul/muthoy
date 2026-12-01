// Migration 49 (founder 2026-12-01, "অনুমোদন: DEV, তারপর PROD"): a stock
// movement changes its batch's stock, never its updated_at, so a phone's
// batch edit made before a sale reached the server is no longer skipped as
// stale. Only the transport boundary is replaced: the real push,
// sync_apply_row and every active migration run unchanged.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Caller } from "../functions/sync/_shared/auth.ts";
import { claimsFor, createHarness, seedShops, SHOP_A, OWNER_A, T0, type Harness } from "./harness";
import { restDouble } from "./restDouble";

const transport = vi.hoisted(() => ({ client: {} as Record<string | symbol, unknown> }));
vi.mock("../functions/sync/_shared/supabaseAdmin.ts", () => ({
  supabaseAdmin: new Proxy({}, { get: (_target, key) => transport.client[key] }),
}));
const { push } = await import("../functions/sync/push.ts");

const MIGRATION = "backend/supabase/migrations/20261201020000_movement_keeps_batch_edit_time.sql";
const id = (n: number) => `f2190000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const MED = id(1), BATCH = id(2);
/** A minute after the batch was stored: made on a phone before the sale below reached the server. */
const EDITED = new Date(new Date(T0).getTime() + 60_000).toISOString();
let h: Harness;
let movement = 10;

beforeEach(async () => {
  h = await createHarness(); await seedShops(h);
  await h.exec(`
    insert into medicines(id,shop_id,name,created_at,updated_at) values ('${MED}','${SHOP_A}','Synthetic edit time','${T0}','${T0}');
    insert into batches(id,shop_id,medicine_id,batch_no,expiry_date,stock,purchase_price,sale_price,created_at,updated_at)
      values('${BATCH}','${SHOP_A}','${MED}','EDIT-1','2028-01-31',0,100,300,'${T0}','${T0}');
    insert into auth_bindings(app_user_id,auth_user_id) values ('${OWNER_A}','${OWNER_A}');
  `);
  await move(5);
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

/** A movement as the server applies it: the ledger trigger runs on insert. */
async function move(changeQty: number) {
  movement += 1;
  await h.exec(`insert into inventory_movements(id,shop_id,batch_id,change_qty,reason,created_by,created_at,updated_at)
    values('${id(movement)}','${SHOP_A}','${BATCH}',${changeQty},'adjustment','${OWNER_A}',now(),now())`);
}
async function caller(userId: string): Promise<Caller> {
  const claims = (await claimsFor(h, userId)).app_metadata as { shop_id: string; role: string; permission_version: number };
  return { authUserId: userId, appUserId: userId, principalUserId: userId, billingAccountId: null,
    shopId: claims.shop_id, role: claims.role, permissionVersion: claims.permission_version,
    authSessionId: null, freshPhoneOtp: null, isAnonymous: false, email: null, emailConfirmedAt: null,
    raw: { id: userId } as Caller["raw"] };
}
/** A batch edit: the phone sends the whole row. */
async function edit(values: { sale_price: number; expiry_date: string }, updatedAt: string) {
  const rows = [{ queueId: id(90), tableName: "batches", rowId: BATCH, op: "update", payload: {
    id: BATCH, shop_id: SHOP_A, medicine_id: MED, batch_no: "EDIT-1", purchase_price: 100, stock: 5,
    is_discounted: false, original_price: null, oversold_at: null, created_at: T0, updated_at: updatedAt,
    is_deleted: false, ...values } }];
  const result = await push(await caller(OWNER_A), { shopId: SHOP_A, deviceId: "synthetic-edit-time", rows } as never);
  return result.results.map((row: { status: string }) => row.status);
}
const batch = () => h.one<{ stock: number; sale_price: number; expiry_date: string; updated_at: string; oversold: boolean; stamp: string }>(
  `select stock, sale_price, expiry_date::text, to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') updated_at,
     oversold_at is not null oversold, server_changed_at::text stamp from batches where id=$1`, [BATCH]);

describe("a movement changes stock, never the batch's edit time (migration 49)", () => {
  it("keeps updated_at while stock moves, and still stamps the row for the pull", async () => {
    const before = await batch();
    await move(-2);
    const after = await batch();
    expect(after).toMatchObject({ stock: 3, updated_at: T0, oversold: false });
    expect(new Date(after.stamp).getTime()).toBeGreaterThan(new Date(before.stamp).getTime());
  });

  it("applies a phone's edit made before a sale of that batch reached the server", async () => {
    await move(-2);
    expect(await edit({ sale_price: 350, expiry_date: "2029-06-30" }, EDITED)).toEqual(["applied"]);
    expect(await batch()).toMatchObject({ stock: 3, sale_price: 350, expiry_date: "2029-06-30", updated_at: EDITED });
  });

  it("still skips an edit older than the stored one (last-write-wins unchanged)", async () => {
    await move(-1);
    const older = new Date(new Date(T0).getTime() - 60_000).toISOString();
    expect(await edit({ sale_price: 100, expiry_date: "2027-01-31" }, older)).toEqual(["applied"]);
    expect(await batch()).toMatchObject({ stock: 4, sale_price: 300, expiry_date: "2028-01-31", updated_at: T0 });
  });

  it("still marks an oversold batch", async () => {
    await move(-7);
    expect(await batch()).toMatchObject({ stock: -2, oversold: true, updated_at: T0 });
  });
});

describe("migration 49 keeps the trigger's shape", () => {
  const shape = () => h.one(`select md5(p.prosrc) body, pg_get_userbyid(p.proowner) owner, p.prosecdef, p.proconfig, p.proacl::text acl,
      (select count(*)::int from pg_trigger t where t.tgfoid = p.oid and not t.tgisinternal) triggers
    from pg_proc p where p.oid = 'public.apply_inventory_movement()'::regprocedure`);

  it("has no updated_at assignment, the same owner, config and one trigger", async () => {
    const source = await h.one<{ src: string }>("select prosrc src from pg_proc where oid='public.apply_inventory_movement()'::regprocedure");
    expect(source.src).not.toMatch(/updated_at\s*=/);
    expect(await shape()).toMatchObject({ owner: "postgres", prosecdef: false, proconfig: ["search_path=public"], triggers: 1 });
  });

  it("re-applying the migration changes nothing", async () => {
    const before = await shape();
    await h.exec(readFileSync(MIGRATION, "utf8"));
    expect(await shape()).toEqual(before);
  });

  it("refuses to run over a body it was not written against", async () => {
    await h.exec(`create or replace function apply_inventory_movement() returns trigger language plpgsql set search_path = public
      as $x$ begin return new; end $x$;`);
    await expect(h.exec(readFileSync(MIGRATION, "utf8"))).rejects.toThrow(/movement time: unknown body/);
  });
});
