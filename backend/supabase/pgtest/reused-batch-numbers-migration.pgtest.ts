import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  batch, batchNumbers, GIVEN_UP, KEPT, MIGRATION_55, MIGRATION_56, minutesAgo, openShop, OUTER, PAGE, PAGE_54, PARENTS, SIGNATURE,
} from './batchNumbers';
import { catalog, fullShopId, migrationBody, sellAgain, takeBack54, takeBack56, undone } from './fullShop';
import { OWNER_A, SHOP_A, type Harness } from './harness';

/** Migration 56 as such: what it makes, how it is taken back, and when it refuses. What it is for is in reused-batch-numbers. */

let h: Harness;
const { comesIn, corrected, sentUp, givenUp, changedAt } = batchNumbers(() => h);
const signatureOf = (name: string): string => ([GIVEN_UP, KEPT].includes(name) ? '()' : SIGNATURE);

/** On the database as migration 55 left it, so that no later migration gets in the way. */
describe('the migration itself', () => {
  const apply = (): Promise<void> => h.exec(migrationBody(MIGRATION_56));
  /** Names without the numbers the database gives its triggers. */
  const kinds = (names: Iterable<string>): string[] => [...names].map((name) => name.replace(/^trigger \d+/, 'trigger')).sort();

  beforeAll(async () => { h = await openShop(MIGRATION_55); }, 180_000);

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
        'function batch_number_given_up()', 'function batch_number_kept()', `function ${PAGE_54}${signature}`,
        'table batch_former_numbers', 'trigger batches_number_given_up', 'trigger batches_number_kept',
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
        grant execute on function public.${PAGE}${SIGNATURE}, public.${PAGE_54}${SIGNATURE}, public.${GIVEN_UP}(), public.${KEPT}()
          to anon, authenticated, service_role;
        grant all on public.batch_former_numbers to anon, authenticated, service_role;
        alter table public.batch_former_numbers disable row level security;`);
      await apply();
      const callers = await h.all<{ caller: string }>(`
        select role || ': ' || p.proname as caller from unnest(array['anon', 'authenticated', 'service_role']) role, pg_proc p
          where (p.proname like 'sync_pull_changes_b2%' or p.proname in ('${GIVEN_UP}', '${KEPT}')) and has_function_privilege(role, p.oid, 'execute')`);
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
    ...[OUTER, PAGE, PAGE_54, PARENTS, GIVEN_UP, KEPT].map((name) => ({ name, when: 'a second time' })),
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

  const TRIGGERS = [[GIVEN_UP, 'batches_number_given_up'], [KEPT, 'batches_number_kept']] as const;
  it.each([
    ['the table is there without the page', 'create table public.batch_former_numbers (batch_id uuid)', false],
    ...TRIGGERS.flatMap(([name, trigger]) => [
      [`${name} is there without the page`, `create function public.${name}() returns trigger language plpgsql as 'begin return null; end'`, false],
      [`${trigger} is there without the page`, `
        create function public.half() returns trigger language plpgsql as 'begin return null; end';
        create trigger ${trigger} after update on public.batches execute function public.half()`, false],
      [`${trigger} is gone`, `drop trigger ${trigger} on public.batches`, true],
      [`${trigger} is switched off`, `alter table public.batches disable trigger ${trigger}`, true],
    ] as const),
  ] as const)('refuses when %s', async (_what, change, applied) => {
    await undone(h, async () => {
      if (applied) await apply();
      await h.exec(change);
      await expect(apply()).rejects.toThrow('reused batch numbers: only half of this migration is there');
    });
  });
});
