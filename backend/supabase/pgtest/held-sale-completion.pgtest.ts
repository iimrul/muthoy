// Migration 47 (founder 2026-12-01, "১ অনুমোদন"): a held sale that is resumed
// and completed reaches the server.
//
// Device run 2026-12-01: INV-…032 (held, resumed, 31 units) was refused with
// MU003 "cross-shop sale draft reference". A draft_complete operation carries
// the sale and the draft update whose completed_sale_id points at that sale;
// the dispatcher applied rows parent-first with sale_drafts (35) ranked BEFORE
// sales (40), so the draft met a sale that did not exist yet. These tests drive
// the real staged-operation path (sync_stage_operation_chunk as service_role).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHarness, migrationSql, OWNER_A, seedShops, SHOP_A, T0, type Harness } from "./harness";

const MIGRATION = "20261201000000_held_sale_completion_order.sql";
const id = (n: number) => `f2170000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const MED = id(1), BATCH = id(2), DRAFT = id(3), SALE = id(4), DRAFT2 = id(30);
const DEVICE = "device-a";
const NOW = "2026-12-01T10:00:00.000Z";
const FN = "sync_apply_operation_pre_b3_withdrawal(uuid,uuid,text,uuid,text,jsonb)";
let h: Harness;

type Row = { tableName: string; rowId: string; op: "insert" | "update"; payload: Record<string, unknown> };
const base = { shop_id: SHOP_A, created_at: NOW, updated_at: NOW, is_deleted: false, deleted_at: null, deleted_by: null };
const row = (tableName: string, n: number, payload: Record<string, unknown>, op: Row["op"] = "insert"): Row =>
  ({ tableName, rowId: id(n), op, payload: { ...base, id: id(n), ...payload } });

/** The rows a phone sends when it completes held draft DRAFT as sale SALE. */
function completion(device = DEVICE): Row[] {
  return [
    row("sales", 4, {
      invoice_no: "SYNTH-HELD-1", business_date: "2026-12-01", staff_id: OWNER_A, customer_id: null,
      subtotal: 600, total: 600, paid: 1000, change: 400, discount_type: null, discount_value: null,
      discount_amount: 0, payment_type: "cash", cash_applied: 600, credit_amount: 0, free_reason: null,
      tax_rate_bp: 0, tax_amount: 0, tax_label: null,
    }),
    row("sale_items", 5, {
      sale_id: SALE, medicine_id: MED, batch_id: BATCH, qty: 2, unit_price: 300, discount_type: null,
      discount_value: null, discount_amount: 0, line_total: 600, cogs: 200, promotion_bps: 0, promotion_amount: 0,
    }),
    row("inventory_movements", 6, { batch_id: BATCH, change_qty: -2, reason: "sale", ref_id: SALE, created_by: OWNER_A }),
    row("cash_drawer", 7, {
      business_date: "2026-12-01", opening_cash: 0, opened_by: OWNER_A, opened_at: NOW, closed_by: null,
      closed_at: null, closing_expected: null, closing_counted: null,
    }),
    // The phone sends the whole draft row, as it stands after completion.
    row("sale_drafts", 3, {
      status: "completed", origin_device_id: device, actor_id: OWNER_A, customer_id: null,
      completed_sale_id: SALE, checkout_snapshot: null, prescription_no: null, patient_name: null,
      prescriber_name: null, created_at: T0,
    }, "update"),
  ];
}

async function stage(kind: string, operationId: string, values: Row[], device = DEVICE, hash = "held-sale-hash-0001") {
  return h.as("service_role", null, () => h.one<{ result: { status: string } }>(
    "select sync_stage_operation_chunk($1,$2,$3,$4,$5,$6,$7,0,$7,$8::jsonb) result",
    [SHOP_A, operationId, kind, OWNER_A, device, values.length, hash, JSON.stringify(values)],
  ));
}

async function ledger() {
  return {
    stock: (await h.one<{ stock: number }>("select stock from batches where id=$1", [BATCH])).stock,
    sales: await h.all("select id::text from sales order by 1"),
    movements: await h.all("select change_qty,reason from inventory_movements where batch_id=$1 order by change_qty", [BATCH]),
    draft: await h.one("select status,completed_sale_id::text from sale_drafts where id=$1", [DRAFT]),
  };
}

const rank = (table: string) =>
  h.one<{ found: boolean }>(
    `select position($1 in prosrc) > 0 as found from pg_proc where oid = to_regprocedure('public.${FN}')`,
    [`when '${table}' then`],
  );

beforeEach(async () => {
  h = await createHarness();
  await seedShops(h);
  await h.exec(`
    insert into medicines(id,shop_id,name,created_at,updated_at) values
      ('${MED}','${SHOP_A}','Synthetic held medicine','${T0}','${T0}');
    insert into batches(id,shop_id,medicine_id,batch_no,stock,purchase_price,sale_price,expiry_date,created_at,updated_at)
      values('${BATCH}','${SHOP_A}','${MED}','SYNTH-HELD',0,100,300,'2028-12-31','${T0}','${T0}');
    insert into inventory_movements(id,shop_id,batch_id,change_qty,reason,created_by,created_at,updated_at)
      values('${id(8)}','${SHOP_A}','${BATCH}',10,'opening_balance','${OWNER_A}','${T0}','${T0}');
    insert into sale_drafts(id,shop_id,status,origin_device_id,actor_id,created_at,updated_at)
      values('${DRAFT}','${SHOP_A}','held','${DEVICE}','${OWNER_A}','${T0}','${T0}');
    insert into sale_draft_items(id,shop_id,draft_id,medicine_id,qty,created_at,updated_at)
      values('${id(9)}','${SHOP_A}','${DRAFT}','${MED}',2,'${T0}','${T0}');
  `);
}, 180_000);
afterEach(async () => { await h?.close(); });

describe("a resumed held sale reaches the server (migration 47)", () => {
  it("applies the completion: the sale exists, the draft names it, stock falls once", async () => {
    expect((await stage("draft_complete", SALE, completion())).result.status).toBe("applied");
    expect(await ledger()).toEqual({
      stock: 8,
      sales: [{ id: SALE }],
      movements: [{ change_qty: -2, reason: "sale" }, { change_qty: 10, reason: "opening_balance" }],
      draft: { status: "completed", completed_sale_id: SALE },
    });
  });

  it("a second delivery of the same completion changes nothing", async () => {
    await stage("draft_complete", SALE, completion());
    const after = await ledger();
    await stage("draft_complete", SALE, completion());
    expect(await ledger()).toEqual(after);
  });

  it("still refuses a completion sent from another device, writing nothing", async () => {
    const before = await ledger();
    await expect(stage("draft_complete", SALE, completion("device-b"), "device-b")).rejects.toMatchObject({ code: "MU024" });
    expect(await ledger()).toEqual(before);
  });

  it("still applies a hold: a new draft before its items", async () => {
    const values: Row[] = [
      row("sale_draft_items", 31, { draft_id: DRAFT2, medicine_id: MED, qty: 1 }),
      row("sale_drafts", 30, {
        status: "held", origin_device_id: DEVICE, actor_id: OWNER_A, customer_id: null, completed_sale_id: null,
        checkout_snapshot: null, prescription_no: null, patient_name: null, prescriber_name: null,
      }),
    ];
    expect((await stage("draft_hold", DRAFT2, values, DEVICE, "held-sale-hash-0002")).result.status).toBe("applied");
    expect(await h.one("select status from sale_drafts where id=$1", [DRAFT2])).toEqual({ status: "held" });
    expect(await h.all("select qty from sale_draft_items where draft_id=$1", [DRAFT2])).toEqual([{ qty: 1 }]);
  });

  it("ranks sale_drafts 42 — after sales (40), before sale_draft_items (45) — and nothing else", async () => {
    const src = (await h.one<{ src: string }>(
      `select prosrc as src from pg_proc where oid = to_regprocedure('public.${FN}')`,
    )).src;
    expect(src).toContain("when 'sales' then 40");
    expect(src).toContain("when 'sale_drafts' then 42");
    expect(src).toContain("when 'sale_draft_items' then 45");
    expect(src).not.toContain("when 'sale_drafts' then 35");
    expect((await rank("sale_drafts")).found).toBe(true);
  });

  it("keeps the function's owner, security definer, search_path and ACL", async () => {
    expect(await h.one(
      `select r.rolname owner, p.prosecdef definer, p.proconfig::text config,
         has_function_privilege('anon', p.oid, 'EXECUTE') anon,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') authenticated
       from pg_proc p join pg_roles r on r.oid = p.proowner where p.oid = to_regprocedure('public.${FN}')`,
    )).toEqual({ owner: "postgres", definer: true, config: "{search_path=public}", anon: false, authenticated: false });
  });

  it("refuses to patch a function body it does not recognise", async () => {
    await h.exec(`create or replace function public.${FN.replace(/\(.*/, "")}(p_shop_id uuid,p_operation_id uuid,
      p_operation_kind text,p_actor_id uuid,p_device_id text,p_rows jsonb) returns text language sql
      security definer set search_path=public as 'select ''changed''::text'`);
    await expect(h.exec(migrationSql(MIGRATION))).rejects.toThrow(/held sale order: unexpected original function/);
  });
});
