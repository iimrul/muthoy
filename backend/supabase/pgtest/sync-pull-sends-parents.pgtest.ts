import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  changedInOrder, fullShopId, migrationBody, parentsFirst, phoneLinks, readableBy as tablesOf, secondsIn, seedFullShop, undone,
  untriggered, type FullShopTable, type PhoneLink, type RowRef,
} from './fullShop';
import {
  createHarness, MANAGER_A, OWNER_A, OWNER_B, ROLE_OWNER_A, ROLE_OWNER_B, ROLE_STAFF_A, seedShops,
  SHOP_A, SHOP_B, STAFF_A, type Harness,
} from './harness';

/**
 * Migration 52: a page of the pull brings along the rows it points at, when the
 * phone does not have them yet (founder, 2026-12-27: "ফোনের সিঙ্ক সমস্যাটা
 * DEV-এ ঠিক করো").
 *
 * A row's place in the pull is the time of its LAST change. A medicine added in
 * the morning and renamed in the evening stands behind the batch, the stock
 * movements and the sales that point at it. When more than one page (500 rows)
 * lay between, a phone that had been closed all day was sent the batch without
 * its medicine. Its foreign key refused the page, its place in the pull did not
 * move, and the next pull brought the same page: that phone never received
 * anything again.
 *
 * The phone is played by `Phone` below. What it insists on is not written here:
 * the foreign keys are read from the app's own migrations.
 */

const MIGRATION_52 = '20261227000000_sync_pull_sends_parents.sql';

type Pulled = { table_name: string; row_id: string; updated_at: string; row_data: Record<string, unknown> };
type Cursor = { at: string; table: string; id: string } | null;

const EVERYTHING = 100_000;
/**
 * Only sees the sales history. The lists of customers, medicines and batches are
 * closed to them: they get the rows the sales name (migration 54), and those have
 * no place of their own in the pull.
 */
const LOOKS_BACK_A = '3c3c3c3c-3c3c-4c3c-8c3c-3c3c3c3c3c3c';

const nameOf = (row: RowRef): string => `${row.table} ${row.id}`;
const refOf = (row: Pulled): RowRef => ({ table: row.table_name, id: row.row_id });
const same = (left: RowRef) => (right: RowRef): boolean => nameOf(left) === nameOf(right);
const inA = (table: FullShopTable, n: number): RowRef => ({ table, id: fullShopId('a', table, n) });
const names = (parent: RowRef) => (row: Pulled): boolean => links.some((link) =>
  link.child === row.table_name && link.parent === parent.table && row.row_data[link.column] === parent.id);

let h: Harness;
/** The phone's foreign keys between two tables it pulls. */
let links: PhoneLink[];
/** Every row the owner may pull, parents before children. */
let rows: RowRef[];

interface PullOptions { who?: string; since?: Cursor; limit?: number | null }

async function pull({ who = OWNER_A, since = null, limit = EVERYTHING }: PullOptions = {}): Promise<Pulled[]> {
  return h.all<Pulled>(
    `select table_name, row_id, updated_at::text, row_data
       from sync_pull_changes_b2($1, $2, $3::timestamptz, $4, $5::uuid, $6)`,
    [SHOP_A, who, since?.at ?? null, since?.table ?? null, since?.id ?? null, limit],
  );
}

/** What sync/pull.ts does with a page: the last row is where the next one starts. */
function cursorAfter(page: Pulled[]): Cursor {
  const last = page.at(-1);
  return last ? { at: last.updated_at, table: last.table_name, id: last.row_id } : null;
}

/** Page after page, the way a phone asks for them, until a page comes back short. */
async function pullAll(options: PullOptions & { limit: number; between?: () => Promise<void> }): Promise<Pulled[][]> {
  const pages: Pulled[][] = [];
  let since: Cursor = null;
  while (pages.length < 2_000) {
    const page = await pull({ ...options, since });
    pages.push(page);
    since = cursorAfter(page) ?? since;
    if (page.length < options.limit) return pages;
    await options.between?.();
  }
  throw new Error('the pull never came to an end');
}

/** Holds rows, and notes every row that arrives before what it points at. */
class Phone {
  readonly missing: string[] = [];
  private readonly held = new Set<string>();

  receive(page: Pulled[]): void {
    // The app applies a page in one transaction, parents first.
    for (const row of page) this.held.add(nameOf(refOf(row)));
    for (const row of page) {
      for (const link of links.filter((candidate) => candidate.child === row.table_name)) {
        const parent = row.row_data[link.column];
        if (typeof parent !== 'string') continue;
        if (!this.has({ table: link.parent, id: parent })) {
          this.missing.push(`${nameOf(refOf(row))}: ${link.column} names a ${link.parent} row it was not sent`);
        }
      }
    }
  }

  has(row: RowRef): boolean {
    return this.held.has(nameOf(row));
  }
}

/** The same order for the same seed, so a failure can be repeated. */
function shuffled<T>(items: readonly T[], seed: number): T[] {
  let state = seed * 2_654_435_761;
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
  return items.map((item) => ({ item, at: next() })).sort((left, right) => left.at - right.at).map(({ item }) => item);
}

async function readableBy(who: string): Promise<Set<string>> {
  return new Set(await tablesOf(h, SHOP_A, who));
}

async function openShops(through?: string): Promise<void> {
  h = await createHarness(through ? { through } : {});
  await seedShops(h);
  await seedFullShop(h, 'a', SHOP_A, { owner: OWNER_A, staff: STAFF_A, manager: MANAGER_A, ownerRole: ROLE_OWNER_A }, 3);
  await seedFullShop(h, 'b', SHOP_B, { owner: OWNER_B, staff: OWNER_B, manager: OWNER_B, ownerRole: ROLE_OWNER_B }, 1);
  const pulled = await readableBy(OWNER_A);
  // A phone that pulls a shop has the shop's own row; every other link can be missing.
  links = phoneLinks().filter((link) => link.parent !== 'shops' && pulled.has(link.child) && pulled.has(link.parent));
  rows = parentsFirst((await pull()).map(refOf), links);
}

beforeAll(() => openShops(), 120_000);

afterAll(async () => {
  await h.close();
});

describe('a phone always gets what a row points at', () => {
  it('has every kind of row in the test shop', async () => {
    expect(new Set(rows.map((row) => row.table))).toEqual(await readableBy(OWNER_A));
    expect(links.length).toBeGreaterThan(40);
  });

  it('gets a phone through that was closed while a medicine was added, sold and then renamed', async () => {
    const medicine = inA('medicines', 1);
    await changedInOrder(h, [...rows.filter((row) => !same(medicine)(row)), medicine]);

    const phone = new Phone();
    for (const page of await pullAll({ limit: 20 })) phone.receive(page);

    expect(phone.missing).toEqual([]);
    expect(phone.has(medicine)).toBe(true);
  });

  it('sends every kind of parent with the first row that names it', async () => {
    const whole = await pull();
    const notSent: string[] = [];
    for (const link of links) {
      const child = whole.find((row) => row.table_name === link.child && typeof row.row_data[link.column] === 'string');
      if (!child) throw new Error(`the test shop has no ${link.child} row with a ${link.column}`);
      const parent = { table: link.parent, id: String(child.row_data[link.column]) };
      const alsoNameIt = whole.filter((row) => row !== child && Object.values(row.row_data).includes(parent.id)).map(refOf);
      const before = rows.filter((row) => ![parent, refOf(child), ...alsoNameIt].some(same(row)));
      await changedInOrder(h, [...before, refOf(child), ...alsoNameIt, parent]);

      const page = await pull({ since: { at: secondsIn(before.length - 1), ...before.at(-1)! }, limit: 1 });

      expect(refOf(page.at(-1)!)).toEqual(refOf(child));
      if (!page.map(refOf).some(same(parent))) notSent.push(`${link.child}.${link.column} -> ${link.parent}`);
    }
    expect(notSent).toEqual([]);
  }, 60_000);

  it('sends the parents of a parent too', async () => {
    // Children before parents: the worst order there is.
    await changedInOrder(h, [...rows].reverse());
    const phone = new Phone();
    for (const page of await pullAll({ limit: 15 })) phone.receive(page);
    expect(phone.missing).toEqual([]);
  });

  it('sends a parent that is younger than the two-second wait', async () => {
    // The page is old; the customer it names was edited this very moment, so
    // the pull holds the customer's own row back.
    const customer = inA('customers', 1);
    await changedInOrder(h, rows);
    await h.exec(`update customers set name = name where id = '${customer.id}'`);
    await h.exec(`select set_config('muthoy.pull_settle_ms', '600000', false)`);
    try {
      const page = await pull();
      const phone = new Phone();
      phone.receive(page);
      expect(phone.missing).toEqual([]);
      expect(page.map(refOf).filter(same(customer))).toHaveLength(1);
      expect(page.map(refOf).findIndex(same(customer))).toBeLessThan(page.length - 1);
    } finally {
      await h.exec(`select set_config('muthoy.pull_settle_ms', '0', false)`);
    }
  });

  it('holds while rows keep changing between the pages', async () => {
    const parents = rows.filter((row) => links.some((link) => link.parent === row.table));
    const problems: string[] = [];
    for (const seed of [1, 2, 3, 4]) {
      await changedInOrder(h, shuffled(rows, seed));
      const phone = new Phone();
      let changes = 0;
      const pages = await pullAll({
        limit: 15,
        between: async () => {
          const [changed] = shuffled(parents, seed * 100 + changes);
          changes += 1;
          await untriggered(h, () => h.exec(
            `update ${changed!.table} set server_changed_at = '${secondsIn(10_000 + changes)}' where id = '${changed!.id}'`,
          ));
        },
      });
      for (const page of pages) phone.receive(page);
      const lost = rows.filter((row) => !phone.has(row));
      problems.push(
        ...phone.missing.map((line) => `order ${seed}: ${line}`),
        ...lost.map((row) => `order ${seed}: never sent ${nameOf(row)}`),
      );
    }
    expect(problems).toEqual([]);
  }, 60_000);
});

/**
 * Everything one person's phone sees over a whole pull, held against what the
 * same person gets in one single page.
 */
async function problemsWith(who: string, limit: number): Promise<string[]> {
  const whole = await pull({ who });
  const known = new Map(whole.map((row) => [nameOf(refOf(row)), row]));
  const open = await readableBy(who);
  const pages = await pullAll({ who, limit });
  const phone = new Phone();
  const problems: string[] = [];
  const atOwnPlace: string[] = [];

  pages.forEach((page, index) => {
    phone.receive(page);
    const ids = page.map((row) => nameOf(refOf(row)));
    const own = page.map((row, at) => open.has(row.table_name) && row.updated_at === known.get(ids[at]!)?.updated_at);
    // The last early rows of a page may belong to the first row of the next one.
    const around = [...page, ...(pages[index + 1] ?? [])];
    page.filter((_, at) => !own[at]).map(refOf).forEach((early) => {
      if (!around.some(names(early))) problems.push(`page ${index + 1} brings ${nameOf(early)}, which no row there names`);
      if (atOwnPlace.includes(nameOf(early))) problems.push(`page ${index + 1} brings ${nameOf(early)} once more`);
    });
    atOwnPlace.push(...ids.filter((_, at) => own[at]));
    if (new Set(ids).size !== ids.length) problems.push(`page ${index + 1} holds a row twice`);
    if (page.length > limit) problems.push(`page ${index + 1} holds ${page.length} rows`);
    if (index < pages.length - 1 && page.length !== limit) problems.push(`page ${index + 1} is short but not the last`);
    if (page.length > 0 && !own.at(-1)) problems.push(`page ${index + 1} ends with a row that is not at its own place`);
    if (own.slice(own.indexOf(true)).includes(false)) problems.push(`page ${index + 1} has an early row among the others`);
    for (const row of page) {
      const expected = known.get(nameOf(refOf(row)));
      if (!expected) problems.push(`${nameOf(refOf(row))} is not for this person`);
      else if (JSON.stringify(expected.row_data) !== JSON.stringify(row.row_data)) problems.push(`${nameOf(refOf(row))} came with other contents`);
    }
  });
  const places = whole.map(refOf).filter((row) => open.has(row.table)).map(nameOf);
  if (JSON.stringify(atOwnPlace) !== JSON.stringify(places)) problems.push('not every row came once, at its own place and in order');
  return [...problems, ...phone.missing];
}

describe('the pull stays what it was', () => {
  const people = [
    { name: 'the owner', who: OWNER_A },
    { name: 'a cashier who sees only their own sales', who: STAFF_A },
    { name: 'a storekeeper who sees neither sales nor stock movements', who: MANAGER_A },
    { name: 'someone who only sees the sales history', who: LOOKS_BACK_A },
  ];

  beforeAll(async () => {
    await h.exec(`
      insert into users (id, shop_id, name, phone, pin_hash, pin_set_at, role_id, is_active)
        values ('${LOOKS_BACK_A}', '${SHOP_A}', 'Looks Back A', '+8801700000004', 'hash-looks-back-a', now(), '${ROLE_STAFF_A}', true);`);
    const only = { [MANAGER_A]: 'inventory_write', [LOOKS_BACK_A]: 'sale_history' };
    await h.exec(Object.entries(only).flatMap(([who, allowed]) => ['inventory_view', 'sales', 'inventory_write', 'sale_history'].map((key) => `
      insert into user_permissions (id, shop_id, user_id, key, allowed)
        values (gen_random_uuid(), '${SHOP_A}', '${who}', '${key}', ${key === allowed});`)).join('\n'));
    rows = parentsFirst((await pull()).map(refOf), links);
  });

  it('gives each person their own rows', async () => {
    const seen = async (who: string): Promise<RowRef[]> => (await pull({ who })).map(refOf);
    const [owner, cashier, storekeeper, looksBack] = [
      await seen(OWNER_A), await seen(STAFF_A), await seen(MANAGER_A), await seen(LOOKS_BACK_A),
    ];
    const colleagueSale = inA('sales', 2);
    expect(owner.some(same(colleagueSale))).toBe(true);
    expect(cashier.some(same(colleagueSale))).toBe(false);
    expect(cashier.some(same(inA('sales', 1)))).toBe(true);
    expect(storekeeper.some(same(inA('batches', 1)))).toBe(true);
    expect(storekeeper.some((row) => row.table === 'inventory_movements')).toBe(false);
    expect(looksBack.some(same(inA('sale_items', 2)))).toBe(true);
    expect([...(await readableBy(LOOKS_BACK_A))].filter((table) => ['customers', 'medicines', 'batches'].includes(table))).toEqual([]);
    expect(looksBack.some(same(inA('medicines', 2)))).toBe(true);
  });

  it.each(people.flatMap((person) => [15, 40].map((limit) => ({ ...person, limit }))))(
    'for $name, $limit rows a page: every row once and in order, full pages, nothing extra',
    async ({ who, limit }) => {
      const problems: string[] = [];
      for (const seed of [11, 12, 13, 14, 15, 16]) {
        // Every other order has rows changed at the very same moment.
        await changedInOrder(h, shuffled(rows, seed), { together: seed % 2 === 0 ? 4 : 1 });
        problems.push(...(await problemsWith(who, limit)).map((line) => `order ${seed}: ${line}`));
      }
      expect(problems).toEqual([]);
    },
    60_000,
  );

  it('sends the plain pages when nothing is missing', async () => {
    await changedInOrder(h, rows);
    const whole = (await pull()).map((row) => nameOf(refOf(row)));
    const pages = (await pullAll({ limit: 25 })).map((page) => page.map((row) => nameOf(refOf(row))));
    expect(pages.length).toBeGreaterThan(2);
    expect(pages.slice(0, -1).every((page) => page.length === 25)).toBe(true);
    expect(pages.flat()).toEqual(whole);
  });

  it('gives everything at once when no limit is asked for', async () => {
    await changedInOrder(h, [...rows].reverse());
    expect(await pull({ limit: null })).toEqual(await pull());
  });

  it.each([
    ['the owner', OWNER_A], ['someone who only sees the sales history', LOOKS_BACK_A],
  ])('moves on, for %s, even when a page is smaller than one row and its parents', async (_name, who) => {
    await changedInOrder(h, [...rows].reverse());
    const everything = (await pull({ who })).map(refOf);
    const phone = new Phone();
    for (const page of await pullAll({ who, limit: 1 })) phone.receive(page);
    expect(phone.missing).toEqual([]);
    expect(everything.filter((row) => !phone.has(row))).toEqual([]);
  }, 60_000);

  it('does not send a batch again with every page that names it', async () => {
    // Every sale changes its batch, so in a busy shop the batches stand last.
    // The phone has had this one since its opening movement, in the first page.
    const [batch, opening] = [inA('batches', 1), inA('inventory_movements', 1)];
    const first = rows.filter((row) => ['shops', 'roles', 'users', 'medicines'].includes(row.table));
    const between = rows.filter((row) => ![...first, batch, opening].some(same(row)));
    await changedInOrder(h, [...first, opening, ...between, batch]);

    const pages = await pullAll({ limit: 15 });

    const holding = pages.flatMap((page, index) => (page.map(refOf).some(same(batch)) ? [index] : []));
    expect(pages.length).toBeGreaterThan(3);
    expect(holding).toEqual([0, pages.length - 1]);
  });

  it('brings no row of another pharmacy, even when a row names one', async () => {
    // The app cannot write such a row; it is set by hand, one link at a time.
    await changedInOrder(h, rows);
    await h.exec(`update sale_drafts set completed_sale_id = null where shop_id = '${SHOP_B}'`);
    const whole = await pull();
    const leaked: string[] = [];
    const notSent: string[] = [];
    for (const link of links) {
      const child = whole.find((row) => row.table_name === link.child && row.row_id !== OWNER_A && typeof row.row_data[link.column] === 'string');
      const foreign = link.parent === 'users' ? OWNER_B
        : link.parent === 'roles' ? ROLE_OWNER_B
        : fullShopId('b', link.parent as FullShopTable, 1);
      await undone(h, async () => {
        await untriggered(h, () => h.exec(`update ${link.child} set ${link.column} = '${foreign}' where id = '${child!.row_id}'`));
        const sent = await pull();
        if (sent.some((row) => row.row_id === foreign)) leaked.push(`${link.child}.${link.column} -> ${link.parent}`);
        if (!sent.some((row) => row.row_id === child!.row_id)) notSent.push(`${link.child}.${link.column}`);
      });
    }
    expect(leaked).toEqual([]);
    // Only its role says which pharmacy a permission belongs to.
    expect(notSent).toEqual(['permissions.role_id']);
  }, 60_000);

  it("gives a cashier nothing of a colleague's sale, even when a row of their own names it", async () => {
    // Set by hand too. Children first, so that whatever is named would be sent early.
    await changedInOrder(h, [...rows].reverse());
    const own = await pull({ who: STAFF_A });
    const leaked: string[] = [];
    const notSent: string[] = [];
    for (const [child, column, parent] of [
      ['sales_returns', 'sale_item_id', 'sale_items'], ['sales_returns', 'refund_id', 'sale_refunds'],
      ['credits', 'sale_id', 'sales'], ['sale_drafts', 'completed_sale_id', 'sales'],
    ] as const) {
      const row = own.find((candidate) => candidate.table_name === child && typeof candidate.row_data[column] === 'string');
      const colleagues = fullShopId('a', parent, 2);
      await undone(h, async () => {
        await untriggered(h, () => h.exec(`
          update sale_drafts set completed_sale_id = null where completed_sale_id = '${colleagues}';
          update ${child} set ${column} = '${colleagues}' where id = '${row!.row_id}'`));
        const sent = await pull({ who: STAFF_A });
        if (sent.some((candidate) => candidate.row_id === colleagues)) leaked.push(`${child}.${column} -> ${parent}`);
        if (!sent.some((candidate) => candidate.row_id === row!.row_id)) notSent.push(`${child}.${column}`);
      });
    }
    expect(leaked).toEqual([]);
    expect(notSent).toEqual([]);
  });
});

/** On the database as migration 52 left it: 54 replaces its function, and then it refuses. */
describe('the migration itself', () => {
  beforeAll(async () => {
    await h.close();
    await openShops(MIGRATION_52);
  }, 120_000);

  const INNER = ['sync_pull_changes_b2_pre_role_credit', 'sync_pull_changes_b2_pre_parents'];
  const SIGNATURE = '(uuid,uuid,timestamptz,text,uuid,integer)';
  /** Without its own begin/commit, so that a test can take it back. */
  const body = (): string => migrationBody(MIGRATION_52);

  async function functions(): Promise<{ proname: string; body: string }[]> {
    return h.all(
      `select p.proname, md5(replace(p.prosrc, chr(13) || chr(10), chr(10))) as body, p.prosecdef, p.proconfig,
              p.proacl::text, r.rolname
         from pg_proc p join pg_roles r on r.oid = p.proowner
        where p.proname like 'sync_pull_changes_b2%' order by p.proname`,
    );
  }

  it('changes nothing when it is applied a second time', async () => {
    const before = await functions();
    expect(before.map(({ proname }) => proname)).toEqual(['sync_pull_changes_b2', ...[...INNER].sort()]);
    await undone(h, async () => {
      await h.exec(body());
      expect(await functions()).toEqual(before);
    });
  });

  /** ROLLBACK.md's way back. */
  const takeBack = (): Promise<unknown> => h.exec(`
    drop function public.sync_pull_changes_b2_pre_role_credit${SIGNATURE};
    alter function public.sync_pull_changes_b2_pre_parents${SIGNATURE}
      rename to sync_pull_changes_b2_pre_role_credit;`);

  it.each([
    ...['sync_pull_changes_b2', 'sync_pull_changes_b2_pre_role_credit'].map((name) => ({ name, when: 'the first time' })),
    ...['sync_pull_changes_b2', ...INNER].map((name) => ({ name, when: 'a second time' })),
  ])('refuses, applied $when, a $name it does not know', async ({ name, when }) => {
    await undone(h, async () => {
      if (when === 'the first time') await takeBack();
      const { definition } = await h.one<{ definition: string }>(
        `select pg_get_functiondef('public.${name}${SIGNATURE}'::regprocedure) as definition`,
      );
      await h.exec(definition.replace(/as (\$\w*\$)/i, 'as $1 -- a later change\n'));
      await expect(h.exec(body())).rejects.toThrow(`pull sends parents: ${name} is a later or unknown version`);
    });
  });

  it('can be taken back the way ROLLBACK.md says, and put on again', async () => {
    const before = await functions();
    await undone(h, async () => {
      await takeBack();
      // Migration 44's page, as it stood before.
      expect(await functions()).toMatchObject([
        { proname: 'sync_pull_changes_b2' },
        { proname: 'sync_pull_changes_b2_pre_role_credit', body: '1673e24f8e69520c0083a04dd16d2acc' },
      ]);
      expect((await pull()).length).toBeGreaterThan(rows.length / 2);
      await h.exec(body());
      expect(await functions()).toEqual(before);
    });
  });

  it('lets nobody call the inner functions, and only the server the outer one', async () => {
    const callers: string[] = [];
    for (const name of ['sync_pull_changes_b2', ...INNER]) {
      for (const role of ['anon', 'authenticated', 'service_role']) {
        const { allowed } = await h.one<{ allowed: boolean }>(
          `select has_function_privilege($1, $2, 'execute') as allowed`, [role, `public.${name}${SIGNATURE}`],
        );
        if (allowed) callers.push(`${role}: ${name}`);
      }
    }
    expect(callers).toEqual(['service_role: sync_pull_changes_b2']);
  });
});
