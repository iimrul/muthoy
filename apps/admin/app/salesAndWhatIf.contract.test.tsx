// The pharmacies' sales chart and the subscription-income what-if (2026-12-15):
// the chart reads in Bengali on /analytics, and the what-if's figures each sit
// under their own label.
//
// The pages are INVOKED and rendered with `react-dom/server` against a
// recording client, the way app/adminRoutes.contract.test.tsx does it (the
// harness below is a copy of its smallest part). What this file adds:
//   - TWO paying owners, so the count, the average, the month and the year are
//     four different numbers. With one owner at ৳500.00 the average, today's
//     month and the run rate are all ৳500.00, and a swapped wire still passes;
//   - the props the card hands its client half, read back from a stub;
//   - the two empty states: nobody pays right now, or the plans have no price;
//   - the mixed state: some paid plans priced, some not, said under the count;
//   - the sales chart in Bengali with a withheld month, note and tooltip too;
//   - the Dashboard's own pharmacy-sales line with publication made
//     revision-safe (the switch is OFF today, so this is the only place it
//     shows): its two amounts in the money face, its date not (rule 6);
//   - the Dashboard's owner line beside pharmacies no owner account is linked
//     to, and a pharmacy with no name in "Newest pharmacies".

import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createTranslator } from '../i18n/translate';
import { REVISABLE_WITHHOLDING } from '../lib/adminSuppression';
import { dhakaDayRange } from '../lib/platformStats';

const cookieStore = vi.hoisted(() => ({
  value: undefined as string | undefined,
  locale: undefined as string | undefined,
}));
const clientBox = vi.hoisted(() => ({
  calls: [] as { table: string; columns: string; filters: { method: string; args: unknown[] }[] }[],
  // Per table: a table nobody set answers empty.
  rowsByTable: {} as Record<string, Record<string, unknown>[]>,
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => {
      if (name === 'muthoy_admin_locale' && cookieStore.locale !== undefined) {
        return { name, value: cookieStore.locale };
      }
      return name === 'muthoy_admin_session' && cookieStore.value !== undefined
        ? { name, value: cookieStore.value }
        : undefined;
    },
  }),
}));

// A plain anchor. `next/link` wants the router context a real request supplies.
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));

vi.mock('../components/charts/ChartLoader', () => ({
  default: ({ valueLabel, kind }: { valueLabel: string; kind: string }) => (
    <div data-chart={valueLabel} data-kind={kind} />
  ),
}));

/** The recording client: every read's table and declared columns, fixture rows back. */
vi.mock('../lib/supabaseAdmin', () => ({
  getSupabaseAdmin: () => {
    const build = (table: string, columns: string) => {
      const filters: { method: string; args: unknown[] }[] = [];
      clientBox.calls.push({ table, columns, filters });
      const rows = () => clientBox.rowsByTable[table] ?? [];
      // A cursor query (`gt`) answers with the rows beyond the one page held here: none.
      const advanced = () => filters.some((entry) => entry.method === 'gt');
      const pageResult = () => {
        const range = filters.find((entry) => entry.method === 'range');
        const all = rows();
        if (range === undefined) return { data: all, error: null, count: all.length };
        const [from, to] = range.args as [number, number];
        return { data: all.slice(from, to + 1), error: null, count: all.length };
      };
      const single = () => Promise.resolve({ data: rows()[0] ?? null, error: null });
      const chain: Record<string, unknown> = {
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve(advanced() ? { data: [], error: null, count: 0 } : pageResult()).then(resolve),
        maybeSingle: single,
        single,
      };
      for (const method of ['eq', 'gte', 'lte', 'lt', 'gt', 'or', 'order', 'not', 'in', 'limit', 'range', 'like']) {
        chain[method] = (...args: unknown[]) => {
          filters.push({ method, args });
          return chain;
        };
      }
      return chain;
    };

    return {
      from: (table: string) => ({
        select: (columns: string) => build(table, columns),
        insert: () => Promise.resolve({ data: null, error: null }),
        update: () => ({ eq: () => Promise.resolve({ data: null, error: null }) }),
      }),
      rpc: (name: string) =>
        Promise.resolve(name === 'b4_effective_tier' ? { data: 'free', error: null } : { data: null, error: null }),
    };
  },
}));

const { newSessionPayload, signAdminSession } = await import('../lib/adminSession');

const SECRET = 'a'.repeat(32);
const BENGALI = createTranslator('bn');

/**
 * A page renders its whole module graph fresh after `vi.resetModules()`, and
 * under the full parallel run that alone can pass the 5 s default. Declared
 * once; the assertions do not change with it.
 */
const PAGE_MS = 30_000;

// ─────────────────────────────────────────────────────────────── the fixture

const SHOP_ID = '7b000000-0000-4000-8000-000000000001';
const ACCOUNT_ID = 'ba000000-0000-4000-8000-000000000001';
const SECOND_ACCOUNT_ID = 'ba000000-0000-4000-8000-000000000002';
const DAY_MS = 24 * 60 * 60 * 1000;

/** The platform of app/adminRoutes.contract.test.tsx: one of everything. Its one plan lapsed on 2026-11-01. */
function seedPlatform(): void {
  clientBox.rowsByTable.shops = [
    {
      id: SHOP_ID,
      name: 'Banani Pharmacy',
      name_en: 'Banani Pharmacy',
      phone: '+8801700000001',
      district: 'Dhaka',
      thana: 'Banani',
      plan: 'pro',
      commercial_status: 'active',
      commercial_reason: null,
      archived_at: null,
      billing_account_id: null,
      latitude: null,
      longitude: null,
      location_captured_at: null,
      created_at: '2026-01-02T00:00:00.000Z',
      updated_at: '2026-10-20T00:00:00.000Z',
    },
  ];
  clientBox.rowsByTable.billing_subscriptions = [
    {
      id: 'bs000000-0000-4000-8000-000000000001',
      billing_account_id: ACCOUNT_ID,
      tier: 'pro',
      billing_cycle: 'monthly',
      status: 'active',
      starts_at: '2026-09-01T00:00:00.000Z',
      paid_through: '2026-11-01T00:00:00.000Z',
      grace_ends_at: null,
      canceled_at: null,
      provider: 'sslcommerz',
      created_at: '2026-09-01T00:00:00.000Z',
    },
  ];
  clientBox.rowsByTable.entitlement_snapshots = [
    {
      billing_account_id: ACCOUNT_ID,
      tier: 'pro',
      status: 'past_due',
      trial_ends_at: null,
      paid_through: '2026-11-01T00:00:00.000Z',
      grace_ends_at: null,
      verified_at: '2026-10-20T00:00:00.000Z',
    },
  ];
  clientBox.rowsByTable.payment_orders = [
    {
      id: 'po000000-0000-4000-8000-000000000001',
      billing_account_id: ACCOUNT_ID,
      tier: 'pro',
      billing_cycle: 'monthly',
      amount_paisa: 50000,
      status: 'verified',
      provider: 'sslcommerz',
      failure_code: null,
      expires_at: '2026-09-30T00:00:00.000Z',
      verified_at: '2026-09-29T00:00:00.000Z',
      created_at: '2026-09-28T00:00:00.000Z',
    },
  ];
  clientBox.rowsByTable.payment_provider_events = [
    {
      id: 'pe000000-0000-4000-8000-000000000001',
      payment_order_id: 'po000000-0000-4000-8000-000000000001',
      processing_status: 'rejected',
      error_code: 'signature_mismatch',
      received_at: '2026-09-29T00:00:00.000Z',
    },
  ];
  clientBox.rowsByTable.plan_offerings = [
    { tier: 'pro', billing_cycle: 'monthly', amount_paisa: 50000, is_active: true },
  ];
  clientBox.rowsByTable.billing_accounts = [{ id: ACCOUNT_ID, primary_shop_id: SHOP_ID }];
}

/** A month from now: a plan paid up to then is being paid for today. */
function paidAMonthAhead(): string {
  return new Date(Date.now() + 30 * DAY_MS).toISOString();
}

/**
 * TWO paying owners, each on the seeded Pro monthly offering (৳500.00). Only
 * the subscriptions change: the seed's own row is paid a month ahead, and a
 * second owner's row is added with its own billing account.
 */
function twoPayingOwners(): void {
  const [seeded] = clientBox.rowsByTable.billing_subscriptions ?? [];
  expect(seeded, 'the seed has no subscription row').toBeDefined();
  clientBox.rowsByTable.billing_subscriptions = [
    { ...seeded, paid_through: paidAMonthAhead() },
    {
      id: 'bs000000-0000-4000-8000-000000000002',
      billing_account_id: SECOND_ACCOUNT_ID,
      tier: 'pro',
      billing_cycle: 'monthly',
      status: 'active',
      starts_at: '2026-10-01T00:00:00.000Z',
      paid_through: paidAMonthAhead(),
      grace_ends_at: null,
      canceled_at: null,
      provider: 'sslcommerz',
      created_at: '2026-10-01T00:00:00.000Z',
    },
  ];
}

/** One owner pays for an Ultra plan, and no Ultra price is on record. */
function onlyUnpricedOwner(): void {
  const [seeded] = clientBox.rowsByTable.billing_subscriptions ?? [];
  expect(seeded, 'the seed has no subscription row').toBeDefined();
  clientBox.rowsByTable.billing_subscriptions = [{ ...seeded, tier: 'ultra', paid_through: paidAMonthAhead() }];
}

/** One sale each by five pharmacies on 10 Sep 2026: one month, five sellers. */
function fiveSellersInSeptember(): void {
  clientBox.rowsByTable.sales = Array.from({ length: 5 }, (_unused, index) => ({
    id: 'sale-2026-09-10-' + index,
    shop_id: '7b000000-0000-4000-8000-00000000005' + index,
    business_date: '2026-09-10',
    total: 10_000,
    created_at: '2026-09-10T06:00:00.000Z',
  }));
}

/**
 * Two paying owners, as above, but the second one's plan is Ultra and no Ultra
 * price is on record: one owner is counted, one paid plan is left out.
 */
function onePricedOneUnpricedOwner(): void {
  twoPayingOwners();
  const [priced, unpriced] = clientBox.rowsByTable.billing_subscriptions ?? [];
  if (priced === undefined || unpriced === undefined) {
    throw new Error('twoPayingOwners() no longer seeds two paying owners');
  }
  clientBox.rowsByTable.billing_subscriptions = [priced, { ...unpriced, tier: 'ultra' }];
}

/**
 * TODAY: five pharmacies sold ৳100.00 each and five others refunded ৳20.00
 * each, so both sides clear the floor of five. Gross ৳500.00, refunds
 * ৳100.00, net ৳400.00. The recording client does not filter, so every row
 * is today's for each read; the business date is today's all the same.
 */
function fiveSellersAndFiveRefundersToday(): void {
  const today = dhakaDayRange(new Date()).businessDate;
  clientBox.rowsByTable.sales = Array.from({ length: 5 }, (_unused, index) => ({
    id: 'sale-today-' + index,
    shop_id: '7b000000-0000-4000-8000-00000000006' + index,
    business_date: today,
    total: 10_000,
    created_at: new Date().toISOString(),
  }));
  clientBox.rowsByTable.sale_refunds = Array.from({ length: 5 }, (_unused, index) => ({
    id: 'refund-today-' + index,
    shop_id: '7b000000-0000-4000-8000-00000000007' + index,
    business_date: today,
    total_amount: 2_000,
    created_at: new Date().toISOString(),
  }));
}

/**
 * `owned` pharmacies of the seed's owner account, and `unlinked` with no owner
 * account linked yet (the seed's own pharmacy first among those). Built from
 * the seed, so a second call in one test needs `seedPlatform()` again first;
 * the result is checked, so a wrong template fails here and not as a page.
 */
function pharmaciesWithAndWithoutOwner(owned: number, unlinked: number): void {
  const [seeded] = clientBox.rowsByTable.shops ?? [];
  expect(seeded?.id, 'call seedPlatform() first: the seed pharmacy leads').toBe(SHOP_ID);
  const copy = (index: number, billingAccountId: string | null): Record<string, unknown> => ({
    ...seeded,
    id: '7b000000-0000-4000-8000-0000000001' + String(index).padStart(2, '0'),
    billing_account_id: billingAccountId,
    created_at: '2026-02-0' + String((index % 9) + 1) + 'T00:00:00.000Z',
  });
  const shops = [
    ...(unlinked > 0 && seeded !== undefined ? [{ ...seeded, billing_account_id: null }] : []),
    ...Array.from({ length: Math.max(0, unlinked - 1) }, (_unused, index) => copy(index, null)),
    ...Array.from({ length: owned }, (_unused, index) => copy(50 + index, ACCOUNT_ID)),
  ];
  expect(shops.filter((shop) => shop.billing_account_id === null)).toHaveLength(unlinked);
  expect(shops.filter((shop) => shop.billing_account_id === ACCOUNT_ID)).toHaveLength(owned);
  clientBox.rowsByTable.shops = shops;
}

/**
 * Publication made revision-safe: the switch lib/adminSuppression.ts keeps OFF
 * until immutable snapshots exist. Both answers that read it are turned, the
 * flag itself and the money reason inside that module, the way flipping the
 * real switch would turn them. Undone by `vi.doUnmock` in each test.
 */
function publicationRevisionSafe(): void {
  vi.doMock('../lib/adminSuppression', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/adminSuppression')>()),
    PUBLICATION_IS_REVISION_SAFE: true,
    moneyWithholdingReason: (floorReason: string) => floorReason,
  }));
}

// ─────────────────────────────────────────────────────────────── the harness

async function signInAsFounder(): Promise<void> {
  cookieStore.value = await signAdminSession(
    newSessionPayload({ sub: 'founder', role: 'super_admin', epoch: 0, now: Date.now() }),
    SECRET,
  );
}

/** A Bengali render also fails on any sentence the dictionary lacks. */
async function drawPage(build: () => Promise<unknown>): Promise<string> {
  if (cookieStore.locale !== 'bn') return renderToStaticMarkup((await build()) as never);
  const { collectMissingTranslationsAsync } = await import('../i18n/translate');
  const { result, missing } = await collectMissingTranslationsAsync(async () =>
    renderToStaticMarkup((await build()) as never),
  );
  expect(missing, 'sentences with no Bengali entry').toEqual([]);
  return result;
}

async function render(path: string): Promise<string> {
  const routeModule = (await import(path)) as {
    default: (props: { searchParams: Promise<Record<string, string>> }) => Promise<unknown>;
  };
  return drawPage(() => routeModule.default({ searchParams: Promise.resolve({}) }));
}

/** What a reader sees or hears, minus the passages marked as English fine print. */
function readableText(html: string): string {
  const withoutFinePrint = html.replace(/<(span|p|dd)\b[^>]*\blang="en"[^>]*>[\s\S]*?<\/\1>/g, ' ');
  const names = [...withoutFinePrint.matchAll(/\baria-label="([^"]*)"/g)].map((match) => match[1] ?? '');
  const text = withoutFinePrint.replace(/<[^>]+>/g, ' ');
  return [text, ...names].join(' ').replace(/&[a-z#0-9]+;/gi, ' ');
}

/** Latin words a reader meets, once the fixture's names and the brand are removed. */
function latinWords(html: string): string[] {
  return readableText(html).replace(/Banani Pharmacy|Banani|Dhaka|Muthoy/g, ' ').match(/[A-Za-z]{2,}/g) ?? [];
}

/** The what-if card alone: from its <section> to the section's end. */
function whatIfCard(html: string): string {
  const start = html.lastIndexOf('<section', html.indexOf('id="income-what-if"'));
  expect(start, 'the what-if card is missing').toBeGreaterThan(-1);
  return html.slice(start, html.indexOf('</section>', start));
}

/** One chart panel, by its English heading's id: from its <section> to the section's end. */
function chartPanel(html: string, id: string): string {
  const at = html.indexOf('aria-labelledby="' + id + '"');
  expect(at, 'no panel ' + id).toBeGreaterThan(-1);
  // From the tag's start, so the English id in the attribute is not read as text.
  return html.slice(html.lastIndexOf('<section', at), html.indexOf('</section>', at));
}

beforeEach(() => {
  cookieStore.value = undefined;
  cookieStore.locale = undefined;
  clientBox.calls = [];
  clientBox.rowsByTable = {};
  process.env.ADMIN_SESSION_SECRET = SECRET;
  process.env.ADMIN_ROLES = JSON.stringify({ founder: 'super_admin' });
  vi.resetModules();
  seedPlatform();
});

// ─────────────────────────────────────────────────────────────── the what-if

describe('the what-if, with two owners paying ৳500.00 each', () => {
  test('the count, the average, and each figure directly under its own label', async () => {
    twoPayingOwners();
    await signInAsFounder();

    const card = whatIfCard(await render('./revenue/page'));

    expect(card).toContain('<dt>Owners paying for a plan now</dt><dd>2</dd>');
    expect(card).toContain('<dt>Subscription income each month now</dt><dd class="font-mono">৳1,000.00</dd>');
    expect(card).toMatch(/<dt>Average each owner pays a month<\/dt><dd><span class="font-mono">৳500\.00<\/span>/);
    // Today's figures, each right after its own label: a swapped wire moves them.
    expect(card).toMatch(
      /<span class="admin-eyebrow">Each month \(estimate\)<\/span><span class="font-mono[^"]*">৳1,000\.00<\/span>/,
    );
    expect(card).toMatch(
      /<span class="admin-eyebrow">Each year \(estimate\)<\/span><span class="font-mono[^"]*">৳12,000\.00<\/span>/,
    );
    // Both controls stop at 200 more owners.
    const inputs = card.match(/<input\b[^>]*>/g) ?? [];
    expect(inputs).toHaveLength(2);
    expect(inputs.filter((input) => input.includes('type="range"'))).toHaveLength(1);
    expect(inputs.filter((input) => input.includes('type="number"'))).toHaveLength(1);
    for (const input of inputs) expect(input).toContain('max="200"');
    expect(card).not.toMatch(/\{(count|max|amount)\}/);
  }, PAGE_MS);

  test('in Bengali: the same figures under the Bengali labels, Latin digits, no English', async () => {
    twoPayingOwners();
    cookieStore.locale = 'bn';
    await signInAsFounder();

    const html = await render('./revenue/page');
    const card = whatIfCard(html);

    expect(card).toContain('<dt>এখন প্ল্যানের জন্য টাকা দিচ্ছেন এমন মালিক</dt><dd>2</dd>');
    expect(card).toMatch(
      /<span class="admin-eyebrow">প্রতি মাসে \(আনুমানিক\)<\/span><span class="font-mono[^"]*">৳1,000\.00<\/span>/,
    );
    expect(card).toMatch(
      /<span class="admin-eyebrow">প্রতি বছরে \(আনুমানিক\)<\/span><span class="font-mono[^"]*">৳12,000\.00<\/span>/,
    );
    expect(latinWords(html)).toEqual([]);
    expect(html).not.toMatch(/[০-৯]/);
    expect(html).not.toMatch(/লাভ|মুনাফা/);
  }, PAGE_MS);
});

describe('what the card hands its client half', () => {
  /** The props the stub printed, read back. React escapes text, so it is unescaped first. */
  function printedProps(html: string): {
    monthly: string[];
    yearly: string[];
    monthlyPaisa: number[];
    monthlyLabel: string;
    yearlyLabel: string;
    leadMany: string;
  } {
    const match = /<pre data-what-if="">([\s\S]*?)<\/pre>/.exec(html);
    expect(match, 'the client half was not rendered').not.toBeNull();
    const text = (match?.[1] ?? '')
      .replace(/&quot;/g, '"')
      .replace(/&#x27;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
    return JSON.parse(text) as ReturnType<typeof printedProps>;
  }

  /** The card, server half only: its client half replaced by a stub that prints every prop. */
  async function drawCard(t: ReturnType<typeof createTranslator>): Promise<string> {
    vi.doMock('../components/money/IncomeWhatIf', () => ({
      default: (props: Record<string, unknown>) => <pre data-what-if="">{JSON.stringify(props)}</pre>,
    }));
    try {
      const { default: IncomeWhatIfCard } = await import('../components/money/IncomeWhatIfCard');
      // Two owners paying ৳1,000.00 a month between them: the average is ৳500.00.
      return renderToStaticMarkup(
        createElement(IncomeWhatIfCard, { monthlyPaisa: 100_000, pricedCount: 2, unpricedCount: 0, t }),
      );
    } finally {
      vi.doUnmock('../components/money/IncomeWhatIf');
    }
  }

  test('one figure per slider position, 0 to 200, the month and the year each in its own list', async () => {
    const props = printedProps(await drawCard(createTranslator('en')));

    expect(props.monthly).toHaveLength(201);
    expect(props.yearly).toHaveLength(201);
    expect(props.monthlyPaisa).toHaveLength(201);
    // Position 1 is one more owner at the ৳500.00 average; 200 is the cap.
    // Lakh grouping (1,01,000), the way formatMoney prints taka.
    expect([props.monthly[1], props.monthly[200]]).toEqual(['৳1,500.00', '৳1,01,000.00']);
    expect([props.yearly[1], props.yearly[200]]).toEqual(['৳18,000.00', '৳12,12,000.00']);
    expect([props.monthlyPaisa[1], props.monthlyPaisa[200]]).toEqual([150_000, 10_100_000]);
    expect(props.monthlyLabel).toBe('Each month (estimate)');
    expect(props.yearlyLabel).toBe('Each year (estimate)');
    // The client fills the number in: the slot is there, exactly once.
    expect(props.leadMany.split('{count}')).toHaveLength(2);
  }, PAGE_MS);

  test('in Bengali the words change and the figures do not', async () => {
    const props = printedProps(await drawCard(BENGALI));

    expect([props.monthly[1], props.yearly[200]]).toEqual(['৳1,500.00', '৳12,12,000.00']);
    expect(props.monthlyLabel).toBe('প্রতি মাসে (আনুমানিক)');
    expect(props.yearlyLabel).toBe('প্রতি বছরে (আনুমানিক)');
    expect(props.leadMany.split('{count}')).toHaveLength(2);
    expect(props.leadMany.replace('{count}', '')).not.toMatch(/[A-Za-z]/);
  }, PAGE_MS);
});

describe('when nothing can be projected, the page says why', () => {
  test('the seed’s plan lapsed: nobody pays for a plan RIGHT NOW, in both languages', async () => {
    await signInAsFounder();

    const english = await render('./revenue/page');
    expect(whatIfCard(english)).toContain(
      'Nobody pays for a plan right now, so there is nothing to work from. Plans an admin gave for free are not counted.',
    );
    expect(chartPanel(english, 'chart-run-rate-by-tier')).toContain(
      'Nobody pays for a plan right now, so there is no split to show.',
    );
    expect(english).not.toContain('Some paid plans have no price');

    cookieStore.locale = 'bn';
    const bengali = await render('./revenue/page');
    expect(whatIfCard(bengali)).toContain('এখন কোনো মালিক প্ল্যানের জন্য টাকা দিচ্ছেন না, তাই হিসাব করার কিছু নেই।');
    expect(chartPanel(bengali, 'chart-run-rate-by-tier')).toContain(
      'এখন কোনো মালিক প্ল্যানের জন্য টাকা দিচ্ছেন না, তাই ভাগ করে দেখানোর কিছু নেই।',
    );
  }, PAGE_MS);

  test('an owner pays, but the plan has no price: both empty states say that instead', async () => {
    onlyUnpricedOwner();
    await signInAsFounder();

    const english = await render('./revenue/page');
    const SENTENCE = 'Some paid plans have no price, so there is nothing to work from.';
    expect(whatIfCard(english)).toContain(SENTENCE);
    expect(whatIfCard(english)).not.toContain('type="range"');
    expect(chartPanel(english, 'chart-run-rate-by-tier')).toContain(SENTENCE);
    // "Nobody pays" would be untrue here; the page's own callout names the gap.
    expect(english).not.toContain('Nobody pays for a plan');
    expect(english).toContain('Some subscriptions have no price');

    cookieStore.locale = 'bn';
    const bengali = await render('./revenue/page');
    const BN_SENTENCE = 'কিছু পেইড প্ল্যানের কোনো দাম নেই, তাই হিসাব করার কিছু নেই।';
    expect(whatIfCard(bengali)).toContain(BN_SENTENCE);
    expect(chartPanel(bengali, 'chart-run-rate-by-tier')).toContain(BN_SENTENCE);
    expect(bengali).not.toContain('এখন কোনো মালিক প্ল্যানের জন্য টাকা দিচ্ছেন না');
  }, PAGE_MS);
});

describe('some paid plans have a price and some do not', () => {
  const PAYERS = '<dt>Owners paying for a plan now</dt>';

  test('the owner count is the priced owners, and the line under it says how many more pay', async () => {
    onePricedOneUnpricedOwner();
    await signInAsFounder();

    const card = whatIfCard(await render('./revenue/page'));

    // One owner is counted, and the one whose plan has no price is said, not hidden.
    expect(card).toContain(
      PAYERS + '<dd>1<span class="admin-field-hint mt-1 block">1 more paid plan has no price and is not counted.</span></dd>',
    );
    // The figures are worked out from the priced owner alone, as before.
    expect(card).toContain('<dt>Subscription income each month now</dt><dd class="font-mono">৳500.00</dd>');
    expect(card).toMatch(/<dt>Average each owner pays a month<\/dt><dd><span class="font-mono">৳500\.00<\/span>/);
    expect(card).toContain('type="range"');
    // A count, not money: the line is not in the money face.
    expect(card.slice(card.indexOf(PAYERS), card.indexOf('</dd>', card.indexOf(PAYERS)))).not.toContain('font-mono');

    cookieStore.locale = 'bn';
    const bengali = whatIfCard(await render('./revenue/page'));
    expect(bengali).toContain(
      '<dt>এখন প্ল্যানের জন্য টাকা দিচ্ছেন এমন মালিক</dt><dd>1<span class="admin-field-hint mt-1 block">'
      + 'আরও 1টি পেইড প্ল্যানের কোনো দাম নেই, তাই সেটি গোনা হয়নি।</span></dd>',
    );
    expect(bengali).not.toMatch(/[০-৯]/);
  }, PAGE_MS);

  test('several unpriced plans are counted in words; with none, the count stands alone', async () => {
    const draw = async (unpricedCount: number, t: ReturnType<typeof createTranslator>): Promise<string> => {
      const { default: IncomeWhatIfCard } = await import('../components/money/IncomeWhatIfCard');
      return renderToStaticMarkup(createElement(IncomeWhatIfCard, { monthlyPaisa: 100_000, pricedCount: 2, unpricedCount, t }));
    };

    expect(await draw(3, createTranslator('en'))).toContain(
      PAYERS + '<dd>2<span class="admin-field-hint mt-1 block">3 more paid plans have no price and are not counted.</span></dd>',
    );
    expect(await draw(3, BENGALI)).toContain(
      '<dd>2<span class="admin-field-hint mt-1 block">আরও 3টি পেইড প্ল্যানের কোনো দাম নেই, তাই সেগুলো গোনা হয়নি।</span></dd>',
    );
    // Every paying owner priced: exactly the row it was before.
    const none = await draw(0, createTranslator('en'));
    expect(none).toContain(PAYERS + '<dd>2</dd>');
    expect(none).not.toContain('no price');
  }, PAGE_MS);
});

// ─────────────────────────────────────────────────────── the sales chart

describe('the pharmacies’ sales chart on /analytics, with a withheld month', () => {
  const SALES_CHART = 'chart-pharmacy-sales-net-of-refunds-by-month';

  test('in Bengali: heading, note and tooltip in Bengali under the same English id', async () => {
    fiveSellersInSeptember();
    cookieStore.locale = 'bn';
    await signInAsFounder();

    const html = await render('./analytics/page');
    const chart = chartPanel(html, SALES_CHART);

    expect(chart).toContain('class="admin-card-title">মাস অনুযায়ী ফার্মেসির বিক্রি, ফেরত বাদ দিয়ে</h2>');
    // The month is withheld (a figure that could still change is not shown),
    // and the note says so in Bengali, the fixed money reason included.
    expect(chart).toContain(
      '<p class="admin-chart-note">1টি সময়কালের হিসাব লুকানো আছে। ' + BENGALI(REVISABLE_WITHHOLDING) + '</p>',
    );
    expect(chart).toContain('title="' + BENGALI(REVISABLE_WITHHOLDING) + '"');
    expect(chart).toContain(BENGALI('Nothing to draw yet: every value in this period is hidden.'));
    expect(chart).toContain('<th scope="row" class="admin-chart-period">2026-09</th>');
    // Nothing in the chart is English any more, not even marked fine print.
    expect(chart).not.toContain('lang="en"');
    expect(latinWords(chart)).toEqual([]);
    expect(latinWords(html)).toEqual([]);
    expect(html).not.toMatch(/[০-৯]/);
    expect(html).not.toMatch(/লাভ|মুনাফা/);
  }, PAGE_MS);

  test('in English: the same chart, word for word as before', async () => {
    fiveSellersInSeptember();
    await signInAsFounder();

    const chart = chartPanel(await render('./analytics/page'), SALES_CHART);

    expect(chart).toContain('class="admin-card-title">Pharmacy sales, net of refunds, by month</h2>');
    expect(chart).toContain('<p class="admin-chart-note">1 bucket was withheld. ' + REVISABLE_WITHHOLDING + '</p>');
    expect(chart).toContain('title="' + REVISABLE_WITHHOLDING + '"');
    expect(chart).not.toContain('lang="en"');
  }, PAGE_MS);
});

// ──────────────────────────────── once publication is revision-safe

describe('once publication is revision-safe, the sales chart’s own reasons read in Bengali', () => {
  // ChartPanel says "fewer than five pharmacies contributed" through `t` only
  // when the switch is on; until then its money reason is the fixed one above.
  // Its own (fresh) module graph: the chart is imported after the switch.
  async function drawTrend(locale: 'en' | 'bn', suppressed: readonly boolean[]): Promise<{ html: string; missing: string[] }> {
    publicationRevisionSafe();
    try {
      const { default: NetSalesTrend } = await import('../components/NetSalesTrend');
      const translate = await import('../i18n/translate');
      const { netSalesPaisa } = await import('@muthoy/utils');
      const { asPaisa } = await import('@muthoy/types');
      const buckets = suppressed.map((isSuppressed, index) => ({
        label: '2026-0' + String(index + 1),
        amount: netSalesPaisa(asPaisa(10_000), asPaisa(2_000)),
        suppressed: isSuppressed,
      }));
      const { result, missing } = translate.collectMissingTranslations(() =>
        renderToStaticMarkup(
          createElement(NetSalesTrend, {
            metricId: 'pharmacy_sales_net',
            buckets,
            grain: 'month',
            emptyMessage: '—',
            t: translate.createTranslator(locale),
          }),
        ),
      );
      return { html: result, missing };
    } finally {
      vi.doUnmock('../lib/adminSuppression');
    }
  }

  const FLOOR_ONE = 'Fewer than five pharmacies contributed to it.';
  const FLOOR_MANY = 'Fewer than five pharmacies contributed to them.';
  const CELL = 'Withheld: fewer than five pharmacies contributed.';

  test('one withheld month: the note and the dash’s tooltip, in Bengali, nothing missing', async () => {
    const { html, missing } = await drawTrend('bn', [false, true]);

    expect(missing).toEqual([]);
    for (const sentence of [FLOOR_ONE, CELL]) expect(BENGALI(sentence), sentence).not.toBe(sentence);
    expect(html).toContain(
      '<p class="admin-chart-note">' + BENGALI('1 bucket was withheld.') + ' ' + BENGALI(FLOOR_ONE) + '</p>',
    );
    expect(html).toContain('title="' + BENGALI(CELL) + '"');
    // The floor is the reason now, so the revision sentence is gone.
    expect(html).not.toContain(BENGALI(REVISABLE_WITHHOLDING));
    expect(html).not.toContain('lang="en"');
    // The released month is the same taka, in the money face.
    expect(html).toMatch(/font-mono tabular-nums">80\.00</);
    expect(html).not.toMatch(/[০-৯]/);
  }, PAGE_MS);

  test('several withheld months take the plural sentence; English is word for word the old one', async () => {
    const bengali = await drawTrend('bn', [false, true, true]);
    expect(bengali.missing).toEqual([]);
    expect(bengali.html).toContain(
      '<p class="admin-chart-note">' + BENGALI('{count} buckets were withheld.', { count: 2 }) + ' ' + BENGALI(FLOOR_MANY) + '</p>',
    );

    // Two whole sentences replaced one glued together; the English reads the same.
    const one = await drawTrend('en', [false, true]);
    expect(one.html).toContain('<p class="admin-chart-note">1 bucket was withheld. Fewer than five pharmacies contributed to it.</p>');
    expect(one.html).toContain('title="Withheld: fewer than five pharmacies contributed."');
    const many = await drawTrend('en', [false, true, true]);
    expect(many.html).toContain('<p class="admin-chart-note">2 buckets were withheld. Fewer than five pharmacies contributed to them.</p>');
  }, PAGE_MS);
});

describe('the Dashboard’s pharmacy-sales line, once publication is revision-safe', () => {
  /** The card's folded line: the paragraph whose text starts with `start`. */
  function compositionLine(html: string, start: string): { tag: string; inner: string } {
    const at = html.indexOf('>' + start);
    expect(at, 'no line starting ' + start).toBeGreaterThan(-1);
    return { tag: html.slice(html.lastIndexOf('<p', at), at + 1), inner: html.slice(at + 1, html.indexOf('</p>', at)) };
  }

  /** What sits in the money face, in order. */
  const moneyFace = (markup: string): string[] =>
    [...markup.matchAll(/<span class="font-mono">([^<]*)<\/span>/g)].map((match) => match[1] ?? '');

  /** The same markup without its money spans: the words and the date. */
  const withoutMoney = (markup: string): string => markup.replace(/<span class="font-mono">[^<]*<\/span>/g, '');

  /** Today's Dhaka date, read on both sides of a render that may cross midnight. */
  async function aroundToday(draw: () => Promise<string>): Promise<{ html: string; days: string[] }> {
    const before = dhakaDayRange(new Date()).businessDate;
    const html = await draw();
    return { html, days: [before, dhakaDayRange(new Date()).businessDate] };
  }

  const COMPOSITION = 'All shops · {date} (Asia/Dhaka) · gross {gross} less refunds {refunds}';
  const mono = (amount: string): string => '<span class="font-mono">' + amount + '</span>';

  test('English: each amount in the money face in its own place; the date and the words are not', async () => {
    fiveSellersAndFiveRefundersToday();
    await signInAsFounder();

    publicationRevisionSafe();
    let drawn: { html: string; days: string[] };
    try {
      drawn = await aroundToday(() => render('./page'));
    } finally {
      vi.doUnmock('../lib/adminSuppression');
    }
    const { html, days } = drawn;

    // The switch really was on: the refunds were read, and the figure is shown.
    expect(clientBox.calls.some((call) => call.table === 'sale_refunds')).toBe(true);
    expect(html).toMatch(/class="admin-metric-value font-mono">৳400\.00</);

    const { tag, inner } = compositionLine(html, 'All shops · ');
    expect(tag).toBe('<p class="admin-metric-note" lang="en">');
    const date = /^All shops · (\d{4}-\d{2}-\d{2}) \(Asia\/Dhaka\)/.exec(inner)?.[1] ?? '';
    expect(days).toContain(date);
    expect(inner).toBe(
      'All shops · ' + date + ' (Asia/Dhaka) · gross ' + mono('৳500.00') + ' less refunds ' + mono('৳100.00'),
    );
    // Gross first, refunds second, and nothing else in the money face.
    expect(moneyFace(inner)).toEqual(['৳500.00', '৳100.00']);
    expect(withoutMoney(inner)).toContain(date);
    expect(withoutMoney(inner)).not.toContain('৳');
    expect(inner).not.toMatch(/\{(date|gross|refunds)\}/);
  }, PAGE_MS);

  test('Bengali: the dictionary’s word order, each amount still in its own place', async () => {
    fiveSellersAndFiveRefundersToday();
    cookieStore.locale = 'bn';
    await signInAsFounder();

    publicationRevisionSafe();
    let drawn: { html: string; days: string[] };
    try {
      drawn = await aroundToday(() => render('./page'));
    } finally {
      vi.doUnmock('../lib/adminSuppression');
    }
    const { html, days } = drawn;

    const { tag, inner } = compositionLine(html, 'সব ফার্মেসি · ');
    // Bengali, so not marked English.
    expect(tag).toBe('<p class="admin-metric-note">');
    const date = /^সব ফার্মেসি · (\d{4}-\d{2}-\d{2}) /.exec(inner)?.[1] ?? '';
    expect(days).toContain(date);
    expect(inner).toBe(BENGALI(COMPOSITION, { date, gross: mono('৳500.00'), refunds: mono('৳100.00') }));
    expect(moneyFace(inner)).toEqual(['৳500.00', '৳100.00']);
    expect(withoutMoney(inner)).toContain(date);
    expect(html).not.toMatch(/[০-৯]/);
    expect(html).not.toMatch(/লাভ|মুনাফা/);
  }, PAGE_MS);

  test('with the switch OFF (today), the same day shows no amount in that line at all', async () => {
    // Non-vacuity for the two tests above: it is the switch, not the fixture,
    // that puts the amounts there.
    fiveSellersAndFiveRefundersToday();
    await signInAsFounder();

    const html = await render('./page');

    const { inner } = compositionLine(html, 'All shops · ');
    expect(inner).toMatch(/^All shops · \d{4}-\d{2}-\d{2} \(Asia\/Dhaka\) · /);
    expect(inner.endsWith(REVISABLE_WITHHOLDING)).toBe(true);
    expect(moneyFace(inner)).toEqual([]);
    expect(inner).not.toContain('৳');
    expect(clientBox.calls.some((call) => call.table === 'sale_refunds')).toBe(false);
  }, PAGE_MS);
});

// ─────────────────────────────────────── the Dashboard's owner line

describe('the Dashboard’s owner line, when some pharmacies have no owner account', () => {
  const OWNER_LINK = '<a href="/accounts">';

  /** The text of the owner link, and everything in the tile's footer after it. */
  function ownerLine(html: string): { link: string; after: string } {
    const at = html.indexOf(OWNER_LINK);
    expect(at, 'no owner link').toBeGreaterThan(-1);
    const end = html.indexOf('</a>', at);
    return { link: html.slice(at, end), after: html.slice(end, html.indexOf('</div>', end)) };
  }

  test('one owner and one unlinked pharmacy: both said, the second outside the link', async () => {
    pharmaciesWithAndWithoutOwner(2, 1);
    await signInAsFounder();

    const { link, after } = ownerLine(await render('./page'));

    expect(link).toContain('These pharmacies belong to 1 owner.');
    expect(link).not.toContain('no owner account');
    expect(after).toContain('<p class="m-0 text-small text-midGray">1 pharmacy has no owner account yet.</p>');
    // A count, not money.
    expect(after).not.toContain('font-mono');
  }, PAGE_MS);

  test('two unlinked pharmacies take the plural, in both languages', async () => {
    pharmaciesWithAndWithoutOwner(1, 2);
    await signInAsFounder();

    expect(ownerLine(await render('./page')).after).toContain('2 pharmacies have no owner account yet.');

    cookieStore.locale = 'bn';
    const { link, after } = ownerLine(await render('./page'));
    expect(link).toContain('এই ফার্মেসিগুলোর মালিক 1 জন।');
    expect(after).toContain('2টি ফার্মেসির এখনো মালিকের অ্যাকাউন্ট নেই।');
    // The words only, without the tags: no English left, and Latin digits.
    expect(after.replace(/<[^>]+>/g, ' ')).not.toMatch(/[A-Za-z]{2,}/);
    expect(after).not.toMatch(/[০-৯]/);
  }, PAGE_MS);

  test('every pharmacy linked: the owner line alone; none linked: no line at all, as before', async () => {
    pharmaciesWithAndWithoutOwner(3, 0);
    await signInAsFounder();

    const linked = await render('./page');
    expect(ownerLine(linked).link).toContain('These pharmacies belong to 1 owner.');
    expect(linked).not.toContain('no owner account yet');

    // A fresh platform, the way each test starts.
    vi.resetModules();
    seedPlatform();
    pharmaciesWithAndWithoutOwner(0, 2);
    const unlinked = await render('./page');
    expect(unlinked).not.toContain(OWNER_LINK);
    expect(unlinked).not.toContain('These pharmacies belong to');
    expect(unlinked).not.toContain('no owner account yet');
  }, PAGE_MS);
});

describe('a pharmacy with no name in "Newest pharmacies"', () => {
  test('reads "Pharmacy without a name", never an empty link, in both languages', async () => {
    const [seeded] = clientBox.rowsByTable.shops ?? [];
    clientBox.rowsByTable.shops = [{ ...seeded, name: '', name_en: '' }];
    await signInAsFounder();

    const english = await render('./page');
    expect(english).toContain('<a href="/shops/' + SHOP_ID + '">Pharmacy without a name</a>');
    expect(english).not.toContain('<a href="/shops/' + SHOP_ID + '"></a>');

    cookieStore.locale = 'bn';
    const bengali = await render('./page');
    expect(bengali).toContain('<a href="/shops/' + SHOP_ID + '">' + BENGALI('Pharmacy without a name') + '</a>');
    expect(BENGALI('Pharmacy without a name')).not.toBe('Pharmacy without a name');
  }, PAGE_MS);
});
