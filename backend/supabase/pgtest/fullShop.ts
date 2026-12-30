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

/** Sale `n`, on credit, by this person: of the medicine, the batch and the customer of set `of`. */
function saleSql(shop: 'a' | 'b', shopId: string, seller: string, n: number, of: number): string {
  const id = (table: FullShopTable, set: number) => `'${fullShopId(shop, table, set)}'`;
  return `
    insert into sales (id, shop_id, invoice_no, business_date, subtotal, total, paid, credit_amount, payment_type, customer_id, staff_id)
      values (${id('sales', n)}, '${shopId}', 'S-${n}', current_date, 100, 100, 0, 100, 'credit', ${id('customers', of)}, '${seller}');
    insert into sale_items (id, shop_id, sale_id, medicine_id, batch_id, qty, unit_price, line_total, cogs)
      values (${id('sale_items', n)}, '${shopId}', ${id('sales', n)}, ${id('medicines', of)}, ${id('batches', of)}, 1, 100, 100, 50);`;
}

/** One of everything else: set `n`, its rows pointing at each other. */
function setSql(shop: 'a' | 'b', shopId: string, people: ShopPeople, n: number): string {
  const id = (table: FullShopTable) => `'${fullShopId(shop, table, n)}'`;
  const at = `'${shopId}'`;
  const [owner, staff, manager] = [people.owner, people.staff, people.manager].map((person) => `'${person}'`);
  // Odd sales are the cashier's, even ones the owner's: sale history is row by row.
  const sellerId = n % 2 === 1 ? people.staff : people.owner;
  const seller = `'${sellerId}'`;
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
    ${saleSql(shop, shopId, sellerId, n, n)}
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

/** Something of set `of` is sold once more, by this person: sale `n`. */
export async function sellAgain(
  h: Harness,
  shop: 'a' | 'b',
  shopId: string,
  seller: string,
  { n, of }: { n: number; of: number },
): Promise<void> {
  await h.exec(saleSql(shop, shopId, seller, n, of));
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

/** A row the way the pull sends it. */
export interface PulledRow {
  table_name: string;
  row_id: string;
  row_data: Record<string, unknown>;
}

/** Links of these rows whose other end is not among them: a new phone could not store them. */
export function brokenLinks(rows: readonly PulledRow[], links: readonly PhoneLink[]): string[] {
  const sent = new Set(rows.map((row) => `${row.table_name} ${row.row_id}`));
  const names = (row: PulledRow, link: PhoneLink): unknown => (row.table_name === link.child ? row.row_data[link.column] : null);
  return links
    .filter((link) => rows.some((row) => typeof names(row, link) === 'string' && !sent.has(`${link.parent} ${names(row, link)}`)))
    .map((link) => `${link.child}.${link.column}`);
}

/** What a sale names, and by which column of which row. */
export const NAMED_BY = {
  medicines: ['sale_items', 'medicine_id'], batches: ['sale_items', 'batch_id'], customers: ['sales', 'customer_id'],
} as const;

/** The tables the pull sends this person, as the server says it to their phone. */
export async function readableBy(h: Harness, shopId: string, who: string): Promise<string[]> {
  return (await h.one<{ tables: string[] }>('select sync_readable_tables($1, $2) as tables', [shopId, who])).tables;
}

/** The switches on a person's page that decide what their phone is sent, by the server's names. */
export const SWITCHES = [
  'sales', 'sale_return', 'sale_history', 'inventory_view', 'inventory_write',
  'credit_view', 'credit_management', 'cash_management',
] as const;
export type Switch = (typeof SWITCHES)[number];
/** An owner can set them any way they like. */
export const EVERY_WAY: readonly (readonly Switch[])[] = Array.from({ length: 2 ** SWITCHES.length }, (_, way) =>
  SWITCHES.filter((_key, bit) => (way >> bit) % 2 === 1));

/** What the owner does on this person's page: these on, all the others off. */
export async function switchOn(h: Harness, who: string, ...on: Switch[]): Promise<void> {
  await h.db.query(
    `insert into user_permissions (id, shop_id, user_id, key, allowed)
       select gen_random_uuid(), u.shop_id, u.id, key, key = any($2::text[])
         from users u, unnest($3::text[]) key where u.id = $1
     on conflict (user_id, key) do update set allowed = excluded.allowed`, [who, on, [...SWITCHES]],
  );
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

/** The functions, policies, triggers, tables and views, and who may use each table, column and function. */
export async function catalog(h: Harness): Promise<Map<string, string>> {
  const rows = await h.all<{ name: string; text: string }>(`
    select 'function ' || p.oid::regprocedure::text as name, concat_ws(' ', pg_get_functiondef(p.oid), p.proacl::text, p.proowner) as text
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
    union all
    select 'policy ' || o.polrelid::regclass || '.' || o.polname, concat_ws(' ', o.polcmd, o.polpermissive, o.polroles::text,
        pg_get_expr(o.polqual, o.polrelid), pg_get_expr(o.polwithcheck, o.polrelid)) from pg_policy o
    union all
    select 'table ' || c.oid::regclass, concat_ws(' ', c.relrowsecurity, c.relforcerowsecurity, c.relacl::text,
        (select string_agg(a.attname || a.attacl::text, ' ' order by a.attnum) from pg_attribute a where a.attrelid = c.oid))
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
    union all
    select 'trigger ' || t.oid || ' ' || t.tgname, pg_get_triggerdef(t.oid) from pg_trigger t where not t.tgisinternal
    order by 1`);
  return new Map(rows.map((row) => [row.name, row.text]));
}

/** A function the way a migration makes it. */
function functionIn(migration: string, name: string): string {
  const sql = migrationSql(migration);
  const from = sql.indexOf(`create or replace function ${name}(`);
  const to = sql.indexOf('$fn$;', from);
  if (from < 0 || to < 0) throw new Error(`${name} is no longer in ${migration}`);
  return sql.slice(from, to + '$fn$;'.length);
}

const ROW_ARGUMENTS = '(text, text, jsonb, uuid, uuid, text)';
const OPERATION_ARGUMENTS = '(uuid, uuid, text, uuid, text, jsonb)';

/** What becomes of a cash drawer that a phone sends, before migration 57: ROLLBACK.md's way back from it. */
export async function takeBack57(h: Harness): Promise<void> {
  await h.exec(`
    drop function public.sync_apply_operation${OPERATION_ARGUMENTS};
    alter function public.sync_apply_operation_pre_one_drawer${OPERATION_ARGUMENTS} rename to sync_apply_operation;
    grant execute on function public.sync_apply_operation${OPERATION_ARGUMENTS} to service_role;
    drop function public.sync_apply_row${ROW_ARGUMENTS};
    alter function public.sync_apply_row_pre_one_drawer${ROW_ARGUMENTS} rename to sync_apply_row;
    grant execute on function public.sync_apply_row${ROW_ARGUMENTS} to service_role;
    drop function public.retire_cash_drawer(uuid, public.cash_drawer);
    drop function public.cash_drawer_expected(uuid, date, bigint);
    drop function public.cash_drawer_for(uuid, jsonb);`);
}

const PULL_ARGUMENTS = '(uuid, uuid, timestamptz, text, uuid, integer)';

/** The pull, and the batches, before migration 56: ROLLBACK.md's way back from it. */
export async function takeBack56(h: Harness): Promise<void> {
  await h.exec(`
    set local lock_timeout = '5s';
    drop function public.sync_pull_changes_b2_pre_role_credit${PULL_ARGUMENTS};
    alter function public.sync_pull_changes_b2_pre_reused_numbers${PULL_ARGUMENTS}
      rename to sync_pull_changes_b2_pre_role_credit;
    drop trigger batches_number_corrected on public.batches;
    drop function public.batch_number_corrected();
    drop table public.batch_former_numbers;`);
}

/** What a credit viewer could read before migration 55: ROLLBACK.md's way back from it. */
export async function takeBack55(h: Harness): Promise<void> {
  const sellsOrCollects = `auth_has_permission('sales') or auth_has_permission('credit_management')`;
  await h.exec(`
    ${functionIn('20261227010000_sellers_get_medicines.sql', 'public.sync_table_readable_pre_role_credit')}
    alter policy muthoy_read on public.customers using (${sellsOrCollects});
    alter policy muthoy_read on public.credits using (${sellsOrCollects});`);
}

/** The page of the pull before migration 54: ROLLBACK.md's way back from it. Take 56 back first. */
export async function takeBack54(h: Harness): Promise<void> {
  await h.exec(functionIn('20261227000000_sync_pull_sends_parents.sql', 'public.sync_pull_changes_b2_pre_role_credit'));
}

/** What a seller could read before migration 53: ROLLBACK.md's way back from it. Take 56, 55 and 54 back first. */
export async function takeBack53(h: Harness): Promise<void> {
  const rule = functionIn('20260907000000_h7_security_hardening.sql', 'sync_table_readable');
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
