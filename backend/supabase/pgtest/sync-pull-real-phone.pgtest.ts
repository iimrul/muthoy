import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import phoneMigrations from '../../../apps/mobile/db/test/migrations';
import {
  addSets, changedInOrder, fullShopId, migrationBody, parentsFirst, phoneLinks, secondsIn, seedFullShop, sellAgain, switchOn, takeBack53,
  takeBack54, takeBack55, takeBack56, undone, untriggered, type RowRef, type Switch,
} from './fullShop';
import {
  applyRow, createHarness, MANAGER_A, OWNER_A, ROLE_OWNER_A, seedShops, SHOP_A, STAFF_A, type Harness,
} from './harness';

/**
 * Migrations 52 to 56 from the phone's side (founder, 2026-12-27: "ফোনের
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

/** Every row the server has for this person. A batch that lets go of its number is sent more than once. */
async function onServer(person: Person): Promise<RowRef[]> {
  const rows = await h.all<{ table_name: string; row_id: string }>(
    `select table_name, row_id from sync_pull_changes_b2($1, $2, null, null, null, 100000)`, [SHOP_A, person.id],
  );
  const once = new Map(rows.map((row) => [`${row.table_name} ${row.row_id}`, { table: row.table_name, id: row.row_id }]));
  return [...once.values()];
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
  const { getCustomerListTotals, listCustomersWithBalance } = await import('../../../apps/mobile/db/customers');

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
    /** What the credit page shows, by the page's own queries: what each customer owes, and all of it together. */
    creditBook: async () => ({
      owed: (await listCustomersWithBalance(SHOP_A, person.id)).map(({ name, balance }) => `${name}: ${balance}`),
      total: (await getCustomerListTotals(SHOP_A, person.id)).totalOutstanding,
    }),
    brokenLinks: () => sqlite.prepare('PRAGMA foreign_key_check').all(),
    /** The batches as this phone knows them. */
    batches: (): Batch[] => sqlite.prepare('select id, batch_no, sale_price from batches order by id').all()
      .map((row) => ({ ...(row as unknown as Batch) })),
    /** Something happens on this phone itself. */
    does: (sql: string): void => { sqlite.exec(sql); },
    /** What the owner is asked about, "this was changed on two phones": the price and the number on each. */
    questions: () => sqlite.prepare(`select local_value ->> '$.sale_price' || ' ' || (local_value ->> '$.batch_no') as here,
      remote_value ->> '$.sale_price' || ' ' || (remote_value ->> '$.batch_no') as there from conflict_queue`).all().map((row) => ({ ...(row as object) })),
    stock: () => sqlite.prepare('select id, stock from batches order by id').all().map((row) => ({ ...(row as object) })),
    /** Batches whose stock is not the sum of their movements. */
    wrongStock: () => count(`select count(*) n from batches b where b.stock <>
      (select coalesce(sum(m.change_qty), 0) from inventory_movements m where m.batch_id = b.id)`),
  };
}
type Phone = Awaited<ReturnType<typeof newPhone>>;
interface Batch { id: string; batch_no: string; sale_price: number }

async function expectEverything(phone: Phone, person: Person): Promise<void> {
  expect(names(phone.rows())).toEqual(names(await onServer(person)));
  expect(phone.brokenLinks()).toEqual([]);
  expect(phone.stock()).toEqual(await h.all('select id, stock from batches where shop_id = $1 order by id', [SHOP_A]));
  expect(phone.wrongStock()).toBe(0);
}

/** The pull as migration 44 left it: ROLLBACK.md's way back from 52. */
async function takeBack52(): Promise<void> {
  await takeBack56(h);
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
    await takeBack56(h);
    await takeBack55(h);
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
      await takeBack56(h);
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
      await takeBack56(h);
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

describe('somebody who only looks at the credit book', () => {
  /** Each customer of the test shop owes 100 paisa for one sale. */
  const OWED = { owed: ['Customer 1: 100', 'Customer 2: 100', 'Customer 3: 100'], total: 300 };
  const NOTHING = { owed: ['Customer 1: 0', 'Customer 2: 0', 'Customer 3: 0'], total: 0 };
  /** Three customers who owe something. Our person sold to two of them once; "Sales History" shows them the third. */
  const book = async (): Promise<void> => {
    await newMedicines();
    await switchOn(h, STAFF_A, 'sale_history', 'credit_view');
  };

  it('was shown every customer at 0 before migration 55', async () => {
    await undone(h, async () => {
      await takeBack55(h);
      await book();
      const phone = await newPhone(CASHIER);
      await phone.signIn();
      expect(await phone.creditBook()).toEqual(NOTHING);
    });
  }, 60_000);

  it('is shown what everybody owes, as the owner is, and hears when somebody pays', async () => {
    await undone(h, async () => {
      await book();
      const owners = await newPhone(OWNER);
      await owners.signIn();
      expect(await owners.creditBook()).toEqual(OWED);

      const phone = await newPhone(CASHIER);
      await phone.signIn();
      expect(await phone.creditBook()).toEqual(OWED);
      await h.exec(`update credits set balance = 40, updated_at = clock_timestamp() where id = '${fullShopId('a', 'credits', 2)}'`);
      await phone.sync();
      expect(await phone.creditBook()).toEqual({ owed: ['Customer 1: 100', 'Customer 2: 40', 'Customer 3: 100'], total: 240 });
      expect(names(phone.rows())).toEqual(names(await onServer(CASHIER)));
      expect(phone.brokenLinks()).toEqual([]);
    });
  }, 60_000);

  it('gets it on the phone they have, by itself', async () => {
    await undone(h, async () => {
      await takeBack55(h);
      await book();
      const phone = await newPhone(CASHIER);
      await phone.signIn();
      await phone.sync();
      expect(await phone.creditBook()).toEqual(NOTHING);

      await h.exec(migrationBody('20261227030000_credit_viewers_get_credits.sql'));
      await phone.sync();
      expect(await phone.creditBook()).toEqual(OWED);
      expect(names(phone.rows())).toEqual(names(await onServer(CASHIER)));
    });
  }, 60_000);
});

/**
 * Two batches of one medicine cannot have the same number, on the server and on
 * the phone alike. A number is typed wrong, corrected, and then used for the
 * batch it really belongs to: until a phone has heard of the correction, it
 * cannot store the other batch (migration 56).
 */
describe('a batch number that was corrected and then used for another batch', () => {
  const batch = (n: number): string => fullShopId('a', 'batches', n);
  const minutesAgo = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();
  const serverBatches = (): Promise<Batch[]> =>
    h.all('select id, batch_no, sale_price::int from batches where shop_id = $1 order by id', [SHOP_A]);
  const numberOf = (batches: readonly Batch[], n: number): string | undefined => batches.find(({ id }) => id === batch(n))?.batch_no;

  /** Another batch comes in. */
  const comesIn = (n: number, number: string, medicine = 1): Promise<void> => h.exec(`
    insert into batches (id, shop_id, medicine_id, batch_no, purchase_price, sale_price)
      values ('${batch(n)}', '${SHOP_A}', '${fullShopId('a', 'medicines', medicine)}', '${number}', 100, 200)`);
  /** On another phone, which has sent it up since. */
  const corrected = (n: number, number: string, at = 10): Promise<void> =>
    h.exec(`update batches set batch_no = '${number}', updated_at = '${minutesAgo(at)}' where id = '${batch(n)}'`);
  let sales = 0;
  /** What selling one piece leaves in the stock ledger, of a phone and of the server alike. */
  const oneSold = (n: number, at: number): string => {
    sales += 1;
    const when = minutesAgo(at);
    return `insert into inventory_movements (id, shop_id, batch_id, change_qty, reason, created_by, created_at, updated_at)
      values ('5a1e0000-0000-4000-8000-${String(sales).padStart(12, '0')}', '${SHOP_A}', '${batch(n)}', -1, 'sale', '${OWNER_A}', '${when}', '${when}')`;
  };
  const soldElsewhere = (n: number): Promise<void> => h.exec(oneSold(n, 1));
  /** Without a connection; when it is back a phone sends its own sales up before it asks for anything. */
  const soldHere = async (phone: Phone, n: number, at = 5): Promise<void> => {
    const sale = oneSold(n, at);
    phone.does(sale);
    await h.exec(sale);
  };

  /** All this, and then more than a page of other rows: of what it left, these come first of all, and those last. */
  const aPageApart = async (happens: () => Promise<void>, first: readonly RowRef[], last: readonly RowRef[]): Promise<void> => {
    const known = new Set(names(await onServer(OWNER)));
    await happens();
    await addSets(h, 'a', SHOP_A, PEOPLE, 10, SETS);
    const placed = new Set(names([...first, ...last]));
    const others = (await onServer(OWNER)).filter((row) => names([row]).every((name) => !known.has(name) && !placed.has(name)));
    expect(others.length).toBeGreaterThan(500);
    await changedInOrder(h, [...first, ...parentsFirst(others, links), ...last], { from: LATER });
  };
  /** The number came to the other batch before all of that. */
  const longBefore = (): Promise<void> => h.exec(`do $$ begin
    if to_regclass('public.batch_former_numbers') is not null then
      update batch_former_numbers set used_again_at = '${secondsIn(LATER)}'::timestamptz - interval '1 second' where used_again_at is not null;
    end if; end $$`);
  const batchRows = (...numbers: number[]): RowRef[] => numbers.map((n) => ({ table: 'batches', id: batch(n) }));

  let changes = 0;
  /** What a phone writes down for a change of a batch that it sent up, or that the server refused: this, and the row itself. */
  const writesDown = (phone: Phone, status: 'sent' | 'failed', payload: object, n = 1): void => {
    changes += 1;
    phone.does(`insert into sync_queue (id, seq, shop_id, table_name, row_id, op, status, payload)
      values ('change-${changes}', ${changes}, '${SHOP_A}', 'batches', '${batch(n)}', 'update', '${status}', '${JSON.stringify(payload)}')`);
  };
  /** Changed on this phone. What this gives back sends it up: all of that batch, as this phone had it at that moment. */
  const changedHere = (phone: Phone, n: number, change: Partial<Batch>, at: number): (() => Promise<void>) => {
    const when = minutesAgo(at);
    const values = Object.entries({ ...change, updated_at: when }).map(([name, value]) => `${name} = '${value}'`);
    phone.does(`update batches set ${values.join(', ')} where id = '${batch(n)}'`);
    const { batch_no, sale_price } = phone.batches().find(({ id }) => id === batch(n))!;
    return async () => {
      const { row } = await h.one<{ row: object }>('select to_jsonb(b.*) as row from batches b where id = $1', [batch(n)]);
      const payload = { ...row, batch_no, sale_price, updated_at: when };
      await h.exec('savepoint sent');
      const { ok } = await applyRow(h, { table: 'batches', op: 'update', row: payload, shopId: SHOP_A, callerUserId: OWNER_A });
      if (!ok) await h.exec('rollback to savepoint sent');
      writesDown(phone, ok ? 'sent' : 'failed', payload, n);
    };
  };

  /** Before the first of all moments changedInOrder() gives a row. */
  const LONG_AGO = '2025-12-31T12:00:00.000Z';
  /** Medicine 1 has the batches B1, B2 and B3, and nothing has happened to them for long. This phone knows them. */
  const inUse = async (person: Person): Promise<Phone> => {
    await comesIn(2, 'B2');
    await comesIn(3, 'B3');
    await untriggered(h, () => h.exec(`
      update batches set updated_at = '${LONG_AGO}';
      update inventory_movements set created_at = '${LONG_AGO}', updated_at = '${LONG_AGO}';`));
    await changedInOrder(h, parentsFirst(await onServer(OWNER), links));
    const phone = await newPhone(person);
    await phone.signIn();
    return phone;
  };

  const HAPPENED: { what: string; happens: (phone: Phone) => Promise<void> }[] = [
    { what: 'the corrected batch was sold again after that', happens: async () => {
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      await soldElsewhere(1);
    } },
    { what: 'this phone sold the corrected batch before it heard of it', happens: async (phone) => {
      await corrected(1, 'B1-right');
      await soldHere(phone, 1);
      await comesIn(4, 'B1');
    } },
    { what: 'this phone changed its price before it heard of it', happens: async (phone) => {
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      await changedHere(phone, 1, { sale_price: 300 }, 5)();
    } },
    { what: 'two numbers were the wrong way round', happens: async () => {
      await corrected(1, 'for a moment', 12);
      await corrected(2, 'B1', 11);
      await corrected(1, 'B2', 10);
    } },
    { what: 'every batch took the number of the one before it', happens: async () => {
      await corrected(1, 'B0');
      await corrected(2, 'B1');
      await corrected(3, 'B2');
      await soldElsewhere(2);
      await soldElsewhere(1);
    } },
    { what: 'the other batch was sold, and a page of other rows came after that', happens: async () => {
      const theSale = [{ table: 'sales', id: fullShopId('a', 'sales', 99) }, { table: 'sale_items', id: fullShopId('a', 'sale_items', 99) }];
      await aPageApart(async () => {
        await corrected(1, 'B1-right');
        await comesIn(4, 'B1');
        await sellAgain(h, 'a', SHOP_A, OWNER_A, { n: 99, of: 1 });
        await h.exec(`update sale_items set batch_id = '${batch(4)}' where id = '${fullShopId('a', 'sale_items', 99)}'`);
      }, theSale, batchRows(4, 1));
    } },
    { what: 'a page of other rows came after that, and then both were sold', happens: async () => {
      await aPageApart(async () => {
        await corrected(1, 'B1-right');
        await comesIn(4, 'B1');
      }, [], batchRows(4, 1));
      await longBefore();
    } },
    { what: 'a page of other rows came after that, and then all of the medicine was changed', happens: async (phone) => {
      // One that nothing else names: no other row brings it along.
      const another = { table: 'medicines', id: fullShopId('a', 'medicines', 7) };
      await h.exec(`insert into medicines (id, shop_id, name) values ('${another.id}', '${SHOP_A}', 'Medicine 7')`);
      await comesIn(7, 'C1', 7);
      await untriggered(h, () => h.exec(`update batches set updated_at = '${LONG_AGO}' where id = '${batch(7)}'`));
      await changedInOrder(h, [another, ...batchRows(7)], { from: LATER / 2 });
      await phone.sync();
      await aPageApart(async () => {
        await corrected(7, 'C1-right');
        await comesIn(8, 'C1', 7);
      }, [], [another, ...batchRows(8, 7)]);
      await longBefore();
    } },
  ];

  it.each(HAPPENED)('stopped a phone for good before migration 56, when $what', async ({ happens }) => {
    await undone(h, async () => {
      await takeBack56(h);
      const phone = await inUse(OWNER);
      await happens(phone);
      await expect(phone.sync()).rejects.toThrow(/UNIQUE constraint failed: batches/);
      const cursor = phone.cursor();
      await expect(phone.sync()).rejects.toThrow(/UNIQUE constraint failed: batches/);
      expect(phone.cursor()).toEqual(cursor);
    });
  }, 60_000);

  it.each(HAPPENED)('reaches every phone, when $what', async ({ happens }) => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await happens(phone);
      await phone.sync();
      await expectEverything(phone, OWNER);
      expect(phone.batches()).toEqual(await serverBatches());
      expect(phone.questions()).toEqual([]);

      const cursor = phone.cursor();
      await phone.sync();
      expect(phone.cursor()).toEqual(cursor);
      expect(phone.batches()).toEqual(await serverBatches());

      const another = await newPhone(OWNER);
      await another.signIn();
      await expectEverything(another, OWNER);
      expect(another.batches()).toEqual(await serverBatches());
    });
  }, 60_000);

  it('lets a phone that had stopped go on by itself, when it had sold the batch under its old number', async () => {
    await undone(h, async () => {
      await takeBack56(h);
      const phone = await inUse(OWNER);
      await corrected(1, 'B1-right');
      await soldHere(phone, 1);
      // The app writes the number on the receipt as it was at that moment.
      await h.exec(`update sale_items set batch_no_snapshot = 'B1' where batch_id = '${batch(1)}'`);
      await comesIn(4, 'B1');
      await expect(phone.sync()).rejects.toThrow(/UNIQUE constraint failed: batches/);

      await h.exec(migrationBody('20261227040000_reused_batch_numbers.sql'));
      await phone.sync();
      await expectEverything(phone, OWNER);
      expect(phone.batches()).toEqual(await serverBatches());
    });
  }, 60_000);

  it('is heard of as soon as the number is in use again by a phone that had sold the batch meanwhile', async () => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await corrected(1, 'B1-right');
      await soldHere(phone, 1);
      await phone.sync();
      // Here the sale is the newer one. That is as it was, and in nobody's way yet.
      expect(numberOf(phone.batches(), 1)).toBe('B1');
      await comesIn(4, 'B1');
      await phone.sync();
      expect(phone.batches()).toEqual(await serverBatches());
    });
  }, 60_000);

  it.each([
    { what: 'had sold the batch five minutes ago', sold: true, minutes: 4 },
    { what: 'had not sold it', sold: false, minutes: 9 },
  ])('does not hide what was changed $minutes minutes ago on a phone that has a connection only now, from one that $what', async ({ sold, minutes }) => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await corrected(1, 'B1-right');
      if (sold) await soldHere(phone, 1);
      await comesIn(4, 'B1');
      await phone.sync();
      await h.exec(`update batches set sale_price = 250, updated_at = '${minutesAgo(minutes)}' where id = '${batch(1)}'`);
      await phone.sync();
      expect(phone.batches()).toEqual(await serverBatches());
      expect(phone.batches()[0]).toMatchObject({ batch_no: 'B1-right', sale_price: 250 });
    });
  }, 60_000);

  const dearerHere = (): string => `update batches set sale_price = 300, updated_at = '${minutesAgo(5)}' where id = '${batch(1)}'`;
  it.each([
    { what: 'sale', here: () => oneSold(1, 5) },
    { what: 'change', here: dearerHere },
  ])('waits, on a phone with a later $what of the batch that the server refused, until it is sold once more', async ({ here }) => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      phone.does(here());
      await expect(phone.sync()).rejects.toThrow(/UNIQUE constraint failed: batches/);
      await soldElsewhere(1);
      await phone.sync();
      expect(phone.batches()).toEqual(await serverBatches());
    });
  }, 60_000);

  it('waits, on a phone with a later sale of the batch that the server has not got yet, until it has', async () => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      const sale = oneSold(1, 5);
      phone.does(sale);
      await expect(phone.sync()).rejects.toThrow(/UNIQUE constraint failed: batches/);
      await h.exec(sale);
      await phone.sync();
      expect(phone.batches()).toEqual(await serverBatches());
    });
  }, 60_000);

  it('waits, on a phone with such a change, until somebody signs in there after that sale, when a page of other rows came between the two', async () => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await aPageApart(async () => {
        await corrected(1, 'B1-right');
        await comesIn(4, 'B1');
      }, [], batchRows(4));
      await longBefore();
      phone.does(dearerHere());
      await expect(phone.sync()).rejects.toThrow(/UNIQUE constraint failed: batches/);
      await soldElsewhere(1);
      await expect(phone.sync()).rejects.toThrow(/UNIQUE constraint failed: batches/);
      await phone.signIn();
      await expectEverything(phone, OWNER);
      expect(phone.batches()).toEqual(await serverBatches());
    });
  }, 60_000);

  it('does not stop a phone that gave two batches their old numbers back, when the price of one was changed elsewhere meanwhile', async () => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await corrected(1, 'for a moment', 30);
      await corrected(2, 'B1', 29);
      await corrected(1, 'B2', 28);
      await phone.sync();
      expect(phone.batches()).toEqual(await serverBatches());

      const sends = [
        changedHere(phone, 1, { batch_no: 'for a moment' }, 9),
        changedHere(phone, 2, { batch_no: 'B2' }, 7),
        changedHere(phone, 1, { batch_no: 'B1' }, 6),
      ];
      // For the server the first of the three is older than this, so that B2 is not free.
      await h.exec(`update batches set sale_price = 250, updated_at = '${minutesAgo(8)}' where id = '${batch(1)}'`);
      for (const send of sends) await send();
      await phone.sync();
      expect(phone.batches()).toEqual(await serverBatches());
      expect(phone.questions()).toEqual([]);
    });
  }, 60_000);

  it('reaches a phone whose own change of that batch the server refused before, and the owner is asked about it by its right number', async () => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      phone.does(`update batches set sale_price = 300, updated_at = '${minutesAgo(12)}' where id = '${batch(1)}'`);
      writesDown(phone, 'failed', { batch_no: 'B1', sale_price: 300, updated_at: minutesAgo(12) });
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      await soldElsewhere(1);
      await phone.sync();
      expect(phone.batches()).toEqual(await serverBatches());
      expect(phone.questions()).toEqual([{ here: '300 B1', there: '200 B1-right' }]);
    });
  }, 60_000);

  it('may ask who put two numbers right on two phones, but by the same number here and there', async () => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      // Refused here, and then done on the other phone.
      phone.does(`
        update batches set batch_no = 'for a moment', updated_at = '${minutesAgo(30)}' where id = '${batch(1)}';
        update batches set batch_no = 'B1', updated_at = '${minutesAgo(30)}' where id = '${batch(2)}';
        update batches set batch_no = 'B2', updated_at = '${minutesAgo(30)}' where id = '${batch(1)}'`);
      const { row } = await h.one<{ row: object }>('select to_jsonb(b.*) as row from batches b where id = $1', [batch(1)]);
      writesDown(phone, 'failed', { ...row, batch_no: 'B2', updated_at: minutesAgo(30) });
      await corrected(1, 'for a moment', 12);
      await corrected(2, 'B1', 11);
      await corrected(1, 'B2', 10);
      await phone.sync();
      expect(phone.batches()).toEqual(await serverBatches());
      const asked = phone.questions() as { here: string; there: string }[];
      expect(asked.map(({ here, there }) => [here, there.trimEnd()])).toEqual([['200 B2', '200 B2']]);
    });
  }, 60_000);

  it('asks nobody anything when the same was done on two phones', async () => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      phone.does(`update batches set batch_no = 'B1-right', updated_at = '${minutesAgo(1)}' where id = '${batch(1)}'`);
      const { row } = await h.one<{ row: object }>('select to_jsonb(b.*) as row from batches b where id = $1', [batch(1)]);
      writesDown(phone, 'failed', { ...row, updated_at: minutesAgo(1) });
      await phone.sync();
      expect(phone.batches()).toEqual(await serverBatches());
      expect(phone.questions()).toEqual([]);
    });
  }, 60_000);

  it('does not stop a phone that corrected a number itself and used it again, when the server refused both', async () => {
    await undone(h, async () => {
      // It had been corrected once before, long ago.
      await corrected(1, 'B-1');
      await corrected(1, 'B1');
      const phone = await inUse(OWNER);
      phone.does(`
        update batches set batch_no = 'B1-right', updated_at = '${minutesAgo(5)}' where id = '${batch(1)}';
        insert into batches (id, shop_id, medicine_id, batch_no, purchase_price, sale_price, created_at, updated_at)
          values ('${batch(9)}', '${SHOP_A}', '${fullShopId('a', 'medicines', 1)}', 'B1', 100, 200, '${minutesAgo(4)}', '${minutesAgo(4)}')`);
      // Its price was changed on another phone before that, which is why.
      await h.exec(`update batches set sale_price = 250, updated_at = '${minutesAgo(30)}' where id = '${batch(1)}'`);
      await comesIn(4, 'B4');
      await phone.sync();
      expect(phone.batches().map(({ batch_no }) => batch_no)).toEqual(['B1-right', 'B2', 'B3', 'B4', 'B1']);
    });
  }, 60_000);

  /** Five minutes ago, and nobody else knows: the server refused it, or has not got it yet. */
  const ONLY_HERE: { what: string; numbers: string[]; does: () => string }[] = [
    { what: 'corrected it once more and used that number again', numbers: ['B1-better', 'B2', 'B3', 'B1', 'B1-right'], does: () => `
      update batches set batch_no = 'B1-better', updated_at = '${minutesAgo(5)}' where id = '${batch(1)}';
      insert into batches (id, shop_id, medicine_id, batch_no, purchase_price, sale_price, created_at, updated_at)
        values ('${batch(9)}', '${SHOP_A}', '${fullShopId('a', 'medicines', 1)}', 'B1-right', 100, 200, '${minutesAgo(5)}', '${minutesAgo(5)}')` },
    { what: 'gave the two their old numbers back', numbers: ['B1', 'B2', 'B3', 'B1-right'], does: () => `
      update batches set batch_no = 'for a moment', updated_at = '${minutesAgo(5)}' where id = '${batch(1)}';
      update batches set batch_no = 'B1-right', updated_at = '${minutesAgo(5)}' where id = '${batch(4)}';
      update batches set batch_no = 'B1', updated_at = '${minutesAgo(5)}' where id = '${batch(1)}'` },
  ];
  it.each(ONLY_HERE)('does not stop a phone that heard of it and then $what, whatever is sold after that', async ({ numbers, does }) => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      await h.exec(`update batches set updated_at = '${minutesAgo(9)}' where id = '${batch(4)}'`);
      await phone.sync();
      expect(phone.batches()).toEqual(await serverBatches());

      phone.does(does());
      const here = (): string[] => phone.batches().map(({ batch_no }) => batch_no);
      await soldElsewhere(4);
      await phone.sync();
      expect(here()).toEqual(numbers);
      // Somebody signs in on it.
      await phone.signIn();
      expect(here()).toEqual(numbers);
      await soldElsewhere(1);
      await phone.sync();
      expect(here()).toEqual(numbers);
    });
  }, 60_000);

  it('reaches every phone each time a number of that batch is used again, also when it was sold on a phone whose clock is an hour ahead', async () => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await soldHere(phone, 1, -60);
      const numbers = ['B1', 'B1-wrong', 'B1-right', 'B1-better', 'B1-best'];
      for (let n = 1; n < numbers.length; n += 1) {
        await corrected(1, numbers[n]!);
        await comesIn(3 + n, numbers[n - 1]!);
        await phone.sync();
        await expectEverything(phone, OWNER);
        expect(phone.batches()).toEqual(await serverBatches());
      }
    });
  }, 60_000);

  it('reaches a phone in use and a new one, also when hundreds of numbers are in use again', async () => {
    await undone(h, async () => {
      const MANY = 300;
      const all = Array.from({ length: MANY }, (_, index) => index + 1);
      const manyComeIn = (from: number): Promise<void> => h.exec(`
        insert into batches (id, shop_id, medicine_id, batch_no, purchase_price, sale_price)
          select ('${batch(0).slice(0, -6)}' || lpad((${from} + n)::text, 6, '0'))::uuid, '${SHOP_A}', '${fullShopId('a', 'medicines', 1)}', 'C' || n, 100, 200
            from generate_series(1, ${MANY}) n`);
      await manyComeIn(1000);
      const phone = await inUse(OWNER);
      await h.exec(`update batches set batch_no = batch_no || '-right', updated_at = '${minutesAgo(10)}' where batch_no like 'C%'`);
      await manyComeIn(2000);
      const placed = (from: number): RowRef[] => all.map((n) => ({ table: 'batches', id: batch(from + n) }));
      await changedInOrder(h, [...placed(2000), ...placed(1000)], { from: LATER });

      await phone.sync();
      expect(phone.batches()).toEqual(await serverBatches());
      const another = await newPhone(OWNER);
      await another.signIn();
      await expectEverything(another, OWNER);
      expect(another.batches()).toEqual(await serverBatches());
    });
  }, 60_000);

  describe('for somebody who only looks back at the sales', () => {
    /** They get a batch only with a sale that names it, so of the correction alone they hear nothing. */
    const looksBack = async (): Promise<Phone> => {
      await switchOn(h, STAFF_A, 'sale_history');
      const phone = await inUse(CASHIER);
      expect(phone.batches().map(({ batch_no }) => batch_no)).toEqual(['B1']);
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      await sellAgain(h, 'a', SHOP_A, OWNER_A, { n: 99, of: 1 });
      await h.exec(`update sale_items set batch_id = '${batch(4)}' where id = '${fullShopId('a', 'sale_items', 99)}'`);
      return phone;
    };

    it('stopped their phone for good before migration 56', async () => {
      await undone(h, async () => {
        await takeBack56(h);
        const phone = await looksBack();
        await expect(phone.sync()).rejects.toThrow(/UNIQUE constraint failed: batches/);
        await expect(phone.sync()).rejects.toThrow(/UNIQUE constraint failed: batches/);
      });
    }, 60_000);

    it('does not trouble their phone, and all numbers are right once they may see the stock', async () => {
      await undone(h, async () => {
        const phone = await looksBack();
        await phone.sync();
        expect(names(phone.rows())).toEqual(names(await onServer(CASHIER)));
        // The two their sales name, by their right numbers: the owner may use this phone next, and send up what is on it.
        expect(phone.batches()).toEqual((await serverBatches()).filter(({ id }) => [batch(1), batch(4)].includes(id)));
        expect(phone.brokenLinks()).toEqual([]);

        await switchOn(h, STAFF_A, 'sale_history', 'inventory_view');
        await phone.sync();
        await expectEverything(phone, CASHIER);
        expect(phone.batches()).toEqual(await serverBatches());
        expect(phone.questions()).toEqual([]);
      });
    }, 60_000);
  });
});
