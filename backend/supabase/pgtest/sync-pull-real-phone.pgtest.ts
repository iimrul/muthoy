import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import phoneMigrations from '../../../apps/mobile/db/test/migrations';
import {
  addSets, changedInOrder, fullShopId, migrationBody, parentsFirst, phoneLinks, seedFullShop, sellAgain, switchOn, takeBack53,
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
  const { resolveConflict } = await import('../../../apps/mobile/db/conflicts');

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
    batches: (): Batch[] => sqlite.prepare('select id, batch_no, purchase_price, sale_price from batches order by id').all()
      .map((row) => ({ ...(row as unknown as Batch) })),
    /** Something happens on this phone itself. */
    does: (sql: string): void => { sqlite.exec(sql); },
    /** What the owner is asked about, "this was changed on two phones": the price and the number on each. */
    questions: () => sqlite.prepare(`select local_value ->> '$.sale_price' || ' ' || (local_value ->> '$.batch_no') as here,
      remote_value ->> '$.sale_price' || ' ' || (remote_value ->> '$.batch_no') as there from conflict_queue`).all().map((row) => ({ ...(row as object) })),
    /** What the owner says to the one question there is, and the batch numbers that wait to be sent up after that. */
    answers: async (answer: 'keep_local' | 'keep_remote'): Promise<string[]> => {
      const [{ id }] = sqlite.prepare('select id from conflict_queue where resolved = 0').all() as [{ id: string }];
      await resolveConflict(SHOP_A, id, person.id, answer, () => true);
      return sqlite.prepare(`select payload ->> '$.batch_no' as n from sync_queue where status = 'pending'`).all().map((row) => (row as { n: string }).n);
    },
    stock: () => sqlite.prepare('select id, stock from batches order by id').all().map((row) => ({ ...(row as object) })),
    /** Batches whose stock is not the sum of their movements. */
    wrongStock: () => count(`select count(*) n from batches b where b.stock <>
      (select coalesce(sum(m.change_qty), 0) from inventory_movements m where m.batch_id = b.id)`),
  };
}
type Phone = Awaited<ReturnType<typeof newPhone>>;
interface Batch { id: string; batch_no: string; purchase_price: number; sale_price: number }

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
 * cannot store the other batch. Once two batches of a medicine have had the same
 * number, the server sends all of them with each of them (migration 56).
 */
describe('a batch number that was corrected and then used for another batch', () => {
  const batch = (n: number): string => fullShopId('a', 'batches', n);
  const minutesAgo = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();
  const serverBatches = (): Promise<Batch[]> =>
    h.all('select id, batch_no, purchase_price::int, sale_price::int from batches where shop_id = $1 order by id', [SHOP_A]);

  /** Another batch comes in. */
  const comesIn = (n: number, number: string, medicine = 1): Promise<void> => h.exec(`
    insert into batches (id, shop_id, medicine_id, batch_no, purchase_price, sale_price)
      values ('${batch(n)}', '${SHOP_A}', '${fullShopId('a', 'medicines', medicine)}', '${number}', 100, 200)`);
  /** On another phone, which has sent it up since. */
  const corrected = (n: number, number: string, at = 10): Promise<void> =>
    h.exec(`update batches set batch_no = '${number}', updated_at = '${minutesAgo(at)}' where id = '${batch(n)}'`);
  let sales = 0;
  /** What selling one piece leaves in the stock ledger, of a phone and of the server alike. */
  const oneSold = (id: string, at: number): string => {
    sales += 1;
    const when = minutesAgo(at);
    return `insert into inventory_movements (id, shop_id, batch_id, change_qty, reason, created_by, created_at, updated_at)
      values ('5a1e0000-0000-4000-8000-${String(sales).padStart(12, '0')}', '${SHOP_A}', '${id}', -1, 'sale', '${OWNER_A}', '${when}', '${when}')`;
  };
  const soldElsewhere = (n: number): Promise<void> => h.exec(oneSold(batch(n), 1));
  /** Without a connection; when it is back a phone sends its own sales up before it asks for anything. */
  const soldHere = async (phone: Phone, n: number, at = 5): Promise<void> => {
    const sale = oneSold(batch(n), at);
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
  const batchRows = (...numbers: number[]): RowRef[] => numbers.map((n) => ({ table: 'batches', id: batch(n) }));

  let changes = 0;
  /** What a phone writes down for a change of a batch, beside the row itself: that it waits, was sent up, or was refused. */
  const writesDown = (phone: Phone, status: 'pending' | 'sent' | 'failed', payload: object, n = 1): ((answer: 'sent' | 'failed') => void) => {
    changes += 1;
    const id = `change-${changes}`;
    phone.does(`insert into sync_queue (id, seq, shop_id, table_name, row_id, op, status, payload)
      values ('${id}', ${changes}, '${SHOP_A}', 'batches', '${batch(n)}', 'update', '${status}', '${JSON.stringify(payload)}')`);
    return (answer) => phone.does(`update sync_queue set status = '${answer}' where id = '${id}'`);
  };
  /** Changed on this phone. What this gives back sends it up: all of that batch, as this phone had it at that moment. */
  const changedHere = (phone: Phone, n: number, change: Partial<Batch>, at: number): (() => Promise<void>) => {
    const when = minutesAgo(at);
    const values = Object.entries({ ...change, updated_at: when }).map(([name, value]) => `${name} = '${value}'`);
    phone.does(`update batches set ${values.join(', ')} where id = '${batch(n)}'`);
    const { batch_no, sale_price } = phone.batches().find(({ id }) => id === batch(n))!;
    const mine = { batch_no, sale_price, updated_at: when };
    const answered = writesDown(phone, 'pending', mine, n);
    return async () => {
      const { row } = await h.one<{ row: object }>('select to_jsonb(b.*) as row from batches b where id = $1', [batch(n)]);
      await h.exec('savepoint sent');
      const { ok } = await applyRow(h, { table: 'batches', op: 'update', row: { ...row, ...mine }, shopId: SHOP_A, callerUserId: OWNER_A });
      if (!ok) await h.exec('rollback to savepoint sent');
      answered(ok ? 'sent' : 'failed');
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
  /** Medicine 1 gets this many batches more. */
  const manyComeIn = async (many: number): Promise<void> => {
    for (let n = 0; n < many; n += 1) await comesIn(20 + n, `C${20 + n}`);
  };

  let sheets = 0;
  /** A sheet from the panel (51) with one line: ten pieces of medicine 1, and no batch number. The panel puts this one. */
  const sheetWithoutNumbers = async (): Promise<void> => {
    sheets += 1;
    const line = {
      line: 2, medicine: null, medicine_id: fullShopId('a', 'medicines', 1), batch_no: 'NO-BATCH', expiry_date: null, stock: 10, purchase_price: 100, sale_price: 200,
    };
    const { added } = await h.one<{ added: number }>(
      `select (admin_upload_medicines($1, 'team', $2, 1, 1, '[]', $3::jsonb)->>'batches_added')::int as added`,
      [SHOP_A, String(sheets).padStart(64, '0'), JSON.stringify([line])]);
    expect(added).toBe(1);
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
    { what: 'a sheet from the panel had no number for it, and after that was put right the next sheet had none again', happens: async (phone) => {
      await sheetWithoutNumbers();
      await phone.sync();
      const { id } = await h.one<{ id: string }>(`select id from batches where batch_no = 'NO-BATCH'`);
      await h.exec(`update batches set batch_no = 'B5', updated_at = '${minutesAgo(0)}' where id = '${id}'`);
      await sheetWithoutNumbers();
      await h.exec(oneSold(id, 0));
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
    { what: 'another number differed from it only by a space, and was used again as well', happens: async () => {
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      await corrected(2, 'B1 ');
      await comesIn(5, 'B2');
      await soldElsewhere(1);
    } },
    { what: 'that medicine got a hundred and twenty batches', happens: async () => {
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      await manyComeIn(116);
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
    { what: 'a page of other rows came after that, and then both were sold', happens: () => aPageApart(async () => {
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
    }, [], batchRows(4, 1)) },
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

  it('lets a phone that had stopped go on once the second batch gets another number, when no receipt tells the old one', async () => {
    await undone(h, async () => {
      await takeBack56(h);
      const phone = await inUse(OWNER);
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      await soldElsewhere(1);
      await expect(phone.sync()).rejects.toThrow(/UNIQUE constraint failed: batches/);

      await h.exec(migrationBody('20261227040000_reused_batch_numbers.sql'));
      await expect(phone.sync()).rejects.toThrow(/UNIQUE constraint failed: batches/);
      await corrected(1, 'B1-better', 1);
      await expect(phone.sync()).rejects.toThrow(/UNIQUE constraint failed: batches/);
      await corrected(4, 'B4', 0);
      await phone.sync();
      await expectEverything(phone, OWNER);
      expect(phone.batches()).toEqual(await serverBatches());
    });
  }, 60_000);

  it('leaves the old number on a phone that had sold the batch meanwhile, as before, until that number is used again', async () => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await corrected(1, 'B1-right');
      await soldHere(phone, 1);
      await phone.sync();
      expect(phone.batches().map(({ batch_no }) => batch_no)).toEqual(['B1', 'B2', 'B3']);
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

  const now = (): string => `updated_at = '${minutesAgo(0)}'`;
  /** A moment ago on this phone, and nobody else knows: the server refused it, or has not got it yet. */
  const ONLY_HERE: { what: string; heard: boolean; does: () => string }[] = [
    { what: 'sold the corrected batch', heard: false, does: () => oneSold(batch(1), 0) },
    { what: 'changed its price', heard: false, does: () => `update batches set sale_price = 300, ${now()} where id = '${batch(1)}'` },
    { what: 'corrected it to another number', heard: false, does: () => `update batches set batch_no = 'B1-mine', ${now()} where id = '${batch(1)}'` },
    { what: 'gave the two their old numbers back', heard: true, does: () => `
      update batches set batch_no = 'for a moment', ${now()} where id = '${batch(1)}';
      update batches set batch_no = 'B1-right', ${now()} where id = '${batch(4)}';
      update batches set batch_no = 'B1', ${now()} where id = '${batch(1)}'` },
  ];
  it.each(ONLY_HERE.flatMap((one) => [
    { ...one, how: 'asks for what is new', asks: (phone: Phone) => phone.sync() },
    { ...one, how: 'somebody signs in', asks: (phone: Phone) => phone.signIn() },
  ]))('reaches also a phone that $what, when nobody else knows of that and $how', async ({ heard, does, asks }) => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      if (heard) {
        await phone.sync();
        await soldElsewhere(4);
      }
      phone.does(does());
      await asks(phone);
      expect(phone.batches()).toEqual(await serverBatches());
      expect(phone.brokenLinks()).toEqual([]);
    });
  }, 60_000);

  // The one is the page as it was. In the other the phone would stop if it kept what it has, so there the owner sees the
  // server's price until this one is sent up: that much is the price of going on.
  it.each([
    { where: 'a number was only corrected', meanwhile: 300, again: false },
    { where: 'a number was used again', meanwhile: 200, again: true },
  ])('does not lose a price that was not sent yet when somebody signs in, and shows $meanwhile until it is, where $where', async ({ meanwhile, again }) => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await corrected(1, 'B1-right');
      if (again) await comesIn(4, 'B1');
      await phone.sync();
      const sends = changedHere(phone, 1, { sale_price: 300 }, 0);
      await phone.signIn();
      expect(phone.batches()[0]).toMatchObject({ batch_no: 'B1-right', sale_price: meanwhile });
      expect(phone.questions()).toEqual([{ here: '300 B1-right', there: '200 B1-right' }]);
      await sends();
      await phone.sync();
      expect(phone.batches()[0]).toMatchObject({ batch_no: 'B1-right', sale_price: 300 });
      expect(phone.batches()).toEqual(await serverBatches());
    });
  }, 60_000);

  /** On this phone the numbers of these two were the wrong way round. What sends the three changes up. */
  const swappedHere = (phone: Phone, one = 1, other = 2): (() => Promise<void>)[] => [
    changedHere(phone, one, { batch_no: 'for a moment' }, 9),
    changedHere(phone, other, { batch_no: `B${one}` }, 8),
    changedHere(phone, one, { batch_no: `B${other}` }, 7),
  ];
  const dearerElsewhere = (at: number, ...numbers: number[]): Promise<void> => h.exec(`
    update batches set sale_price = 250, updated_at = '${minutesAgo(at)}' where id in (${numbers.map((n) => `'${batch(n)}'`).join(', ')})`);

  it.each([
    { what: 'came too late', before: [] },
    { what: 'came too late, and one had been corrected before', before: ['B-1', 'B1'] },
  ])('stands in the way of no phone that put two numbers the other way round, which $what', async ({ before }) => {
    await undone(h, async () => {
      for (const number of before) await corrected(1, number);
      const phone = await inUse(OWNER);
      const sends = swappedHere(phone);
      await dearerElsewhere(5, 1, 2);
      for (const send of sends) await send();
      await phone.sync();
      expect(phone.batches()).toEqual(await serverBatches());
      expect(phone.batches().map(({ batch_no }) => batch_no)).toEqual(['B1', 'B2', 'B3']);
      expect(phone.questions()).toEqual([]);
    });
  }, 60_000);

  it.each([
    { what: 'a price', does: (phone: Phone) => { changedHere(phone, 2, { sale_price: 300 }, 0); } },
    { what: 'two numbers, put the other way round', does: (phone: Phone) => { swappedHere(phone, 2, 3); } },
  ])('leaves alone what only this phone knows about the other batches of that medicine: $what', async ({ does }) => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      does(phone);
      const mine = phone.batches();
      const isMine = ({ id }: Batch): boolean => [batch(2), batch(3)].includes(id);
      await soldElsewhere(1);
      await phone.sync();
      expect(phone.batches().filter(isMine)).toEqual(mine.filter(isMine));
      expect(phone.batches().filter((one) => !isMine(one))).toEqual((await serverBatches()).filter((one) => !isMine(one)));
      expect(phone.questions()).toEqual([]);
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
      await dearerElsewhere(8, 1);
      for (const send of sends) await send();
      await phone.sync();
      expect(phone.batches()).toEqual(await serverBatches());
      expect(phone.questions()).toEqual([]);
    });
  }, 60_000);

  /** On this phone `mine` has the number that the server has for the first of `theirs`, and nobody else knows: it was refused, or not sent yet. */
  const ONLY_THERE: { what: string; mine: number; theirs: number[]; does: (phone: Phone) => Promise<void> }[] = [
    { what: 'put two numbers the other way round', mine: 2, theirs: [1, 2], does: async (phone) => {
      swappedHere(phone);
      await dearerElsewhere(5, 1, 2);
    } },
    { what: 'gave a batch the number of one that came in elsewhere', mine: 1, theirs: [4], does: async (phone) => {
      changedHere(phone, 1, { batch_no: 'B4' }, 5);
      await comesIn(4, 'B4');
    } },
    { what: 'gave the number that was used again to a third batch', mine: 2, theirs: [4], does: async (phone) => {
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      changedHere(phone, 1, { batch_no: 'B1-mine' }, 0);
      changedHere(phone, 2, { batch_no: 'B1' }, 0);
    } },
    { what: 'has a new batch under the right number of the corrected one', mine: 9, theirs: [1], does: async (phone) => {
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      await phone.sync();
      changedHere(phone, 1, { batch_no: 'B1-better' }, 0);
      phone.does(`
        insert into batches (id, shop_id, medicine_id, batch_no, purchase_price, sale_price, created_at, updated_at)
          values ('${batch(9)}', '${SHOP_A}', '${fullShopId('a', 'medicines', 1)}', 'B1-right', 100, 200, '${minutesAgo(0)}', '${minutesAgo(0)}')`);
      // Not the one with that number, but one that comes with it.
      await soldElsewhere(4);
    } },
  ];
  it.each(ONLY_THERE.flatMap((one) => [
    { ...one, until: 'that one gets another number there', helps: async (phone: Phone): Promise<unknown> => {
      phone.does(`update batches set batch_no = 'B9' where id = '${batch(one.mine)}'`);
      return phone.sync();
    } },
    { ...one, until: 'the one on the server does, when somebody has to sign in first', helps: async (phone: Phone): Promise<unknown> => {
      for (const n of one.theirs) await corrected(n, `B9-${n}`, 0);
      return phone.signIn();
    } },
  ]))('still stops a phone that $what, and is the only one that knows, until $until', async ({ theirs, does, helps }) => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await does(phone);
      await expect(phone.sync()).rejects.toThrow(/UNIQUE constraint failed: batches/);
      await expect(phone.signIn()).rejects.toThrow(/UNIQUE constraint failed: batches/);
      await helps(phone);
      const isTheirs = ({ id }: Batch): boolean => theirs.some((n) => batch(n) === id);
      expect(phone.batches().filter(isTheirs)).toEqual((await serverBatches()).filter(isTheirs));
      expect(phone.brokenLinks()).toEqual([]);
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

  it.each([
    { answer: 'keep_remote' as const, waits: [] },
    { answer: 'keep_local' as const, waits: ['B1-right'] },
  ])('may ask who corrected a number that was corrected on another phone too, and leaves the right one after $answer', async ({ answer, waits }) => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      // Refused here, and done on the other phone.
      phone.does(`update batches set batch_no = 'B1-right', updated_at = '${minutesAgo(30)}' where id = '${batch(1)}'`);
      const { row } = await h.one<{ row: object }>('select to_jsonb(b.*) as row from batches b where id = $1', [batch(1)]);
      writesDown(phone, 'failed', { ...row, batch_no: 'B1-right', updated_at: minutesAgo(30) });
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      await phone.sync();
      expect(phone.batches()).toEqual(await serverBatches());
      expect(phone.questions()).toEqual([{ here: '200 B1-right', there: '200 B1-right' }]);
      expect(await phone.answers(answer)).toEqual(waits);
      expect(phone.batches()).toEqual(await serverBatches());
    });
  }, 60_000);

  /** A minute goes by after this phone has synced: the server has heard of every sale a minute longer ago. */
  const aMinuteLater = (): Promise<void> => untriggered(h, () => h.exec(`
    update inventory_movements set server_changed_at = server_changed_at - interval '1 minute'`));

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
        await aMinuteLater();
      }
    });
  }, 60_000);

  it('shows every phone a new price, too, when it was sold on a phone whose clock is an hour ahead', async () => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await soldHere(phone, 1, -60);
      await corrected(1, 'B1-right');
      await comesIn(4, 'B1');
      await phone.sync();
      for (const price of [250, 260]) {
        await aMinuteLater();
        await h.exec(`update batches set sale_price = ${price}, updated_at = '${minutesAgo(0)}' where id = '${batch(1)}'`);
        await phone.sync();
        expect(phone.batches()[0]).toMatchObject({ batch_no: 'B1-right', sale_price: price });
        expect(phone.batches()).toEqual(await serverBatches());
      }
    });
  }, 60_000);

  it('reaches such a phone also when the batch gets a number a second time', async () => {
    await undone(h, async () => {
      const phone = await inUse(OWNER);
      await soldHere(phone, 1, -60);
      const steps: [number: string, happens: () => Promise<void>][] = [
        ['B1-right', () => comesIn(4, 'B1')],
        ['B1', async () => {}],
        ['B1-right', () => comesIn(5, 'B1')],
      ];
      for (const [number, happens] of steps) {
        if (number === 'B1') await corrected(4, 'B4');
        await corrected(1, number);
        await happens();
        await phone.sync();
        expect(phone.batches()).toEqual(await serverBatches());
        await aMinuteLater();
      }
    });
  }, 60_000);

  it('reaches a phone in use and a new one, also when a hundred and fifty medicines have such a number', async () => {
    await undone(h, async () => {
      const MANY = 150;
      const all = Array.from({ length: MANY }, (_, index) => index + 1);
      const idOf = (table: 'medicines' | 'batches', from: number): string => `('${fullShopId('a', table, 0).slice(0, -6)}' || lpad((${from} + n)::text, 6, '0'))::uuid`;
      const oneEach = (from: number): Promise<void> => h.exec(`
        insert into batches (id, shop_id, medicine_id, batch_no, purchase_price, sale_price)
          select ${idOf('batches', from)}, '${SHOP_A}', ${idOf('medicines', 1000)}, 'C1', 100, 200 from generate_series(1, ${MANY}) n`);
      await h.exec(`insert into medicines (id, shop_id, name) select ${idOf('medicines', 1000)}, '${SHOP_A}', 'M' || n from generate_series(1, ${MANY}) n`);
      await oneEach(1000);
      const phone = await inUse(OWNER);
      await h.exec(`update batches set batch_no = 'C1-right', updated_at = '${minutesAgo(10)}' where batch_no = 'C1'`);
      await oneEach(2000);
      await changedInOrder(h, batchRows(...all.map((n) => 2000 + n), ...all.map((n) => 1000 + n)), { from: LATER });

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
