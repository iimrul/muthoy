import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { catalog, fullShopId, migrationBody, seedFullShop, takeBack57, undone, untriggered } from './fullShop';
import {
  applyRow, createHarness, MANAGER_A, OWNER_A, OWNER_B, ROLE_OWNER_A, ROLE_OWNER_B, seedShops, SHOP_A, SHOP_B, STAFF_A,
  type Harness,
} from './harness';

/**
 * Migration 57, one cash drawer for a day, as the server has it: what it makes, how it is
 * taken back and when it refuses, the cash formula, and what becomes of a drawer that a
 * phone sends by itself. What it is for, and what comes in one piece, a sale and so on, is
 * in one-cash-drawer-phones.
 */

const MIGRATION_56 = '20261227040000_reused_batch_numbers.sql';
const MIGRATION_57 = '20261227050000_one_cash_drawer_per_day.sql';

const OPERATION = 'sync_apply_operation';
const ROW = 'sync_apply_row';
const FORMULA = 'cash_drawer_expected';
/** Where the formula is from. */
const OLD_CHECKS = 'sync_apply_operation_pre_b4';
const SIGNATURES: Record<string, string> = {
  [OPERATION]: '(uuid,uuid,text,uuid,text,jsonb)', [`${OPERATION}_pre_one_drawer`]: '(uuid,uuid,text,uuid,text,jsonb)',
  [ROW]: '(text,text,jsonb,uuid,uuid,text)', [`${ROW}_pre_one_drawer`]: '(text,text,jsonb,uuid,uuid,text)',
  [OLD_CHECKS]: '(uuid,uuid,text,uuid,text,jsonb)',
  cash_drawer_for: '(uuid,jsonb)', [FORMULA]: '(uuid,date,bigint)', retire_cash_drawer: '(uuid,cash_drawer)',
};
const HELPERS = ['cash_drawer_for', FORMULA, 'retire_cash_drawer'];
const signed = (name: string): string => `${name}${SIGNATURES[name]}`;

let h: Harness;
/** Functions only: on in a moment, and gone again with the test. */
const apply = (): Promise<void> => h.exec(migrationBody(MIGRATION_57));
const with57 = (work: () => Promise<void>): Promise<void> => undone(h, async () => {
  await apply();
  await work();
});

/** On the database as migration 56 left it, so that no later migration gets in the way. */
beforeAll(async () => {
  h = await createHarness({ through: MIGRATION_56 });
  await seedShops(h);
  await seedFullShop(h, 'a', SHOP_A, { owner: OWNER_A, staff: STAFF_A, manager: MANAGER_A, ownerRole: ROLE_OWNER_A }, 2);
  await seedFullShop(h, 'b', SHOP_B, { owner: OWNER_B, staff: OWNER_B, manager: OWNER_B, ownerRole: ROLE_OWNER_B }, 1);
}, 180_000);

afterAll(async () => {
  await h?.close();
});

describe('the migration itself', () => {
  it('puts itself in front of the two functions there were, and a second time it changes nothing', async () => {
    await undone(h, async () => {
      const before = await catalog(h);
      await apply();
      const after = await catalog(h);
      const named = (...names: string[]): string[] => names.map((name) => `function ${signed(name)}`).sort();
      expect([...after.keys()].filter((name) => !before.has(name))).toEqual(
        named(`${OPERATION}_pre_one_drawer`, `${ROW}_pre_one_drawer`, ...HELPERS));
      expect([...before.keys()].filter((name) => !after.has(name))).toEqual([]);
      expect([...before].filter(([name, text]) => after.get(name) !== text).map(([name]) => name)).toEqual(named(OPERATION, ROW));

      // The two there were, to the letter. Only who may call them has changed.
      const written = (all: Map<string, string>, name: string): string => all.get(`function ${signed(name)}`)!.replace(/ \{[^{}]*\} \d+$/, '');
      for (const name of [OPERATION, ROW]) {
        expect(written(after, `${name}_pre_one_drawer`)).toBe(written(before, name).replace(name, `${name}_pre_one_drawer`));
      }
      await apply();
      expect(await catalog(h)).toEqual(after);
    });
  });

  it('is taken back by what ROLLBACK.md says, to the letter, and can be put on again', async () => {
    await undone(h, async () => {
      const before = await catalog(h);
      await apply();
      const after = await catalog(h);
      await takeBack57(h);
      expect(await catalog(h)).toEqual(before);
      await apply();
      expect(await catalog(h)).toEqual(after);
    });
  });

  it('leaves only its two entries to the Edge function, also when all of it had been opened', async () => {
    const mine = Object.keys(SIGNATURES).filter((name) => name !== OLD_CHECKS);
    await with57(async () => {
      await h.exec(mine.map((name) => `grant execute on function public.${signed(name)} to public, anon, authenticated, service_role;`).join('\n'));
      await apply();
      const callers = await h.all<{ caller: string }>(`
        select role || ': ' || f as caller from unnest(array['anon', 'authenticated', 'service_role']) role, unnest($1::text[]) f
          where has_function_privilege(role, ('public.' || f)::regprocedure, 'execute') order by 1`, [mine.map(signed)]);
      expect(callers.map(({ caller }) => caller)).toEqual([`service_role: ${signed(OPERATION)}`, `service_role: ${signed(ROW)}`]);
    });
  });

  const REFUSALS = [
    { what: 'was changed', refusal: 'is a later or unknown version',
      change: (name: string) => `do $edit$ begin execute regexp_replace(pg_get_functiondef('public.${signed(name)}'::regprocedure),
        'AS (\\$\\w*\\$)', E'AS \\\\1 -- a later change\\n'); end $edit$` },
    { what: 'runs as its caller', refusal: 'is missing, or its owner or security settings changed',
      change: (name: string) => `alter function public.${signed(name)} security invoker` },
    { what: 'looks elsewhere', refusal: 'is missing, or its owner or security settings changed',
      change: (name: string) => `alter function public.${signed(name)} reset search_path` },
    { what: 'belongs to somebody else', refusal: 'is missing, or its owner or security settings changed',
      change: (name: string) => `alter function public.${signed(name)} owner to service_role` },
  ];
  it.each([
    ...[OPERATION, ROW, OLD_CHECKS].map((name) => ({ name, when: 'the first time' })),
    ...Object.keys(SIGNATURES).map((name) => ({ name, when: 'a second time' })),
  ].flatMap((one) => REFUSALS.map((refusal) => ({ ...one, ...refusal }))))('refuses $when when $name $what', async ({ name, when, change, refusal }) => {
    await undone(h, async () => {
      if (when === 'a second time') await apply();
      await h.exec(change(name));
      await expect(apply()).rejects.toThrow(`one cash drawer: ${name} ${refusal}`);
    });
  });

  it.each([`${ROW}_pre_one_drawer`, ...HELPERS])('refuses when %s is there already, and when it is gone afterwards', async (name) => {
    await undone(h, async () => {
      await h.exec(`create function public.${name}() returns integer language sql as 'select 1'`);
      await expect(apply()).rejects.toThrow('one cash drawer: only half of this migration is there');
    });
    await with57(async () => {
      await h.exec(`drop function public.${signed(name)}`);
      await expect(apply()).rejects.toThrow(`one cash drawer: ${name} is missing`);
    });
  });
});

describe('what should be in the drawer', () => {
  it('is worked out word for word as in the checks of a new medicine paid in cash', async () => {
    const amounts = async (name: string): Promise<string[]> => {
      const { text } = await h.one<{ text: string }>(`select regexp_replace(prosrc, '\\s+', ' ', 'g') as text from pg_proc where proname = $1`, [name]);
      const sums = text.replaceAll('v_business_date', 'p_day').replaceAll('created_at between p_day-1 and p_day+2 and ', '')
        .match(/[+-] coalesce\(\(select sum\(.*?\),0\)/g) ?? [];
      // The checks add up what a supplier is owed as well.
      return sums.filter((sum) => sum.includes('::date=p_day'));
    };
    await with57(async () => {
      expect(await amounts(FORMULA)).toHaveLength(7);
      expect(await amounts(FORMULA)).toEqual(await amounts(OLD_CHECKS));
    });
  });

  const anId = 'gen_random_uuid()';
  /** Everything that is done in cash, and below it what is not. */
  const BOOKED: { sign: 1 | -1 | 0; table: string; columns: string; values: (amount: number) => string }[] = [
    { sign: 1, table: 'sales', columns: 'invoice_no, business_date, subtotal, total, paid, cash_applied, payment_type, staff_id',
      values: (amount) => `${anId}::text, '2026-05-10', ${amount}, ${amount}, ${amount}, ${amount}, 'cash', '${OWNER_A}'` },
    { sign: 1, table: 'payments', columns: 'type, method, amount, created_by', values: (amount) => `'customer_payment', 'cash', ${amount}, '${OWNER_A}'` },
    { sign: -1, table: 'expenses', columns: 'category, amount, created_by', values: (amount) => `'rent', ${amount}, '${OWNER_A}'` },
    { sign: -1, table: 'refund_tenders', columns: 'refund_id, kind, method, amount', values: (amount) => `${anId}, 'cash', 'cash', ${amount}` },
    { sign: -1, table: 'refund_tenders', columns: 'refund_id, kind, method, amount', values: (amount) => `${anId}, 'collection_refund', 'cash', ${amount}` },
    { sign: -1, table: 'sales_returns', columns: 'sale_id, sale_item_id, qty, refund_amount, refund_method, created_by',
      values: (amount) => `${anId}, ${anId}, 1, ${amount}, 'cash', '${OWNER_A}'` },
    { sign: -1, table: 'payments', columns: 'type, method, amount, created_by', values: (amount) => `'supplier_payment', 'cash', ${amount}, '${OWNER_A}'` },
    { sign: -1, table: 'payments', columns: 'type, method, amount, created_by', values: (amount) => `'withdrawal', 'cash', ${amount}, '${OWNER_A}'` },
    { sign: 0, table: 'payments', columns: 'type, method, amount, created_by', values: (amount) => `'customer_payment', 'bkash', ${amount}, '${OWNER_A}'` },
    { sign: 0, table: 'refund_tenders', columns: 'refund_id, kind, method, amount', values: (amount) => `${anId}, 'collection_refund', 'bkash', ${amount}` },
    { sign: 0, table: 'refund_tenders', columns: 'refund_id, kind, method, amount', values: (amount) => `${anId}, 'credit_cancel', null, ${amount}` },
    // Its money is in the refund's tenders.
    { sign: 0, table: 'sales_returns', columns: 'sale_id, sale_item_id, refund_id, qty, refund_amount, refund_method, created_by',
      values: (amount) => `${anId}, ${anId}, ${anId}, 1, ${amount}, 'cash', '${OWNER_A}'` },
  ];
  /** Around midnight in Dhaka, before and after the tenth of May: a digit for each, and a place for each kind. */
  const MOMENTS: [string, number][] = [
    ['2026-05-09T17:59:59.999Z', 1], ['2026-05-09T18:00:00.000Z', 2], ['2026-05-10T17:59:59.999Z', 3], ['2026-05-10T18:00:00.000Z', 4],
  ];

  it.each(['UTC', 'Asia/Dhaka', 'Pacific/Kiritimati', 'Pacific/Pago_Pago'])('is what was done in cash on that day in Dhaka, for a database in %s', async (zone) => {
    await with57(async () => {
      const rows = BOOKED.flatMap(({ table, columns, values }, place) => MOMENTS.flatMap(([at, digit]) => [false, true].map((deleted) =>
        `insert into ${table} (id, shop_id, created_at, is_deleted, ${columns}) values (${anId}, '${SHOP_A}', '${at}', ${deleted}, ${values(digit * 10 ** place)});`)));
      await untriggered(h, () => h.exec(rows.join('\n')));
      await h.exec(`set local timezone to '${zone}'`);
      const expected = async (day: string): Promise<number> =>
        Number((await h.one<{ sum: unknown }>(`select public.${FORMULA}($1, $2::text::date, 70) as sum`, [SHOP_A, day])).sum);
      const inCash = (digits: number): number => 70 + BOOKED.reduce((sum, { sign }, place) => sum + sign * digits * 10 ** place, 0);
      expect([await expected('2026-05-09'), await expected('2026-05-10'), await expected('2026-05-11')]).toEqual([inCash(1), inCash(2 + 3), inCash(4)]);
    });
  });
});

const DAY = '2026-05-10';
const at = (minute: number): string => `2026-05-10T06:${String(minute).padStart(2, '0')}:00.000Z`;
const idOf = (n: number): string => `d1a3e200-0000-4000-8000-${String(n).padStart(12, '0')}`;
type Sent = Record<string, unknown>;
/** The drawer that a phone made for this day, in this minute. */
const madeIn = (minute: number, id = idOf(minute), who = STAFF_A): Sent => ({
  id, shop_id: SHOP_A, business_date: DAY, opening_cash: 0, opened_by: who, opened_at: at(minute), created_at: at(minute), updated_at: at(minute),
  closed_by: null, closed_at: null, closing_expected: 0, closing_counted: null,
  reconciled_counted_amount: null, reconciled_at: null, reconciled_by: null, is_deleted: false, deleted_at: null, deleted_by: null,
});
const sends = (op: 'insert' | 'update' | 'delete', row: Sent, who = OWNER_A) => applyRow(h, { table: 'cash_drawer', op, row, shopId: SHOP_A, callerUserId: who });

/** Three phones, none of which has heard of another one: what each of them sends. */
const PHONES: Record<string, Sent[]> = {
  opens: [madeIn(1), { ...madeIn(1), opening_cash: 500, updated_at: at(11) }],
  counts: [madeIn(2), { ...madeIn(2), reconciled_counted_amount: 700, reconciled_at: at(12), reconciled_by: OWNER_A, updated_at: at(12) }],
  closes: [madeIn(3), { ...madeIn(3), closed_at: at(13), closed_by: OWNER_A, closing_counted: 800, closing_expected: 900, updated_at: at(13) }],
};
const theDay = () => h.one(`
  select opening_cash::int, reconciled_counted_amount::int as counted, reconciled_by, closing_counted::int as closed_with, closing_expected::int as expected, closed_by, is_deleted
    from cash_drawer where shop_id = $1 and business_date = $2`, [SHOP_A, DAY]);
const ALL_OF_IT = { opening_cash: 500, counted: 700, reconciled_by: OWNER_A, closed_with: 800, expected: 900, closed_by: OWNER_A, is_deleted: false };

describe('a drawer that a phone sends by itself', () => {
  const ORDERS = [
    ['opens', 'counts', 'closes'], ['opens', 'closes', 'counts'], ['counts', 'opens', 'closes'],
    ['counts', 'closes', 'opens'], ['closes', 'opens', 'counts'], ['closes', 'counts', 'opens'],
  ];
  it.each(ORDERS)('comes together with the others the same: %s, %s, %s', async (...order) => {
    const send = async (rows: Sent[]): Promise<void> => {
      for (const row of rows) expect(await sends(row.updated_at === row.created_at ? 'insert' : 'update', row)).toMatchObject({ ok: true });
    };
    const phone = (name: string): Sent[] => PHONES[name]!;
    // One phone after the other, and then everything once more: an answer can be lost.
    await with57(async () => {
      for (const name of order) await send(phone(name));
      expect(await theDay()).toEqual(ALL_OF_IT);
      for (const name of [...order].reverse()) await send(phone(name));
      expect(await theDay()).toEqual(ALL_OF_IT);
    });
    // And when each of them had made its drawer before any had said more.
    await with57(async () => {
      for (const step of [0, 1]) await send(order.map((name) => phone(name)[step]!));
      expect(await theDay()).toEqual(ALL_OF_IT);
    });
  });

  it.each([['first', [1, 0]], ['last', [0, 1]]])('keeps the later one of two counts when it comes %s', async (_when, order) => {
    const counted = ([[700, 12], [750, 14]] as const).map(([amount, minute], phone) => [
      madeIn(phone + 1),
      { ...madeIn(phone + 1), reconciled_counted_amount: amount, reconciled_at: at(minute), reconciled_by: OWNER_A, updated_at: at(minute) },
    ]);
    await with57(async () => {
      for (const phone of order) {
        const [made, said] = counted[phone]!;
        await sends('insert', made!);
        await sends('update', said!);
      }
      expect(await theDay()).toMatchObject({ counted: 750 });
    });
  });

  it('says nothing of the opening cash when it was only made, also when that was later', async () => {
    await with57(async () => {
      const [made, opened] = PHONES.opens!;
      await sends('insert', made!);
      await sends('update', opened!);
      await sends('insert', madeIn(12));
      expect(await theDay()).toMatchObject({ opening_cash: 500 });
    });
  });

  it('knows who entered the opening cash last, also when that clock is behind', async () => {
    await with57(async () => {
      const made = madeIn(20, idOf(1), OWNER_A);
      await sends('insert', made);
      const enters = async (who: string, minute: number, amount: number, heardOf: Sent): Promise<unknown> => {
        expect(await sends('update', { ...heardOf, opening_cash: amount, updated_at: at(minute) }, who)).toMatchObject({ ok: true });
        return (await theDay() as Sent).opening_cash;
      };
      // The clock of the one who sells is ten minutes behind. By the clocks the second one was earlier.
      expect(await enters(STAFF_A, 11, 100, made)).toBe(100);
      expect(await enters(MANAGER_A, 19, 150, made)).toBe(100);
      expect(await enters(OWNER_A, 25, 500, made)).toBe(500);
      const { drawer } = await h.one<{ drawer: Sent }>(`select to_jsonb(d) - 'server_changed_at' as drawer from cash_drawer d where id = $1`, [idOf(1)]);
      expect(await enters(STAFF_A, 16, 600, drawer)).toBe(600);
      // And corrects it before that phone has heard of its own.
      expect(await enters(STAFF_A, 17, 700, drawer)).toBe(700);
      // The owner's once more, and one from before that.
      expect(await enters(OWNER_A, 25, 500, made)).toBe(700);
      expect(await enters(OWNER_A, 24, 550, made)).toBe(700);
    });
  });

  it('says what is in the drawer by the server\'s own figure, and as the one who closed it was shown', async () => {
    await with57(async () => {
      await untriggered(h, () => h.exec(`insert into expenses (id, shop_id, category, amount, created_by, created_at)
        values (gen_random_uuid(), '${SHOP_A}', 'rent', 40, '${OWNER_A}', '${at(5)}')`));
      const [made, opened] = PHONES.opens!;
      await sends('insert', made!);
      await sends('update', { ...opened!, closing_expected: 123 });
      expect(await theDay()).toMatchObject({ opening_cash: 500, expected: 500 - 40 });
      await sends('update', PHONES.closes![1]!);
      expect(await theDay()).toMatchObject({ opening_cash: 500, expected: 900 });
    });
  });

  it('that was made for itself leaves a deleted one behind, off its day, of the year 9000', async () => {
    await with57(async () => {
      for (const [made] of Object.values(PHONES)) await sends('insert', made!);
      expect(await h.all(`select id, business_date::text as day, is_deleted, updated_at from cash_drawer where id::text like 'd1a3e200%' order by id`)).toEqual([
        { id: idOf(1), day: DAY, is_deleted: false, updated_at: expect.anything() },
        { id: idOf(2), day: '1899-12-31', is_deleted: true, updated_at: new Date('9000-01-01T00:00:00.000Z') },
        { id: idOf(3), day: '1899-12-30', is_deleted: true, updated_at: new Date('9000-01-01T00:00:00.000Z') },
      ]);
    });
  });

  it('finds a day of its own also when somebody has put strange ones there', async () => {
    await with57(async () => {
      for (const [n, day] of ['1899-12-31', '0044-03-15 BC', '-infinity', 'infinity'].entries()) {
        await sends('insert', { ...madeIn(20 + n), business_date: day });
      }
      for (const [made] of Object.values(PHONES)) expect(await sends('insert', made!)).toMatchObject({ ok: true });
      expect(await h.all(`select business_date::text as day from cash_drawer where is_deleted and id::text like 'd1a3e200%' order by business_date desc`))
        .toEqual([{ day: '0044-03-14 BC' }, { day: '0044-03-13 BC' }]);
    });
  });

  const elsewhere = fullShopId('a', 'cash_drawer', 1);
  it.each<[string, () => Promise<unknown>]>([
    ['its id is the one of another day', () => sends('update', madeIn(9, elsewhere))],
    ['its id is the one of another day, and this day has one', async () => {
      await sends('insert', madeIn(1));
      return sends('update', { ...madeIn(9, elsewhere), updated_at: '2099-01-01T00:00:00.000Z' });
    }],
    ['its id is in use in another pharmacy', () => sends('update', madeIn(9, fullShopId('b', 'cash_drawer', 1)))],
    ['it is of another pharmacy', () => sends('insert', { ...madeIn(9), shop_id: SHOP_B })],
    ['the one of that day was deleted', async () => {
      await sends('insert', { ...madeIn(1), is_deleted: true, deleted_at: at(2) });
      return sends('insert', madeIn(9));
    }],
    ['it is the first one of its day', () => sends('insert', madeIn(1))],
    ['it is to be deleted', async () => {
      await sends('insert', madeIn(1));
      return sends('delete', { ...madeIn(1), updated_at: at(9) });
    }],
    ['it does not say of which day it is', () => sends('insert', { ...madeIn(1), business_date: null })],
  ])('gets the answer it always got when %s', async (_what, send) => {
    const played = async (run: (work: () => Promise<void>) => Promise<void>): Promise<unknown> => {
      let seen: unknown;
      await run(async () => {
        await h.exec('savepoint before_it');
        const answer = await send();
        // A refusal has broken the transaction off.
        if (!answer || !(answer as { ok: boolean }).ok) await h.exec('rollback to savepoint before_it');
        seen = [answer, await h.all(`select to_jsonb(d) - 'server_changed_at' as drawer from cash_drawer d order by id`)];
      });
      return seen;
    };
    expect(await played(with57)).toEqual(await played((work) => undone(h, work)));
  });

  it('waits for whoever is at that day: the pharmacy, the drawer, and the day itself while it has none', async () => {
    await with57(async () => {
      const looks = (day: string): Promise<void> => h.exec(`select public.cash_drawer_for('${SHOP_A}', '{"id": "${idOf(1)}", "business_date": "${day}"}')`);
      const waitingFor = async (): Promise<unknown> => h.one(`select
        (select s.xmax = pg_current_xact_id()::xid from shops s where s.id = '${SHOP_A}') as pharmacy,
        (select d.xmax = pg_current_xact_id()::xid from cash_drawer d where d.id = '${elsewhere}') as drawer,
        (select count(*)::int from pg_locks where locktype = 'advisory' and mode = 'ExclusiveLock') as days`);
      expect(await waitingFor()).toEqual({ pharmacy: false, drawer: false, days: 0 });
      const { day } = await h.one<{ day: string }>('select business_date::text as day from cash_drawer where id = $1', [elsewhere]);
      await looks(day);
      expect(await waitingFor()).toEqual({ pharmacy: true, drawer: true, days: 0 });
      await looks(DAY);
      expect(await waitingFor()).toEqual({ pharmacy: true, drawer: true, days: 1 });
    });
  });
});
