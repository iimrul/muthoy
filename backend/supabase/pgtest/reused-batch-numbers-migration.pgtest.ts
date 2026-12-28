import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  batch, batchNumbers, CORRECTED, MIGRATION_55, MIGRATION_56, openShop, OUTER, PAGE, PAGE_54, PARENTS, SIGNATURE,
} from './batchNumbers';
import { catalog, fullShopId, migrationBody, sellAgain, takeBack54, takeBack56, undone } from './fullShop';
import { migrationSql, OWNER_A, SHOP_A, type Harness } from './harness';

/** Migration 56 as such: what it makes, how it is taken back, and when it refuses. What it is for is in reused-batch-numbers. */

let h: Harness;
const { corrected, otherNumbers } = batchNumbers(() => h);
const signatureOf = (name: string): string => (name === CORRECTED ? '()' : SIGNATURE);
const TRIGGER = 'batches_number_corrected';

/** On the database as migration 55 left it, so that no later migration gets in the way. */
describe('the migration itself', () => {
  const apply = (): Promise<void> => h.exec(migrationBody(MIGRATION_56));
  /** Names without the numbers the database gives its triggers. */
  const kinds = (names: Iterable<string>): string[] => [...names].map((name) => name.replace(/^trigger \d+/, 'trigger')).sort();

  beforeAll(async () => { h = await openShop(MIGRATION_55); }, 180_000);

  afterAll(async () => {
    await h?.close();
  });

  it('puts a page in front of the page there was, and writes other numbers down; a second time it changes nothing, and it does not keep the shops waiting', async () => {
    await undone(h, async () => {
      const before = await catalog(h);
      await apply();
      const after = await catalog(h);
      const signature = SIGNATURE.replace('timestamptz', 'timestamp with time zone');
      expect(kinds([...after.keys()].filter((name) => !before.has(name)))).toEqual([
        `function ${CORRECTED}()`, `function ${PAGE_54}${signature}`, 'table batch_former_numbers', `trigger ${TRIGGER}`,
      ]);
      expect([...before.keys()].filter((name) => !after.has(name))).toEqual([]);
      expect([...before].filter(([name, text]) => after.get(name) !== text).map(([name]) => name)).toEqual([`function ${PAGE}${signature}`]);
      expect(after.get(`function ${PAGE_54}${signature}`)).toBe(before.get(`function ${PAGE}${signature}`)!.replace(PAGE, PAGE_54));

      await corrected(1, 'B1-right');
      await apply();
      expect(await catalog(h)).toEqual(after);
      expect(await otherNumbers(1)).toEqual(['B1']);
      expect(await h.one(`select current_setting('lock_timeout') as patience`)).toEqual({ patience: '5s' });
    });
    // "set local" outside the migration's own transaction would do nothing.
    expect(migrationSql(MIGRATION_56)).toMatch(/^begin;\n((--.*)?\n)*set local lock_timeout = '5s';$/m);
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
      // Sale 2 is of a batch that was never corrected, and sale 5 does not say. The others were before a correction, two of them of the same number;
      // with a space behind it, it is another one.
      const said = (sale: number, number: string): Promise<void> =>
        h.exec(`update sale_items set batch_no_snapshot = '${number}' where id = '${fullShopId('a', 'sale_items', sale)}'`);
      await sellAgain(h, 'a', SHOP_A, OWNER_A, { n: 4, of: 1 });
      await sellAgain(h, 'a', SHOP_A, OWNER_A, { n: 5, of: 3 });
      await sellAgain(h, 'a', SHOP_A, OWNER_A, { n: 6, of: 1 });
      await said(1, 'B1');
      await said(2, 'B2');
      await said(3, 'B3');
      await said(4, 'B1 ');
      await said(6, 'B1');
      await apply();
      const written = async (): Promise<unknown[]> => h.all('select * from batch_former_numbers order by batch_no');
      const expected = [[1, 'B1'], [1, 'B1 '], [3, 'B3']].map(([n, batch_no]) => ({ batch_id: batch(Number(n)), shop_id: SHOP_A, batch_no }));
      expect(await written()).toEqual(expected);
      // A second time there is nothing to add.
      await apply();
      expect(await written()).toEqual(expected);
    });
  });

  it('closes its functions and its table to the API, also when they had been opened', async () => {
    await undone(h, async () => {
      await apply();
      await h.exec(`
        grant execute on function public.${PAGE}${SIGNATURE}, public.${PAGE_54}${SIGNATURE}, public.${CORRECTED}() to anon, authenticated, service_role;
        grant all on public.batch_former_numbers to anon, authenticated, service_role;
        alter table public.batch_former_numbers disable row level security;`);
      await apply();
      const callers = await h.all<{ caller: string }>(`
        select role || ': ' || p.proname as caller from unnest(array['anon', 'authenticated', 'service_role']) role, pg_proc p
          where (p.proname like 'sync_pull_changes_b2%' or p.proname = '${CORRECTED}') and has_function_privilege(role, p.oid, 'execute')`);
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
    ...[OUTER, PAGE, PAGE_54, PARENTS, CORRECTED].map((name) => ({ name, when: 'a second time' })),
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

  const anotherFunction = (name: string): string => `create function public.${name}() returns trigger language plpgsql as 'begin return null; end'`;
  it.each([
    ['the table is there without the page', 'create table public.batch_former_numbers (batch_id uuid)', false],
    [`${CORRECTED} is there without the page`, anotherFunction(CORRECTED), false],
    [`${TRIGGER} is there without the page`, `
      ${anotherFunction('half')};
      create trigger ${TRIGGER} after update on public.batches execute function public.half()`, false],
    [`${TRIGGER} is gone`, `drop trigger ${TRIGGER} on public.batches`, true],
    [`${TRIGGER} is switched off`, `alter table public.batches disable trigger ${TRIGGER}`, true],
  ] as const)('refuses when %s', async (_what, change, applied) => {
    await undone(h, async () => {
      if (applied) await apply();
      await h.exec(change);
      await expect(apply()).rejects.toThrow('reused batch numbers: only half of this migration is there');
    });
  });
});
