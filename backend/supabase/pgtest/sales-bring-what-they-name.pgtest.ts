import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  brokenLinks, catalog, EVERY_WAY, fullShopId, migrationBody, NAMED_BY, phoneLinks, readableBy as tablesOf, seedFullShop, sellAgain,
  switchOn, takeBack54, undone, untriggered, type FullShopTable, type PhoneLink, type PulledRow, type Switch,
} from './fullShop';
import {
  createHarness, MANAGER_A, OWNER_A, OWNER_B, ROLE_OWNER_A, ROLE_OWNER_B, seedShops, SHOP_A, SHOP_B, STAFF_A, type Harness,
} from './harness';

/**
 * Migration 54: whoever sees a sale gets the medicine, the batch and the
 * customer it names (founder, 2026-12-27: "#48 মার্জ করো, ৫৩ PROD-এ বসাও,
 * বাকিটা DEV-এ ঠিক করো").
 *
 * Everybody is sent the sales they may see: all of them with "Sales History",
 * otherwise those they rang up themselves. A phone cannot store a sale line
 * without its medicine and its batch, nor a sale on credit without its customer,
 * and those three lists are open only to who sells, sees the stock or keeps the
 * credit book. So somebody who looks back at the sales, or sold before and does
 * not any more, could not sign in on a new phone: 80 of the 256 ways to set the
 * eight switches.
 */

const MIGRATION_53 = '20261227010000_sellers_get_medicines.sql';
const MIGRATION_54 = '20261227020000_sales_bring_what_they_name.sql';

type Named = keyof typeof NAMED_BY;
const NAMED = Object.keys(NAMED_BY) as Named[];

/** Rang up sales 1 and 3; sale 2 is the owner's. */
const SOLD_BEFORE = STAFF_A;
const NEVER_SOLD = MANAGER_A;

interface Row extends PulledRow { updated_at: string }

/** The database of the describe that is running. */
let h: Harness;
/** The phone's foreign keys between two tables it pulls. */
let links: PhoneLink[];

const inA = (table: FullShopTable, n: number): string => fullShopId('a', table, n);
const idsOf = (rows: readonly PulledRow[], table: string): string[] =>
  rows.filter((row) => row.table_name === table).map((row) => row.row_id).sort();

async function pull(who: string, since?: Row): Promise<Row[]> {
  return h.all<Row>(
    `select table_name, row_id, updated_at::text, row_data
       from sync_pull_changes_b2($1, $2, $3::timestamptz, $4, $5::uuid, 500)`,
    [SHOP_A, who, since?.updated_at ?? null, since?.table_name ?? null, since?.row_id ?? null],
  );
}

const readableBy = (who: string): Promise<string[]> => tablesOf(h, SHOP_A, who);

async function openShop(through?: string): Promise<void> {
  h = await createHarness(through ? { through } : {});
  await seedShops(h);
  await seedFullShop(h, 'a', SHOP_A, { owner: OWNER_A, staff: STAFF_A, manager: OWNER_A, ownerRole: ROLE_OWNER_A }, 3);
  await seedFullShop(h, 'b', SHOP_B, { owner: OWNER_B, staff: OWNER_B, manager: OWNER_B, ownerRole: ROLE_OWNER_B }, 1);
  // On the shelf and in the book, but in no sale.
  await h.exec(`
    insert into medicines (id, shop_id, name) values ('${inA('medicines', 4)}', '${SHOP_A}', 'Never sold');
    insert into batches (id, shop_id, medicine_id, batch_no, purchase_price, sale_price)
      values ('${inA('batches', 4)}', '${SHOP_A}', '${inA('medicines', 4)}', 'B4', 100, 200);
    insert into customers (id, shop_id, name) values ('${inA('customers', 4)}', '${SHOP_A}', 'Never bought on credit');`);
  const pulled = await readableBy(OWNER_A);
  links = phoneLinks().filter((link) => pulled.includes(link.child) && pulled.includes(link.parent));
}

describe('whoever sees a sale', () => {
  interface Seen { name: string; open: string[]; rows: Row[] }
  /** What a new phone is sent, for all 256 ways, for somebody who sold before and somebody who never did. */
  const seen: Seen[] = [];

  beforeAll(async () => {
    await openShop();
    for (const [who, sold] of [[SOLD_BEFORE, 'sold before'], [NEVER_SOLD, 'never sold']] as const) {
      for (const on of EVERY_WAY) {
        await switchOn(h, who, ...on);
        seen.push({ name: `${sold}, ${on.join(' + ') || 'everything off'}`, open: await readableBy(who), rows: await pull(who) });
      }
    }
  }, 240_000);

  afterAll(async () => {
    await h?.close();
  });

  it('is sent every row their rows name, whatever is switched on', () => {
    expect(seen).toHaveLength(512);
    expect(seen.flatMap(({ name, rows }) => brokenLinks(rows, links).map((link) => `${name}: ${link}`))).toEqual([]);
  });

  it('gets, of a list they may not open, the rows their sales name and no other', () => {
    const wrong: string[] = [];
    let closed = 0;
    for (const { name, open, rows } of seen) {
      for (const table of NAMED.filter((candidate) => !open.includes(candidate))) {
        closed += 1;
        const [child, column] = NAMED_BY[table];
        const named = new Set(rows.filter((row) => row.table_name === child).map((row) => row.row_data[column] as string));
        if (idsOf(rows, table).join() !== [...named].sort().join()) wrong.push(`${name}: ${table}`);
      }
    }
    expect(wrong).toEqual([]);
    // Medicines and batches are closed 32 ways each, customers 64, for each of the two people.
    expect(closed).toBe(256);
  });

  it.each([
    ['who looks back at all the sales', NEVER_SOLD, ['sale_history'], [1, 2, 3]],
    ['who sold before', SOLD_BEFORE, [], [1, 3]],
    ['who never sold and may do nothing', NEVER_SOLD, [], []],
  ] as const)('gets just what their sales name: somebody %s', async (_what, who, on, sales) => {
    await switchOn(h, who, ...(on as readonly Switch[]));
    const rows = await pull(who);
    for (const table of [...NAMED, 'sales', 'sale_items'] as const) {
      expect(idsOf(rows, table), table).toEqual(sales.map((n) => inA(table, n)));
    }
  });

  it('still gets no other list that is closed to them', () => {
    const extra = seen.flatMap(({ name, open, rows }) => [...new Set(rows.map((row) => row.table_name))]
      .filter((table) => !open.includes(table) && !NAMED.includes(table as Named)).map((table) => `${name}: ${table}`));
    expect(extra).toEqual([]);
  });

  it('gets each such row the way the owner does', async () => {
    await switchOn(h, NEVER_SOLD, 'sale_history');
    const owners = new Map((await pull(OWNER_A)).map((row) => [row.row_id, row.row_data]));
    const mine = (await pull(NEVER_SOLD)).filter((row) => NAMED.includes(row.table_name as Named));
    expect(mine).toHaveLength(9);
    for (const row of mine) expect(row.row_data, row.table_name).toEqual(owners.get(row.row_id));
  });

  it('gets them with a new sale too, however long ago they were entered', async () => {
    await switchOn(h, NEVER_SOLD, 'sale_history');
    const last = (await pull(NEVER_SOLD)).at(-1);
    await undone(h, async () => {
      await sellAgain(h, 'a', SHOP_A, OWNER_A, { n: 4, of: 4 });
      const page = await pull(NEVER_SOLD, last);
      // What the sale names first; then the sale itself, because the last row is where the next page starts.
      expect(page.slice(0, 3).map((row) => row.row_id).sort()).toEqual(NAMED.map((table) => inA(table, 4)).sort());
      expect(page.slice(3).map((row) => row.row_id).sort()).toEqual([inA('sales', 4), inA('sale_items', 4)].sort());
      expect(await pull(NEVER_SOLD, page.at(-1))).toEqual([]);
    });
  });

  it('hears of a later change to one with the next sale that names it', async () => {
    await switchOn(h, NEVER_SOLD, 'sale_history');
    const last = (await pull(NEVER_SOLD)).at(-1);
    await undone(h, async () => {
      await h.exec(`
        update medicines set name = 'Another name' where id = '${inA('medicines', 1)}';
        update batches set sale_price = 250 where id = '${inA('batches', 1)}';
        update customers set name = 'Another name' where id = '${inA('customers', 1)}';`);
      expect(await pull(NEVER_SOLD, last)).toEqual([]);
      await sellAgain(h, 'a', SHOP_A, OWNER_A, { n: 4, of: 1 });
      const sent = new Map((await pull(NEVER_SOLD, last)).map((row) => [row.table_name, row.row_data]));
      expect(sent.get('medicines')).toMatchObject({ id: inA('medicines', 1), name: 'Another name' });
      expect(sent.get('batches')).toMatchObject({ id: inA('batches', 1), sale_price: 250 });
      expect(sent.get('customers')).toMatchObject({ id: inA('customers', 1), name: 'Another name' });
    });
  });

  /** Sale line 1, set by hand to name something the app would never write there. */
  const saleLineNames = (column: 'medicine_id' | 'batch_id', id: string): Promise<void> => untriggered(h, () =>
    h.exec(`update sale_items set ${column} = '${id}' where id = '${inA('sale_items', 1)}'`));

  it("gets the batch's own medicine as well, should the sale line name another one", async () => {
    await switchOn(h, SOLD_BEFORE);
    await undone(h, async () => {
      await saleLineNames('batch_id', inA('batches', 4));
      const rows = await pull(SOLD_BEFORE);
      expect(idsOf(rows, 'batches')).toEqual([inA('batches', 3), inA('batches', 4)]);
      expect(idsOf(rows, 'medicines')).toEqual([inA('medicines', 1), inA('medicines', 3), inA('medicines', 4)]);
    });
  });

  it('gets nothing of another pharmacy, even when a sale names it', async () => {
    await switchOn(h, SOLD_BEFORE);
    await undone(h, async () => {
      await saleLineNames('medicine_id', fullShopId('b', 'medicines', 1));
      await saleLineNames('batch_id', fullShopId('b', 'batches', 1));
      await untriggered(h, () => h.exec(
        `update sales set customer_id = '${fullShopId('b', 'customers', 1)}' where id = '${inA('sales', 1)}'`));
      const rows = await pull(SOLD_BEFORE);
      expect(idsOf(rows, 'sale_items')).toContain(inA('sale_items', 1));
      for (const table of NAMED) expect(idsOf(rows, table), table).toEqual([inA(table, 3)]);
    });
  });

  // Suspended with the plan: sync/_shared/auth.ts turns them away before the pull is asked.
  it.each([
    ['is not active any more', 'is_active = false'],
    ['was removed', 'is_deleted = true'],
  ])('gets nothing at all when their account %s', async (_what, change) => {
    await switchOn(h, SOLD_BEFORE);
    await undone(h, async () => {
      expect(idsOf(await pull(SOLD_BEFORE), 'medicines')).toHaveLength(2);
      await h.exec(`update users set ${change} where id = '${SOLD_BEFORE}'`);
      expect(await pull(SOLD_BEFORE)).toEqual([]);
    });
  });
});

/** On the database as migration 53 left it, so that no later migration gets in the way. */
describe('the migration itself', () => {
  const apply = (): Promise<void> => h.exec(migrationBody(MIGRATION_54));
  const PAGE = 'sync_pull_changes_b2_pre_role_credit';
  const SIGNATURE = '(uuid,uuid,timestamptz,text,uuid,integer)';

  beforeAll(() => openShop(MIGRATION_53), 180_000);

  afterAll(async () => {
    await h?.close();
  });

  it('changes one function, and a second time nothing', async () => {
    await undone(h, async () => {
      const before = await catalog(h);
      await apply();
      const after = await catalog(h);
      expect([...after.keys()]).toEqual([...before.keys()]);
      expect([...after].filter(([name, text]) => before.get(name) !== text).map(([name]) => name))
        .toEqual([expect.stringMatching(new RegExp(`^function ${PAGE}\\(`))]);
      await apply();
      expect(await catalog(h)).toEqual(after);
    });
  });

  it('adds rows for who has such a list closed, and leaves every other page as it was', async () => {
    const longer: Record<'new' | 'in use', string[]> = { new: [], 'in use': [] };
    const compare = (name: string, who: string, on: readonly Switch[]): Promise<void> => undone(h, async () => {
      await switchOn(h, SOLD_BEFORE, ...on);
      const all = await pull(who);
      // A phone that has nothing yet, and one that has all there was before the first sale.
      const rest = all.slice(all.findIndex((row) => row.table_name === 'sales'));
      const beforeRest = all.at(-rest.length - 1);
      await apply();
      for (const [phone, since, before] of [['new', undefined, all], ['in use', beforeRest, rest]] as const) {
        const after = await pull(who, since);
        // Beside what is added in front, the page is the one it was: its rows, their order, their times.
        expect(after.slice(after.length - before.length), `${name}, ${phone}`).toEqual(before);
        if (after.length > before.length) longer[phone].push(name);
      }
    });
    // The switches that open one of the three lists, or all the sales.
    const ways = EVERY_WAY.filter((on) => !on.some((key) => ['sale_return', 'credit_view', 'cash_management'].includes(key)));
    expect(ways).toHaveLength(32);
    const nameOf = (on: readonly Switch[]): string => on.join(' + ') || 'everything off';

    await compare('the owner', OWNER_A, []);
    for (const on of ways) await compare(nameOf(on), SOLD_BEFORE, on);

    const seesStock = (on: readonly Switch[]): boolean => on.includes('inventory_view') || on.includes('inventory_write');
    const closed = ways.filter((on) => !on.includes('sales') && !(seesStock(on) && on.includes('credit_management'))).map(nameOf);
    expect(longer).toEqual({ new: closed, 'in use': closed });
  }, 120_000);

  it('is taken back by what ROLLBACK.md says, to the letter, and can be put on again', async () => {
    await undone(h, async () => {
      const before = await catalog(h);
      await apply();
      const after = await catalog(h);
      await takeBack54(h);
      expect(await catalog(h)).toEqual(before);
      await apply();
      expect(await catalog(h)).toEqual(after);
    });
  });

  it('closes the function to the API, also when it had been opened', async () => {
    await undone(h, async () => {
      await h.exec(`grant execute on function public.${PAGE}${SIGNATURE} to anon, authenticated, service_role`);
      await apply();
      const callers = await h.all<{ caller: string }>(`
        select role || ': ' || p.proname as caller from unnest(array['anon', 'authenticated', 'service_role']) role, pg_proc p
          where p.proname like 'sync_pull_changes_b2%' and has_function_privilege(role, p.oid, 'execute')`);
      expect(callers).toEqual([{ caller: 'service_role: sync_pull_changes_b2' }]);
    });
  });

  it.each(['sync_pull_changes_b2', PAGE, 'sync_pull_changes_b2_pre_parents'].flatMap((name) => [
    { name, what: 'was changed', refusal: 'is a later or unknown version',
      change: `do $edit$ begin execute regexp_replace(pg_get_functiondef('public.${name}${SIGNATURE}'::regprocedure),
        'AS (\\$\\w*\\$)', E'AS \\\\1 -- a later change\\n'); end $edit$` },
    { name, what: 'runs as its caller', refusal: 'is missing, or its owner or security settings changed',
      change: `alter function public.${name}${SIGNATURE} security invoker` },
    { name, what: 'looks elsewhere', refusal: 'is missing, or its owner or security settings changed',
      change: `alter function public.${name}${SIGNATURE} reset search_path` },
  ]).flatMap((one) => ['the first time', 'a second time'].map((when) => ({ ...one, when }))))(
    'refuses $when when $name $what',
    async ({ name, change, refusal, when }) => {
      await undone(h, async () => {
        if (when === 'a second time') await apply();
        await h.exec(change);
        await expect(apply()).rejects.toThrow(`sales bring what they name: ${name} ${refusal}`);
      });
    },
  );

  it('refuses a database that migration 52 has not reached', async () => {
    await undone(h, async () => {
      await h.exec(`
        drop function public.${PAGE}${SIGNATURE};
        alter function public.sync_pull_changes_b2_pre_parents${SIGNATURE} rename to ${PAGE};`);
      await expect(apply()).rejects.toThrow(`sales bring what they name: ${PAGE} is a later or unknown version`);
    });
  });
});
