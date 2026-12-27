import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  catalog, EVERY_WAY, fullShopId, migrationBody, readableBy as tablesOf, seedFullShop, switchOn as switchOnFor, takeBack55,
  undone, type PulledRow, type Switch,
} from './fullShop';
import {
  claimsFor, createHarness, MANAGER_A, migrationSql, OWNER_A, ROLE_OWNER_A, seedShops, SHOP_A, STAFF_A, type Harness,
} from './harness';

/**
 * Migration 55: whoever may view the credit book gets it on their phone
 * (founder, 2026-12-27: "৳0 আর ব্যাচ নম্বরের ভুল DEV-এ ঠিক করো").
 *
 * "View Credit" opens the app's credit page, and the page adds up the credits on
 * the phone. Those were sent only to who sells or collects dues, so somebody with
 * "View Credit" alone was shown every customer at ৳0, whatever they owed.
 */

const MIGRATION_54 = '20261227020000_sales_bring_what_they_name.sql';
const MIGRATION_55 = '20261227030000_credit_viewers_get_credits.sql';
const BOOK = ['credits', 'customers'];

/** The database of the describe that is running. */
let h: Harness;

const switchOn = (...on: Switch[]): Promise<void> => switchOnFor(h, STAFF_A, ...on);

const readableBy = (who: string): Promise<string[]> => tablesOf(h, SHOP_A, who);

const openShop = async (through?: string): Promise<void> => {
  h = await createHarness(through ? { through } : {});
  await seedShops(h);
  await seedFullShop(h, 'a', SHOP_A, { owner: OWNER_A, staff: STAFF_A, manager: MANAGER_A, ownerRole: ROLE_OWNER_A }, 3);
};

describe('whoever may view the credit book', () => {
  const pull = (who: string): Promise<PulledRow[]> => h.all<PulledRow>(
    'select table_name, row_id, row_data from sync_pull_changes_b2($1, $2, null, null, null, null)', [SHOP_A, who],
  );
  /** The customers and what each of them owes. From which sale a debt is may stay unsaid. */
  const book = async (who: string): Promise<PulledRow[]> => (await pull(who)).filter((row) => BOOK.includes(row.table_name))
    .map((row) => ({ ...row, row_data: { ...row.row_data, sale_id: null } }));

  beforeAll(() => openShop(), 180_000);

  afterAll(async () => {
    await h?.close();
  });

  it('gets every customer and what each of them owes, just as the owner does', async () => {
    const owners = await book(OWNER_A);
    expect(owners).toHaveLength(6);
    const other: string[] = [];
    for (const on of EVERY_WAY.filter((way) => way.includes('credit_view'))) {
      await switchOn(...on);
      if (JSON.stringify(await book(STAFF_A)) !== JSON.stringify(owners)) other.push(on.join(' + '));
    }
    expect(other).toEqual([]);
  }, 60_000);

  it('is told from which sale a debt is only when they may see that sale', async () => {
    await switchOn('credit_view');
    const rows = await pull(STAFF_A);
    const sale = (n: number): string => fullShopId('a', 'sales', n);
    // Sale 2 is the owner's.
    expect(rows.filter((row) => row.table_name === 'sales').map((row) => row.row_id).sort()).toEqual([sale(1), sale(3)]);
    expect(rows.filter((row) => row.table_name === 'credits').map((row) => row.row_data.sale_id).sort()).toEqual([sale(1), sale(3), null].sort());
  });

  it('still gets nothing of the stock, the cash and what the shop buys', async () => {
    await switchOn('credit_view');
    const views = await readableBy(STAFF_A);
    expect((await readableBy(OWNER_A)).filter((table) => !views.includes(table))).toEqual([
      'audit_logs', 'batch_promotions', 'batches', 'cash_drawer', 'credit_payment_allocations', 'expenses', 'inventory_imports',
      'inventory_movements', 'medicines', 'payments', 'purchase_items', 'purchase_returns', 'purchases', 'sale_draft_items',
      'sale_drafts', 'suppliers',
    ]);
  });

  it('may read a customer and a credit, not change them', async () => {
    // What the sync function asks before it stores a row a phone sends.
    const mayStore = async (table: 'customers' | 'credits'): Promise<boolean> => (await h.one<{ allowed: boolean }>(
      `select sync_row_permitted($1, $2, to_jsonb(t.*)) as allowed from ${table} t where id = $3`,
      [STAFF_A, table, fullShopId('a', table, 1)],
    )).allowed;
    await switchOn('credit_view');
    const claims = await claimsFor(h, STAFF_A);
    const directly = (sql: string): Promise<unknown[]> => h.as('authenticated', claims, () => h.all(sql));
    for (const table of ['customers', 'credits'] as const) {
      expect(await directly(`select id from ${table}`), table).toHaveLength(3);
      expect(await mayStore(table), table).toBe(false);
    }
    expect(await directly(`update customers set name = 'x' returning id`)).toEqual([]);
    // Nobody writes a credit directly, not even the owner.
    await expect(directly('update credits set balance = 0 returning id')).rejects.toThrow('permission denied for table credits');

    await switchOn('credit_management');
    for (const table of ['customers', 'credits'] as const) expect(await mayStore(table), table).toBe(true);
  });

  it.each([
    ['is not active any more', 'is_active = false'],
    ['was removed', 'is_deleted = true'],
    ['is suspended with the plan', 'plan_suspended_at = now()'],
  ])('gets neither when their account %s', async (_what, change) => {
    await switchOn('credit_view');
    const claims = await claimsFor(h, STAFF_A);
    /** Both halves of the rule: what the pull asks, and what a direct read shows. */
    const open = async (): Promise<string[]> => {
      const ways: string[] = [];
      for (const table of BOOK) {
        const { allowed } = await h.one<{ allowed: boolean }>('select sync_table_readable($1, $2) as allowed', [STAFF_A, table]);
        if (allowed) ways.push(`pull ${table}`);
        const seen = await h.as('authenticated', claims, () => h.all(`select id from ${table}`));
        if (seen.length > 0) ways.push(`read ${table}`);
      }
      return ways;
    };
    await undone(h, async () => {
      expect(await open()).toEqual(['pull credits', 'read credits', 'pull customers', 'read customers']);
      await h.exec(`update users set ${change} where id = '${STAFF_A}'`);
      expect(await open()).toEqual([]);
    });
  });
});

/** On the database as migration 54 left it, so that no later migration gets in the way. */
describe('the migration itself', () => {
  const apply = (): Promise<void> => h.exec(migrationBody(MIGRATION_55));
  const RULE = 'sync_table_readable_pre_role_credit(uuid,text)';

  beforeAll(() => openShop(MIGRATION_54), 180_000);

  afterAll(async () => {
    await h?.close();
  });

  it('changes one rule and two policies, a second time nothing, and does not keep the shops waiting', async () => {
    await undone(h, async () => {
      const before = await catalog(h);
      await apply();
      const after = await catalog(h);
      expect([...after.keys()]).toEqual([...before.keys()]);
      expect([...after].filter(([name, text]) => before.get(name) !== text).map(([name]) => name).sort())
        .toEqual([`function ${RULE}`, 'policy credits.muthoy_read', 'policy customers.muthoy_read']);
      await apply();
      expect(await catalog(h)).toEqual(after);
      expect(await h.one(`select current_setting('lock_timeout') as patience`)).toEqual({ patience: '5s' });
    });
    // "set local" outside the migration's own transaction would do nothing.
    expect(migrationSql(MIGRATION_55)).toMatch(/^begin;\n((--.*)?\n)*set local lock_timeout = '5s';$/m);
  });

  it('gives the book to those who view it without selling or collecting, and nobody else anything', async () => {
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
        .filter((on) => on.includes('credit_view') && !on.includes('sales') && !on.includes('credit_management'))
        .map((on) => on.join(' + ')));
      for (const [who, tables] of changed) {
        // Two more were already open to "View Credit" and waited for these: the check of a customer's
        // balance, and which payment cleared which debt, for who may see payments at all.
        const waited = tables.includes('payments') ? ['credit_payment_allocations'] : [];
        expect(tables, who).toEqual([...before.get(who)!, ...BOOK, 'credit_reconciliation_states', ...waited].sort());
      }
    });
  }, 180_000);

  it('is taken back by what ROLLBACK.md says, to the letter, and can be put on again', async () => {
    await undone(h, async () => {
      const before = await catalog(h);
      await apply();
      const after = await catalog(h);
      await takeBack55(h);
      expect(await catalog(h)).toEqual(before);
      await apply();
      expect(await catalog(h)).toEqual(after);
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
  const SELLS_OR_COLLECTS = `auth_has_permission('sales') or auth_has_permission('credit_management')`;
  const UNKNOWN = 'is a later or unknown version';
  const NOT_AS_MADE = 'is missing, or its owner or security settings changed';
  it.each([
    ['the outer rule was changed', edited('sync_table_readable(uuid,text)'), `sync_table_readable ${UNKNOWN}`],
    ['the inner rule was changed', edited(RULE), `sync_table_readable_pre_role_credit ${UNKNOWN}`],
    ['the inner rule runs as its caller', `alter function ${RULE} security invoker`, `sync_table_readable_pre_role_credit ${NOT_AS_MADE}`],
    ['the outer rule looks elsewhere', 'alter function sync_table_readable(uuid,text) reset search_path', `sync_table_readable ${NOT_AS_MADE}`],
    ['a policy was changed', 'alter policy muthoy_read on customers using (auth_is_owner())', `customers ${UNKNOWN}`],
    ['a policy asks nothing', 'drop policy muthoy_read on credits; create policy muthoy_read on credits as restrictive for select', `credits ${UNKNOWN}`],
    ['a policy is gone', 'drop policy muthoy_read on customers', `customers ${NOT_AS_MADE}`],
    ['a policy opens instead of narrowing', `drop policy muthoy_read on credits; create policy muthoy_read on credits for select using (${SELLS_OR_COLLECTS})`, `credits ${NOT_AS_MADE}`],
    ['a policy is for one role only', 'alter policy muthoy_read on customers to service_role', `customers ${NOT_AS_MADE}`],
    ['row security is off', 'alter table credits disable row level security', `credits ${NOT_AS_MADE}`],
  ].flatMap(([what, change, refusal]) => ['the first time', 'a second time'].map((when) => ({ what, change, refusal, when }))))(
    'refuses $when when $what',
    async ({ change, refusal, when }) => {
      await undone(h, async () => {
        if (when === 'a second time') await apply();
        await h.exec(change!);
        await expect(apply()).rejects.toThrow(`credit viewers get credits: ${refusal}`);
      });
    },
  );

  it.each([
    ['the rule without the policies', (sql: string) => sql.replace(/^alter policy [\s\S]*?;$/gm, '')],
    ['the policies without the rule', (sql: string) => sql.replace(/^create or replace function [\s\S]*?^\$fn\$;$/m, '')],
  ])('refuses to go on from %s', async (_what, half) => {
    await undone(h, async () => {
      const whole = migrationBody(MIGRATION_55);
      expect(half(whole).length).toBeLessThan(whole.length);
      await h.exec(half(whole));
      await expect(apply()).rejects.toThrow(`credit viewers get credits: customers ${UNKNOWN}`);
    });
  });
});
