import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  catalog, changedInOrder, EVERY_WAY, fullShopId, migrationBody, parentsFirst, phoneLinks, seedFullShop, sellAgain, switchOn,
  takeBack54, takeBack56, undone, untriggered, type PulledRow, type RowRef,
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

const comesIn = (n: number, number: string): Promise<void> => h.exec(`
  insert into batches (id, shop_id, medicine_id, batch_no, purchase_price, sale_price)
    values ('${batch(n)}', '${SHOP_A}', '${medicine(1)}', '${number}', 100, 200)`);
const corrected = (n: number, number: string, at = minutesAgo(10)): Promise<void> =>
  h.exec(`update batches set batch_no = '${number}', updated_at = '${at}' where id = '${batch(n)}'`);
const sold = (n: number, at = minutesAgo(1)): Promise<void> => h.exec(`
  insert into inventory_movements (id, shop_id, batch_id, change_qty, reason, created_by, created_at, updated_at)
    values (gen_random_uuid(), '${SHOP_A}', '${batch(n)}', -1, 'sale', '${OWNER_A}', '${at}', '${at}')`);
/** The numbers this batch gave up, and how often. */
const givenUp = async (n: number): Promise<string[]> => (await h.all<{ text: string }>(
  `select batch_no || ' x' || times as text from batch_former_numbers where batch_id = $1 order by batch_no`, [batch(n)])).map((row) => row.text);

/** Medicine 1 has the batches B1 and B11; there are two more medicines, and another pharmacy. */
async function openShop(through?: string): Promise<void> {
  h = await createHarness(through ? { through } : {});
  await seedShops(h);
  await seedFullShop(h, 'a', SHOP_A, { owner: OWNER_A, staff: STAFF_A, manager: OWNER_A, ownerRole: ROLE_OWNER_A }, 3);
  await seedFullShop(h, 'b', SHOP_B, { owner: OWNER_B, staff: OWNER_B, manager: OWNER_B, ownerRole: ROLE_OWNER_B }, 1);
  await comesIn(11, 'B11');
}

/** Batch 1 was B1 until it was corrected, and batch 12 came in as B1. The last row a phone had seen before that. */
async function reused(): Promise<Row> {
  const last = (await pull(OWNER_A)).at(-1)!;
  await corrected(1, 'B1-right');
  await comesIn(12, 'B1');
  return last;
}

describe('a number that a batch gives up', () => {
  beforeAll(() => openShop(), 180_000);

  afterAll(async () => {
    await h?.close();
  });

  it('is written down when a phone sends the correction, with how often it did', async () => {
    await undone(h, async () => {
      const send = async (number: string, minutes: number): Promise<void> => {
        const { row } = await h.one<{ row: Record<string, unknown> }>('select to_jsonb(b.*) as row from batches b where id = $1', [batch(1)]);
        const sent = await applyRow(h, {
          table: 'batches', op: 'update', row: { ...row, batch_no: number, updated_at: new Date(Date.now() + minutes * 60_000).toISOString() },
          shopId: SHOP_A, callerUserId: OWNER_A,
        });
        expect(sent).toMatchObject({ ok: true });
      };
      await send('B1-right', 1);
      expect(await givenUp(1)).toEqual(['B1 x1']);
      await send('B1-right', 2);
      expect(await givenUp(1)).toEqual(['B1 x1']);
      await send('B1', 3);
      expect(await givenUp(1)).toEqual(['B1 x1', 'B1-right x1']);
      await send('B1-right', 4);
      expect(await givenUp(1)).toEqual(['B1 x2', 'B1-right x1']);
    });
  });

  it('is written down for nothing else that happens to a batch', async () => {
    await undone(h, async () => {
      await sold(1);
      await comesIn(12, 'B12');
      await h.exec(`
        update batches set sale_price = 250, expiry_date = '2027-12-31', updated_at = clock_timestamp() where id = '${batch(1)}';
        update batches set batch_no = 'B1', updated_at = clock_timestamp() where id = '${batch(1)}';
        update batches set is_deleted = true, deleted_at = now() where id = '${batch(11)}';
        update medicines set name = 'Another name' where id = '${medicine(1)}';`);
      expect(await h.all('select * from batch_former_numbers')).toEqual([]);
    });
  });

  it('is forgotten with the batch', async () => {
    await undone(h, async () => {
      await comesIn(12, 'B12');
      await corrected(12, 'B12-right');
      expect(await givenUp(12)).toEqual(['B12 x1']);
      await h.exec(`delete from batches where id = '${batch(12)}'`);
      expect(await givenUp(12)).toEqual([]);
    });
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

describe('a page of the pull', () => {
  beforeAll(() => openShop(), 180_000);

  afterAll(async () => {
    await h?.close();
  });

  it('is the page it was, for a pharmacy where no batch gave up its number', async () => {
    await undone(h, async () => {
      // Another pharmacy has: that is no business of this one.
      await h.exec(`update batches set batch_no = 'B1-right' where shop_id = '${SHOP_B}'`);
      expect(await h.all('select shop_id, batch_no from batch_former_numbers')).toEqual([{ shop_id: SHOP_B, batch_no: 'B1' }]);
      const ways = EVERY_WAY.filter((on) => !on.some((key) => ['sale_return', 'credit_view', 'cash_management'].includes(key)));
      expect(ways).toHaveLength(32);
      const same = async (who: string, options: PullOptions): Promise<void> => {
        const page = await pull(who, { ...options, from: PAGE });
        expect(page.length).toBeGreaterThan(0);
        expect(page).toEqual(await pull(who, { ...options, from: PAGE_54 }));
      };
      const middle = (await pull(OWNER_A)).at(40)!;
      for (const options of [{}, { limit: 20 }, { since: middle }, { limit: null }]) await same(OWNER_A, options);
      for (const on of ways) {
        await switchOn(h, STAFF_A, ...on);
        await same(STAFF_A, {});
        await same(STAFF_A, { limit: 10 });
      }
    });
  }, 60_000);

  it('first sends the batch that gave up the number: without one, and then with its own', async () => {
    await undone(h, async () => {
      const last = await reused();
      const page = await pull(OWNER_A, { since: last });
      expect(page.map((row) => [row.table_name, row.row_id, row.row_data.batch_no])).toEqual([
        ['batches', batch(1), `B1-right #${batch(1)}`],
        ['medicines', medicine(1), undefined],
        ['batches', batch(1), 'B1-right'],
        // And then the two batches where they stand.
        ['batches', batch(1), 'B1-right'],
        ['batches', batch(12), 'B1'],
      ]);
      const whole = new Map((await pull(OWNER_A, { from: PAGE_54 })).map((row) => [nameOf(row), row.row_data]));
      for (const row of page) {
        const { updated_at: _time, batch_no: _number, ...rest } = row.row_data;
        expect(whole.get(nameOf(row)), nameOf(row)).toMatchObject(rest);
      }
    });
  });

  it('gives such a batch a time no phone can have for it yet: later than all it did, also with a clock that is ahead', async () => {
    await undone(h, async () => {
      const last = await reused();
      /** Without its number, then with it, and once more at its own place. The time of the last two. */
      const comesJustAfter = async (moment: number): Promise<number> => {
        const [without, own, atItsPlace] = (await pull(OWNER_A, { since: last })).filter((row) => row.row_id === batch(1)).map(asAPhoneReadsIt);
        expect(without).toBeGreaterThan(moment);
        expect(without).toBeLessThan(moment + 60_000);
        expect([own, atItsPlace]).toEqual([without! + 1, without! + 1]);
        return own!;
      };
      // Sold just now on a phone whose sale the server refused: here nothing says so.
      await comesJustAfter(Date.now());
      expect(await h.one(`select updated_at < now() - interval '9 minutes' as as_it_was from batches where id = $1`, [batch(1)]))
        .toEqual({ as_it_was: true });

      // Sold, and then edited, on a phone whose clock is an hour ahead.
      const ahead = Date.now() + 3_600_000;
      await sold(1, new Date(ahead).toISOString());
      await comesJustAfter(ahead);
      await h.exec(`update batches set updated_at = '${new Date(ahead + 5000).toISOString()}' where id = '${batch(1)}'`);
      let sent = await comesJustAfter(ahead + 5000);
      // Whoever has that row already is told of the next correction too, and of every one after it.
      for (const number of ['B1-better', 'B1-right', 'B1-better']) {
        await corrected(1, number, new Date(ahead + 5000).toISOString());
        sent = await comesJustAfter(sent);
      }
    });
  });

  it('sends every batch whose number is on its way to another one, and no more', async () => {
    const letGo = async (since: Row): Promise<string[]> => (await pull(OWNER_A, { since }))
      .filter((row) => String(row.row_data.batch_no).endsWith(` #${row.row_id}`)).map((row) => row.row_id);
    await undone(h, async () => {
      const last = (await pull(OWNER_A)).at(-1)!;
      await comesIn(12, 'B12');
      // 1 gives its number to 11, that one gives its own to 12, and 12 takes a new one.
      await corrected(12, 'B13');
      await corrected(11, 'B12');
      await corrected(1, 'for a moment');
      expect(await letGo(last)).toEqual([batch(12)]);
      await corrected(11, 'B1');
      expect(await letGo(last)).toEqual([batch(1)]);
      await corrected(12, 'B11');
      expect(await letGo(last)).toEqual([batch(1), batch(11)]);
      // And back again: the wrong way round is a circle.
      await corrected(1, 'B12');
      expect(await letGo(last)).toEqual([batch(1), batch(11), batch(12)]);

      const now = (await pull(OWNER_A, { since: last })).at(-1)!;
      expect(await pull(OWNER_A, { since: now })).toEqual([]);
      // Something else is sold: no batch of that page has a number that was another's.
      await sold(2);
      expect(await letGo(now)).toEqual([]);
      // Only batch 11 is sold: whoever had its number lets go first, and so on.
      await sold(11);
      expect(await letGo(now)).toEqual([batch(1), batch(11), batch(12)]);
    });
  });

  it('knows of which medicine a batch had its number, also when it was moved to another one', async () => {
    await undone(h, async () => {
      const last = (await pull(OWNER_A)).at(-1)!;
      // The app does not offer it; a push may say it.
      await h.exec(`update batches set medicine_id = '${medicine(2)}', updated_at = '${minutesAgo(10)}' where id = '${batch(1)}'`);
      await comesIn(12, 'B1');
      const page = await pull(OWNER_A, { since: last });
      expect(page.map((row) => [row.table_name, row.row_id, row.row_data.batch_no, row.row_data.medicine_id])).toEqual([
        ['batches', batch(1), `B1 #${batch(1)}`, medicine(2)],
        ['medicines', medicine(2), undefined, undefined],
        ['batches', batch(1), 'B1', medicine(2)],
        ['batches', batch(1), 'B1', medicine(2)],
        ['batches', batch(12), 'B1', medicine(1)],
      ]);
    });
  });

  it('is empty when there is nothing to send, also while such a batch still waits', async () => {
    await undone(h, async () => {
      const last = await reused();
      await h.exec(`select set_config('muthoy.pull_settle_ms', '600000', true)`);
      expect(await pull(OWNER_A, { since: last })).toEqual([]);
    });
  });

  it('only gets a later time when the number it gave up is nobody\'s', async () => {
    await undone(h, async () => {
      const last = (await pull(OWNER_A)).at(-1)!;
      await corrected(1, 'B1-right');
      const [row, ...more] = await pull(OWNER_A, { since: last });
      const [before] = await pull(OWNER_A, { since: last, from: PAGE_54 });
      expect(more).toEqual([]);
      expect(row).toEqual({ ...before, row_data: { ...before!.row_data, updated_at: row!.row_data.updated_at } });
      expect(asAPhoneReadsIt(row!)).toBeGreaterThan(asAPhoneReadsIt(before!));
    });
  });

  it.each([15, 40])('is full while there is more to come, and no row is lost, with %i rows a page', async (limit) => {
    await undone(h, async () => {
      await reused();
      await corrected(11, 'for a moment');
      await corrected(12, 'B11');
      await corrected(11, 'B1');
      const all = await pull(OWNER_A, { limit: null, from: PARENTS });
      // Children first, so that a page brings many rows early.
      await changedInOrder(h, parentsFirst(all.map(refOf), phoneLinks()).reverse());
      const places = (await pull(OWNER_A, { limit: null, from: PARENTS })).map((row) => `${row.updated_at} ${nameOf(row)}`);

      const atTheirPlace: string[] = [];
      let since: Row | undefined;
      for (let page = await pull(OWNER_A, { limit }); ; page = await pull(OWNER_A, { since, limit })) {
        const own = page.map((row) => places.includes(`${row.updated_at} ${nameOf(row)}`));
        expect(own.at(-1)).toBe(true);
        expect(own.slice(own.indexOf(true))).not.toContain(false);
        atTheirPlace.push(...page.filter((_, index) => own[index]).map((row) => `${row.updated_at} ${nameOf(row)}`));
        since = page.at(-1);
        expect(page.length).toBeLessThanOrEqual(limit);
        if (page.length < limit) break;
      }
      expect(atTheirPlace).toEqual(places);
    });
  }, 60_000);

  it('sends the batches that let go only with the page that needs them', async () => {
    await undone(h, async () => {
      await reused();
      // Batch 12 is changed first of all, long before everything else.
      const all = (await pull(OWNER_A, { limit: null, from: PARENTS })).map(refOf);
      const twelve = { table: 'batches', id: batch(12) };
      await changedInOrder(h, [twelve, ...parentsFirst(all.filter((row) => row.id !== twelve.id), phoneLinks())]);
      const first = await pull(OWNER_A, { limit: 20 });
      expect(first.filter((row) => row.row_id === batch(1)).map((row) => row.row_data.batch_no)).toEqual([`B1-right #${batch(1)}`, 'B1-right']);
      expect(first).toHaveLength(20);
      const second = await pull(OWNER_A, { since: first.at(-1), limit: 20 });
      expect(second).toHaveLength(20);
      expect(second.map(nameOf)).toEqual((await pull(OWNER_A, { since: first.at(-1), limit: 20, from: PAGE_54 })).map(nameOf));
    });
  });

  it('moves on when the batches that let go take more than a page', async () => {
    await undone(h, async () => {
      await reused();
      const places = (await pull(OWNER_A, { limit: null, from: PARENTS })).map(nameOf);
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
      await reused();
      const sent = async (limit: number | null): Promise<unknown[]> =>
        (await pull(OWNER_A, { limit })).map((row) => [row.updated_at, nameOf(row), row.row_data.batch_no]);
      expect(await sent(null)).toEqual(await sent(100_000));
    });
  });

  it('gives whoever may not open the list of batches no other row than before, and no number that was another\'s', async () => {
    await undone(h, async () => {
      await switchOn(h, MANAGER_A, 'sale_history');
      const last = await reused();
      await sellAgain(h, 'a', SHOP_A, OWNER_A, { n: 4, of: 1 });
      await untriggered(h, () => h.exec(`update sale_items set batch_id = '${batch(12)}' where id = '${fullShopId('a', 'sale_items', 4)}'`));
      const page = await pull(MANAGER_A, { since: last });
      expect(page.map(nameOf)).toEqual((await pull(MANAGER_A, { since: last, from: PAGE_54 })).map(nameOf));

      const [mine] = page.filter((row) => row.table_name === 'batches');
      const ownOf = async (who: string): Promise<Row> => (await pull(who, { since: last })).filter((row) => row.row_id === batch(12)).at(-1)!;
      const owners = await ownOf(OWNER_A);
      expect(owners.row_data.batch_no).toBe('B1');
      expect(mine!.row_data).toEqual({ ...owners.row_data, batch_no: `B1 #${batch(12)}`, updated_at: mine!.row_data.updated_at });

      // Once the list is open to them they get its number, and that row is the newer one.
      await switchOn(h, MANAGER_A, 'sale_history', 'inventory_view');
      const opened = await ownOf(MANAGER_A);
      expect(opened.row_data.batch_no).toBe('B1');
      expect(asAPhoneReadsIt(opened)).toBeGreaterThan(asAPhoneReadsIt(mine!));
    });
  });

  it('gives them a batch by its own number when nobody had it before', async () => {
    await undone(h, async () => {
      await switchOn(h, MANAGER_A, 'sale_history');
      await reused();
      const mine = (await pull(MANAGER_A)).filter((row) => row.table_name === 'batches');
      expect(mine.map((row) => [row.row_id, row.row_data.batch_no])).toEqual([
        [batch(1), 'B1-right'], [batch(2), 'B2'], [batch(3), 'B3'],
      ]);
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
      expect(await givenUp(1)).toEqual(['B1 x1']);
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

  it('writes down what the receipts of a corrected batch remember', async () => {
    await undone(h, async () => {
      await corrected(1, 'B1-right');
      await corrected(3, 'B3-right');
      // Sale 1 was before the correction; sale 2 is of a batch that was never corrected; sale 3 does not say.
      await h.exec(`
        update sale_items set batch_no_snapshot = 'B1' where id = '${fullShopId('a', 'sale_items', 1)}';
        update sale_items set batch_no_snapshot = 'B2' where id = '${fullShopId('a', 'sale_items', 2)}';`);
      await sellAgain(h, 'a', SHOP_A, OWNER_A, { n: 4, of: 1 });
      await h.exec(`update sale_items set batch_no_snapshot = 'B1' where id = '${fullShopId('a', 'sale_items', 4)}'`);
      await apply();
      expect(await h.all('select * from batch_former_numbers')).toEqual([
        { batch_id: batch(1), shop_id: SHOP_A, medicine_id: medicine(1), batch_no: 'B1', times: 1 },
      ]);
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
