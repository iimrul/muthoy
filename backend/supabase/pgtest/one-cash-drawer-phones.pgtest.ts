import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CASHIER, closePharmacy, drawersOnServer, HELPER, midnight, minutes, newPhone, openPharmacy, OWNER, story, TODAY, TOMORROW,
  type Drawer, type Phone,
} from './cashPhones';
import { migrationBody } from './fullShop';
import type { Harness } from './harness';

/**
 * Migration 57 from the phones' side (founder, 2026-12-30: "আগে দুই ফোনের নগদ
 * বিক্রির ভুলটা ফিক্স করো"): what the phones of a pharmacy do in cash on one day, when
 * one of them has not heard yet of what another one did.
 *
 * A sale is always 200 in cash here.
 */

const MIGRATION_57 = '20261227050000_one_cash_drawer_per_day.sql';
const DAY = 24 * 60;
/** The phones' own code is loaded anew for each phone, and there are up to four in a story. */
const PATIENCE = 60_000;

let h: Harness;
beforeAll(async () => { h = await openPharmacy(); }, 180_000);
afterAll(closePharmacy);

/** Everybody syncs twice, some minutes apart, the way a phone does by itself. */
async function allSync(...phones: Phone[]): Promise<void> {
  for (const phone of [...phones, ...phones]) {
    minutes(3);
    expect(await phone.syncs()).toBe(true);
  }
}

/** Everything was sent, nothing was refused, nobody is asked anything, and every phone has the drawers the server has: one for each day. */
async function settled(...phones: Phone[]): Promise<Drawer[]> {
  await allSync(...phones);
  const onServer = await drawersOnServer();
  for (const phone of phones) {
    expect(phone.unsent()).toEqual([]);
    expect(phone.questions()).toEqual([]);
    expect(phone.brokenLinks()).toEqual([]);
    expect(phone.drawers()).toEqual(onServer);
  }
  const inUse = onServer.filter((drawer) => !drawer.is_deleted);
  expect(new Set(inUse.map(({ day }) => day)).size).toBe(inUse.length);
  return inUse;
}

const someoneNew = async (): Promise<Phone> => {
  const phone = await newPhone(OWNER);
  await phone.signsIn();
  return phone;
};

/** Both phones know the drawer of today: the owner has sold, and everybody has heard of it. */
async function sameDrawer(second = CASHIER): Promise<{ a: Phone; b: Phone }> {
  const a = await newPhone(OWNER);
  const b = await newPhone(second);
  await a.signsIn();
  await b.signsIn();
  minutes(5);
  await a.sells();
  await allSync(a, b);
  minutes(1);
  return { a, b };
}

interface Known { sale: string; invoice: string }
/** The next day: the cashier has sold and sent it, and the owner's phone has not heard of that. Both know a sale and an invoice of the day before. */
async function nextDay(): Promise<{ a: Phone; b: Phone; known: Known }> {
  const a = await newPhone(CASHIER);
  const b = await newPhone(OWNER);
  await a.signsIn();
  await b.signsIn();
  minutes(5);
  const known = { sale: await b.sells(), invoice: await b.buys('OLD-1', 'credit') };
  await allSync(b, a);
  minutes(DAY);
  await allSync(a, b);
  await a.sells();
  await a.syncs();
  minutes(1);
  return { a, b, known };
}

interface InCash { what: string; cash: number; does: (phone: Phone, known: Known) => Promise<unknown>; says?: Partial<Drawer> }
/** Everything that is done in cash, and what it does to the cash of that day. */
const IN_CASH: InCash[] = [
  { what: 'a sale', cash: 200, does: (phone) => phone.sells() },
  { what: 'a debt that is paid', cash: 30, does: (phone) => phone.collects(30) },
  { what: 'an expense', cash: -500, does: (phone) => phone.spends(500) },
  { what: 'cash that is taken out', cash: -700, does: (phone) => phone.takesOut(700) },
  { what: 'an invoice paid on delivery', cash: -300, does: (phone) => phone.buys('NEW-1', 'cod') },
  { what: 'a supplier who is paid', cash: -100, does: (phone, { invoice }) => phone.paysSupplier(invoice, 100) },
  { what: 'a new medicine', cash: -200, does: (phone) => phone.buysNew('Something new') },
  { what: 'the money for a sale of yesterday given back', cash: -200, does: (phone, { sale }) => phone.givesBack(sale) },
  { what: 'the opening cash', cash: 1000, does: (phone) => phone.opensWith(1000), says: { opening_cash: 1000 } },
  { what: 'a count', cash: 0, does: (phone) => phone.counts(123), says: { reconciled_counted_amount: 123 } },
];

describe('the first thing done in cash on a day, on a phone that has not heard that another one had been first', () => {
  it.each(IN_CASH)('$what is stored, and everybody has one and the same drawer', ({ cash, does, says }) => story(async () => {
    const { a, b, known } = await nextDay();
    const [, first] = await drawersOnServer();
    expect(first).toMatchObject({ day: TOMORROW, is_deleted: false });
    await does(b, known);
    expect(await b.syncs()).toBe(true);
    // The server's own figure: it knows of the first sale as well.
    expect(await h.one(`select closing_expected::int as cash from cash_drawer where business_date = $1 and not is_deleted`, [TOMORROW]))
      .toEqual({ cash: 200 + cash });
    minutes(3);
    await b.sells();
    await a.sells();
    expect(await settled(a, b)).toEqual([expect.objectContaining({ day: TODAY }), { ...first, ...says }]);
    expect(b.cashNow()).toBe(600 + cash);
    const c = await someoneNew();
    expect([c.drawers(), c.cashNow()]).toEqual([b.drawers(), 600 + cash]);
  }), PATIENCE);

  it('the closing: what the other phone sells later counts in the cash of that day, and the day stays closed', () => story(async () => {
    const { a, b } = await nextDay();
    await b.closes(777);
    expect(await b.syncs()).toBe(true);
    await a.sells();
    expect((await settled(a, b))[1]).toMatchObject({ day: TOMORROW, closed: true, closing_counted: 777, closed_by: OWNER.id });
    expect(b.cashNow()).toBe(400);
  }), PATIENCE);

  it('before migration 57 it was refused for good, with all that followed, and that phone received nothing any more', () => story(async () => {
    const { a, b } = await nextDay();
    const refused = 'failed: duplicate key value violates unique constraint "cash_drawer_shop_date_unique"';
    for (const _sale of [1, 2]) {
      await b.sells();
      await expect(b.syncs()).rejects.toThrow('UNIQUE constraint failed: cash_drawer.shop_id, cash_drawer.business_date');
      expect(b.unsent()).toContain(`sales ${refused}`);
      expect(b.unsent().every((row) => row.endsWith(refused))).toBe(true);
      minutes(3);
    }
    expect([a.cashNow(), b.cashNow()]).toEqual([200, 400]);
  }, { before57: true }), PATIENCE);

  it('is sent once more when its answer was lost, and is there once', () => story(async () => {
    const { a, b } = await nextDay();
    await b.sells();
    b.losesTheNextAnswer();
    expect(await b.syncs()).toBe(false);
    await b.sells();
    await settled(a, b);
    expect(b.cashNow()).toBe(600);
  }), PATIENCE);

  it('can be refused for a reason of its own; what follows is stored', () => story(async () => {
    const a = await newPhone(OWNER);
    const b = await newPhone(OWNER);
    await a.signsIn();
    await b.signsIn();
    minutes(5);
    // The debt of 100 is paid on both, and only one of them can be right.
    await a.collects(100);
    await a.syncs();
    minutes(DAY);
    await b.collects(100);
    expect(await b.syncs()).toBe(true);
    const refused = b.unsent();
    expect(refused).toContain('payments failed: credit collection balances are invalid');
    minutes(3);
    await b.takesOut(50);
    await b.spends(10);
    await b.sells();
    await allSync(b, a);
    expect(b.unsent()).toEqual(refused);
    expect((await drawersOnServer()).map(({ day }) => day)).toEqual([TODAY, TOMORROW]);
    expect(a.cashNow()).toBe(200 - 50 - 10);
  }), PATIENCE);
});

const SAID: { what: string; does: (phone: Phone) => Promise<unknown>; says: Partial<Drawer>; opening: number; lost: Partial<Drawer> }[] = [
  { what: 'the opening cash stays', does: (phone) => phone.opensWith(5000), says: { opening_cash: 5000 }, opening: 5000, lost: { opening_cash: 0 } },
  { what: 'a count stays', does: (phone) => phone.counts(150), says: { reconciled_counted_amount: 150 }, opening: 0, lost: { reconciled_counted_amount: null } },
  { what: 'a closed day stays closed', does: (phone) => phone.closes(200), says: { closed: true, closing_counted: 200, closed_by: OWNER.id }, opening: 0, lost: { closed: false, closing_counted: null } },
];

describe('what was said on one phone about a drawer that all of them know', () => {
  it.each(SAID)('$what when another one sells before it has heard of it', ({ does, says, opening }) => story(async () => {
    const { a, b } = await sameDrawer();
    await does(a);
    await a.syncs();
    minutes(1);
    await b.sells();
    expect(await settled(a, b)).toEqual([expect.objectContaining(says)]);
    expect(a.cashNow()).toBe(400 + opening);
  }), PATIENCE);

  it.each(SAID)('before migration 57: not so, $what', ({ does, lost }) => story(async () => {
    const { a, b } = await sameDrawer();
    await does(a);
    await a.syncs();
    minutes(1);
    await b.sells();
    await allSync(b, a);
    expect(await drawersOnServer()).toEqual([expect.objectContaining(lost)]);
  }, { before57: true }), PATIENCE);

  it.each([['first', 0], ['last', 1]])('the later one of two closings stays, when it arrives %s', (_when, later) => story(async () => {
    const { a, b } = await sameDrawer(OWNER);
    await a.closes(200);
    minutes(5);
    await b.closes(210);
    const [first, second] = later === 0 ? [b, a] : [a, b];
    await first.syncs();
    await second.syncs();
    expect(await settled(a, b)).toEqual([expect.objectContaining({ closed: true, closing_counted: 210 })]);
  }), PATIENCE);

  it.each([['first', 0], ['last', 1]])('the opening cash that was entered later stays, when it arrives %s', (_when, later) => story(async () => {
    const { a, b } = await sameDrawer(OWNER);
    await a.opensWith(500);
    minutes(5);
    await b.opensWith(600);
    const [first, second] = later === 0 ? [b, a] : [a, b];
    await first.syncs();
    await second.syncs();
    expect(await settled(a, b)).toEqual([expect.objectContaining({ opening_cash: 600 })]);
  }), PATIENCE);

  it.each([
    ['ten minutes behind, after one it has heard of', { mine: -10, theirs: 0, first: (other: Phone) => other.opensWith(100), knows: true }],
    ['ten minutes behind, on a drawer of its own', { mine: -10, theirs: 0, first: (other: Phone) => other.sells(), knows: false }],
    ['right, after one that is ten minutes ahead', { mine: 0, theirs: 10, first: (other: Phone) => other.opensWith(100), knows: true }],
  ])('the opening cash can be corrected at once on a phone whose clock is %s', (_clock, { mine, theirs, first, knows }) => story(async () => {
    const a = await newPhone(OWNER, { wrongBy: theirs });
    const b = await newPhone(OWNER, { wrongBy: mine });
    await a.signsIn();
    await b.signsIn();
    minutes(5);
    await first(a);
    await a.syncs();
    minutes(1);
    if (knows) await b.syncs();
    for (const amount of [500, 5000, 5500]) await b.opensWith(amount);
    expect(await settled(b, a)).toEqual([expect.objectContaining({ opening_cash: 5500 })]);
    // It has heard of its own now, which the server had to put behind the one before.
    for (const amount of [600, 6000]) await b.opensWith(amount);
    expect(await settled(b, a)).toEqual([expect.objectContaining({ opening_cash: 6000 })]);
    await a.opensWith(7000);
    expect(await settled(a, b)).toEqual([expect.objectContaining({ opening_cash: 7000 })]);
  }), PATIENCE);
});

describe('what the server wants an open drawer for', () => {
  it('a new medicine paid in cash is stored when the drawer has changed since', () => story(async () => {
    const { a, b } = await sameDrawer();
    await b.sells();
    await b.syncs();
    minutes(1);
    await a.buysNew('Something new');
    await settled(a, b);
    expect(a.cashNow()).toBe(200);
  }), PATIENCE);

  it('and when it was counted, or closed on another phone', () => story(async () => {
    const { a, b } = await sameDrawer(OWNER);
    await a.counts(200);
    await a.syncs();
    minutes(3);
    await a.buysNew('One');
    expect(await settled(a, b)).toEqual([expect.objectContaining({ reconciled_counted_amount: 200 })]);
    await a.closes(0);
    await a.syncs();
    minutes(1);
    await b.buysNew('Two');
    expect(await settled(b, a)).toEqual([expect.objectContaining({ closed: true, closing_counted: 0, reconciled_counted_amount: 200 })]);
    expect(await h.all(`select name from medicines where name in ('One', 'Two') order by name`)).toEqual([{ name: 'One' }, { name: 'Two' }]);
    expect(a.cashNow()).toBe(-200);
  }), PATIENCE);

  it('it can be the first thing of a day', () => story(async () => {
    const a = await newPhone(OWNER);
    await a.signsIn();
    minutes(5);
    await a.buysNew('Something new');
    expect(await settled(a)).toHaveLength(1);
  }), PATIENCE);

  const ONLY_WHEN_OPEN: [string, number, (phone: Phone, onCredit: string) => Promise<unknown>][] = [
    ['cash is taken out', 150, (phone) => phone.takesOut(50)],
    ['a sale on credit is given back', 200, (phone, onCredit) => phone.givesBack(onCredit)],
  ];
  it.each(ONLY_WHEN_OPEN)('%s on a phone that has not heard that the day was closed', (_what, cash, does) => story(async () => {
    const { a, b } = await sameDrawer(OWNER);
    const onCredit = await b.sells(1, 'credit');
    await allSync(b, a);
    await does(b, onCredit);
    await a.closes(200);
    await a.syncs();
    minutes(1);
    expect(await settled(b, a)).toEqual([expect.objectContaining({ closed: true, closing_counted: 200 })]);
    expect(a.cashNow()).toBe(cash);
  }), PATIENCE);

  it.each(ONLY_WHEN_OPEN)('before migration 57: %s there, and that phone sent nothing any more, the next day neither', (_what, _cash, does) => story(async () => {
    const { a, b } = await sameDrawer(OWNER);
    const onCredit = await b.sells(1, 'credit');
    await allSync(b, a);
    await does(b, onCredit);
    await a.closes(200);
    await a.syncs();
    minutes(DAY);
    await b.sells();
    for (const _sync of [1, 2]) {
      expect(await b.syncs()).toBe(false);
      expect(b.unsent()).toContain('sales pending');
      minutes(30);
    }
  }, { before57: true }), PATIENCE);

  it('money is given back just after midnight, before there is a drawer for the new day', () => story(async () => {
    const { a, b } = await sameDrawer(OWNER);
    const sale = await a.sells();
    await allSync(a, b);
    midnight();
    await a.givesBack(sale);
    expect(await a.syncs()).toBe(true);
    await b.sells();
    expect(await settled(b, a)).toHaveLength(2);
    expect([a.cashNow(), b.cashNow()]).toEqual([0, 0]);
  }), PATIENCE);
});

describe('the drawer that a phone had made for itself', () => {
  it('stays behind as a deleted one, one for each, and a new phone has room for them', () => story(async () => {
    const phones = [await newPhone(OWNER), await newPhone(CASHIER), await newPhone(OWNER)];
    for (const phone of phones) await phone.signsIn();
    minutes(5);
    for (const phone of phones) await phone.sells();
    for (const phone of phones) await phone.syncs();
    expect(await settled(...phones)).toHaveLength(1);
    const deleted = (await drawersOnServer()).filter((drawer) => drawer.is_deleted).map(({ day }) => day);
    expect(deleted).toEqual(['1899-12-30', '1899-12-31']);
    expect(phones[0]!.cashNow()).toBe(600);
    expect((await someoneNew()).cashNow()).toBe(600);
  }), PATIENCE);

  it('so does one with each time that somebody gives money back who is not shown the drawers', () => story(async () => {
    const a = await newPhone(OWNER);
    const c = await newPhone(HELPER);
    await a.signsIn();
    await c.signsIn();
    minutes(5);
    const sales = [await a.sells(), await a.sells()];
    await allSync(a, c);
    for (const sale of sales) {
      minutes(3);
      await c.givesBack(sale);
      expect(await c.syncs()).toBe(true);
    }
    expect(c.unsent()).toEqual([]);
    expect(await settled(a)).toHaveLength(1);
    expect(a.cashNow()).toBe(0);
  }), PATIENCE);

  it.each(['keep_local', 'keep_remote'] as const)('is asked about when it goes while a sale on it waits; "%s" leaves everything right', (how) => story(async () => {
    const a = await newPhone(OWNER);
    const b = await newPhone(OWNER);
    await a.signsIn();
    await b.signsIn();
    minutes(5);
    await a.opensWith(500);
    await a.syncs();
    minutes(1);
    await b.sells();
    await b.syncs();
    minutes(3);
    b.whileItReceives(() => b.sells());
    await b.syncs();
    const [question] = b.questions();
    // It gives up its own only when everything on it was sent.
    if (how === 'keep_remote') {
      await expect(b.answers(question!, how)).rejects.toThrow('cannot be partly discarded');
      await b.syncs();
    }
    await b.answers(question!, how);
    expect(await settled(b, a)).toEqual([expect.objectContaining({ opening_cash: 500 })]);
    expect([a.cashNow(), b.cashNow()]).toEqual([900, 900]);
  }), PATIENCE);

  it('lets a phone go on that had stopped before the migration, with the next thing done in cash on it that day', () => story(async () => {
    const { a, b } = await nextDay();
    await b.sells();
    await expect(b.syncs()).rejects.toThrow('UNIQUE constraint failed');
    const refused = b.unsent();
    await h.exec(migrationBody(MIGRATION_57));
    minutes(3);
    await expect(b.syncs()).rejects.toThrow('UNIQUE constraint failed');
    await b.sells();
    await allSync(b, a);
    expect(b.drawers()).toEqual(await drawersOnServer());
    // What was refused before stays on that phone.
    expect(b.unsent()).toEqual(refused);
    expect(b.cashNow()).toBe(600);
    expect((await someoneNew()).cashNow()).toBe(400);
  }, { before57: true }), PATIENCE);
});
