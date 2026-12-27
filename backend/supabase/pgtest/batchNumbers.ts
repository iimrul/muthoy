import { fullShopId, seedFullShop, type PulledRow } from './fullShop';
import {
  applyRow, createHarness, OWNER_A, OWNER_B, ROLE_OWNER_A, ROLE_OWNER_B, seedShops, SHOP_A, SHOP_B, STAFF_A, type ApplyResult, type Harness,
} from './harness';

/**
 * What the tests of migration 56 have in common: a pharmacy whose batches get
 * other numbers, what its phones send and ask for, and what the server wrote down.
 */

export const MIGRATION_55 = '20261227030000_credit_viewers_get_credits.sql';
export const MIGRATION_56 = '20261227040000_reused_batch_numbers.sql';

export const OUTER = 'sync_pull_changes_b2';
export const PAGE = 'sync_pull_changes_b2_pre_role_credit';
/** The page as it was before: migration 54's. */
export const PAGE_54 = 'sync_pull_changes_b2_pre_reused_numbers';
export const PARENTS = 'sync_pull_changes_b2_pre_parents';
export const SIGNATURE = '(uuid,uuid,timestamptz,text,uuid,integer)';
/** Its triggers: what a batch gave up is written down, and what it has now stays. */
export const GIVEN_UP = 'batch_number_given_up';
export const KEPT = 'batch_number_kept';

export interface Row extends PulledRow { updated_at: string }
export interface PullOptions { since?: Row; limit?: number | null; from?: string; shop?: string }

export const batch = (n: number): string => fullShopId('a', 'batches', n);
export const medicine = (n: number): string => fullShopId('a', 'medicines', n);
export const minutesAgo = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();

export const SPACES = / +$/;
export const numbered = new Map(Array.from({ length: 40 }, (_, n) => [batch(n), n]));
/** Which batch, by which number: "1 B1-right", or "1 B1-right _" when there are spaces behind it. */
export const told = (rows: readonly Row[]): string[] =>
  rows.map((row) => `${numbered.get(row.row_id)} ${String(row.row_data.batch_no).replace(SPACES, ' _')}`);

/** Medicine 1 has the batches B1 and B11; there are two more medicines, and another pharmacy. */
export async function openShop(through?: string): Promise<Harness> {
  const h = await createHarness(through ? { through } : {});
  await seedShops(h);
  await seedFullShop(h, 'a', SHOP_A, { owner: OWNER_A, staff: STAFF_A, manager: OWNER_A, ownerRole: ROLE_OWNER_A }, 3);
  await seedFullShop(h, 'b', SHOP_B, { owner: OWNER_B, staff: OWNER_B, manager: OWNER_B, ownerRole: ROLE_OWNER_B }, 1);
  await batchNumbers(() => h).comesIn(11, 'B11');
  return h;
}

/** What happens there, and what it looks like then. The database is asked for each time: it is opened after this. */
export function batchNumbers(database: () => Harness) {
  const exec = (sql: string): Promise<void> => database().exec(sql);

  const pull = (who: string, { since, limit = 500, from = OUTER, shop = SHOP_A }: PullOptions = {}): Promise<Row[]> => database().all<Row>(
    `select table_name, row_id, updated_at::text, row_data from ${from}($1, $2, $3::timestamptz, $4, $5::uuid, $6)`,
    [shop, who, since?.updated_at ?? null, since?.table_name ?? null, since?.row_id ?? null, limit],
  );
  /** The last row a phone has that heard everything until now. */
  const lastRow = async (): Promise<Row> => (await pull(OWNER_A)).at(-1)!;

  const comesIn = (n: number, number: string, of = 1): Promise<void> => exec(`
    insert into batches (id, shop_id, medicine_id, batch_no, purchase_price, sale_price)
      values ('${batch(n)}', '${SHOP_A}', '${medicine(of)}', '${number}', 100, 200)`);
  const corrected = (n: number, number: string, at = minutesAgo(10)): Promise<void> =>
    exec(`update batches set batch_no = '${number}', updated_at = '${at}' where id = '${batch(n)}'`);
  const dearer = (n: number, at: string): Promise<void> =>
    exec(`update batches set sale_price = sale_price + 1, updated_at = '${at}' where id = '${batch(n)}'`);
  const sold = (n: number, at = minutesAgo(1)): Promise<void> => exec(`
    insert into inventory_movements (id, shop_id, batch_id, change_qty, reason, created_by, created_at, updated_at)
      values (gen_random_uuid(), '${SHOP_A}', '${batch(n)}', -1, 'sale', '${OWNER_A}', '${at}', '${at}')`);

  /** The way a phone sends a batch: the whole row, and its own time. */
  const sends = async (n: number, changed: Record<string, unknown>, at: string): Promise<ApplyResult> => {
    const known = await database().all<{ row: Record<string, unknown> }>(
      'select to_jsonb(b.*) as row from batches b where id = any($1) order by id = $2 desc', [[batch(n), batch(1)], batch(n)]);
    return applyRow(database(), {
      table: 'batches', op: 'update', row: { ...known[0]!.row, id: batch(n), ...changed, updated_at: at }, shopId: SHOP_A, callerUserId: OWNER_A,
    });
  };
  const sentUp = async (n: number, changed: Record<string, unknown>, at: string): Promise<void> => {
    const { ok, error } = await sends(n, changed, at);
    if (!ok) throw new Error(`refused: ${error}`);
  };

  /** The numbers this batch gave up, and since when another one of its medicine has each. */
  const givenUp = async (n: number): Promise<Record<string, string | null>> => {
    const rows = await database().all<{ batch_no: string; at: string | null }>(
      'select batch_no, used_again_at::text as at from batch_former_numbers where batch_id = $1', [batch(n)]);
    return Object.fromEntries(rows.map((row) => [row.batch_no, row.at]));
  };
  const changedAt = async (n: number): Promise<string> =>
    (await database().one<{ at: string }>('select server_changed_at::text as at from batches where id = $1', [batch(n)])).at;

  /** Batch 1 was B1 until it was corrected, and batch 12 came in as B1. The last row a phone had seen before that. */
  const reused = async (at = minutesAgo(10)): Promise<Row> => {
    const last = await lastRow();
    await corrected(1, 'B1-right', at);
    await comesIn(12, 'B1');
    return last;
  };

  return { pull, lastRow, comesIn, corrected, dearer, sold, sends, sentUp, givenUp, changedAt, reused };
}
