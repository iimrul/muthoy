import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { migrationSql, type Harness } from './harness';

/**
 * A pharmacy with a row in EVERY table a phone pulls, and every link between
 * two such rows filled in, the optional ones too (a voided purchase, a reversed
 * promotion, a closed cash drawer…).
 *
 * For the pull tests that ask "does the phone always hold what a row points
 * at?". seedShops() makes the shop, its roles and its people; this adds the
 * rest. Rows go in directly, as a precondition, like seedShops() does.
 */

/** The people a row can name. Three different ones where the shop has them. */
export interface ShopPeople {
  owner: string;
  staff: string;
  manager: string;
  ownerRole: string;
}

const TABLES = [
  'subscriptions', 'permissions', 'user_permissions', 'shop_b2_settings', 'medicines', 'suppliers', 'customers',
  'batches', 'batch_promotions', 'inventory_movements', 'purchases', 'purchase_items', 'purchase_returns',
  'sales', 'sale_items', 'sale_attachments', 'refund_claims', 'sale_refunds', 'sales_returns', 'refund_tenders',
  'sale_drafts', 'sale_draft_items', 'credits', 'payments', 'credit_payment_allocations',
  'credit_reconciliation_states', 'expenses', 'cash_drawer', 'inventory_imports', 'audit_logs',
] as const;
export type FullShopTable = (typeof TABLES)[number];

/** Readable on purpose: `f<shop>110000-00<table>-4000-8000-<n>`. */
export function fullShopId(shop: 'a' | 'b', table: FullShopTable, n: number): string {
  const kind = String(TABLES.indexOf(table) + 1).padStart(4, '0');
  return `f${shop}110000-${kind}-4000-8000-${String(n).padStart(12, '0')}`;
}

/** Rows a shop has once. */
function onceSql(shop: 'a' | 'b', shopId: string, people: ShopPeople): string {
  const id = (table: FullShopTable) => `'${fullShopId(shop, table, 1)}'`;
  return `
    insert into subscriptions (id, shop_id, plan, status, starts_at)
      values (${id('subscriptions')}, '${shopId}', 'free', 'trialing', now());
    insert into permissions (id, role_id, key, allowed)
      values (${id('permissions')}, '${people.ownerRole}', 'full_shop_${shop}', true);
    insert into user_permissions (id, shop_id, user_id, key, allowed)
      values (${id('user_permissions')}, '${shopId}', '${people.owner}', 'full_shop_${shop}', true);
    insert into shop_b2_settings (id, shop_id) values (${id('shop_b2_settings')}, '${shopId}');`;
}

/** One of everything else: set `n`, its rows pointing at each other. */
function setSql(shop: 'a' | 'b', shopId: string, people: ShopPeople, n: number): string {
  const id = (table: FullShopTable) => `'${fullShopId(shop, table, n)}'`;
  const at = `'${shopId}'`;
  const [owner, staff, manager] = [people.owner, people.staff, people.manager].map((person) => `'${person}'`);
  // Odd sales are the cashier's, even ones the owner's: sale history is row by row.
  const seller = n % 2 === 1 ? staff : owner;
  return `
    insert into medicines (id, shop_id, name) values (${id('medicines')}, ${at}, 'Medicine ${n}');
    insert into suppliers (id, shop_id, name, archived_at, archived_by)
      values (${id('suppliers')}, ${at}, 'Supplier ${n}', now(), ${manager});
    insert into customers (id, shop_id, name) values (${id('customers')}, ${at}, 'Customer ${n}');
    insert into batches (id, shop_id, medicine_id, batch_no, purchase_price, sale_price)
      values (${id('batches')}, ${at}, ${id('medicines')}, 'B${n}', 100, 200);
    insert into batch_promotions (id, shop_id, batch_id, discount_bps, is_active, created_by, reversed_by, reversed_at)
      values (${id('batch_promotions')}, ${at}, ${id('batches')}, 500, false, ${owner}, ${manager}, now());
    insert into inventory_movements (id, shop_id, batch_id, change_qty, reason, created_by)
      values (${id('inventory_movements')}, ${at}, ${id('batches')}, 50, 'purchase', ${staff});
    insert into purchases (id, shop_id, invoice_no, supplier_id, total, payment_terms, voided_at, voided_by)
      values (${id('purchases')}, ${at}, 'P-${n}', ${id('suppliers')}, 5000, 'cod', now(), ${manager});
    insert into purchase_items (id, shop_id, purchase_id, medicine_id, batch_no, qty, purchase_price, sale_price)
      values (${id('purchase_items')}, ${at}, ${id('purchases')}, ${id('medicines')}, 'B${n}', 50, 100, 200);
    insert into purchase_returns (id, shop_id, purchase_id, purchase_item_id, qty, credit_amount, created_by)
      values (${id('purchase_returns')}, ${at}, ${id('purchases')}, ${id('purchase_items')}, 1, 100, ${owner});
    insert into sales (id, shop_id, invoice_no, business_date, subtotal, total, paid, credit_amount, payment_type, customer_id, staff_id)
      values (${id('sales')}, ${at}, 'S-${n}', current_date, 100, 100, 0, 100, 'credit', ${id('customers')}, ${seller});
    insert into sale_items (id, shop_id, sale_id, medicine_id, batch_id, qty, unit_price, line_total, cogs)
      values (${id('sale_items')}, ${at}, ${id('sales')}, ${id('medicines')}, ${id('batches')}, 1, 100, 100, 50);
    insert into sale_attachments (id, shop_id, sale_id) values (${id('sale_attachments')}, ${at}, ${id('sales')});
    insert into refund_claims (id, shop_id, sale_id, operation_id, actor_id, device_id, claim_token, status)
      values (${id('refund_claims')}, ${at}, ${id('sales')}, gen_random_uuid(), ${owner}, 'device', gen_random_uuid(), 'committed');
    insert into sale_refunds (id, shop_id, sale_id, claim_id, claim_token, reason, total_amount, business_date, created_by)
      values (${id('sale_refunds')}, ${at}, ${id('sales')}, ${id('refund_claims')}, gen_random_uuid(), 'return', 100, current_date, ${owner});
    insert into sales_returns (id, shop_id, sale_id, sale_item_id, refund_id, qty, refund_amount, created_by)
      values (${id('sales_returns')}, ${at}, ${id('sales')}, ${id('sale_items')}, ${id('sale_refunds')}, 1, 100, ${owner});
    insert into refund_tenders (id, shop_id, refund_id, kind, method, amount)
      values (${id('refund_tenders')}, ${at}, ${id('sale_refunds')}, 'cash', 'cash', 100);
    insert into sale_drafts (id, shop_id, status, origin_device_id, actor_id, customer_id, completed_sale_id)
      values (${id('sale_drafts')}, ${at}, 'completed', 'device', ${seller}, ${id('customers')}, ${id('sales')});
    insert into sale_draft_items (id, shop_id, draft_id, medicine_id, qty)
      values (${id('sale_draft_items')}, ${at}, ${id('sale_drafts')}, ${id('medicines')}, 1);
    insert into credits (id, shop_id, customer_id, sale_id, amount, balance)
      values (${id('credits')}, ${at}, ${id('customers')}, ${id('sales')}, 100, 100);
    insert into payments (id, shop_id, type, party_id, amount, created_by)
      values (${id('payments')}, ${at}, 'customer_payment', ${id('customers')}, 50, ${owner});
    insert into credit_payment_allocations (id, shop_id, customer_id, payment_id, credit_id, amount)
      values (${id('credit_payment_allocations')}, ${at}, ${id('customers')}, ${id('payments')}, ${id('credits')}, 50);
    insert into credit_reconciliation_states (id, shop_id, customer_id, status, verified_by, verified_at)
      values (${id('credit_reconciliation_states')}, ${at}, ${id('customers')}, 'verified', ${manager}, now());
    insert into expenses (id, shop_id, category, amount, created_by)
      values (${id('expenses')}, ${at}, 'rent', 5000, ${staff});
    insert into cash_drawer (id, shop_id, business_date, opened_by, closed_by, reconciled_by)
      values (${id('cash_drawer')}, ${at}, current_date - ${n}, ${staff}, ${manager}, ${owner});
    insert into inventory_imports (id, shop_id, file_fingerprint, row_count, status, created_by)
      values (${id('inventory_imports')}, ${at}, 'file-${n}', 1, 'committed', ${owner});
    insert into audit_logs (id, shop_id, actor_id, action) values (${id('audit_logs')}, ${at}, ${staff}, 'test');`;
}

export async function seedFullShop(
  h: Harness,
  shop: 'a' | 'b',
  shopId: string,
  people: ShopPeople,
  sets: number,
): Promise<void> {
  await h.exec(onceSql(shop, shopId, people));
  await addSets(h, shop, shopId, people, 1, sets);
}

/** More of everything a shop has more than once: sets `from` up to and including `to`. */
export async function addSets(
  h: Harness,
  shop: 'a' | 'b',
  shopId: string,
  people: ShopPeople,
  from: number,
  to: number,
): Promise<void> {
  const each = Array.from({ length: to - from + 1 }, (_, index) => setSql(shop, shopId, people, from + index));
  await h.exec(each.join('\n'));
}

/** A row of `child` cannot be stored on the phone before the row of `parent` its `column` names. */
export interface PhoneLink {
  child: string;
  column: string;
  parent: string;
}

/**
 * The phone's OWN foreign keys, read from the database its shipped migrations
 * build. Never a list kept by hand: a link added to the app tomorrow is in here
 * the same day, and a pull that does not know it fails its tests.
 */
export function phoneLinks(): PhoneLink[] {
  const base = 'apps/mobile/db/migrations';
  const { entries } = JSON.parse(readFileSync(`${base}/meta/_journal.json`, 'utf8')) as { entries: { tag: string }[] };
  const phone = new DatabaseSync(':memory:');
  try {
    for (const { tag } of entries) phone.exec(readFileSync(`${base}/${tag}.sql`, 'utf8'));
    const tables = phone.prepare(`select name from sqlite_master where type = 'table' order by name`).all() as { name: string }[];
    return tables.flatMap(({ name }) =>
      (phone.prepare(`pragma foreign_key_list("${name}")`).all() as { from: string; table: string }[])
        .map((key) => ({ child: name, column: key.from, parent: key.table })));
  } finally {
    phone.close();
  }
}

export interface RowRef {
  table: string;
  id: string;
}

export function parentsFirst(rows: readonly RowRef[], links: readonly PhoneLink[]): RowRef[] {
  const order: string[] = [];
  const visit = (table: string): void => {
    if (order.includes(table)) return;
    for (const link of links) if (link.child === table) visit(link.parent);
    order.push(table);
  };
  for (const { table } of rows) visit(table);
  return [...rows].sort((left, right) => order.indexOf(left.table) - order.indexOf(right.table) || left.id.localeCompare(right.id));
}

const START = Date.parse('2026-01-01T00:00:00.000Z');
/** The moment the row at this place was changed, as changedInOrder() sets it. */
export const secondsIn = (seconds: number): string => new Date(START + seconds * 1000).toISOString();

/** Writes past the triggers: the stamp a row gets is the point of the pull tests. */
export async function untriggered(h: Harness, work: () => Promise<unknown>): Promise<void> {
  await h.exec('set session_replication_role = replica');
  try {
    await work();
  } finally {
    await h.exec('set session_replication_role = origin');
  }
}

/** Says when each row was last changed: in the order given, a second apart, `together` rows at the same moment. */
export async function changedInOrder(
  h: Harness,
  order: readonly RowRef[],
  { together = 1, from = 0 }: { together?: number; from?: number } = {},
): Promise<void> {
  const stamped = order.map((row, index) => ({ ...row, at: secondsIn(from + Math.floor(index / together)) }));
  await untriggered(h, async () => {
    for (const table of new Set(order.map((row) => row.table))) {
      const mine = stamped.filter((row) => row.table === table);
      await h.db.query(
        `update ${table} t set server_changed_at = v.at
           from unnest($1::uuid[], $2::timestamptz[]) v(id, at) where t.id = v.id`,
        [mine.map((row) => row.id), mine.map((row) => row.at)],
      );
    }
  });
}

/** A migration without its own begin and commit, for a test that applies it and takes it back. */
export const migrationBody = (name: string): string => migrationSql(name).replace(/^(begin|commit);\r?$/gm, '');

/** What a seller could read before migration 53: ROLLBACK.md's way back from it. */
export async function takeBack53(h: Harness): Promise<void> {
  const rule = /create or replace function sync_table_readable\([\s\S]*?\$fn\$;/
    .exec(migrationSql('20260907000000_h7_security_hardening.sql'))?.[0];
  if (!rule) throw new Error('the read rule is no longer in the H-7 migration');
  const seesStock = `auth_has_permission('inventory_view') or auth_has_permission('inventory_write')`;
  await h.exec(`
    ${rule.replace('sync_table_readable', 'public.sync_table_readable_pre_role_credit')}
    alter policy muthoy_read on public.medicines using (${seesStock});
    alter policy muthoy_read on public.batches using (${seesStock});`);
}

/** Does the work in a transaction and takes it back. */
export async function undone(h: Harness, work: () => Promise<void>): Promise<void> {
  await h.exec('begin');
  try {
    await work();
  } finally {
    await h.exec('rollback');
  }
}
