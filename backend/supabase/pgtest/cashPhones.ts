import { vi } from 'vitest';
import phoneMigrations from '../../../apps/mobile/db/test/migrations';
import type { Paisa } from '../../../packages/types/src/money';
import {
  changedInOrder, fullShopId, parentsFirst, phoneLinks, seedFullShop, switchOn, takeBack57, undone, untriggered,
} from './fullShop';
import {
  createHarness, MANAGER_A, OWNER_A, ROLE_OWNER_A, seedShops, SHOP_A, STAFF_A, type Harness,
} from './harness';

/**
 * The phones of one pharmacy on one day, for the tests of migration 57: one cash
 * drawer for a day.
 *
 * Each phone is the app's own code: what its screens call to sell, to pay, to count
 * and to close, its sending and its receiving, on its own SQLite with the foreign keys
 * on. The sync function's own code answers it from the real database functions. Stood
 * in for are the network, the check of who is calling, and the time: it goes on when a
 * test says so, and is the same for the server and every phone but one whose clock is
 * wrong.
 */

const wires = { invoke: vi.fn(), rpc: vi.fn(), caller: vi.fn() };
vi.doMock('../../../apps/mobile/sync/supabaseClient', () => ({
  isSupabaseConfigured: true, supabase: { functions: { invoke: wires.invoke } },
}));
vi.doMock('../functions/sync/_shared/supabaseAdmin.ts', () => ({ supabaseAdmin: { rpc: wires.rpc } }));
vi.doMock('../functions/sync/_shared/auth.ts', async () => ({
  ...(await vi.importActual<Record<string, unknown>>('../functions/sync/_shared/auth.ts')),
  assertCallerCurrent: wires.caller,
}));
let made = 0;
vi.doMock('expo-crypto', async () => ({
  ...(await vi.importActual<Record<string, unknown>>('expo-crypto')),
  // No two phones make the same id.
  randomUUID: () => `00000000-0000-4000-8000-${String(++made).padStart(12, '0')}`,
}));
const { pull } = await import('../functions/sync/pull.ts');
const { push } = await import('../functions/sync/push.ts');
const { pushGroup } = await import('../functions/sync/pushGroup.ts');

export interface Person { id: string; role: 'owner' | 'staff' }
export const OWNER: Person = { id: OWNER_A, role: 'owner' };
export const CASHIER: Person = { id: STAFF_A, role: 'staff' };
/** May give money back, but is not shown the cash drawer. */
export const HELPER: Person = { id: MANAGER_A, role: 'staff' };

export const medicine = (n: number): string => fullShopId('a', 'medicines', n);
export const customer = (n: number): string => fullShopId('a', 'customers', n);
export const supplier = (n: number): string => fullShopId('a', 'suppliers', n);

/** Noon in Dhaka on a day on which this will never be run: nothing else in the pharmacy is of that day. */
const NOON = Date.parse('2035-01-15T06:00:00.000Z');
export const TODAY = '2035-01-15';
export const TOMORROW = '2035-01-16';

const RealDate = Date;
const clock = { at: NOON, runs: false, wrongBy: 0 };
/** Every look at the clock is a millisecond later than the one before. The database looks at it too. */
class StoryDate extends RealDate {
  constructor(...parts: unknown[]) {
    if (parts.length > 0) super(...(parts as [number]));
    else super(StoryDate.now());
  }

  static override now(): number { return clock.runs ? ++clock.at + clock.wrongBy : RealDate.now(); }
}
/** Something is done by a clock that is wrong by so many milliseconds. The server's never is. */
async function withClock<T>(wrongBy: number, work: () => T | Promise<T>): Promise<T> {
  const other = clock.wrongBy;
  clock.wrongBy = wrongBy;
  try {
    return await work();
  } finally {
    clock.wrongBy = other;
  }
}
export const minutes = (n: number): void => { clock.at += n * 60_000; };
/** One second after midnight in Dhaka. */
export const midnight = (): void => { clock.at = Date.parse(`${TODAY}T18:00:01.000Z`); };

let h: Harness;
/** When the phone that is speaking began to sync, by the server's clock. */
let began = NOON;

/** What PostgREST answers to rpc(): JSON, or the error by its code. */
const rpc = (fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: unknown }> => withClock(0, () => {
  const names = Object.keys(args);
  const values = names.map((name) => (args[name] !== null && typeof args[name] === 'object' ? JSON.stringify(args[name]) : args[name]));
  return h.as('service_role', null, async () => {
    // The pull holds back what was written in the last two seconds. Here a whole sync takes less than that.
    await h.exec(`select set_config('muthoy.pull_settle_ms', '${clock.at - began + 2_000}', true); savepoint rpc_call;`);
    try {
      const rows = await h.all<{ answer: unknown }>(
        `select to_json(r) as answer from public.${fn}(${names.map((name, index) => `${name} => $${index + 1}`).join(', ')}) r`, values);
      await h.exec('release savepoint rpc_call');
      return { data: fn === 'sync_pull_changes_b2' ? rows.map((row) => row.answer) : rows[0]!.answer, error: null };
    } catch (error) {
      await h.exec('rollback to savepoint rpc_call');
      return { data: null, error: { code: (error as { code?: string }).code, message: (error as Error).message } };
    }
  });
});

/** The pharmacy: two medicines at 200 with 50 pieces each, two customers who owe, two suppliers, and its people. */
export async function openPharmacy(): Promise<Harness> {
  h = await createHarness();
  await seedShops(h);
  await seedFullShop(h, 'a', SHOP_A, { owner: OWNER_A, staff: STAFF_A, manager: MANAGER_A, ownerRole: ROLE_OWNER_A }, 2);
  await h.exec(`
    set timezone to 'UTC';
    update plan_offerings set max_active_non_owner_staff_per_shop = 9 where tier = 'free';
    update billing_accounts set launch_trial_granted_at = '${TODAY}';
    update entitlement_snapshots set trial_ends_at = date '${TODAY}' + 14;`);
  await switchOn(h, CASHIER.id, 'sales', 'inventory_view', 'inventory_write');
  await switchOn(h, HELPER.id, 'sale_return', 'sale_history');
  await untriggered(h, () => h.exec('update suppliers set archived_at = null, archived_by = null'));
  const rows = await h.all<{ table: string; id: string }>(
    `select table_name as "table", row_id as id from sync_pull_changes_b2($1, $2, null, null, null, 100000)`, [SHOP_A, OWNER.id]);
  await changedInOrder(h, parentsFirst(rows, phoneLinks()));
  wires.rpc.mockImplementation(rpc);
  vi.stubGlobal('Date', StoryDate);
  return h;
}

export async function closePharmacy(): Promise<void> {
  vi.unstubAllGlobals();
  await h?.close();
}

/** One story in this pharmacy, from noon on. It is taken back afterwards. */
export async function story(play: () => Promise<void>, { before57 = false } = {}): Promise<void> {
  made = 0;
  clock.at = NOON;
  clock.runs = true;
  try {
    await undone(h, async () => {
      if (before57) await takeBack57(h);
      await play();
    });
  } finally {
    clock.runs = false;
  }
}

const PAID_PLAN = `
  insert into billing_accounts (id, principal_owner_user_id, primary_shop_id, created_at, updated_at)
    values ('account', '${OWNER_A}', '${SHOP_A}', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  insert into entitlement_cache (billing_account_id, tier, status, paid_through, verified_at, last_observed_at, version, updated_at)
    values ('account', 'ultra', 'active', '2099-01-01T00:00:00.000Z', '2035-01-15T05:00:00.000Z', '2035-01-15T05:00:00.000Z', 1, '2035-01-15T05:00:00.000Z');
  insert into shop_directory (shop_id, billing_account_id, name, commercial_status, created_at, updated_at)
    values ('${SHOP_A}', 'account', 'Shop A', 'active', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');`;

/** What both sides say about a drawer. A time is only there or not: each side writes it its own way. */
const DRAWER = `opening_cash, closing_counted, closed_by, closed_at is not null as closed, reconciled_counted_amount, is_deleted`;
export interface Drawer {
  id: string; day: string; opening_cash: number; closing_counted: number | null; closed_by: string | null; closed: boolean;
  reconciled_counted_amount: number | null; is_deleted: boolean;
}
const drawerFrom = (row: Record<string, unknown>): Drawer => ({ ...(row as unknown as Drawer), closed: Boolean(row.closed), is_deleted: Boolean(row.is_deleted) });

/** The drawers on the server since that day, the deleted ones too. */
export const drawersOnServer = async (): Promise<Drawer[]> => (await h.all<Record<string, unknown>>(
  `select id, business_date::text as day, ${DRAWER} from cash_drawer where shop_id = $1 and (is_deleted or business_date >= $2)
    order by business_date, id`, [SHOP_A, TODAY])).map(drawerFrom);

/** A new phone in this person's hand: its own empty database, its own memory, and a clock that may be wrong by some minutes. */
export async function newPhone(person: Person, { wrongBy = 0 } = {}) {
  vi.resetModules();
  const { sqlite } = await import('../../../apps/mobile/db/test/expo-sqlite');
  for (const sql of Object.values(phoneMigrations.migrations)) sqlite.exec(sql);
  sqlite.exec(`PRAGMA foreign_keys = ON; ${PAID_PLAN}`);
  const { pushPendingRows } = await import('../../../apps/mobile/sync/push');
  const { pullChanges } = await import('../../../apps/mobile/sync/pull');
  const cash = await import('../../../apps/mobile/db/cash');
  const { expectedCash } = await import('../../../apps/mobile/domain/cashFormula');
  const { createSaleTransaction } = await import('../../../apps/mobile/db/sales');
  const { collectPayment } = await import('../../../apps/mobile/db/customers');
  const { recordSupplierPayment } = await import('../../../apps/mobile/db/suppliers');
  const { createPurchase } = await import('../../../apps/mobile/db/purchases');
  const { createMedicineWithPurchase } = await import('../../../apps/mobile/db/inventory');
  const { createFullSaleRefund } = await import('../../../apps/mobile/db/refunds');
  const { resolveConflict } = await import('../../../apps/mobile/db/conflicts');
  const { refundOperationId } = await import('../../../apps/mobile/domain/deterministicId');
  const { getDeviceId } = await import('../../../apps/mobile/native/deviceId');

  const me = { shopId: SHOP_A, staffId: person.id, actorUserId: person.id, isStillActive: () => true };
  const prices = { purchasePrice: 100 as Paisa, salePrice: 200 as Paisa };
  const today = (): string => cash.currentBusinessDate();
  const all = (sql: string): Record<string, unknown>[] => sqlite.prepare(sql).all().map((row) => ({ ...(row as object) }));
  let meanwhile: (() => Promise<unknown>) | null = null;
  let answerIsLost = false;

  /** Something is done on this phone, by its own clock. */
  const here = <T>(work: () => T | Promise<T>): Promise<T> => withClock(wrongBy * 60_000, work);
  const answer = async (_name: string, { body }: { body: Record<string, unknown> }): Promise<{ data: unknown; error: Error | null }> => {
    wires.caller.mockResolvedValue({ appUserId: person.id, permissionVersion: 1, commercialStatus: 'active' });
    const caller = { shopId: SHOP_A, appUserId: person.id, role: person.role, authSessionId: null };
    const asked = body.action === 'push' ? push : body.action === 'push-group' ? pushGroup : pull;
    const data: unknown = JSON.parse(JSON.stringify(await asked(caller as never, body)));
    if (body.action !== 'pull' && answerIsLost) {
      answerIsLost = false;
      return { data: null, error: new Error('Failed to send a request to the Edge Function') };
    }
    if (body.action === 'pull' && meanwhile) {
      const work = meanwhile;
      meanwhile = null;
      await work();
    }
    return { data, error: null };
  };
  const online = async <T>(work: () => Promise<T>): Promise<T> => {
    wires.invoke.mockImplementation(answer);
    began = clock.at;
    return here(work);
  };

  return {
    signsIn: () => online(() => pullChanges(SHOP_A, null, () => false, undefined, person.id)),
    /** The app's own order: it receives only when it could send everything. */
    syncs: () => online(async () => {
      const sent = await pushPendingRows(SHOP_A);
      if (sent) await pullChanges(SHOP_A, undefined, () => false, undefined, person.id);
      return sent;
    }),
    /** This is done on it while the answer to its next pull is on the way. */
    whileItReceives: (work: () => Promise<unknown>): void => { meanwhile = work; },
    /** What it sends next arrives, but the answer to it does not. */
    losesTheNextAnswer: (): void => { answerIsLost = true; },

    sells: (n = 1, how: 'cash' | 'credit' = 'cash') => here(async () => (await createSaleTransaction({
      ...me, lines: [{ medicineId: medicine(n), quantity: 1 }],
      ...(how === 'cash' ? { payment: { type: 'cash', tendered: 200 as Paisa } } : { payment: { type: 'credit' }, newCustomer: { name: 'Somebody' } }),
    } as Parameters<typeof createSaleTransaction>[0])).saleId),
    collects: (amount: number) => here(() => collectPayment({ ...me, customerId: customer(1), amount: amount as Paisa, method: 'cash' })),
    spends: (amount: number) => here(() => cash.recordExpense({ ...me, category: 'rent', amount: amount as Paisa })),
    takesOut: (amount: number) => here(() => cash.recordWithdrawal({ ...me, amount: amount as Paisa })),
    /** Three pieces of medicine 2 at 100. */
    buys: (batchNo: string, paymentType: 'cod' | 'credit') => here(async () => (await createPurchase({
      ...me, supplierId: supplier(1), paymentType, lineItems: [{ medicineId: medicine(2), batchNo, expiryDate: '2039-12-31', quantity: 3, ...prices }],
    })).purchaseId),
    paysSupplier: (purchaseId: string, amount: number) => here(() => recordSupplierPayment({ ...me, purchaseId, amount: amount as Paisa, method: 'cash' })),
    /** Two pieces at 100, paid in cash. */
    buysNew: (name: string) => here(() => createMedicineWithPurchase({
      ...me, name, unitOfMeasure: 'pc', requiresPrescription: false, supplierId: supplier(1), paymentType: 'cod', firstBatch: { batchNo: 'N1', quantity: 2, ...prices },
    })),
    /** The whole sale. The server's word that nobody else gives it back (sync_claim_refund) is there: it knows only its own today. */
    givesBack: (saleId: string) => here(async () => {
      const currentDeviceId = getDeviceId();
      const operationId = refundOperationId(SHOP_A, saleId);
      const claim = await withClock(0, () => h.one<{ id: string; claim_token: string }>(
        `insert into refund_claims (shop_id, sale_id, operation_id, actor_id, device_id) values ($1, $2, $3, $4, $5) returning id, claim_token`,
        [SHOP_A, saleId, operationId, person.id, currentDeviceId]));
      return createFullSaleRefund({
        ...me, saleId, reason: 'returned', currentDeviceId, claim: { claimId: claim.id, claimToken: claim.claim_token, operationId, deviceId: currentDeviceId },
      });
    }),
    opensWith: (amount: number) => here(() => cash.setOpeningCash({ ...me, businessDate: today(), openingCash: amount as Paisa })),
    counts: (amount: number) => here(() => cash.reconcileCashDrawer({ ...me, businessDate: today(), countedCash: amount as Paisa })),
    closes: (amount: number) => here(() => cash.closeDay({ ...me, businessDate: today(), countedCash: amount as Paisa, closedBy: person.id })),

    /** What must be in the drawer today, as the Cash screen has it. */
    cashNow: (): number => expectedCash(cash.getCashSummarySync(SHOP_A, today())),
    drawers: (): Drawer[] => all(`select id, business_date as day, ${DRAWER} from cash_drawer
      where is_deleted = 1 or business_date >= '${TODAY}' order by business_date, id`).map(drawerFrom),
    /** What is still to be sent, and what was refused with the reason. */
    unsent: (): string[] => all(`select distinct table_name || ' ' || status || coalesce(': ' || last_error, '') as row
      from sync_queue where status <> 'sent' order by 1`).map(({ row }) => String(row)),
    /** "This was changed on two phones": the rows it asks about. */
    questions: (): string[] => all('select id from conflict_queue where resolved = 0 order by id').map(({ id }) => String(id)),
    answers: (question: string, how: 'keep_local' | 'keep_remote') => here(() => resolveConflict(SHOP_A, question, person.id, how, () => true)),
    brokenLinks: () => all('PRAGMA foreign_key_check'),
  };
}
export type Phone = Awaited<ReturnType<typeof newPhone>>;
