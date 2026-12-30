import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  batch, batchNumbers, CORRECTED, MARK, medicine, minutesAgo, numbered, openShop, OUTER, PAGE, PAGE_54, PARENTS, told, twice, type PullOptions, type Row,
} from './batchNumbers';
import {
  changedInOrder, EVERY_WAY, fullShopId, parentsFirst, phoneLinks, sellAgain, switchOn, undone, untriggered, type RowRef, type Switch,
} from './fullShop';
import { MANAGER_A, OWNER_A, OWNER_B, SHOP_A, SHOP_B, STAFF_A, type Harness } from './harness';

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
 * writes down, what it takes from a phone, and what it sends.
 */

let h: Harness;
const { pull, lastRow, comesIn, corrected, dearer, sold, sends, sentUp, otherNumbers, reused } = batchNumbers(() => h);

const refOf = (row: Row): RowRef => ({ table: row.table_name, id: row.row_id });
const nameOf = (row: Row): string => `${row.table_name} ${row.row_id}`;
/** A phone reads a time to the millisecond. */
const asAPhoneReadsIt = (row: Row): number => new Date(row.row_data.updated_at as string).getTime();

/** What is sent in front of the page. Behind it the page itself must follow, to the letter. */
async function inFront(who: string, options: PullOptions = {}): Promise<Row[]> {
  const whole = await pull(who, options);
  const page = await pull(who, { ...options, from: PAGE_54 });
  const front = whole.slice(0, whole.length - page.length);
  expect(whole.slice(front.length)).toEqual(page);
  expect(front.filter((row) => row.table_name !== 'batches')).toEqual([]);
  return front;
}

describe('another number of a batch', () => {
  beforeAll(async () => { h = await openShop(); }, 180_000);

  afterAll(async () => {
    await h?.close();
  });

  /** The number and the price a batch has, and how much later than the phone said it was changed. */
  const now = async (n: number, sent: string): Promise<string> => (await h.one<{ now: string }>(
    `select batch_no || ' at ' || sale_price || ', later by ' || (updated_at - $2::timestamptz) as now from batches where id = $1`, [batch(n), sent])).now;

  it('is written down when a phone sends a correction: the one it had before', async () => {
    await undone(h, async () => {
      await sentUp(1, { batch_no: 'B1-right' }, minutesAgo(-1));
      expect(await otherNumbers(1)).toEqual(['B1']);
      await sentUp(1, { batch_no: 'B1-right' }, minutesAgo(-2));
      expect(await otherNumbers(1)).toEqual(['B1']);
      await sentUp(1, { batch_no: 'B1' }, minutesAgo(-3));
      expect(await otherNumbers(1)).toEqual(['B1', 'B1-right']);
      await sentUp(1, { batch_no: 'B1-right' }, minutesAgo(-4));
      expect(await otherNumbers(1)).toEqual(['B1', 'B1-right']);
    });
  });

  it.each([
    { when: 'before', minutes: 6 },
    { when: 'at the same moment as', minutes: 5 },
  ])('is written down also when the correction of a phone is not taken, for it was made $when another change: the one that phone has', async ({ minutes }) => {
    await undone(h, async () => {
      const change = minutesAgo(5);
      await dearer(1, change);
      // The server says yes to it, and leaves the batch as it is.
      await sentUp(1, { batch_no: 'B1-mine', sale_price: 300 }, minutes === 5 ? change : minutesAgo(minutes));
      expect(await now(1, change)).toBe('B1 at 201, later by 00:00:00');
      expect(await otherNumbers(1)).toEqual(['B1-mine']);
      // Once, also when more of that phone comes too late, and with the mark behind it.
      await sentUp(1, { batch_no: 'B1-mine', sale_price: 310 }, minutesAgo(7));
      await sentUp(1, { batch_no: `B1-mine${MARK}`, sale_price: 320 }, minutesAgo(7));
      expect(await otherNumbers(1)).toEqual(['B1-mine']);
    });
  });

  it('is written down for nothing else that happens to a batch', async () => {
    await undone(h, async () => {
      await sold(1);
      await comesIn(12, 'B12');
      await dearer(1, minutesAgo(5));
      // Too late, but by the number it has, or with the mark behind that.
      await sentUp(1, { batch_no: 'B1', sale_price: 300 }, minutesAgo(6));
      await sentUp(1, { batch_no: `B1${MARK}`, sale_price: 300 }, minutesAgo(6));
      await h.exec(`
        update batches set expiry_date = '2027-12-31', batch_no = 'B1', updated_at = clock_timestamp() where id = '${batch(1)}';
        update batches set is_deleted = true, deleted_at = now() where id = '${batch(11)}';
        update medicines set name = 'Another name' where id = '${medicine(1)}';`);
      // Nobody can have a batch of another pharmacy written down.
      await h.exec(`insert into batches (id, shop_id, medicine_id, batch_no, purchase_price, sale_price, updated_at)
        select id, '${SHOP_A}', '${medicine(1)}', 'X', 1, 1, '${minutesAgo(9999)}' from batches where shop_id = '${SHOP_B}' on conflict (id) do nothing`);
      expect(await h.all('select * from batch_former_numbers')).toEqual([]);
    });
  });

  // Two of these at once would wait for each other for good, and one connection cannot show that. So this looks at who holds the batch.
  it('is written down only once that batch is locked, when a correction comes too late', async () => {
    await undone(h, async () => {
      await h.exec(`
        create table public.seen (locked_by_us boolean);
        create function public.look() returns trigger language plpgsql as $look$ begin
          insert into public.seen select xmax::text::bigint >= pg_current_xact_id()::text::bigint from public.batches where id = new.batch_id;
          return new;
        end $look$;
        create trigger look before insert on public.batch_former_numbers for each row execute function public.look();`);
      await sentUp(1, { batch_no: 'B1-mine' }, minutesAgo(9999));
      expect(await otherNumbers(1)).toEqual(['B1-mine']);
      expect(await h.all('select * from public.seen')).toEqual([{ locked_by_us: true }]);
    });
  });

  it('does not come back with the new price of a phone that has not heard of it, once another batch has it', async () => {
    await undone(h, async () => {
      await reused();
      const sent = minutesAgo(5);
      await sentUp(1, { batch_no: 'B1', sale_price: 250 }, sent);
      expect(await now(1, sent)).toBe('B1-right at 250, later by 00:00:00');
      expect(await otherNumbers(1)).toEqual(['B1']);
      // Not when that one is in the archive, either.
      await h.exec(`update batches set is_deleted = true, deleted_at = now() where id = '${batch(12)}'`);
      const again = minutesAgo(4);
      await sentUp(1, { batch_no: 'B1', sale_price: 260 }, again);
      expect(await now(1, again)).toBe('B1-right at 260, later by 00:00:00');
    });
  });

  it('does not come back to either of two that had been the wrong way round', async () => {
    await undone(h, async () => {
      await corrected(1, 'for a moment');
      await corrected(11, 'B1');
      await corrected(1, 'B11');
      const sent = minutesAgo(5);
      await sentUp(1, { batch_no: 'B1', sale_price: 250 }, sent);
      await sentUp(11, { batch_no: 'B11', sale_price: 260 }, sent);
      expect(await now(1, sent)).toBe('B11 at 250, later by 00:00:00');
      expect(await now(11, sent)).toBe('B1 at 260, later by 00:00:00');
    });
  });

  it('comes back, as before, as long as no other batch of that medicine has it', async () => {
    await undone(h, async () => {
      await corrected(1, 'B1-right');
      // Of another medicine, or in another pharmacy, it is another number.
      await corrected(2, 'B1');
      expect(await h.all(`select batch_no from batches where shop_id = '${SHOP_B}'`)).toEqual([{ batch_no: 'B1' }]);
      const sent = minutesAgo(5);
      await sentUp(1, { batch_no: 'B1', sale_price: 250 }, sent);
      expect(await now(1, sent)).toBe('B1 at 250, later by 00:00:00');
    });
  });

  it('is refused, and the price with it, as before, when it is one that batch never had', async () => {
    await undone(h, async () => {
      await reused();
      // Another one gave it up, and a third one has it.
      await corrected(12, 'B12');
      await comesIn(13, 'B1');
      await corrected(11, 'B1-other');
      expect(await otherNumbers(12)).toEqual(['B1']);
      expect(await sends(11, { batch_no: 'B1', sale_price: 250 }, minutesAgo(5))).toMatchObject({ ok: false, code: '23505' });
    });
  });

  it('is the same one with the mark behind it, and no batch ever has one with that', async () => {
    await undone(h, async () => {
      await corrected(1, 'B1-right');
      const sent = minutesAgo(-5);
      await sentUp(1, { batch_no: `B1-right${MARK}`, sale_price: 250 }, sent);
      expect(await now(1, sent)).toBe('B1-right at 250, later by 00:00:00');
      expect(await otherNumbers(1)).toEqual(['B1']);

      // Nor when it is another one, or one of a batch that comes in.
      await corrected(1, `B1-new${MARK}${MARK}`);
      await sentUp(12, { batch_no: `B12${MARK}` }, sent);
      const numbers = await h.all<{ batch_no: string }>('select batch_no from batches where id = any($1) order by id', [[batch(1), batch(12)]]);
      expect(numbers.map(({ batch_no }) => batch_no)).toEqual(['B1-new', 'B12']);
    });
  });

  it.each([
    { when: 'nobody has it', number: 'B1', happens: async () => {} },
    { when: 'another batch has it', number: 'B1-right', happens: () => comesIn(12, 'B1') },
  ])('is the same one with the mark behind it also when the batch got another number since, and $when', async ({ number, happens }) => {
    await undone(h, async () => {
      await corrected(1, 'B1-right');
      await happens();
      const sent = minutesAgo(5);
      await sentUp(1, { batch_no: `B1${MARK}`, sale_price: 250 }, sent);
      expect(await now(1, sent)).toBe(`${number} at 250, later by 00:00:00`);
    });
  });

  it('is another one with a space behind it, to the server as to a phone', async () => {
    await undone(h, async () => {
      const sent = minutesAgo(-5);
      await sentUp(1, { batch_no: 'B1 ', sale_price: 250 }, sent);
      expect(await now(1, sent)).toBe('B1  at 250, later by 00:00:00');
      expect(await otherNumbers(1)).toEqual(['B1']);
      // Also when it comes too late.
      await sentUp(1, { batch_no: 'B1  ' }, minutesAgo(-4));
      expect(await otherNumbers(1)).toEqual(['B1', 'B1  ']);
    });
  });

  it('is forgotten with the batch, as that is with the pharmacy, and makes nobody wait for the pharmacy', async () => {
    await undone(h, async () => {
      await comesIn(12, 'B12');
      await corrected(12, 'B12-right');
      expect(await otherNumbers(12)).toEqual(['B12']);
      await h.exec(`delete from batches where id = '${batch(12)}'`);
      expect(await otherNumbers(12)).toEqual([]);
    });
    expect(await h.all(`select confrelid::regclass::text as of, confdeltype::text as gone from pg_constraint
      where conrelid = 'public.batch_former_numbers'::regclass and contype = 'f' order by 1`)).toEqual([{ of: 'batches', gone: 'c' }]);
  });

  it('can be read and changed by nobody from outside', async () => {
    const allowed = await h.all(`
      select role, privilege from unnest(array['anon', 'authenticated', 'service_role']) role,
          unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) privilege
        where has_table_privilege(role, 'public.batch_former_numbers', privilege)
      union all
      select role, 'execute' from unnest(array['anon', 'authenticated', 'service_role']) role
        where has_function_privilege(role, 'public.${CORRECTED}()', 'execute')`);
    expect(allowed).toEqual([]);
    expect(await h.one(`select relrowsecurity from pg_class where oid = 'public.batch_former_numbers'::regclass`)).toEqual({ relrowsecurity: true });
  });
});

describe('a page of the pull', () => {
  beforeAll(async () => { h = await openShop(); }, 180_000);

  afterAll(async () => {
    await h?.close();
  });

  const same = async (who: string, options: PullOptions): Promise<void> => {
    const page = await pull(who, { ...options, from: PAGE });
    expect(page.length).toBeGreaterThan(0);
    expect(page).toEqual(await pull(who, { ...options, from: PAGE_54 }));
  };
  const everyRow = (): Promise<Row[]> => pull(OWNER_A, { limit: null, from: PARENTS });
  /** These rows were changed after all others, in this order. The last row a phone has that has not heard of them. */
  const changedLast = async (...last: RowRef[]): Promise<Row> => {
    const others = (await everyRow()).map(refOf).filter((row) => !last.some(({ table, id }) => table === row.table && id === row.id));
    await changedInOrder(h, [...others, ...last]);
    return (await everyRow()).at(-1 - last.length)!;
  };

  it('is the page it was, for a pharmacy where no batch had another number', async () => {
    await undone(h, async () => {
      // In another pharmacy one had: that is no business of this one.
      await h.exec(`update batches set batch_no = 'B1-right' where shop_id = '${SHOP_B}'`);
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

  it('is the page it was, when none of the batches that share a number is in it, also when another one of that medicine is', async () => {
    await undone(h, async () => {
      await reused();
      const since = await lastRow();
      await h.exec(`update medicines set name = 'Another name' where id = '${medicine(1)}'`);
      await dearer(2, minutesAgo(1));
      await dearer(11, minutesAgo(1));
      expect((await pull(OWNER_A, { since })).map(nameOf).sort()).toEqual([`batches ${batch(2)}`, `batches ${batch(11)}`, `medicines ${medicine(1)}`]);
      for (const options of [{ since }, { since, limit: 1 }, { since, limit: null }]) await same(OWNER_A, options);
    });
  });

  const ONE_BATCH_ONLY: { what: string; happens: () => Promise<unknown> }[] = [
    { what: 'one was corrected', happens: () => corrected(1, 'B1-right') },
    { what: 'one was corrected again and again', happens: async () => {
      for (const number of ['B1-wrong', 'B1-right', 'B1-wrong', 'B1-better']) await corrected(1, number);
    } },
    { what: 'one took its number back', happens: async () => {
      await corrected(1, 'B1-right');
      await corrected(1, 'B1');
    } },
    { what: 'the correction of a phone came too late', happens: async () => {
      await dearer(1, minutesAgo(5));
      await sentUp(1, { batch_no: 'B1-mine' }, minutesAgo(6));
      expect(await otherNumbers(1)).toEqual(['B1-mine']);
    } },
    { what: 'a batch of another medicine got it, and one of another pharmacy', happens: async () => {
      await corrected(1, 'B1-right');
      await corrected(3, 'B1');
      expect(await h.all(`select batch_no from batches where shop_id = '${SHOP_B}'`)).toEqual([{ batch_no: 'B1' }]);
      await h.exec(`update batches set batch_no = 'B1-right' where shop_id = '${SHOP_B}'`);
    } },
  ];
  it.each(ONE_BATCH_ONLY)('is the page it was, as long as no two batches of a medicine have had the same number, also when $what', async ({ happens }) => {
    await undone(h, async () => {
      const since = await lastRow();
      await happens();
      await sold(1);
      expect((await pull(OWNER_A, { since })).map(nameOf)).toContain(`batches ${batch(1)}`);
      for (const options of [{ since }, { since, limit: 2 }, {}, { limit: 20 }, { limit: null }]) await same(OWNER_A, options);
    });
  });

  /** Which batches of medicine 1 share a number then. Batch 11 has one of its own, unless it is named. */
  const TWO_HAD_IT: { what: string; now: string[]; happens: () => Promise<unknown> }[] = [
    { what: 'the number of one that was corrected came to a new one', now: ['1 B1-right', '12 B1'], happens: () => reused() },
    { what: 'it came to one that was there', now: ['1 B1-right', '11 B1'], happens: async () => {
      await corrected(1, 'B1-right');
      await corrected(11, 'B1');
    } },
    { what: 'two of them were the wrong way round', now: ['1 B11', '11 B1'], happens: async () => {
      await corrected(1, 'for a moment');
      await corrected(11, 'B1');
      await corrected(1, 'B11');
    } },
    { what: 'only a phone has it under the number of another, for its correction came too late', now: ['1 B1', '12 B12'], happens: async () => {
      await dearer(1, minutesAgo(5));
      await sentUp(1, { batch_no: 'B12' }, minutesAgo(6));
      await comesIn(12, 'B12');
    } },
    { what: 'the second one gave it up again', now: ['1 B1-right', '11 B11'], happens: async () => {
      await corrected(1, 'B1-right');
      await corrected(11, 'B1');
      await corrected(11, 'B11');
    } },
    { what: 'a third one has it now', now: ['1 B1-right', '12 B12', '13 B1'], happens: async () => {
      await reused();
      await corrected(12, 'B12');
      await comesIn(13, 'B1');
    } },
    { what: 'two others share another one', now: ['1 B1-right', '12 B1', '13 C-right', '14 C'], happens: async () => {
      await reused();
      await comesIn(13, 'C');
      await corrected(13, 'C-right');
      await comesIn(14, 'C');
    } },
    { what: 'the second one is in the archive', now: ['1 B1-right', '12 B1'], happens: async () => {
      await reused();
      await h.exec(`update batches set is_deleted = true, deleted_at = now() where id = '${batch(12)}'`);
    } },
    { what: 'the corrected one is in the archive', now: ['1 B1-right', '12 B1'], happens: async () => {
      await reused();
      await h.exec(`update batches set is_deleted = true, deleted_at = now() where id = '${batch(1)}'`);
    } },
    { what: 'two others share one that differs from it only by a space', now: ['1 B1-right', '12 B1', '13 B13', '14 B1 '], happens: async () => {
      await reused();
      await comesIn(13, 'B1 ');
      await corrected(13, 'B13');
      await comesIn(14, 'B1 ');
    } },
  ];
  it.each(TWO_HAD_IT)('comes behind all batches of a medicine that share a number when it has one of them, and $what', async ({ happens, now }) => {
    await undone(h, async () => {
      const last = await lastRow();
      await happens();
      const front = await inFront(OWNER_A, { since: last });
      expect(told(front)).toEqual(twice(...now));
      // As they are, but for the time, the mark, and that the purchase price is text: so none is the same as what a phone has not sent.
      const bare = (data: Record<string, unknown>): unknown => ({ ...data, updated_at: '', batch_no: String(data.batch_no).replace(MARK, '') });
      const rows = new Map((await pull(OWNER_A, { from: PAGE_54 })).map((row) => [nameOf(row), row.row_data]));
      for (const row of front) {
        const own = rows.get(nameOf(row))!;
        expect(own.purchase_price).toBeTypeOf('number');
        expect(bare(row.row_data)).toEqual(bare({ ...own, purchase_price: String(own.purchase_price) }));
      }

      // Each time there is one of them, whichever it is.
      for (const one of now) {
        const since = (await pull(OWNER_A, { since: last })).at(-1)!;
        expect(await pull(OWNER_A, { since })).toEqual([]);
        await sold(Number.parseInt(one, 10));
        expect(told(await inFront(OWNER_A, { since }))).toEqual(twice(...now));
      }
    });
  });

  /** Which batches stand in front of the last row there is. */
  const inFrontOfTheLast = async (): Promise<number[]> => {
    const front = (await inFront(OWNER_A, { since: (await everyRow()).at(-2)! })).map(({ row_id }) => numbered.get(row_id)!);
    const once = front.slice(front.length / 2);
    expect(front).toEqual([...once, ...once]);
    return once;
  };
  const upTo = (from: number, many: number): number[] => Array.from({ length: many }, (_, index) => from + index);

  it('comes behind none that only had a number of its own, or one that two batches of another medicine had', async () => {
    await undone(h, async () => {
      const last = await reused();
      await comesIn(20, 'C20');
      await corrected(20, 'C20-right');
      await corrected(2, 'B2-right');
      await comesIn(13, 'B2', 2);
      await comesIn(14, 'B2');
      await comesIn(15, 'B1 ');
      expect(told(await inFront(OWNER_A, { since: last }))).toEqual(twice('1 B1-right', '2 B2-right', '12 B1', '13 B2'));
    });
  });

  /** These come in and are corrected, and as many others get the numbers they had. */
  const pairsComeIn = async (many: number, of: (n: number) => number = () => 1): Promise<{ these: number[]; those: number[] }> => {
    const [these, those] = [upTo(20, many), upTo(80, many)];
    for (const n of these) await comesIn(n, `C${n}`, of(n));
    await h.exec(`update batches set batch_no = batch_no || '-right', updated_at = '${minutesAgo(10)}' where batch_no like 'C%'`);
    for (const n of those) await comesIn(n, `C${n - 60}`, of(n));
    return { these, those };
  };

  it('comes behind a hundred of them at the most, those that were changed last', async () => {
    await undone(h, async () => {
      const { these, those } = await pairsComeIn(60);
      const order = [...those, ...these];
      await changedLast(...order.map((n) => ({ table: 'batches', id: batch(n) })));
      expect(await inFrontOfTheLast()).toEqual(order.slice(20).sort((a, b) => a - b));
    });
  });

  it('comes behind those of two medicines, also when they are more than a hundred together', async () => {
    await undone(h, async () => {
      const last = await lastRow();
      const { these, those } = await pairsComeIn(52, (n) => 1 + (n % 2));
      const all = [...these, ...those];
      expect((await inFront(OWNER_A, { since: last })).map(({ row_id }) => numbered.get(row_id))).toEqual([...all, ...all]);
    });
  });

  it('gives them the time of that moment, so that a phone takes them whatever it did with them before', async () => {
    await undone(h, async () => {
      const last = await reused();
      for (let n = 0; n < 2; n += 1) {
        const before = Date.now();
        const times = (await inFront(OWNER_A, { since: last })).map(asAPhoneReadsIt);
        expect(Math.min(...times)).toBeGreaterThan(before);
        expect(Math.max(...times)).toBeLessThan(Date.now() + 10);
      }
      // The batches themselves stay as they were.
      expect(await h.one(`select count(*)::int as n from batches where updated_at > now() + interval '1 millisecond'`)).toEqual({ n: 0 });
    });
  });

  it('gives one a later time when a phone sold or changed it by a clock that is ahead: that one, and after a sale a hundredth more of the time since the server heard of it', async () => {
    await undone(h, async () => {
      const last = await lastRow();
      const comes = async (moment: string, later: number): Promise<void> => {
        const [marked, clean] = (await inFront(OWNER_A, { since: last })).filter(({ row_id }) => row_id === batch(1)).map(asAPhoneReadsIt);
        // First with the mark, and a millisecond later as it is. A test takes a moment, too, and that counts by a hundredth.
        expect(clean! - marked!).toBe(1);
        expect(marked! - Date.parse(moment)).toBeGreaterThanOrEqual(later + 1);
        expect(marked! - Date.parse(moment)).toBeLessThan(later + 50);
      };
      const heard = (sale: string, secondsAgo: number): Promise<void> => untriggered(h, () => h.exec(`
        update inventory_movements set server_changed_at = clock_timestamp() - interval '${secondsAgo} seconds' where created_at = '${sale}'`));
      const sale = minutesAgo(-60);
      await sold(1, sale);
      await corrected(1, 'B1-right', minutesAgo(-59));
      await comesIn(12, 'B1');
      await comes(sale, 0);
      await heard(sale, 100);
      await comes(sale, 1000);
      await heard(sale, 1000);
      await comes(sale, 10_000);
      // Older ones that come up later do not count, nor do the sales of another batch.
      await sold(1, minutesAgo(-58));
      await sold(11, minutesAgo(-70));
      await comes(sale, 10_000);
      // Until one of them is later: not the latest sale counts, and not the one the server heard of last.
      const another = minutesAgo(-59.9);
      await sold(1, another);
      await comes(sale, 10_000);
      await heard(another, 2000);
      await comes(another, 20_000);

      const change = minutesAgo(-61);
      await dearer(1, change);
      await comes(change, 0);
      expect(await h.one('select updated_at = $2::timestamptz as same from batches where id = $1', [batch(1), change])).toEqual({ same: true });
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
        const before = Date.now();
        const times = (await inFront(OWNER_A, { since: last })).map(asAPhoneReadsIt);
        expect(times).toHaveLength(4);
        for (const time of times) expect(time).toBeGreaterThan(before);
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

  // The first of each: what one row can bring along at the most, its parents and what stands in front.
  const FULL: { what: string; limits: number[]; happens: () => Promise<unknown> }[] = [
    { what: 'two of the three batches of a medicine share a number', limits: [15, 16, 17, 20, 24, 31, 40, 55], happens: () => reused() },
    { what: 'two of thirty do', limits: [15, 16, 30], happens: async () => {
      await reused();
      for (const n of upTo(20, 27)) await comesIn(n, `C${n}`);
    } },
    { what: 'thirty of them do', limits: [71, 72, 80, 105], happens: async () => {
      await reused();
      for (const n of upTo(20, 14)) {
        await comesIn(n, `C${n}`);
        await corrected(n, `C${n}-right`);
        await comesIn(n + 60, `C${n}`);
      }
    } },
    { what: 'every medicine has two that do', limits: [15, 16, 20, 33, 50], happens: async () => {
      for (const n of [1, 2, 3]) {
        await corrected(n, `B${n}-right`);
        await comesIn(20 + n, `B${n}`, n);
      }
      await h.exec(`delete from batches where id = '${batch(11)}'`);
    } },
  ];
  it.each(FULL)('is never longer than a phone asked for, full while there is more to come, and has every batch behind its medicine, when $what', async ({ limits, happens }) => {
    await undone(h, async () => {
      await happens();
      // Children first, so that a page brings many rows early.
      await changedInOrder(h, parentsFirst((await everyRow()).map(refOf), phoneLinks()).reverse());
      const places = (await everyRow()).map(place);
      for (const limit of limits) {
        const pages = await asAPhoneReads(limit);
        expect(Math.max(...pages.map((page) => page.length)), `${limit} a page`).toBeLessThanOrEqual(limit);
        // Every row comes at its own place, once; what fills a page up is there already.
        const own = pages.flat().map(place).filter((one) => places.includes(one));
        expect(own.filter((one, index) => one !== own[index - 1]), `${limit} a page`).toEqual(places);
        // A phone stores a page as a whole, medicines first.
        const medicines = new Set<unknown>();
        for (const page of pages) {
          for (const row of page) if (row.table_name === 'medicines') medicines.add(row.row_id);
          for (const row of page) if (row.table_name === 'batches') expect(medicines).toContain(row.row_data.medicine_id);
        }
      }
    });
  }, 60_000);

  it('is in its order by itself, and filled up with its first row when it was cut for what stands in front', async () => {
    await undone(h, async () => {
      await corrected(1, 'B1-right');
      await corrected(11, 'B1');
      await corrected(2, 'B2-right');
      await comesIn(12, 'B2', 2);
      const since = await changedLast(
        { table: 'batches', id: batch(1) }, { table: 'medicines', id: medicine(3) }, { table: 'batches', id: batch(2) });
      const front = twice('1 B1-right', '11 B1');
      // A later migration may read it by place, as this one reads that of 54.
      for (const from of [OUTER, PAGE]) {
        const page = async (limit: number): Promise<string[]> => (await pull(OWNER_A, { since, limit, from }))
          .map((row) => (row.table_name === 'batches' ? told([row])[0]! : row.table_name));
        expect(await page(11), from).toEqual([...twice('1 B1-right', '2 B2-right', '11 B1', '12 B2'), '1 B1-right', 'medicines', '2 B2-right']);
        expect(await page(10), from).toEqual([...Array(4).fill(front[0]), ...front, '1 B1-right', 'medicines']);
      }
    });
  });

  it('holds as many rows as fit beside what stands in front of them', async () => {
    await undone(h, async () => {
      for (const n of [1, 2, 3]) {
        await corrected(n, `B${n}-right`);
        await comesIn(20 + n, `B${n}`, n);
      }
      // The first one of each medicine brings two batches, and that is four rows.
      const of = (table: 'batches' | 'customers', n: number): RowRef => ({ table, id: fullShopId('a', table, n) });
      const since = await changedLast(
        of('batches', 1), of('customers', 1), of('customers', 2), of('batches', 2), of('customers', 3), of('batches', 3));
      const places = (await everyRow()).map(place);
      const held: Record<number, number> = {};
      for (const limit of upTo(5, 14)) {
        const own = (await pull(OWNER_A, { since, limit })).map(place).filter((one) => places.includes(one));
        held[limit] = new Set(own).size;
      }
      expect(held).toEqual({ 5: 1, 6: 2, 7: 3, 8: 3, 9: 3, 10: 3, 11: 3, 12: 4, 13: 5, 14: 5, 15: 5, 16: 5, 17: 5, 18: 6 });
    });
  });

  it.each([1, 4, 8, 12])('moves on also when what stands in front takes more than a page, of %i rows', async (limit) => {
    await undone(h, async () => {
      await reused();
      const places = (await everyRow()).map(nameOf);
      const seen = new Set<string>();
      let pages = 0;
      for (let page = await pull(OWNER_A, { limit }); page.length > 0; page = await pull(OWNER_A, { since: page.at(-1), limit })) {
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
        (await pull(OWNER_A, { limit })).map((row) => [place(row), row.row_data.batch_no]);
      expect(await sent(null)).toEqual(await sent(100_000));
    });
  });

  const LOOKS_BACK: { who: string; id: string; on: Switch[] }[] = [
    { who: 'sees all sales', id: MANAGER_A, on: ['sale_history'] },
    { who: 'sees only their own sales', id: STAFF_A, on: [] },
  ];
  it.each(LOOKS_BACK)('comes behind those only that their sales name, for who may not open the list and $who', async ({ id, on }) => {
    await undone(h, async () => {
      await switchOn(h, id, ...on);
      const last = await reused();
      const nowOf = (sale: number, n: number): Promise<void> => untriggered(h, () =>
        h.exec(`update sale_items set batch_id = '${batch(n)}' where id = '${fullShopId('a', 'sale_items', sale)}'`));
      const front = async (): Promise<string[]> => told(await inFront(id, { since: last }));
      // Sale 1, the cashier's, was of batch 1, and so is this one.
      await sellAgain(h, 'a', SHOP_A, STAFF_A, { n: 5, of: 1 });
      expect(await front()).toEqual(twice('1 B1-right'));
      // This one is of batch 12.
      await nowOf(5, 12);
      expect(await front()).toEqual(twice('1 B1-right', '12 B1'));

      // Another sale of batch 1, by the owner: that is one only the first of them may see.
      await nowOf(1, 11);
      await sellAgain(h, 'a', SHOP_A, OWNER_A, { n: 6, of: 1 });
      expect(await front()).toEqual(on.length > 0 ? twice('1 B1-right', '12 B1') : twice('12 B1'));
      await nowOf(6, 11);
      expect(await front()).toEqual(twice('12 B1'));
    });
  });

  it('comes behind one that their sales name also when more than a hundred others of that medicine were changed after it', async () => {
    await undone(h, async () => {
      await switchOn(h, STAFF_A);
      const last = await reused();
      await sellAgain(h, 'a', SHOP_A, STAFF_A, { n: 5, of: 1 });
      await pairsComeIn(52);
      expect(told(await inFront(STAFF_A, { since: last }))).toEqual(twice('1 B1-right'));
    });
  });

  it('comes behind no batch that belongs to another pharmacy, nor behind others because of one', async () => {
    await undone(h, async () => {
      const last = await reused();
      await corrected(12, 'B12');
      await comesIn(13, 'B1');
      const belongsTo = (n: number, shop: string): Promise<void> =>
        untriggered(h, () => h.exec(`update batches set shop_id = '${shop}' where id = '${batch(n)}'`));
      expect(told(await inFront(OWNER_A, { since: last }))).toEqual(twice('1 B1-right', '12 B12', '13 B1'));
      await belongsTo(12, SHOP_B);
      expect(told(await inFront(OWNER_A, { since: last }))).toEqual(twice('1 B1-right', '13 B1'));
      // The one that had the number, and the one that has it.
      for (const n of [1, 13]) {
        await belongsTo(n, SHOP_B);
        expect(await inFront(OWNER_A, { since: last })).toEqual([]);
        await belongsTo(n, SHOP_A);
      }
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
