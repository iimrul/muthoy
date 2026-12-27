import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  catalog, changedInOrder, EVERY_WAY, fullShopId, migrationBody, parentsFirst, phoneLinks, secondsIn, seedFullShop, sellAgain, switchOn,
  takeBack54, takeBack56, undone, untriggered, type PulledRow, type RowRef, type Switch,
} from './fullShop';
import {
  applyRow, createHarness, MANAGER_A, OWNER_A, OWNER_B, ROLE_OWNER_A, ROLE_OWNER_B, seedShops, SHOP_A, SHOP_B, STAFF_A, type Harness,
} from './harness';

/**
 * Migration 56: a batch number that was corrected can be used for another batch
 * (founder, 2026-12-27: "৳0 আর ব্যাচ নম্বরের ভুল DEV-এ ঠিক করো").
 *
 * Two batches of one medicine cannot have the same number, on the server and on
 * the phone alike. When batch 1 was corrected from B1 to something else and B1
 * was then used for batch 2, a phone that did not know of the correction yet
 * could not store batch 2, and never received anything again.
 *
 * The app's own code meets this in sync-pull-real-phone. Here is what the server
 * writes down, what it sends, and the migration itself.
 */

const MIGRATION_55 = '20261227030000_credit_viewers_get_credits.sql';
const MIGRATION_56 = '20261227040000_reused_batch_numbers.sql';

const OUTER = 'sync_pull_changes_b2';
const PAGE = 'sync_pull_changes_b2_pre_role_credit';
/** The page as it was before: migration 54's. */
const PAGE_54 = 'sync_pull_changes_b2_pre_reused_numbers';
const PARENTS = 'sync_pull_changes_b2_pre_parents';
const GIVEN_UP = 'batch_number_given_up';
const SIGNATURE = '(uuid,uuid,timestamptz,text,uuid,integer)';
const signatureOf = (name: string): string => (name === GIVEN_UP ? '()' : SIGNATURE);

interface Row extends PulledRow { updated_at: string }
interface PullOptions { since?: Row; limit?: number | null; from?: string; shop?: string }

let h: Harness;

const batch = (n: number): string => fullShopId('a', 'batches', n);
const medicine = (n: number): string => fullShopId('a', 'medicines', n);
const refOf = (row: Row): RowRef => ({ table: row.table_name, id: row.row_id });
const nameOf = (row: Row): string => `${row.table_name} ${row.row_id}`;
const minutesAgo = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();
/** A phone reads a time to the millisecond. */
const asAPhoneReadsIt = (row: Row): number => new Date(row.row_data.updated_at as string).getTime();

async function pull(who: string, { since, limit = 500, from = OUTER, shop = SHOP_A }: PullOptions = {}): Promise<Row[]> {
  return h.all<Row>(
    `select table_name, row_id, updated_at::text, row_data from ${from}($1, $2, $3::timestamptz, $4, $5::uuid, $6)`,
    [shop, who, since?.updated_at ?? null, since?.table_name ?? null, since?.row_id ?? null, limit],
  );
}
/** The last row a phone has that heard everything until now. */
const lastRow = async (): Promise<Row> => (await pull(OWNER_A)).at(-1)!;

const comesIn = (n: number, number: string, of = 1): Promise<void> => h.exec(`
  insert into batches (id, shop_id, medicine_id, batch_no, purchase_price, sale_price)
    values ('${batch(n)}', '${SHOP_A}', '${medicine(of)}', '${number}', 100, 200)`);
const corrected = (n: number, number: string, at = minutesAgo(10)): Promise<void> =>
  h.exec(`update batches set batch_no = '${number}', updated_at = '${at}' where id = '${batch(n)}'`);
const dearer = (n: number, at: string): Promise<void> =>
  h.exec(`update batches set sale_price = sale_price + 1, updated_at = '${at}' where id = '${batch(n)}'`);
const sold = (n: number, at = minutesAgo(1)): Promise<void> => h.exec(`
  insert into inventory_movements (id, shop_id, batch_id, change_qty, reason, created_by, created_at, updated_at)
    values (gen_random_uuid(), '${SHOP_A}', '${batch(n)}', -1, 'sale', '${OWNER_A}', '${at}', '${at}')`);
/** The way a phone sends a batch: the whole row, and its own time. */
async function sentUp(n: number, changed: Record<string, unknown>, at: string): Promise<void> {
  const known = await h.all<{ row: Record<string, unknown> }>(
    'select to_jsonb(b.*) as row from batches b where id = any($1) order by id = $2 desc', [[batch(n), batch(1)], batch(n)]);
  const answer = await applyRow(h, {
    table: 'batches', op: 'update', row: { ...known[0]!.row, id: batch(n), ...changed, updated_at: at }, shopId: SHOP_A, callerUserId: OWNER_A,
  });
  expect(answer).toMatchObject({ ok: true });
}
/** The numbers this batch gave up, and since when another one of its medicine has each. */
const givenUp = async (n: number): Promise<Record<string, string | null>> => Object.fromEntries((await h.all<{ batch_no: string; at: string | null }>(
  'select batch_no, used_again_at::text as at from batch_former_numbers where batch_id = $1', [batch(n)])).map((row) => [row.batch_no, row.at]));
const changedAt = async (n: number): Promise<string> =>
  (await h.one<{ at: string }>('select server_changed_at::text as at from batches where id = $1', [batch(n)])).at;

/** Medicine 1 has the batches B1 and B11; there are two more medicines, and another pharmacy. */
async function openShop(through?: string): Promise<void> {
  h = await createHarness(through ? { through } : {});
  await seedShops(h);
  await seedFullShop(h, 'a', SHOP_A, { owner: OWNER_A, staff: STAFF_A, manager: OWNER_A, ownerRole: ROLE_OWNER_A }, 3);
  await seedFullShop(h, 'b', SHOP_B, { owner: OWNER_B, staff: OWNER_B, manager: OWNER_B, ownerRole: ROLE_OWNER_B }, 1);
  await comesIn(11, 'B11');
}

/** Batch 1 was B1 until it was corrected, and batch 12 came in as B1. The last row a phone had seen before that. */
async function reused(at = minutesAgo(10)): Promise<Row> {
  const last = await lastRow();
  await corrected(1, 'B1-right', at);
  await comesIn(12, 'B1');
  return last;
}

describe('a number that a batch gives up', () => {
  beforeAll(() => openShop(), 180_000);

  afterAll(async () => {
    await h?.close();
  });

  it('is written down when a phone sends the correction', async () => {
    await undone(h, async () => {
      await sentUp(1, { batch_no: 'B1-right' }, minutesAgo(-1));
      expect(Object.keys(await givenUp(1))).toEqual(['B1']);
      await sentUp(1, { batch_no: 'B1-right' }, minutesAgo(-2));
      expect(Object.keys(await givenUp(1))).toEqual(['B1']);
      await sentUp(1, { batch_no: 'B1' }, minutesAgo(-3));
      expect(Object.keys(await givenUp(1)).sort()).toEqual(['B1', 'B1-right']);
      await sentUp(1, { batch_no: 'B1-right' }, minutesAgo(-4));
      expect(Object.keys(await givenUp(1)).sort()).toEqual(['B1', 'B1-right']);
    });
  });

  it('is written down for nothing else that happens to a batch', async () => {
    await undone(h, async () => {
      await sold(1);
      await comesIn(12, 'B12');
      await dearer(1, minutesAgo(5));
      await h.exec(`
        update batches set expiry_date = '2027-12-31', batch_no = 'B1', updated_at = clock_timestamp() where id = '${batch(1)}';
        update batches set is_deleted = true, deleted_at = now() where id = '${batch(11)}';
        update medicines set name = 'Another name' where id = '${medicine(1)}';`);
      expect(await h.all('select * from batch_former_numbers')).toEqual([]);
    });
  });

  it('is in use again from the moment another batch of that medicine has it, and nothing that happens to the two moves that', async () => {
    await undone(h, async () => {
      await corrected(1, 'B1-right');
      // Of another medicine, or in another pharmacy, it is another number.
      await corrected(2, 'B1');
      await h.exec(`update batches set batch_no = 'for a moment' where shop_id = '${SHOP_B}'`);
      await h.exec(`update batches set batch_no = 'B1' where shop_id = '${SHOP_B}'`);
      expect(await givenUp(1)).toEqual({ B1: null });

      await sentUp(12, { batch_no: 'B1' }, minutesAgo(9));
      const first = await changedAt(12);
      expect(await givenUp(1)).toEqual({ B1: first });
      await sold(1);
      await sold(12);
      await sentUp(12, { sale_price: 300 }, minutesAgo(8));
      await sentUp(1, { sale_price: 300 }, minutesAgo(8));
      await h.exec(`update batches set is_deleted = true, deleted_at = now() where id = '${batch(12)}'`);
      expect(await changedAt(12)).not.toBe(first);
      expect(await givenUp(1)).toEqual({ B1: first });

      // It goes on to a third one, and then the first takes it back.
      await corrected(12, 'B12');
      await corrected(11, 'B1');
      const second = await changedAt(11);
      expect(second).not.toBe(first);
      expect(await givenUp(1)).toEqual({ B1: second });
      expect(await givenUp(12)).toEqual({ B1: second });
      await corrected(11, 'B11');
      await corrected(1, 'B1');
      const third = await changedAt(1);
      expect(await givenUp(1)).toEqual({ B1: second, 'B1-right': null });
      expect(await givenUp(12)).toEqual({ B1: third });
      expect(await givenUp(11)).toEqual({ B11: null, B1: third });
    });
  });

  it('is the same one with spaces behind it, and the server takes them off when a phone still has them', async () => {
    await undone(h, async () => {
      await corrected(1, 'B1-right');
      const last = await lastRow();
      const sent = minutesAgo(-5);
      const now = (): Promise<{ batch_no: string; sale_price: number; after: string }> => h.one(
        `select batch_no, sale_price::int, (updated_at - $2::timestamptz)::text as after from batches where id = $1`, [batch(1), sent]);
      await sentUp(1, { batch_no: 'B1-right   ', sale_price: 250 }, sent);
      // A moment later than that phone's own: so it takes them off as well.
      expect(await now()).toEqual({ batch_no: 'B1-right', sale_price: 250, after: '00:00:00.001' });
      expect(told(await pull(OWNER_A, { since: last }))).toEqual(['1 B1-right']);

      // Somebody typed one too many, and takes it off.
      await untriggered(h, () => h.exec(`update batches set batch_no = 'B1-right ', updated_at = '${minutesAgo(1)}' where id = '${batch(1)}'`));
      await sentUp(1, { batch_no: 'B1-right', sale_price: 260 }, sent);
      expect(await now()).toEqual({ batch_no: 'B1-right', sale_price: 260, after: '00:00:00' });
      expect(await givenUp(1)).toEqual({ B1: null });
    });
  });

  it('is forgotten with the batch, and with the pharmacy', async () => {
    await undone(h, async () => {
      await comesIn(12, 'B12');
      await corrected(12, 'B12-right');
      expect(await givenUp(12)).toEqual({ B12: null });
      await h.exec(`delete from batches where id = '${batch(12)}'`);
      expect(await givenUp(12)).toEqual({});
    });
    expect(await h.all(`select confrelid::regclass::text as of, confdeltype::text as gone from pg_constraint
      where conrelid = 'public.batch_former_numbers'::regclass and contype = 'f' order by 1`)).toEqual([{ of: 'batches', gone: 'c' }, { of: 'shops', gone: 'c' }]);
  });

  it('can be read and changed by nobody from outside', async () => {
    const allowed = await h.all(`
      select role, privilege from unnest(array['anon', 'authenticated', 'service_role']) role,
          unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) privilege
        where has_table_privilege(role, 'public.batch_former_numbers', privilege)
      union all
      select role, 'execute' from unnest(array['anon', 'authenticated', 'service_role']) role
        where has_function_privilege(role, 'public.batch_number_given_up()', 'execute')`);
    expect(allowed).toEqual([]);
    expect(await h.one(`select relrowsecurity from pg_class where oid = 'public.batch_former_numbers'::regclass`)).toEqual({ relrowsecurity: true });
  });
});

const SPACES = / +$/;
const numbered = new Map(Array.from({ length: 40 }, (_, n) => [batch(n), n]));
/** Which batch, by which number: "1 B1-right", or "1 B1-right _" when there are spaces behind it. */
const told = (rows: readonly Row[]): string[] =>
  rows.map((row) => `${numbered.get(row.row_id)} ${String(row.row_data.batch_no).replace(SPACES, ' _')}`);

/** What is sent in front of the page. Behind it the page itself must follow, to the letter. */
async function inFront(who: string, options: PullOptions = {}): Promise<Row[]> {
  const whole = await pull(who, options);
  const page = await pull(who, { ...options, from: PAGE_54 });
  const front = whole.slice(0, whole.length - page.length);
  expect(whole.slice(front.length)).toEqual(page);
  expect(front.filter((row) => row.table_name !== 'batches')).toEqual([]);
  return front;
}

describe('a page of the pull', () => {
  beforeAll(() => openShop(), 180_000);

  afterAll(async () => {
    await h?.close();
  });

  const same = async (who: string, options: PullOptions): Promise<void> => {
    const page = await pull(who, { ...options, from: PAGE });
    expect(page.length).toBeGreaterThan(0);
    expect(page).toEqual(await pull(who, { ...options, from: PAGE_54 }));
  };

  it('is the page it was, for a pharmacy where no batch gave up its number', async () => {
    await undone(h, async () => {
      // Another pharmacy has, and the number is in use again: that is no business of this one.
      await h.exec(`update batches set batch_no = 'B1-right' where shop_id = '${SHOP_B}'`);
      await h.exec(`update batch_former_numbers set used_again_at = now()`);
      expect(await h.all('select shop_id, batch_no from batch_former_numbers')).toEqual([{ shop_id: SHOP_B, batch_no: 'B1' }]);
      const ways = EVERY_WAY.filter((on) => !on.some((key) => ['sale_return', 'credit_view', 'cash_management'].includes(key)));
      expect(ways).toHaveLength(32);
      const middle = (await pull(OWNER_A)).at(40)!;
      for (const options of [{}, { limit: 20 }, { since: middle }, { limit: null }]) await same(OWNER_A, options);
      for (const on of ways) {
        await switchOn(h, STAFF_A, ...on);
        await same(STAFF_A, {});
        await same(STAFF_A, { limit: 10 });
      }
    });
  }, 60_000);

  it('is the page it was, as long as no batch got the number of another one', async () => {
    await undone(h, async () => {
      const last = await lastRow();
      await corrected(1, 'B1-right');
      await sold(1);
      // Also when the phone that did it is an hour ahead, and when the batch takes its number back.
      await corrected(11, 'B11-right', minutesAgo(-60));
      await corrected(3, 'B3-right');
      await corrected(3, 'B3');
      // A batch of another medicine may have the same one, and so may one of another pharmacy.
      await corrected(2, 'B1');
      await h.exec(`update batches set batch_no = 'B11' where shop_id = '${SHOP_B}'`);
      expect(await h.one(`select count(*)::int as n from batch_former_numbers where shop_id = '${SHOP_A}'`)).toEqual({ n: 5 });
      for (const options of [{}, { limit: 20 }, { since: last }, { limit: null }]) await same(OWNER_A, options);
      await switchOn(h, MANAGER_A, 'sale_history');
      await same(MANAGER_A, {});
    });
  });

  const USED_AGAIN: { what: string; happens: () => Promise<void>; front: string[] }[] = [
    { what: 'its number came to another batch', front: ['1 B1-right'], happens: async () => {
      await corrected(1, 'B1-right');
      await comesIn(12, 'B1');
    } },
    { what: 'its number came to another batch and it took that of a third', front: ['1 B11 _', '11 B11-right', '1 B11'], happens: async () => {
      await corrected(11, 'B11-right');
      await corrected(1, 'B11');
      await comesIn(12, 'B1');
    } },
    { what: 'two numbers were the wrong way round', front: ['1 B11 _', '11 B1 _', '1 B11', '11 B1'], happens: async () => {
      await corrected(1, 'for a moment');
      await corrected(11, 'B1');
      await corrected(1, 'B11');
    } },
    { what: 'the other batch gave the number up as well', front: [], happens: async () => {
      await corrected(1, 'B1-right');
      await comesIn(12, 'B1');
      await corrected(12, 'B12');
    } },
    { what: 'it took its number back from another batch', front: ['12 B12'], happens: async () => {
      await corrected(1, 'B1-right');
      await comesIn(12, 'B1');
      await corrected(12, 'B12');
      await corrected(1, 'B1');
    } },
  ];
  it.each(USED_AGAIN)('comes behind the batches that let go of a number, once, when $what', async ({ happens, front }) => {
    await undone(h, async () => {
      const last = await lastRow();
      await happens();
      const first = await inFront(OWNER_A, { since: last });
      expect(told(first)).toEqual(front);
      // As they are, but for the time, and for the spaces.
      const now = new Map((await pull(OWNER_A, { from: PAGE_54 })).map((row) => [nameOf(row), row.row_data]));
      for (const { row_data, ...row } of first) {
        const itself = now.get(nameOf({ ...row, row_data }))!;
        expect({ ...row_data, batch_no: String(row_data.batch_no).replace(SPACES, '') }).toEqual({ ...itself, updated_at: row_data.updated_at });
      }

      const since = (await pull(OWNER_A, { since: last })).at(-1)!;
      expect(await pull(OWNER_A, { since })).toEqual([]);
      const all = await h.all<{ id: string }>('select id from batches where medicine_id = $1', [medicine(1)]);
      for (const { id } of all) {
        await sold(numbered.get(id)!);
        await dearer(numbered.get(id)!, minutesAgo(1));
      }
      expect((await pull(OWNER_A, { since })).filter((row) => row.table_name === 'batches')).toHaveLength(all.length);
      expect(await inFront(OWNER_A, { since })).toEqual([]);
    });
  });

  it('comes behind those only that let go since the last one', async () => {
    await undone(h, async () => {
      await corrected(1, 'B1-right');
      await corrected(11, 'B1');
      const since = await lastRow();
      await comesIn(12, 'B11');
      expect(told(await inFront(OWNER_A, { since }))).toEqual(['11 B1']);
    });
  });

  it('comes behind a batch that waits for another one twice, with one to five spaces at first, and not always as many', async () => {
    await undone(h, async () => {
      const last = await lastRow();
      await USED_AGAIN[2]!.happens();
      const spaces = new Set<number>();
      for (let n = 0; n < 40; n += 1) {
        for (const row of (await pull(OWNER_A, { since: last })).slice(0, 2)) spaces.add(SPACES.exec(String(row.row_data.batch_no))![0].length);
      }
      expect([...spaces].sort()).toEqual([1, 2, 3, 4, 5]);
    });
  });

  it('gives such a batch the time of its last sale or change, and two milliseconds more for each number it gave up', async () => {
    await undone(h, async () => {
      await untriggered(h, () => h.exec(`update inventory_movements set created_at = '${minutesAgo(60)}'`));
      const last = await reused(minutesAgo(10));
      // What another one gave up does not count.
      await corrected(11, 'B11-right');
      const comes = async (moment: string, later: number): Promise<void> => {
        const [row, ...more] = await inFront(OWNER_A, { since: last });
        expect(more).toEqual([]);
        expect(asAPhoneReadsIt(row!) - Date.parse(moment)).toBe(later);
      };
      const changed = minutesAgo(9);
      await dearer(1, changed);
      await comes(changed, 2);
      const sale = minutesAgo(5);
      await sold(1, sale);
      await comes(sale, 2);
      // Older ones that come up later, and those of another batch, are not its last.
      await sold(1, minutesAgo(7));
      await sold(12, minutesAgo(3));
      await dearer(1, minutesAgo(8));
      await comes(sale, 2);
      // Also by a clock that is an hour ahead.
      const ahead = minutesAgo(-60);
      await sold(1, ahead);
      await comes(ahead, 2);
      const again = [minutesAgo(-61), minutesAgo(-62), minutesAgo(-63)] as const;
      await corrected(1, 'B1-better', again[0]);
      await comes(again[0], 4);
      await corrected(1, 'B1-right', again[1]);
      await comes(again[1], 6);
      await corrected(1, 'B1-better', again[2]);
      await comes(again[2], 6);
      // The batch itself stays as it was.
      expect(await h.one('select updated_at = $2::timestamptz as same from batches where id = $1', [batch(1), again[2]])).toEqual({ same: true });
    });
  });

  it('gives it a millisecond less as long as there are spaces behind its number', async () => {
    await undone(h, async () => {
      const last = await lastRow();
      await USED_AGAIN[2]!.happens();
      const [first, , own] = (await inFront(OWNER_A, { since: last })).map(asAPhoneReadsIt);
      expect(own! - first!).toBe(1);
    });
  });

  it.each([
    { said: 'infinity', of: ['a sale', 'the batch'] },
    { said: '294276-12-31 23:59:59.999999+00', of: ['a sale', 'the batch'] },
    { said: '-infinity', of: ['a sale'] },
  ])('comes with a time a phone can read, also when a phone said $said', async ({ said, of }) => {
    for (const one of of) {
      await undone(h, async () => {
        const last = await reused();
        if (one === 'a sale') await sold(1, said);
        else await h.exec(`update batches set updated_at = '${said}' where id = '${batch(1)}'`);
        const [row] = await inFront(OWNER_A, { since: last });
        expect(asAPhoneReadsIt(row!)).toBeGreaterThan(Date.parse(minutesAgo(11)));
      });
    }
  });

  it('is empty when there is nothing to send, also while such a batch still waits', async () => {
    await undone(h, async () => {
      const last = await reused();
      await h.exec(`select set_config('muthoy.pull_settle_ms', '600000', true)`);
      expect(await pull(OWNER_A, { since: last })).toEqual([]);
    });
  });

  /** Page after page the way a phone asks for them: the next one only after a full one. */
  async function asAPhoneReads(limit: number): Promise<Row[][]> {
    const pages: Row[][] = [];
    do {
      pages.push(await pull(OWNER_A, { since: pages.at(-1)?.at(-1), limit }));
    } while (pages.at(-1)!.length === limit);
    return pages;
  }
  const place = (row: Row): string => `${row.updated_at} ${nameOf(row)}`;
  const everyRow = (): Promise<Row[]> => pull(OWNER_A, { limit: null, from: PARENTS });
  /** All rows of the pharmacy but these, in an order in which a phone can store them. */
  const othersThan = async (rows: readonly RowRef[]): Promise<RowRef[]> =>
    parentsFirst((await everyRow()).map(refOf).filter((one) => !rows.some(({ id }) => id === one.id)), phoneLinks());
  /** Each number in use again came to its batch where that one stands. */
  const cameThere = (): Promise<void> => h.exec(`
    update batch_former_numbers f set used_again_at = o.server_changed_at from batches b, batches o
      where b.id = f.batch_id and o.medicine_id = b.medicine_id and o.batch_no = f.batch_no and o.id <> b.id`);

  const FULL: { what: string; limits: number[]; happens: () => Promise<void> }[] = [
    { what: 'some batches let go for one another', limits: [15, 16, 17, 19, 22, 26, 31, 40, 55], happens: async () => {
      await reused();
      await corrected(11, 'for a moment');
      await corrected(12, 'B11');
      await corrected(11, 'B1');
    } },
    { what: 'every number is in use again', limits: [15, 21, 34, 60], happens: async () => {
      for (let n = 14; n < 27; n += 1) await comesIn(n, `C${n}`);
      await h.exec(`update batches set batch_no = batch_no || '-right', updated_at = '${minutesAgo(10)}' where batch_no like 'C%'`);
      for (let n = 14; n < 27; n += 1) await comesIn(n + 13, `C${n}`);
    } },
  ];
  it.each(FULL)('is never longer than a phone asked for, and full while there is more to come, when $what', async ({ limits, happens }) => {
    await undone(h, async () => {
      await happens();
      // Children first, so that a page brings many rows early.
      await changedInOrder(h, (await othersThan([])).reverse());
      await cameThere();
      const places = (await everyRow()).map(place);
      for (const limit of limits) {
        const pages = await asAPhoneReads(limit);
        expect(Math.max(...pages.map((page) => page.length)), `${limit} a page`).toBeLessThanOrEqual(limit);
        // Every row comes at its own place, once; what fills a page up is there already.
        const own = pages.flat().map(place).filter((one) => places.includes(one));
        expect(own.filter((one, index) => one !== own[index - 1]), `${limit} a page`).toEqual(places);
      }
    });
  }, 60_000);

  /** Medicine 7 and its batches, which no other row names: 7 was C1 until it was corrected, and 8 came in as C1. */
  const M7: RowRef = { table: 'medicines', id: medicine(7) };
  const B7: RowRef = { table: 'batches', id: batch(7) };
  const B8: RowRef = { table: 'batches', id: batch(8) };
  const apart = async (): Promise<void> => {
    await h.exec(`insert into medicines (id, shop_id, name) values ('${M7.id}', '${SHOP_A}', 'Medicine 7')`);
    await comesIn(7, 'C1', 7);
    await corrected(7, 'C1-right');
    await comesIn(8, 'C1', 7);
  };
  /**
   * What the pages of twenty have of batches 7 and 8, when these rows stand first, after thirty others, and last,
   * and the number came to batch 8 where the twenty-fifth row stands.
   */
  const pagesWhen = async ({ first = [], middle = [], last }: { first?: RowRef[]; middle?: RowRef[]; last: RowRef[] }): Promise<string[]> => {
    const others = await othersThan([...first, ...middle, ...last]);
    expect(others.length).toBeGreaterThan(50);
    await changedInOrder(h, [...first, ...others.slice(0, 30), ...middle, ...others.slice(30), ...last]);
    await h.exec(`update batch_former_numbers set used_again_at = '${secondsIn(25)}' where used_again_at is not null`);
    return batchesOf(await asAPhoneReads(20));
  };
  const batchesOf = (pages: readonly Row[][], ...only: number[]): string[] => pages.flatMap((page, n) => {
    const theirs = told(page.filter(({ row_id }) => (only.length > 0 ? only.map(batch) : [B7.id, B8.id]).includes(row_id)));
    return theirs.length > 0 ? [`${n === pages.length - 1 ? 'last' : n + 1}: ${theirs.join(', ')}`] : [];
  });

  it('comes behind them where the pull is at that moment, however long before the batches themselves', async () => {
    await undone(h, async () => {
      await apart();
      expect(await pagesWhen({ first: [M7], last: [B8, B7] })).toEqual(['2: 7 C1-right', 'last: 8 C1, 7 C1-right']);
    });
  });

  it('comes behind no batch that has nothing to do with that number', async () => {
    await undone(h, async () => {
      await apart();
      // Of the same medicine, but another number, and that came to batch 10 later.
      await comesIn(9, 'D1', 7);
      await corrected(9, 'D1-right');
      await comesIn(10, 'D1', 7);
      // The same number, but of other medicines: one only has it, and in the other it came to batch 14 later.
      await comesIn(12, 'C1', 2);
      await comesIn(13, 'C1', 3);
      await corrected(13, 'C1-right');
      await comesIn(14, 'C1', 3);
      const last = [8, 7, 10, 9, 14, 13].map((n): RowRef => ({ table: 'batches', id: batch(n) }));
      const B12: RowRef = { table: 'batches', id: batch(12) };
      const others = await othersThan([M7, B12, ...last]);
      await changedInOrder(h, [M7, ...others.slice(0, 10), B12, ...others.slice(10), ...last]);
      await h.exec(`update batch_former_numbers
        set used_again_at = (case batch_id when '${B7.id}' then '${secondsIn(25)}' else '${secondsIn(45)}' end)::timestamptz where used_again_at is not null`);
      expect(batchesOf(await asAPhoneReads(20), 7, 8, 9, 10, 12, 13, 14))
        .toEqual(['1: 12 C1', '2: 7 C1-right', '3: 9 D1-right, 13 C1-right', 'last: 8 C1, 7 C1-right, 10 D1, 9 D1-right, 14 C1, 13 C1-right']);
    });
  });

  it('comes behind them also when it has the other batch before that, early with its sale', async () => {
    await undone(h, async () => {
      await apart();
      await sellAgain(h, 'a', SHOP_A, OWNER_A, { n: 9, of: 1 });
      const line = fullShopId('a', 'sale_items', 9);
      await untriggered(h, () => h.exec(`update sale_items set batch_id = '${B8.id}', medicine_id = '${M7.id}' where id = '${line}'`));
      const sale = [{ table: 'sales', id: fullShopId('a', 'sales', 9) }, { table: 'sale_items', id: line }];
      expect(await pagesWhen({ first: sale, middle: [M7], last: [B8, B7] }))
        .toEqual(['1: 7 C1-right, 8 C1', '2: 7 C1-right', 'last: 8 C1, 7 C1-right']);
    });
  });

  it('comes behind them only when the medicine is there', async () => {
    await undone(h, async () => {
      await apart();
      expect(await pagesWhen({ last: [M7, B8, B7] })).toEqual(['last: 7 C1-right, 8 C1, 7 C1-right']);
      const [another, ...more] = (await othersThan([M7, B7, B8])).slice(-30);
      expect(await pagesWhen({ last: [M7, another!, ...more, B8, B7] })).toEqual([expect.stringMatching(/^\d+: 7 C1-right$/), 'last: 8 C1, 7 C1-right']);
      // Also when it is the last row of that page.
      const rows = await everyRow();
      const since = rows[rows.findIndex(({ row_id }) => row_id === M7.id) - 1]!;
      expect(told(await inFront(OWNER_A, { since, limit: 1 }))).toEqual(['7 C1-right']);
    });
  });

  it('comes behind all that let go for one another, also when the pull is at one of those moments only', async () => {
    await undone(h, async () => {
      // B1 to 11, B11 to 12, B12 to 1; 13 gave its number to nobody.
      await comesIn(12, 'B12');
      await comesIn(13, 'B13');
      await corrected(13, 'B13-right');
      await corrected(1, 'for a moment');
      await corrected(11, 'B1');
      await corrected(12, 'B11');
      await corrected(1, 'B12');
      const last = [11, 12, 1, 13].map((n): RowRef => ({ table: 'batches', id: batch(n) }));
      const others = await othersThan(last);
      await changedInOrder(h, [...others, ...last]);
      await cameThere();
      const since = (await everyRow()).at(others.length - 1)!;
      // In that order by itself: a later migration may read it by place, as this one reads that of 54.
      for (const from of [OUTER, PAGE]) {
        expect(told(await pull(OWNER_A, { since, limit: 7, from })), from).toEqual(['1 B12 _', '11 B1 _', '12 B11 _', '1 B12', '11 B1', '12 B11', '11 B1']);
      }
    });
  });

  it('moves on when the batches that let go take more than a page', async () => {
    await undone(h, async () => {
      await reused();
      const places = (await everyRow()).map(nameOf);
      const seen = new Set<string>();
      let pages = 0;
      for (let page = await pull(OWNER_A, { limit: 1 }); page.length > 0; page = await pull(OWNER_A, { since: page.at(-1), limit: 1 })) {
        page.forEach((row) => seen.add(nameOf(row)));
        pages += 1;
        expect(pages).toBeLessThanOrEqual(places.length);
      }
      expect([...seen].sort()).toEqual([...new Set(places)].sort());
    });
  }, 60_000);

  it('gives everything at once when no limit is asked for', async () => {
    await undone(h, async () => {
      await USED_AGAIN[2]!.happens();
      const sent = async (limit: number | null): Promise<unknown[]> =>
        (await pull(OWNER_A, { limit })).map((row) => [place(row), String(row.row_data.batch_no).replace(SPACES, ' _')]);
      expect(await sent(null)).toEqual(await sent(100_000));
    });
  });

  const LOOKS_BACK: { who: string; id: string; on: Switch[] }[] = [
    { who: 'sees all sales', id: MANAGER_A, on: ['sale_history'] },
    { who: 'sees only their own sales', id: STAFF_A, on: [] },
  ];
  it.each(LOOKS_BACK)('comes behind them always and only with the other batch, and only when a sale names them, for who may not open the list and $who', async ({ id, on }) => {
    await undone(h, async () => {
      await switchOn(h, id, ...on);
      const last = await reused();
      const nowOf = (sale: number, n: number): Promise<void> => untriggered(h, () =>
        h.exec(`update sale_items set batch_id = '${batch(n)}' where id = '${fullShopId('a', 'sale_items', sale)}'`));
      // Sale 1, the cashier's, was of batch 1, and so is this one.
      await sellAgain(h, 'a', SHOP_A, STAFF_A, { n: 5, of: 1 });
      expect((await pull(id, { since: last })).length).toBeGreaterThan(0);
      expect(await inFront(id, { since: last })).toEqual([]);
      // This one is of batch 12.
      await nowOf(5, 12);
      expect(told(await inFront(id, { since: last }))).toEqual(['1 B1-right']);
      expect(told((await pull(id, { since: last })).filter((row) => row.table_name === 'batches'))).toEqual(['1 B1-right', '12 B1']);
      const since = (await pull(id, { since: last })).at(-1)!;
      await sellAgain(h, 'a', SHOP_A, STAFF_A, { n: 7, of: 1 });
      await nowOf(7, 12);
      expect(told(await inFront(id, { since }))).toEqual(['1 B1-right']);

      // Another sale of batch 1, by the owner: that is one only the first of them may see.
      await nowOf(1, 11);
      await sellAgain(h, 'a', SHOP_A, OWNER_A, { n: 6, of: 1 });
      await changedInOrder(h, [{ table: 'sales', id: fullShopId('a', 'sales', 6) }, { table: 'sale_items', id: fullShopId('a', 'sale_items', 6) }]);
      expect(told(await inFront(id, { since: last }))).toEqual(on.length > 0 ? ['1 B1-right'] : []);
      await nowOf(6, 11);
      expect(await inFront(id, { since: last })).toEqual([]);
    });
  });

  it('comes behind no batch that belongs to another pharmacy', async () => {
    await undone(h, async () => {
      const last = await reused();
      expect(told(await inFront(OWNER_A, { since: last }))).toEqual(['1 B1-right']);
      await untriggered(h, () => h.exec(`update batches set shop_id = '${SHOP_B}' where id = '${batch(1)}'`));
      expect(await inFront(OWNER_A, { since: last })).toEqual([]);
    });
  });

  it('gives nothing to somebody whose account is not active any more, or of another pharmacy', async () => {
    await undone(h, async () => {
      await reused();
      expect(await pull(OWNER_B)).toEqual([]);
      const theirs = await pull(OWNER_B, { shop: SHOP_B });
      expect(theirs.length).toBeGreaterThan(0);
      expect(theirs).toEqual(await pull(OWNER_B, { shop: SHOP_B, from: PAGE_54 }));
      await h.exec(`update users set is_active = false where id = '${STAFF_A}'`);
      expect(await pull(STAFF_A)).toEqual([]);
    });
  });
});

/** On the database as migration 55 left it, so that no later migration gets in the way. */
describe('the migration itself', () => {
  const apply = (): Promise<void> => h.exec(migrationBody(MIGRATION_56));
  /** Names without the numbers the database gives its triggers. */
  const kinds = (names: Iterable<string>): string[] => [...names].map((name) => name.replace(/^trigger \d+/, 'trigger')).sort();

  beforeAll(() => openShop(MIGRATION_55), 180_000);

  afterAll(async () => {
    await h?.close();
  });

  it('puts a page in front of the page there was, and writes the numbers down; a second time it changes nothing', async () => {
    await undone(h, async () => {
      const before = await catalog(h);
      await apply();
      const after = await catalog(h);
      const signature = SIGNATURE.replace('timestamptz', 'timestamp with time zone');
      expect(kinds([...after.keys()].filter((name) => !before.has(name)))).toEqual([
        'function batch_number_given_up()', `function ${PAGE_54}${signature}`,
        'table batch_former_numbers', 'trigger batches_number_given_up',
      ]);
      expect([...before.keys()].filter((name) => !after.has(name))).toEqual([]);
      expect([...before].filter(([name, text]) => after.get(name) !== text).map(([name]) => name)).toEqual([`function ${PAGE}${signature}`]);
      expect(after.get(`function ${PAGE_54}${signature}`)).toBe(before.get(`function ${PAGE}${signature}`)!.replace(PAGE, PAGE_54));

      await corrected(1, 'B1-right');
      await apply();
      expect(await catalog(h)).toEqual(after);
      expect(await givenUp(1)).toEqual({ B1: null });
    });
  });

  it('is taken back by what ROLLBACK.md says, to the letter, and can be put on again', async () => {
    await undone(h, async () => {
      const before = await catalog(h);
      await apply();
      const after = await catalog(h);
      await corrected(1, 'B1-right');
      await takeBack56(h);
      expect(await catalog(h)).toEqual(before);
      await apply();
      expect(kinds((await catalog(h)).keys())).toEqual(kinds(after.keys()));
    });
  });

  it('writes down what the receipts of a corrected batch remember, and which of those numbers are in use again', async () => {
    await undone(h, async () => {
      await corrected(1, 'B1-right');
      await corrected(3, 'B3-right');
      await comesIn(13, 'B3', 3);
      // Of another medicine it is another number.
      await comesIn(14, 'B1', 2);
      // Sales 1, 3 and 4 were before a correction; sale 2 is of a batch that was never corrected; sale 5 does not say.
      const said = (sale: number, number: string): Promise<void> =>
        h.exec(`update sale_items set batch_no_snapshot = '${number}' where id = '${fullShopId('a', 'sale_items', sale)}'`);
      await sellAgain(h, 'a', SHOP_A, OWNER_A, { n: 4, of: 1 });
      await sellAgain(h, 'a', SHOP_A, OWNER_A, { n: 5, of: 3 });
      await said(1, 'B1');
      await said(2, 'B2');
      await said(3, 'B3');
      await said(4, 'B1');
      await apply();
      const written = [
        { batch_id: batch(1), shop_id: SHOP_A, batch_no: 'B1', used_again_at: null },
        { batch_id: batch(3), shop_id: SHOP_A, batch_no: 'B3', used_again_at: await changedAt(13) },
      ];
      const all = (): Promise<unknown[]> =>
        h.all('select batch_id, shop_id, batch_no, used_again_at::text from batch_former_numbers order by batch_no');
      expect(await all()).toEqual(written);
      // A second time it does not move that moment, nor take a batch that has its own number back for another one.
      await sentUp(13, { sale_price: 300 }, minutesAgo(-1));
      expect(await changedAt(13)).not.toBe(written[1]!.used_again_at);
      await corrected(1, 'B1');
      await apply();
      expect(await all()).toEqual([written[0], { ...written[0], batch_no: 'B1-right' }, written[1]]);
    });
  });

  it('closes its functions and its table to the API, also when they had been opened', async () => {
    await undone(h, async () => {
      await apply();
      await h.exec(`
        grant execute on function public.${PAGE}${SIGNATURE}, public.${PAGE_54}${SIGNATURE}, public.${GIVEN_UP}()
          to anon, authenticated, service_role;
        grant all on public.batch_former_numbers to anon, authenticated, service_role;
        alter table public.batch_former_numbers disable row level security;`);
      await apply();
      const callers = await h.all<{ caller: string }>(`
        select role || ': ' || p.proname as caller from unnest(array['anon', 'authenticated', 'service_role']) role, pg_proc p
          where (p.proname like 'sync_pull_changes_b2%' or p.proname = '${GIVEN_UP}') and has_function_privilege(role, p.oid, 'execute')`);
      expect(callers).toEqual([{ caller: `service_role: ${OUTER}` }]);
      expect(await h.one(`select relrowsecurity, relacl::text ~ '(anon|authenticated|service_role)=' as open
        from pg_class where oid = 'public.batch_former_numbers'::regclass`)).toEqual({ relrowsecurity: true, open: false });
    });
  });

  const REFUSALS = [
    { what: 'was changed', refusal: 'is a later or unknown version',
      change: (name: string) => `do $edit$ begin execute regexp_replace(pg_get_functiondef('public.${name}${signatureOf(name)}'::regprocedure),
        'AS (\\$\\w*\\$)', E'AS \\\\1 -- a later change\\n'); end $edit$` },
    { what: 'runs as its caller', refusal: 'is missing, or its owner or security settings changed',
      change: (name: string) => `alter function public.${name}${signatureOf(name)} security invoker` },
    { what: 'looks elsewhere', refusal: 'is missing, or its owner or security settings changed',
      change: (name: string) => `alter function public.${name}${signatureOf(name)} reset search_path` },
    { what: 'belongs to somebody else', refusal: 'is missing, or its owner or security settings changed',
      change: (name: string) => `alter function public.${name}${signatureOf(name)} owner to service_role` },
  ];
  it.each([
    ...[OUTER, PAGE, PARENTS].map((name) => ({ name, when: 'the first time' })),
    ...[OUTER, PAGE, PAGE_54, PARENTS, GIVEN_UP].map((name) => ({ name, when: 'a second time' })),
  ].flatMap((one) => REFUSALS.map((refusal) => ({ ...one, ...refusal }))))('refuses $when when $name $what', async ({ name, when, change, refusal }) => {
    await undone(h, async () => {
      if (when === 'a second time') await apply();
      await h.exec(change(name));
      await expect(apply()).rejects.toThrow(`reused batch numbers: ${name} ${refusal}`);
    });
  });

  it('refuses a database that migration 54 has not reached', async () => {
    await undone(h, async () => {
      await takeBack54(h);
      await expect(apply()).rejects.toThrow(`reused batch numbers: ${PAGE} is a later or unknown version`);
    });
  });

  it.each([
    ['the table is there without the page', 'create table public.batch_former_numbers (batch_id uuid)', false],
    ['its function is there without the page', `create function public.${GIVEN_UP}() returns trigger language plpgsql as 'begin return null; end'`, false],
    ['the trigger is there without the page', `
      create function public.half() returns trigger language plpgsql as 'begin return null; end';
      create trigger batches_number_given_up after update on public.batches execute function public.half()`, false],
    ['the numbers are not written down any more', 'drop trigger batches_number_given_up on public.batches', true],
    ['the trigger is switched off', 'alter table public.batches disable trigger batches_number_given_up', true],
  ])('refuses when %s', async (_what, change, applied) => {
    await undone(h, async () => {
      if (applied) await apply();
      await h.exec(change);
      await expect(apply()).rejects.toThrow('reused batch numbers: only half of this migration is there');
    });
  });
});
