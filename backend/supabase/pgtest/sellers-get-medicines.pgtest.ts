import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fullShopId, migrationBody, phoneLinks, seedFullShop, takeBack53, undone, type PhoneLink,
} from './fullShop';
import {
  claimsFor, createHarness, MANAGER_A, migrationSql, OWNER_A, ROLE_OWNER_A, seedShops, SHOP_A, STAFF_A, type Harness,
} from './harness';

/**
 * Migration 53: whoever sells gets the medicines and the batches on their
 * phone, also with "View Stock" switched off (founder, 2026-12-27: "#47 মার্জ
 * করো, বসাও, ঠিক করো").
 *
 * Their own sale lines, the stock movements, the promotions and the held sales
 * were sent all along, and each of those names a medicine or a batch. A phone's
 * foreign keys refuse a row without the one it names: a new phone could not sign
 * in, and a phone in use stopped at the first medicine it did not know.
 *
 * Eight switches decide what a phone is sent, and an owner can set them any way
 * they like. All 256 ways are tried here. What the phone insists on is read from
 * the app's own database.
 */

const MIGRATION_52 = '20261227000000_sync_pull_sends_parents.sql';
const MIGRATION_53 = '20261227010000_sellers_get_medicines.sql';
const SWITCHES = [
  'sales', 'sale_return', 'sale_history', 'inventory_view', 'inventory_write',
  'credit_view', 'credit_management', 'cash_management',
] as const;
type Switch = (typeof SWITCHES)[number];
const EVERY_WAY: Switch[][] = Array.from({ length: 2 ** SWITCHES.length }, (_, way) =>
  SWITCHES.filter((_key, bit) => (way >> bit) % 2 === 1));
const STOCK = ['batches', 'medicines'];

/** The database of the describe that is running. */
let h: Harness;

/** The cashier's own switches, all eight off. */
async function seedSwitches(): Promise<void> {
  await h.db.query(
    `insert into user_permissions (id, shop_id, user_id, key, allowed)
       select gen_random_uuid(), $1, $2, key, false from unnest($3::text[]) key`, [SHOP_A, STAFF_A, [...SWITCHES]],
  );
}

/** What the owner does on the cashier's page: these on, all the others off. */
async function switchOn(...on: Switch[]): Promise<void> {
  await h.db.query('update user_permissions set allowed = (key = any($1::text[])) where user_id = $2', [on, STAFF_A]);
}

async function readableBy(who: string): Promise<string[]> {
  return (await h.one<{ tables: string[] }>('select sync_readable_tables($1, $2) as tables', [SHOP_A, who])).tables;
}

describe('whoever sells', () => {
  interface Row { table_name: string; row_id: string; row_data: Record<string, unknown> }
  /** The phone's foreign keys between two tables it pulls. */
  let links: PhoneLink[];

  const pull = (who: string): Promise<Row[]> => h.all<Row>(
    'select table_name, row_id, row_data from sync_pull_changes_b2($1, $2, null, null, null, null)', [SHOP_A, who],
  );

  /** Links of the rows sent whose other end was not sent. */
  function missing(rows: Row[]): string[] {
    const sent = new Set(rows.map((row) => `${row.table_name} ${row.row_id}`));
    const names = (row: Row, link: PhoneLink): unknown => (row.table_name === link.child ? row.row_data[link.column] : null);
    return links
      .filter((link) => rows.some((row) => typeof names(row, link) === 'string' && !sent.has(`${link.parent} ${names(row, link)}`)))
      .map((link) => `${link.child}.${link.column}`);
  }

  beforeAll(async () => {
    h = await createHarness();
    await seedShops(h);
    await seedFullShop(h, 'a', SHOP_A, { owner: OWNER_A, staff: STAFF_A, manager: MANAGER_A, ownerRole: ROLE_OWNER_A }, 2);
    await seedSwitches();
    const pulled = await readableBy(OWNER_A);
    links = phoneLinks().filter((link) => pulled.includes(link.child) && pulled.includes(link.parent));
  }, 180_000);

  afterAll(async () => {
    await h?.close();
  });

  it('is sent rows that name a medicine or a batch with every stock switch off', async () => {
    await switchOn('sales');
    const sent = new Set((await pull(STAFF_A)).map((row) => row.table_name));
    expect(links.filter((link) => STOCK.includes(link.parent) && sent.has(link.child)).map((link) => `${link.child}.${link.column}`))
      .toEqual(expect.arrayContaining([
        'sale_items.medicine_id', 'sale_items.batch_id', 'inventory_movements.batch_id', 'batch_promotions.batch_id',
        'sale_draft_items.medicine_id',
      ]));
  });

  it('is sent every row those rows name, whatever else is switched off', async () => {
    const broken: string[] = [];
    for (const on of EVERY_WAY.filter((way) => way.includes('sales'))) {
      await switchOn(...on);
      broken.push(...missing(await pull(STAFF_A)).map((link) => `${on.join(' + ')}: ${link}`));
    }
    expect(broken).toEqual([]);
  }, 180_000);

  it('gets every medicine and every batch, just as the owner does', async () => {
    await switchOn('sales');
    const stock = async (who: string): Promise<Row[]> => (await pull(who)).filter((row) => STOCK.includes(row.table_name));
    const owners = await stock(OWNER_A);
    expect(owners).toHaveLength(4);
    expect(await stock(STAFF_A)).toEqual(owners);
  });

  it('still gets nothing of what the shop buys, spends and imports', async () => {
    await switchOn('sales');
    const sells = await readableBy(STAFF_A);
    expect((await readableBy(OWNER_A)).filter((table) => !sells.includes(table))).toEqual([
      'audit_logs', 'credit_payment_allocations', 'expenses', 'inventory_imports', 'payments',
      'purchase_items', 'purchase_returns', 'purchases', 'suppliers',
    ]);
  });

  it('may read a medicine and a batch, not change them', async () => {
    // What the sync function asks before it stores a row a phone sends.
    const mayStore = async (table: 'medicines' | 'batches'): Promise<boolean> => (await h.one<{ allowed: boolean }>(
      `select sync_row_permitted($1, $2, to_jsonb(t.*)) as allowed from ${table} t where id = $3`,
      [STAFF_A, table, fullShopId('a', table, 1)],
    )).allowed;
    for (const [table, column] of [['medicines', 'name'], ['batches', 'batch_no']] as const) {
      await switchOn('sales');
      const claims = await claimsFor(h, STAFF_A);
      expect(await h.as('authenticated', claims, () => h.all(`select id from ${table}`)), table).toHaveLength(2);
      expect(await h.as('authenticated', claims, () => h.all(`update ${table} set ${column} = 'x' returning id`)), table).toEqual([]);
      expect(await mayStore(table), table).toBe(false);
      await switchOn('inventory_write');
      expect(await mayStore(table), table).toBe(true);
    }
  });

  it.each([
    ['is not active any more', 'is_active = false'],
    ['was removed', 'is_deleted = true'],
    ['is suspended with the plan', 'plan_suspended_at = now()'],
  ])('gets neither when their account %s', async (_what, change) => {
    await switchOn('sales');
    const claims = await claimsFor(h, STAFF_A);
    /** Both halves of the rule: what the pull asks, and what a direct read shows. */
    const open = async (): Promise<string[]> => {
      const ways: string[] = [];
      for (const table of STOCK) {
        const { allowed } = await h.one<{ allowed: boolean }>('select sync_table_readable($1, $2) as allowed', [STAFF_A, table]);
        if (allowed) ways.push(`pull ${table}`);
        const seen = await h.as('authenticated', claims, () => h.all(`select id from ${table}`));
        if (seen.length > 0) ways.push(`read ${table}`);
      }
      return ways;
    };
    await undone(h, async () => {
      expect(await open()).toEqual(['pull batches', 'read batches', 'pull medicines', 'read medicines']);
      await h.exec(`update users set ${change} where id = '${STAFF_A}'`);
      expect(await open()).toEqual([]);
    });
  });
});

/** On the database as migration 52 left it, so that no later migration gets in the way. */
describe('the migration itself', () => {
  const apply = (): Promise<void> => h.exec(migrationBody(MIGRATION_53));
  const RULE = 'sync_table_readable_pre_role_credit(uuid,text)';

  /** The functions, policies, triggers, tables and views, and who may use each table, column and function. */
  async function catalog(): Promise<Map<string, string>> {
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

  beforeAll(async () => {
    h = await createHarness({ through: MIGRATION_52 });
    await seedShops(h);
    await seedSwitches();
  }, 180_000);

  afterAll(async () => {
    await h?.close();
  });

  it('changes one rule and two policies, a second time nothing, and does not keep the shops waiting', async () => {
    await undone(h, async () => {
      const before = await catalog();
      await apply();
      const after = await catalog();
      expect([...after.keys()]).toEqual([...before.keys()]);
      expect([...after].filter(([name, text]) => before.get(name) !== text).map(([name]) => name).sort())
        .toEqual([`function ${RULE}`, 'policy batches.muthoy_read', 'policy medicines.muthoy_read']);
      await apply();
      expect(await catalog()).toEqual(after);
      expect(await h.one(`select current_setting('lock_timeout') as patience`)).toEqual({ patience: '5s' });
    });
    // "set local" outside the migration's own transaction would do nothing.
    expect(migrationSql(MIGRATION_53)).toMatch(/^begin;\n((--.*)?\n)*set local lock_timeout = '5s';$/m);
  });

  it('gives two tables more to those who sell without stock rights, and nobody else anything', async () => {
    const everyone = async (): Promise<Map<string, string[]>> => {
      const tables = new Map([['the owner', await readableBy(OWNER_A)], ['a colleague', await readableBy(MANAGER_A)]]);
      for (const on of EVERY_WAY) {
        await switchOn(...on);
        tables.set(on.join(' + ') || 'everything off', await readableBy(STAFF_A));
      }
      return tables;
    };
    await undone(h, async () => {
      const before = await everyone();
      await apply();
      const after = await everyone();
      expect(after.size).toBe(258);
      const changed = [...after].filter(([who, tables]) => tables.join() !== before.get(who)!.join());
      expect(changed.map(([who]) => who)).toEqual(EVERY_WAY
        .filter((on) => on.includes('sales') && !on.includes('inventory_view') && !on.includes('inventory_write'))
        .map((on) => on.join(' + ')));
      for (const [who, tables] of changed) expect(tables, who).toEqual([...before.get(who)!, ...STOCK].sort());
    });
  }, 180_000);

  it('is taken back by what ROLLBACK.md says, to the letter, and can be put on again', async () => {
    await undone(h, async () => {
      const before = await catalog();
      await apply();
      const after = await catalog();
      await takeBack53(h);
      expect(await catalog()).toEqual(before);
      await apply();
      expect(await catalog()).toEqual(after);
    });
  });

  it('closes the inner rule to the API, also when it had been opened, and leaves the outer one to the server', async () => {
    await undone(h, async () => {
      await h.exec(`grant execute on function public.${RULE} to anon, authenticated, service_role`);
      await apply();
      const callers = await h.all<{ caller: string }>(`
        select role || ': ' || rule as caller from unnest(array['anon', 'authenticated', 'service_role']) role,
          unnest(array['sync_table_readable(uuid,text)', '${RULE}']) rule where has_function_privilege(role, rule, 'execute')`);
      expect(callers).toEqual([{ caller: 'service_role: sync_table_readable(uuid,text)' }]);
    });
  });

  const edited = (rule: string): string => `
    do $edit$ begin
      execute regexp_replace(pg_get_functiondef('public.${rule}'::regprocedure), 'AS (\\$\\w*\\$)', E'AS \\\\1 -- a later change\\n');
    end $edit$`;
  const SEES_STOCK = `auth_has_permission('inventory_view') or auth_has_permission('inventory_write')`;
  const UNKNOWN = 'is a later or unknown version';
  const NOT_AS_MADE = 'is missing, or its owner or security settings changed';
  it.each([
    ['the outer rule was changed', edited('sync_table_readable(uuid,text)'), `sync_table_readable ${UNKNOWN}`],
    ['the inner rule was changed', edited(RULE), `sync_table_readable_pre_role_credit ${UNKNOWN}`],
    ['the inner rule runs as its caller', `alter function ${RULE} security invoker`, `sync_table_readable_pre_role_credit ${NOT_AS_MADE}`],
    ['the outer rule looks elsewhere', 'alter function sync_table_readable(uuid,text) reset search_path', `sync_table_readable ${NOT_AS_MADE}`],
    ['a policy was changed', 'alter policy muthoy_read on medicines using (auth_is_owner())', `medicines ${UNKNOWN}`],
    ['a policy asks nothing', 'drop policy muthoy_read on batches; create policy muthoy_read on batches as restrictive for select', `batches ${UNKNOWN}`],
    ['a policy is gone', 'drop policy muthoy_read on medicines', `medicines ${NOT_AS_MADE}`],
    ['a policy opens instead of narrowing', `drop policy muthoy_read on batches; create policy muthoy_read on batches for select using (${SEES_STOCK})`, `batches ${NOT_AS_MADE}`],
    ['a policy is for one role only', 'alter policy muthoy_read on medicines to service_role', `medicines ${NOT_AS_MADE}`],
    ['row security is off', 'alter table batches disable row level security', `batches ${NOT_AS_MADE}`],
  ].flatMap(([what, change, refusal]) => ['the first time', 'a second time'].map((when) => ({ what, change, refusal, when }))))(
    'refuses $when when $what',
    async ({ change, refusal, when }) => {
      await undone(h, async () => {
        if (when === 'a second time') await apply();
        await h.exec(change!);
        await expect(apply()).rejects.toThrow(`sellers get medicines: ${refusal}`);
      });
    },
  );

  it.each([
    ['the rule without the policies', (sql: string) => sql.replace(/^alter policy [\s\S]*?;$/gm, '')],
    ['the policies without the rule', (sql: string) => sql.replace(/^create or replace function [\s\S]*?^\$fn\$;$/m, '')],
  ])('refuses to go on from %s', async (_what, half) => {
    await undone(h, async () => {
      const whole = migrationBody(MIGRATION_53);
      expect(half(whole).length).toBeLessThan(whole.length);
      await h.exec(half(whole));
      await expect(apply()).rejects.toThrow(`sellers get medicines: medicines ${UNKNOWN}`);
    });
  });
});
