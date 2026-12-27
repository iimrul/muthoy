import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import phoneMigrations from '../../../apps/mobile/db/test/migrations';
import {
  addSets, changedInOrder, fullShopId, migrationBody, parentsFirst, phoneLinks, seedFullShop, sellAgain, switchOn, takeBack53,
  takeBack54, undone, untriggered, type RowRef, type Switch,
} from './fullShop';
import {
  createHarness, MANAGER_A, OWNER_A, ROLE_OWNER_A, seedShops, SHOP_A, STAFF_A, type Harness,
} from './harness';

/**
 * Migrations 52, 53 and 54 from the phone's side (founder, 2026-12-27: "ফোনের
 * সিঙ্ক সমস্যাটা DEV-এ ঠিক করো", and later that day "#47 মার্জ করো, বসাও, ঠিক
 * করো" and "#48 মার্জ করো, ৫৩ PROD-এ বসাও, বাকিটা DEV-এ ঠিক করো").
 *
 * The app's own pull code writes into the app's own SQLite, foreign keys on,
 * what the sync function's own `pull` answers from the real database functions,
 * 500 rows a page. Two things are stood in for: the network between the two, and
 * the check of who is calling.
 *
 * Each scenario runs twice: on the server as it was before the migration, where
 * the phone must fail the way real ones do, and on the server as it is now.
 */

const wires = vi.hoisted(() => ({ invoke: vi.fn(), rpc: vi.fn(), caller: vi.fn() }));
vi.mock('../../../apps/mobile/sync/supabaseClient', () => ({
  isSupabaseConfigured: true,
  supabase: { functions: { invoke: wires.invoke } },
}));
vi.mock('../functions/sync/_shared/supabaseAdmin.ts', () => ({ supabaseAdmin: { rpc: wires.rpc } }));
vi.mock('../functions/sync/_shared/auth.ts', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  assertCallerCurrent: wires.caller,
}));
const { pull: answerPull } = await import('../functions/sync/pull.ts');

interface Person { name: string; id: string; role: 'owner' | 'staff' }
const OWNER: Person = { name: 'the owner', id: OWNER_A, role: 'owner' };
const CASHIER: Person = { name: 'a cashier who sees only their own sales', id: STAFF_A, role: 'staff' };
const PEOPLE = { owner: OWNER_A, staff: STAFF_A, manager: MANAGER_A, ownerRole: ROLE_OWNER_A };

/** One set is some thirty rows: three pages for the owner, two for the cashier. */
const SETS = 40;
/** Seconds after everything the phone saw before it was closed. */
const LATER = 10_000;
const SIGNATURE = '(uuid,uuid,timestamptz,text,uuid,integer)';

let h: Harness;
const links = phoneLinks();

/** What PostgREST answers to rpc(): JSON, with the microseconds the cursor needs. */
async function rpc(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: null }> {
  const names = Object.keys(args);
  const rows = await h.as('service_role', null, () => h.all<{ answer: unknown }>(
    `select to_json(r) as answer from public.${fn}(${names.map((name, index) => `${name} => $${index + 1}`).join(', ')}) r`,
    names.map((name) => args[name]),
  ));
  return { data: fn === 'sync_pull_changes_b2' ? rows.map((row) => row.answer) : rows[0]!.answer, error: null };
}

/** Every row the server has for this person. */
async function onServer(person: Person): Promise<RowRef[]> {
  const rows = await h.all<{ table_name: string; row_id: string }>(
    `select table_name, row_id from sync_pull_changes_b2($1, $2, null, null, null, 100000)`, [SHOP_A, person.id],
  );
  return rows.map((row) => ({ table: row.table_name, id: row.row_id }));
}

const names = (rows: readonly RowRef[]): string[] => rows.map((row) => `${row.table} ${row.id}`).sort();

/** A new phone in this person's hand: its own empty database, its own memory. */
async function newPhone(person: Person) {
  vi.resetModules();
  const { sqlite } = await import('../../../apps/mobile/db/test/expo-sqlite');
  for (const sql of Object.values(phoneMigrations.migrations)) sqlite.exec(sql);
  sqlite.exec('PRAGMA foreign_keys = ON');
  const { pullChanges } = await import('../../../apps/mobile/sync/pull');
  const { getLastPulledCursor, HYDRATION_TABLE_ORDER } = await import('../../../apps/mobile/sync/cursorStore');

  wires.caller.mockResolvedValue({ appUserId: person.id, permissionVersion: 1 });
  const caller = { shopId: SHOP_A, appUserId: person.id, role: person.role, authSessionId: null };
  wires.invoke.mockImplementation(async (_name: string, { body }: { body: Record<string, unknown> }) => ({
    data: JSON.parse(JSON.stringify(await answerPull(caller as never, body))), error: null,
  }));

  const count = (sql: string): number => (sqlite.prepare(sql).get() as { n: number }).n;
  return {
    /** What signing in does: everything, in one transaction. */
    signIn: () => pullChanges(SHOP_A, null, () => false, undefined, person.id),
    /** What the background sync does: from where it was, page by page. */
    sync: () => pullChanges(SHOP_A, undefined, () => false, undefined, person.id),
    cursor: () => getLastPulledCursor(SHOP_A),
    rows: (): RowRef[] => HYDRATION_TABLE_ORDER.flatMap((table) =>
      (sqlite.prepare(`select id from ${table}`).all() as { id: string }[]).map(({ id }) => ({ table, id }))),
    medicineNames: () => sqlite.prepare('select name from medicines order by id').all().map((row) => (row as { name: string }).name),
    brokenLinks: () => sqlite.prepare('PRAGMA foreign_key_check').all(),
    stock: () => sqlite.prepare('select id, stock from batches order by id').all().map((row) => ({ ...(row as object) })),
    /** Batches whose stock is not the sum of their movements. */
    wrongStock: () => count(`select count(*) n from batches b where b.stock <>
      (select coalesce(sum(m.change_qty), 0) from inventory_movements m where m.batch_id = b.id)`),
  };
}
type Phone = Awaited<ReturnType<typeof newPhone>>;

async function expectEverything(phone: Phone, person: Person): Promise<void> {
  expect(names(phone.rows())).toEqual(names(await onServer(person)));
  expect(phone.brokenLinks()).toEqual([]);
  expect(phone.stock()).toEqual(await h.all('select id, stock from batches where shop_id = $1 order by id', [SHOP_A]));
  expect(phone.wrongStock()).toBe(0);
}

/** The pull as migration 44 left it: ROLLBACK.md's way back from 52. */
async function takeBack52(): Promise<void> {
  await h.exec(`
    drop function public.sync_pull_changes_b2_pre_role_credit${SIGNATURE};
    alter function public.sync_pull_changes_b2_pre_parents${SIGNATURE} rename to sync_pull_changes_b2_pre_role_credit;`);
}

/**
 * The phone was in use and was then closed. Meanwhile more than a page of rows
 * came, and whatever others point at was changed last: the order a renamed medicine, a
 * paid customer and a sold batch end up in, for every table at once.
 */
async function closedForLong(person: Person): Promise<Phone> {
  const phone = await newPhone(person);
  await phone.signIn();
  const known = new Set(names(await onServer(OWNER)));
  await addSets(h, 'a', SHOP_A, PEOPLE, 2, SETS);
  const added = (await onServer(OWNER)).filter((row) => !known.has(`${row.table} ${row.id}`));
  await changedInOrder(h, parentsFirst(added, links).reverse(), { from: LATER });
  wires.invoke.mockClear();
  return phone;
}

/** A shop with a sale going on: one batch was changed a moment ago, and the pull holds it back for now. */
async function whileSelling(work: () => Promise<void>): Promise<void> {
  await untriggered(h, () => h.exec(
    `update batches set server_changed_at = clock_timestamp() where id = '${fullShopId('a', 'batches', 1)}'`,
  ));
  await h.exec(`select set_config('muthoy.pull_settle_ms', '600000', false)`);
  try {
    await work();
  } finally {
    await h.exec(`select set_config('muthoy.pull_settle_ms', '0', false)`);
  }
}

beforeAll(async () => {
  h = await createHarness();
  await seedShops(h);
  await seedFullShop(h, 'a', SHOP_A, PEOPLE, 1);
  await changedInOrder(h, parentsFirst(await onServer(OWNER), links));
  wires.rpc.mockImplementation(rpc);
}, 180_000);

afterAll(async () => {
  await h?.close();
});

describe('a phone that was closed for a long time', () => {
  it.each([OWNER, CASHIER])('was stuck for good on the pull of migration 44, for $name', async (person) => {
    await undone(h, async () => {
      await takeBack52();
      const phone = await closedForLong(person);
      const cursor = phone.cursor();
      await expect(phone.sync()).rejects.toThrow(/FOREIGN KEY/);
      await expect(phone.sync()).rejects.toThrow(/FOREIGN KEY/);
      expect(phone.cursor()).toEqual(cursor);
    });
  }, 60_000);

  it.each([OWNER, CASHIER])('gets $name everything, and goes on from there', async (person) => {
    await undone(h, async () => {
      const phone = await closedForLong(person);
      await phone.sync();
      expect(wires.invoke.mock.calls.length).toBeGreaterThan(1);
      await expectEverything(phone, person);

      const before = phone.cursor();
      await phone.sync();
      expect(phone.cursor()).toEqual(before);
      await expectEverything(phone, person);
    });
  }, 60_000);
});

describe('signing in on a new phone while something is being sold', () => {
  it('failed on the pull of migration 44', async () => {
    await undone(h, async () => {
      await takeBack52();
      await whileSelling(async () => {
        const phone = await newPhone(OWNER);
        await expect(phone.signIn()).rejects.toThrow(/FOREIGN KEY|never arrived/);
        expect(phone.rows()).toEqual([]);
      });
    });
  }, 60_000);

  it('works, and the batch comes with its stock', async () => {
    await undone(h, async () => {
      const phone = await newPhone(OWNER);
      await whileSelling(() => phone.signIn());
      await expectEverything(phone, OWNER);
      await phone.sync();
      await expectEverything(phone, OWNER);
      expect(phone.cursor()).toMatchObject({ tableName: 'batches', rowId: fullShopId('a', 'batches', 1) });
    });
  }, 60_000);
});

/**
 * Medicines no phone knows yet are bought, and sold: one by the owner, one by the
 * cashier. A sale rung up offline can still come in after "sell" was switched off.
 */
const newMedicines = (): Promise<void> => addSets(h, 'a', SHOP_A, PEOPLE, 2, 3);

describe('a cashier whose "View Stock" is switched off', () => {
  const switchedOff = (): Promise<void> => h.exec(`
    insert into user_permissions (id, shop_id, user_id, key, allowed)
      values (gen_random_uuid(), '${SHOP_A}', '${STAFF_A}', 'inventory_view', false)`);
  /** The server before migration 53. */
  const before53 = async (): Promise<void> => {
    await takeBack54(h);
    await takeBack53(h);
  };

  it('could not sign in on a new phone before migration 53', async () => {
    await undone(h, async () => {
      await before53();
      await switchedOff();
      const phone = await newPhone(CASHIER);
      await expect(phone.signIn()).rejects.toThrow(/FOREIGN KEY|never arrived/);
      expect(phone.rows()).toEqual([]);
    });
  }, 60_000);

  it('signs in on a new phone with all there is to sell, and goes on from there', async () => {
    await undone(h, async () => {
      await switchedOff();
      const phone = await newPhone(CASHIER);
      await phone.signIn();
      await expectEverything(phone, CASHIER);

      await newMedicines();
      await phone.sync();
      await expectEverything(phone, CASHIER);
      const count = (table: string): number => phone.rows().filter((row) => row.table === table).length;
      expect(['medicines', 'batches', 'suppliers', 'purchases'].map(count)).toEqual([3, 3, 0, 0]);
    });
  }, 60_000);

  it('goes on with the phone they have, by itself, also when it had already stopped', async () => {
    await undone(h, async () => {
      await before53();
      const phone = await newPhone(CASHIER);
      await phone.signIn();
      await switchedOff();
      await phone.sync();
      await newMedicines();
      await expect(phone.sync()).rejects.toThrow(/FOREIGN KEY/);
      await expect(phone.sync()).rejects.toThrow(/FOREIGN KEY/);

      await h.exec(migrationBody('20261227010000_sellers_get_medicines.sql'));
      await phone.sync();
      await expectEverything(phone, CASHIER);
    });
  }, 60_000);
});

describe('a cashier who does not sell any more', () => {
  const NOW: { does: string; on: Switch[]; medicines: number }[] = [
    { does: 'may do nothing', on: [], medicines: 2 },
    { does: 'only looks back at the sales', on: ['sale_history'], medicines: 3 },
    { does: 'keeps the credit book', on: ['credit_view', 'credit_management'], medicines: 2 },
    // Sees the stock: only the customers of their own old sales were missing.
    { does: 'looks after the stock', on: ['inventory_view', 'inventory_write'], medicines: 3 },
  ];

  it.each(NOW)('and $does could not sign in on a new phone before migration 54', async ({ on }) => {
    await undone(h, async () => {
      await takeBack54(h);
      await switchOn(h, STAFF_A, ...on);
      const phone = await newPhone(CASHIER);
      await expect(phone.signIn()).rejects.toThrow(/FOREIGN KEY/);
      expect(phone.rows()).toEqual([]);
    });
  }, 60_000);

  it.each(NOW)('and $does signs in on a new phone, and goes on from there', async ({ on, medicines }) => {
    await undone(h, async () => {
      await switchOn(h, STAFF_A, ...on);
      const phone = await newPhone(CASHIER);
      await phone.signIn();
      expect(names(phone.rows())).toEqual(names(await onServer(CASHIER)));
      await newMedicines();
      await phone.sync();
      expect(names(phone.rows())).toEqual(names(await onServer(CASHIER)));
      expect(phone.rows().filter((row) => row.table === 'medicines')).toHaveLength(medicines);
      expect(phone.brokenLinks()).toEqual([]);
      expect(phone.wrongStock()).toBe(0);
    });
  }, 60_000);

  it('goes on with the phone they have, by itself, also when it had already stopped', async () => {
    await undone(h, async () => {
      await takeBack54(h);
      const phone = await newPhone(CASHIER);
      await phone.signIn();
      await switchOn(h, STAFF_A, 'sale_history');
      await phone.sync();
      await newMedicines();
      await expect(phone.sync()).rejects.toThrow(/FOREIGN KEY/);
      await expect(phone.sync()).rejects.toThrow(/FOREIGN KEY/);

      await h.exec(migrationBody('20261227020000_sales_bring_what_they_name.sql'));
      await phone.sync();
      expect(names(phone.rows())).toEqual(expect.arrayContaining(names(await onServer(CASHIER))));
      expect(phone.brokenLinks()).toEqual([]);
    });
  }, 60_000);

  it('hears of a new name with the next sale of that medicine', async () => {
    await undone(h, async () => {
      await switchOn(h, STAFF_A, 'sale_history');
      const phone = await newPhone(CASHIER);
      await phone.signIn();
      await h.exec(`update medicines set name = 'Another name', updated_at = now() where id = '${fullShopId('a', 'medicines', 1)}'`);
      await phone.sync();
      expect(phone.medicineNames()).toEqual(['Medicine 1']);
      await sellAgain(h, 'a', SHOP_A, OWNER_A, { n: 2, of: 1 });
      await phone.sync();
      expect(phone.medicineNames()).toEqual(['Another name']);
    });
  }, 60_000);

  it('gets all there is to sell, with the right stock, when they sell again', async () => {
    await undone(h, async () => {
      await switchOn(h, STAFF_A);
      const phone = await newPhone(CASHIER);
      await phone.signIn();
      // Of the batch they sold from before, not how much of it is left.
      expect(phone.stock()).toEqual([{ id: fullShopId('a', 'batches', 1), stock: 0 }]);
      await newMedicines();
      await switchOn(h, STAFF_A, 'sales');
      await phone.sync();
      await expectEverything(phone, CASHIER);
    });
  }, 60_000);
});
