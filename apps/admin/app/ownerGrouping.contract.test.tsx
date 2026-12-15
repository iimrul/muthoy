// One owner's pharmacies, together (founder, 2026-12-15): "the same owner has
// several shops in one app on the Ultra plan, but the admin panel shows every
// shop separately, which it should not."
//
// The pages are INVOKED and rendered with `react-dom/server` against a
// recording client, the way app/adminRoutes.contract.test.tsx does it (the
// harness below is a copy of its smallest part). The pure grouping is pinned in
// lib/adminOwnerGrouping.test.ts; this file pins what a reader SEES:
//   - /accounts: one row per owner, naming every pharmacy (three, then "+N more");
//   - /accounts/[id]: "This owner's pharmacies", every one, the main one first;
//   - a closed pharmacy: "(closed)" after its name, after the open ones;
//   - /pharmacies and /shops/[id]: the owner as a link to the owner's page;
//   - /: how many owners the registered pharmacies belong to, as its own link;
//   - every owner link leads somewhere the same reader may go;
//   - "+N more" opens the owner page at the owner's pharmacies;
//   - the two owner tables carry what makes them fit their card in Bengali;
// and that none of it costs a new query.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ShopDetailView } from '../lib/adminViews';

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

vi.mock('../components/map/MapLoader', () => ({
  default: ({ tileUrl }: { tileUrl: string }) => <div data-map={tileUrl} />,
}));

// The client jump to "#pharmacies" draws nothing and runs only in a browser
// (lib/adminOwnerGrouping.test.ts pins what it does); here it leaves a mark,
// so a test can see WHERE the page puts it.
vi.mock('../components/accounts/ScrollToHash', () => ({
  default: ({ targetId }: { targetId: string }) => <span data-scroll-to-hash={targetId} />,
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

type Role = 'super_admin' | 'billing' | 'support' | 'read_only';

const SECRET = 'a'.repeat(32);
const ROLES: Record<string, Role> = { founder: 'super_admin', ops: 'billing', helper: 'support', viewer: 'read_only' };
const USER_OF: Record<Role, string> = { super_admin: 'founder', billing: 'ops', support: 'helper', read_only: 'viewer' };

// ─────────────────────────────────────────────────────────────── the fixture

const OWNER = 'ba000000-0000-4000-8000-0000000000c1';
const OTHER_OWNER = 'ba000000-0000-4000-8000-0000000000c2';
const OWNER_USER = 'b0000000-0000-4000-8000-0000000000c1';
const MAIN = '7b000000-0000-4000-8000-0000000000c1';
const SECOND = '7b000000-0000-4000-8000-0000000000c2';
const THIRD = '7b000000-0000-4000-8000-0000000000c3';
const FOURTH = '7b000000-0000-4000-8000-0000000000c4';
const FIFTH = '7b000000-0000-4000-8000-0000000000c5';
const OTHER_SHOP = '7b000000-0000-4000-8000-0000000000c6';
const LONE = '7b000000-0000-4000-8000-0000000000c7';

/** Names, places and people of the fixture: data, not sentences of ours. */
const FIXTURE_WORDS =
  /Banani Pharmacy|Gulshan Branch|Mirpur Branch|Dhanmondi Branch|Uttara Branch|Sylhet Care|Lone Pharmacy|Rahim Uddin|Banani|Gulshan|Mirpur|Dhanmondi|Uttara|Sylhet|Dhaka|Muthoy|founder|ops|helper|viewer/g;

function shopRow(
  id: string,
  name: string,
  billingAccountId: string | null,
  createdAt: string,
  place: { district: string; thana: string },
): Record<string, unknown> {
  return {
    id,
    name,
    name_en: name,
    phone: '+880170000000' + id.slice(-1),
    district: place.district,
    thana: place.thana,
    plan: billingAccountId === null ? 'free' : 'ultra',
    commercial_status: 'active',
    commercial_reason: null,
    archived_at: null,
    billing_account_id: billingAccountId,
    owner_id: billingAccountId === OWNER ? OWNER_USER : null,
    latitude: null,
    longitude: null,
    location_captured_at: null,
    created_at: createdAt,
    updated_at: createdAt,
  };
}

const DHAKA = { district: 'Dhaka', thana: 'Banani' };

/**
 * One owner with FIVE pharmacies (Ultra), one owner with one, and one pharmacy
 * no owner account is linked to yet. The rows are deliberately NOT in the
 * owner's order (only the main one is first, because a one-row read of the
 * double answers the first row).
 */
function seedOwners(): void {
  clientBox.rowsByTable.shops = [
    shopRow(MAIN, 'Banani Pharmacy', OWNER, '2026-09-01T06:00:00.000Z', DHAKA),
    shopRow(FIFTH, 'Uttara Branch', OWNER, '2026-11-01T06:00:00.000Z', { district: 'Dhaka', thana: 'Uttara' }),
    shopRow(THIRD, 'Mirpur Branch', OWNER, '2026-10-01T06:00:00.000Z', { district: 'Dhaka', thana: 'Mirpur' }),
    shopRow(LONE, 'Lone Pharmacy', null, '2026-12-01T06:00:00.000Z', DHAKA),
    shopRow(SECOND, 'Gulshan Branch', OWNER, '2026-09-15T06:00:00.000Z', { district: 'Dhaka', thana: 'Gulshan' }),
    shopRow(OTHER_SHOP, 'Sylhet Care', OTHER_OWNER, '2026-11-10T06:00:00.000Z', { district: 'Sylhet', thana: 'Sylhet' }),
    shopRow(FOURTH, 'Dhanmondi Branch', OWNER, '2026-10-15T06:00:00.000Z', { district: 'Dhaka', thana: 'Dhanmondi' }),
  ];
  clientBox.rowsByTable.billing_accounts = [
    {
      id: OTHER_OWNER,
      principal_owner_user_id: 'b0000000-0000-4000-8000-0000000000c2',
      primary_shop_id: OTHER_SHOP,
      launch_trial_granted_at: null,
      created_at: '2026-11-10T06:00:00.000Z',
    },
    {
      id: OWNER,
      principal_owner_user_id: OWNER_USER,
      primary_shop_id: MAIN,
      launch_trial_granted_at: null,
      created_at: '2026-09-01T06:00:00.000Z',
    },
  ];
  clientBox.rowsByTable.entitlement_snapshots = [{
    billing_account_id: OWNER,
    tier: 'ultra',
    status: 'active',
    trial_ends_at: null,
    paid_through: '2027-06-01T00:00:00.000Z',
    grace_ends_at: '2027-06-08T00:00:00.000Z',
    verified_at: '2026-12-01T00:00:00.000Z',
  }];
  clientBox.rowsByTable.users = [{ id: OWNER_USER, name: 'Rahim Uddin', phone: '+8801711111111' }];
}

// ─────────────────────────────────────────────────────────────── the harness

async function signInAs(role: Role): Promise<void> {
  cookieStore.value = await signAdminSession(
    newSessionPayload({ sub: USER_OF[role], role, epoch: 0, now: Date.now() }),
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

async function render(path: string, searchParams: Record<string, string> = {}): Promise<string> {
  const routeModule = (await import(path)) as {
    default: (props: { searchParams: Promise<Record<string, string>> }) => Promise<unknown>;
  };
  return drawPage(() => routeModule.default({ searchParams: Promise.resolve(searchParams) }));
}

async function renderWithParams(path: string, params: Record<string, string>): Promise<string> {
  const routeModule = (await import(path)) as {
    default: (props: {
      params: Promise<Record<string, string>>;
      searchParams: Promise<Record<string, string>>;
    }) => Promise<unknown>;
  };
  return drawPage(() =>
    routeModule.default({ params: Promise.resolve(params), searchParams: Promise.resolve({}) }),
  );
}

const count = (text: string, part: string): number => text.split(part).length - 1;

/** For a test that draws two or more whole pages: under a loaded machine that passes the default 5 s. */
const PAGES_TIMEOUT_MS = 30_000;

/** What a reader sees or hears, minus the passages marked as English fine print. */
function readableText(html: string): string {
  const withoutFinePrint = html.replace(/<(span|p|dd)\b[^>]*\blang="en"[^>]*>[\s\S]*?<\/\1>/g, ' ');
  const names = [...withoutFinePrint.matchAll(/\baria-label="([^"]*)"/g)].map((match) => match[1] ?? '');
  const text = withoutFinePrint.replace(/<[^>]+>/g, ' ');
  return [text, ...names].join(' ').replace(/&[a-z#0-9]+;/gi, ' ');
}

/** Latin words left once the fixture's names and the clock's am/pm are removed. */
function leftovers(html: string): string[] {
  return readableText(html).replace(FIXTURE_WORDS, ' ').replace(/\b[ap]m\b/g, ' ').match(/[A-Za-z]{2,}/g) ?? [];
}

/** The tables a render read, the panel's own `admin_*` tables (sign-in, roles, log) left out. */
function businessTables(): string[] {
  return [...new Set(clientBox.calls.map((call) => call.table))].filter((table) => !table.startsWith('admin_')).sort();
}

/** The part of a page between two markers (the second searched after the first). */
function between(html: string, start: string, end: string): string {
  const from = html.indexOf(start);
  expect(from, start).toBeGreaterThan(-1);
  const to = html.indexOf(end, from + start.length);
  return html.slice(from, to === -1 ? undefined : to);
}

/** The rows of the table a TableShell names (a chart's own table twin comes earlier on some pages). */
function tableBody(html: string, label: string): string {
  return between(between(html, 'aria-label="' + label + '"', '</table>'), '<tbody>', '</tbody>');
}

/** How many <a> are still open at `index`: 0 means the text there is inside no link. */
function anchorDepthAt(html: string, index: number): number {
  const before = html.slice(0, index);
  return count(before, '<a ') - count(before, '</a>');
}

/** The shops of the fixture, changed by `change` (each row a copy). */
function changeShops(change: (row: Record<string, unknown>) => Record<string, unknown> | null): void {
  clientBox.rowsByTable.shops = (clientBox.rowsByTable.shops ?? [])
    .map((row) => change({ ...row }))
    .filter((row): row is Record<string, unknown> => row !== null);
}

// The first render of a page transforms its whole import graph, which under a
// loaded machine can take longer than one test's 5 s. Done once here, so every
// test after it only evaluates (vite keeps the transformed code across
// `vi.resetModules()`).
beforeAll(async () => {
  for (const path of ['./accounts/page', './accounts/[id]/page', './pharmacies/page', './shops/[id]/page', './page']) {
    await import(path);
  }
}, 60_000);

beforeEach(() => {
  cookieStore.value = undefined;
  cookieStore.locale = undefined;
  clientBox.calls = [];
  clientBox.rowsByTable = {};
  process.env.ADMIN_SESSION_SECRET = SECRET;
  process.env.ADMIN_ROLES = JSON.stringify(ROLES);
  delete process.env.ADMIN_MAP_TILE_URL;
  delete process.env.ADMIN_MAP_TILE_ATTRIBUTION;
  vi.resetModules();
  seedOwners();
});

// ─────────────────────────────────────────────────────────────── the pages

describe('/accounts: one row per owner, every pharmacy named', () => {
  test('the owner of five pharmacies is ONE row: three names linked, then "+2 more pharmacies"', async () => {
    await signInAs('super_admin');

    const html = await render('./accounts/page');
    const body = tableBody(html, 'Owner accounts');

    // Two owners, two rows. The pharmacy with no owner account is in neither.
    expect(count(body, '<th scope="row">')).toBe(2);
    expect(body).not.toContain('Lone Pharmacy');
    const row = between(body, 'href="/accounts/' + OWNER + '"', '</tr>');
    expect(row).toContain('Owner of Banani Pharmacy');
    expect(row).toContain('Pharmacies: 5 · People: 0');
    // The main pharmacy first, then by the day each joined.
    const order = [MAIN, SECOND, THIRD].map((id) => row.indexOf('href="/shops/' + id + '"'));
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((left, right) => left - right)).toEqual(order);
    expect(row).not.toContain('href="/shops/' + FOURTH + '"');
    expect(row).not.toContain('href="/shops/' + FIFTH + '"');
    expect(row).toContain('<a href="/accounts/' + OWNER + '#pharmacies">+2 more pharmacies</a>');
    // A count is not money: nothing in the row is set in the money face.
    expect(row).not.toContain('font-mono');
  });

  test('an owner of one pharmacy names it and offers no "more"', async () => {
    await signInAs('super_admin');

    const html = await render('./accounts/page');
    const row = between(html, 'href="/accounts/' + OTHER_OWNER + '"', '</tr>');

    expect(row).toContain('Owner of Sylhet Care');
    expect(row).toContain('href="/shops/' + OTHER_SHOP + '"');
    expect(row).not.toContain('more pharmac');
  });

  test('the owner of exactly four pharmacies: three names, then "+1 more pharmacy"', async () => {
    changeShops((row) => (row.id === FIFTH ? null : row));
    await signInAs('super_admin');

    const html = await render('./accounts/page');
    const row = between(tableBody(html, 'Owner accounts'), 'href="/accounts/' + OWNER + '"', '</tr>');

    expect(row).toContain('Pharmacies: 4 · People: 0');
    for (const id of [MAIN, SECOND, THIRD]) expect(row).toContain('href="/shops/' + id + '"');
    expect(row).not.toContain('href="/shops/' + FOURTH + '"');
    expect(row).toContain('<a href="/accounts/' + OWNER + '#pharmacies">+1 more pharmacy</a>');
    expect(row).not.toContain('more pharmacies');
  });

  test('a main pharmacy with a blank name still gives the owner a title that reads as words', async () => {
    changeShops((row) => (row.id === MAIN ? { ...row, name: '   ', name_en: '   ' } : row));
    await signInAs('super_admin');

    const html = await render('./accounts/page');
    const row = between(tableBody(html, 'Owner accounts'), 'href="/accounts/' + OWNER + '"', '</tr>');
    const page = await renderWithParams('./accounts/[id]/page', { id: OWNER });

    // "Owner of a pharmacy without a name", not "Owner of Pharmacy without a name".
    expect(row).toContain('>Owner of a pharmacy without a name</a>');
    expect(row).not.toContain('Owner of Pharmacy without a name');
    expect(row).not.toMatch(/Owner of\s*</);
    expect(page).toContain('Owner of a pharmacy without a name');
    expect(page).not.toContain('Owner of Pharmacy without a name');
    // The pharmacy itself keeps its own plain name in the list.
    expect(row).toContain('<a href="/shops/' + MAIN + '">Pharmacy without a name</a>');
  }, PAGES_TIMEOUT_MS);

  test('in Bengali the blank-name owner reads "নাম ছাড়া একটি ফার্মেসির মালিক"', async () => {
    changeShops((row) => (row.id === MAIN ? { ...row, name: '   ', name_en: '   ' } : row));
    cookieStore.locale = 'bn';
    await signInAs('super_admin');

    const html = await render('./accounts/page');
    const page = await renderWithParams('./accounts/[id]/page', { id: OWNER });

    expect(html).toContain('নাম ছাড়া একটি ফার্মেসির মালিক');
    expect(page).toContain('নাম ছাড়া একটি ফার্মেসির মালিক');
    expect(html).not.toContain('নাম ছাড়া ফার্মেসি-এর মালিক');
    expect(leftovers(html)).toEqual([]);
  }, PAGES_TIMEOUT_MS);

  test('the owner list has no way "back": Owners is in the menu', async () => {
    await signInAs('super_admin');

    const html = await render('./accounts/page');

    expect(html).not.toContain('href="/pharmacies"');
  });

  test('the search finds an owner by a branch name, not only by the main pharmacy', async () => {
    await signInAs('super_admin');

    const html = await render('./accounts/page', { q: 'Mirpur' });
    const body = tableBody(html, 'Owner accounts');

    expect(count(body, '<th scope="row">')).toBe(1);
    expect(body).toContain('Owner of Banani Pharmacy');
    expect(html).toContain('placeholder="Pharmacy name"');
  });

  test('no new query: the list still reads the same four tables', async () => {
    await signInAs('read_only');

    await render('./accounts/page');

    expect(businessTables()).toEqual(['billing_accounts', 'entitlement_snapshots', 'shop_memberships', 'shops']);
  });
});

describe('/accounts/[id]: "This owner\'s pharmacies", every one of them', () => {
  test('all five, the main one first and marked, each opening its pharmacy', async () => {
    await signInAs('super_admin');

    const html = await renderWithParams('./accounts/[id]/page', { id: OWNER });
    const card = between(html, 'id="pharmacies"', '</section>');

    expect(html).toContain('Owner of Banani Pharmacy');
    expect(html).toContain('Open the main pharmacy');
    expect(card).toContain('This owner’s pharmacies');
    expect(card).toContain('5 pharmacies. The main one is first.');
    const order = [MAIN, SECOND, THIRD, FOURTH, FIFTH].map((id) => card.indexOf('href="/shops/' + id + '"'));
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((left, right) => left - right)).toEqual(order);
    expect(count(card, 'Main pharmacy')).toBe(1);
    expect(card.indexOf('Main pharmacy')).toBeLessThan(order[1] ?? 0);
    expect(card).not.toContain('Sylhet Care');
    expect(card).not.toContain('Lone Pharmacy');
  });

  test('the plan card asks what the OWNER can use: the plan is the owner account\'s, for every pharmacy', async () => {
    await signInAs('super_admin');

    const html = await renderWithParams('./accounts/[id]/page', { id: OWNER });

    expect(html).toContain('What can this owner use right now?');
    expect(html).not.toContain('What can this pharmacy use');
  });

  test('an owner of one pharmacy: "1 pharmacy." and "Open the pharmacy"', async () => {
    await signInAs('super_admin');

    const html = await renderWithParams('./accounts/[id]/page', { id: OTHER_OWNER });
    const card = between(html, 'id="pharmacies"', '</section>');

    expect(html).toContain('Owner of Sylhet Care');
    expect(html).toContain('Open the pharmacy');
    expect(html).not.toContain('Open the main pharmacy');
    expect(card).toContain('1 pharmacy.');
    expect(card).not.toContain('pharmacies.');
    expect(card).toContain('href="/shops/' + OTHER_SHOP + '"');
    expect(count(card, 'Main pharmacy')).toBe(1);
  });

  test('an owner whose main pharmacy is missing: no "Main pharmacy" mark, no claim that it is first', async () => {
    changeShops((row) => (row.id === MAIN ? null : row));
    await signInAs('super_admin');

    const html = await renderWithParams('./accounts/[id]/page', { id: OWNER });
    const card = between(html, 'id="pharmacies"', '</section>');

    expect(html).toContain('Owner without a main pharmacy');
    expect(html).not.toContain('Open the main pharmacy');
    expect(html).not.toContain('Open the pharmacy');
    expect(card).toContain('4 pharmacies.');
    expect(card).not.toContain('The main one is first.');
    expect(card).not.toContain('Main pharmacy');
    for (const id of [SECOND, THIRD, FOURTH, FIFTH]) expect(card).toContain('href="/shops/' + id + '"');
  });

  test('a closed main pharmacy says so and comes after the open ones', async () => {
    changeShops((row) => (row.id === MAIN ? { ...row, archived_at: '2026-12-01T06:00:00.000Z' } : row));
    await signInAs('super_admin');

    const html = await renderWithParams('./accounts/[id]/page', { id: OWNER });
    const card = between(html, 'id="pharmacies"', '</section>');

    // The owner is still named by the main pharmacy.
    expect(html).toContain('Owner of Banani Pharmacy');
    const order = [SECOND, THIRD, FOURTH, FIFTH, MAIN].map((id) => card.indexOf('href="/shops/' + id + '"'));
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((left, right) => left - right)).toEqual(order);
    expect(card).toContain('Banani Pharmacy (closed)');
    expect(count(card, '(closed)')).toBe(1);
    // Still marked as the main one, but no longer first, and the card does not say it is.
    expect(card.indexOf('Main pharmacy')).toBeGreaterThan(order[3] ?? 0);
    expect(card).toContain('5 pharmacies.');
    expect(card).not.toContain('The main one is first.');
  });
});

describe('closed pharmacies on the owner list', () => {
  test('a closed pharmacy reads "(closed)" and comes after the open ones', async () => {
    changeShops((row) =>
      row.id === THIRD || row.id === FOURTH || row.id === FIFTH
        ? { ...row, archived_at: '2026-12-01T06:00:00.000Z' }
        : row,
    );
    await signInAs('super_admin');

    const html = await render('./accounts/page');
    const row = between(tableBody(html, 'Owner accounts'), 'href="/accounts/' + OWNER + '"', '</tr>');

    // Open first (the main one leading), then the oldest closed one; two more behind "+2".
    const order = [MAIN, SECOND, THIRD].map((id) => row.indexOf('href="/shops/' + id + '"'));
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((left, right) => left - right)).toEqual(order);
    expect(row).toContain('Mirpur Branch (closed)');
    expect(row).not.toContain('Banani Pharmacy (closed)');
    expect(row).not.toContain('Gulshan Branch (closed)');
    expect(row).toContain('+2 more pharmacies');
  });

  test('in Bengali the mark is "(বন্ধ)"', async () => {
    changeShops((row) => (row.id === SECOND ? { ...row, archived_at: '2026-12-01T06:00:00.000Z' } : row));
    cookieStore.locale = 'bn';
    await signInAs('super_admin');

    const html = await renderWithParams('./accounts/[id]/page', { id: OWNER });

    expect(html).toContain('Gulshan Branch (বন্ধ)');
    expect(leftovers(html)).toEqual([]);
  });
});

describe('/pharmacies and /shops/[id]: the owner, as a link to the owner\'s page', () => {
  test('each pharmacy row links to its owner; the one with no owner account shows none', async () => {
    await signInAs('super_admin');

    const html = await render('./pharmacies/page');
    const body = tableBody(html, 'Pharmacy list');

    expect(html).toContain('<th scope="col">Owner</th>');
    expect(count(body, 'href="/accounts/' + OWNER + '"')).toBe(5);
    expect(count(body, 'href="/accounts/' + OTHER_OWNER + '"')).toBe(1);
    // The same words on screen in every row; a screen reader hears whose owner.
    expect(count(body, '<span aria-hidden="true">See owner</span>')).toBe(6);
    expect(count(body, '<span class="sr-only">See owner of ')).toBe(6);
    const mirpur = between(body, 'href="/shops/' + THIRD + '"', '</tr>');
    expect(mirpur).toContain('<span class="sr-only">See owner of Mirpur Branch</span>');
    const lone = between(body, 'href="/shops/' + LONE + '"', '</tr>');
    expect(lone).not.toContain('href="/accounts/');
  });

  test('a pharmacy with a blank name reads "Pharmacy without a name", never an empty link', async () => {
    changeShops((row) => (row.id === THIRD ? { ...row, name: '  ', name_en: '  ' } : row));
    await signInAs('super_admin');

    const html = await render('./pharmacies/page');
    const row = between(tableBody(html, 'Pharmacy list'), 'href="/shops/' + THIRD + '"', '</tr>');

    expect(row.startsWith('href="/shops/' + THIRD + '">Pharmacy without a name</a>')).toBe(true);
    expect(row).toContain('<span class="sr-only">See owner of Pharmacy without a name</span>');
    expect(html).not.toMatch(/<a href="\/shops\/[0-9a-f-]{36}">\s*<\/a>/);

    vi.resetModules();
    cookieStore.locale = 'bn';
    const bengali = await render('./pharmacies/page');
    const bengaliRow = between(tableBody(bengali, 'ফার্মেসির তালিকা'), 'href="/shops/' + THIRD + '"', '</tr>');
    expect(bengaliRow.startsWith('href="/shops/' + THIRD + '">নাম ছাড়া ফার্মেসি</a>')).toBe(true);
    expect(leftovers(bengali)).toEqual([]);
  }, PAGES_TIMEOUT_MS);

  test('the owner link costs no query: billing_account_id rides on the list read itself', async () => {
    await signInAs('super_admin');

    await render('./pharmacies/page');

    expect(businessTables()).toEqual(['shops']);
    const listRead = clientBox.calls.find(
      (call) => call.table === 'shops' && call.filters.some((filter) => filter.method === 'range'),
    );
    expect(listRead?.columns.split(',')).toContain('billing_account_id');
  });

  test('without accounts.read the Owner column is not drawn at all', async () => {
    const { default: PharmacyListTable } = await import('../components/pharmacies/PharmacyListTable');
    const { ENGLISH } = await import('../i18n/translate');
    const row = {
      id: MAIN,
      name: 'Banani Pharmacy',
      nameEn: null,
      phone: '+8801700000001',
      district: 'Dhaka',
      thana: 'Banani',
      plan: 'ultra',
      commercialStatus: 'active',
      createdAt: '2026-09-01T06:00:00.000Z',
      updatedAt: '2026-09-01T06:00:00.000Z',
      billingAccountId: OWNER,
    };
    const draw = (mayOpenOwner: boolean) =>
      renderToStaticMarkup(
        createElement(PharmacyListTable, { rows: [row], nowMs: Date.now(), mayOpenOwner, t: ENGLISH }),
      );

    expect(draw(true)).toContain('href="/accounts/' + OWNER + '"');
    expect(draw(false)).not.toContain('/accounts/');
    expect(draw(false)).not.toContain('>Owner<');
  });

  test('one pharmacy: the owner\'s name opens the owner\'s page', async () => {
    await signInAs('super_admin');

    const html = await renderWithParams('./shops/[id]/page', { id: MAIN });

    expect(html).toMatch(new RegExp('<a href="/accounts/' + OWNER + '">Rahim Uddin'));
  });

  test('an owner with a blank name still gets a link with words: "See this owner"', async () => {
    clientBox.rowsByTable.users = [{ id: OWNER_USER, name: '   ', phone: '+8801711111111' }];
    await signInAs('super_admin');

    const html = await renderWithParams('./shops/[id]/page', { id: MAIN });

    expect(html).toMatch(new RegExp('<a href="/accounts/' + OWNER + '">See this owner'));
  });

  test('one pharmacy: "Open the owner’s page", and no way there without accounts.read', async () => {
    const { default: ShopProfileCards } = await import('../components/pharmacies/ShopProfileCards');
    const { ENGLISH } = await import('../i18n/translate');
    const detail: ShopDetailView = {
      shop: {
        id: MAIN,
        name: 'Banani Pharmacy',
        phone: '+8801700000001',
        createdAt: '2026-09-01T06:00:00.000Z',
        plan: 'ultra',
        commercialStatus: 'active',
        commercialReason: null,
        archivedAt: null,
        billingAccountId: OWNER,
      },
      accountId: OWNER,
      tier: 'ultra',
      entitlementStatus: 'active',
      accessEndsAt: '2027-06-08T00:00:00.000Z',
      activeStaffCount: 0,
      memberships: [],
      ownerName: 'Rahim Uddin',
      ownerPhone: '+8801711111111',
      lastSyncedChangeAt: null,
      saleCountToday: 0,
    };
    const draw = (shown: ShopDetailView, mayOpenAccount: boolean) =>
      renderToStaticMarkup(
        createElement(ShopProfileCards, {
          detail: shown,
          mayOpenAccount,
          nowMs: Date.parse('2026-12-15T06:00:00.000Z'),
          t: ENGLISH,
        }),
      );

    const allowed = draw(detail, true);
    expect(count(allowed, 'href="/accounts/' + OWNER + '"')).toBe(2);
    expect(allowed).toContain('Open the owner’s page');
    expect(allowed).not.toContain('Open billing account');

    const refused = draw(detail, false);
    expect(refused).not.toContain('/accounts/');
    expect(refused).not.toContain('Open the owner’s page');
    expect(refused).toContain('Rahim Uddin');

    const unlinked = draw({ ...detail, accountId: null, shop: { ...detail.shop, billingAccountId: null } }, true);
    expect(unlinked).not.toContain('/accounts/');
    expect(unlinked).toContain('No owner account yet');
    expect(unlinked).toContain('This pharmacy is not linked to an owner account yet.');
  });
});

describe('the dashboard says how many owners the pharmacies belong to', () => {
  const OWNERS_LINE = /These pharmacies belong to (1 owner|\d+ owners)\./;

  test('seven pharmacies, two owners: "These pharmacies belong to 2 owners.", as its own link', async () => {
    await signInAs('super_admin');

    const html = await render('./page');

    expect(html.match(OWNERS_LINE)?.[1]).toBe('2 owners');
    // Its own link to the owner list, and never inside the tile's link: an <a>
    // inside an <a> is split by the browser and the page would not hydrate.
    const link = html.indexOf('<a href="/accounts">');
    expect(link).toBeGreaterThan(-1);
    expect(anchorDepthAt(html, link)).toBe(0);
    expect(between(html, '<a href="/accounts">', '</a>')).toContain('These pharmacies belong to 2 owners.');
    // A count, not money: not in the money face.
    expect(html.slice(html.lastIndexOf('<p ', link), link)).not.toContain('font-mono');
    // Still one featured tile, and the owners are counted from the same read.
    expect(count(html, 'data-featured="on"')).toBe(1);
    expect(clientBox.calls.filter((call) => call.table === 'billing_accounts')).toEqual([]);
    // The owners-on-a-paid-plan tile says how it counts.
    expect(html).toContain('Counted once per owner, however many pharmacies they have.');
  });

  test('one owner reads "...1 owner."; pharmacies with no owner account show no line at all', async () => {
    await signInAs('super_admin');
    const shops = clientBox.rowsByTable.shops ?? [];

    clientBox.rowsByTable.shops = shops.filter((row) => row.billing_account_id === OWNER);
    expect((await render('./page')).match(OWNERS_LINE)?.[1]).toBe('1 owner');

    vi.resetModules();
    clientBox.rowsByTable.shops = shops.filter((row) => row.billing_account_id === null);
    const none = await render('./page');
    expect(none).not.toMatch(OWNERS_LINE);
    expect(none).not.toContain('href="/accounts"');
  });

  test('without accounts.read the line is plain words, not a link', async () => {
    // Every real role holds accounts.read, so the narrowed session is made here.
    vi.doMock('../lib/adminAuthz', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../lib/adminAuthz')>();
      return {
        ...actual,
        requireAdminPermission: async (...args: Parameters<typeof actual.requireAdminPermission>) => {
          const session = await actual.requireAdminPermission(...args);
          return { ...session, permissions: session.permissions.filter((permission) => permission !== 'accounts.read') };
        },
      };
    });
    try {
      await signInAs('super_admin');

      const html = await render('./page');

      expect(html.match(OWNERS_LINE)?.[1]).toBe('2 owners');
      expect(html).not.toContain('href="/accounts"');
    } finally {
      vi.doUnmock('../lib/adminAuthz');
    }
  });
});

describe('the same pages in Bengali', () => {
  test.each([
    ['the owner list', () => render('./accounts/page'), ['Banani Pharmacy-এর মালিক', 'আরও 2টি ফার্মেসি']],
    [
      'one owner',
      () => renderWithParams('./accounts/[id]/page', { id: OWNER }),
      ['এই মালিকের ফার্মেসি', 'প্রধান ফার্মেসি', 'এই মালিক এখন কী ব্যবহার করতে পারেন?'],
    ],
    ['the pharmacy list', () => render('./pharmacies/page'), ['মালিক দেখুন', 'Banani Pharmacy-এর মালিক দেখুন']],
    ['one pharmacy', () => renderWithParams('./shops/[id]/page', { id: MAIN }), ['Rahim Uddin', 'মালিকের পাতা খুলুন']],
  ] as const)('%s leaves no sentence of ours in English', async (_name, draw, words) => {
    cookieStore.locale = 'bn';
    await signInAs('super_admin');

    const html = await draw();

    expect(leftovers(html)).toEqual([]);
    for (const word of words) expect(html).toContain(word);
    expect(html).not.toMatch(/[০-৯]/);
  });
});

// ─────────────────────────────────────────────────────────────── the links

// Every owner and pharmacy link these five pages draw, for each role, checked
// against the permission its target's own gate demands, with pharmacies that
// ARE linked to owners. app/adminRoutes.contract.test.tsx ('every link on
// every page leads somewhere the reader may go') checks every link of every
// page the same way, but its fixture links no pharmacy to an owner, so the
// owner links are never drawn there.
const OWNER_LINK_PAGES = [
  { name: 'the dashboard', draw: () => render('./page'), gatedByAccounts: false },
  { name: 'the owner list', draw: () => render('./accounts/page'), gatedByAccounts: true },
  { name: 'one owner', draw: () => renderWithParams('./accounts/[id]/page', { id: OWNER }), gatedByAccounts: true },
  { name: 'the pharmacy list', draw: () => render('./pharmacies/page'), gatedByAccounts: false },
  { name: 'one pharmacy', draw: () => renderWithParams('./shops/[id]/page', { id: MAIN }), gatedByAccounts: false },
] as const;

/** The links of a page to an owner or a pharmacy: the path, and the part after "#" (empty when none). */
function ownerAndPharmacyLinks(html: string): { href: string; path: string; part: string }[] {
  return [...html.matchAll(/\bhref="(\/(?:accounts|shops)\b[^"#?]*)(\?[^"#]*)?(?:#([^"]*))?"/g)].map((match) => ({
    href: match[0].slice('href="'.length, -1),
    path: match[1] ?? '',
    part: match[3] ?? '',
  }));
}

/** The permission the target's own gate demands, or null for an address no page answers. */
function permissionFor(path: string): string | null {
  if (/^\/accounts(\/[0-9a-f-]{36})?$/.test(path)) return 'accounts.read';
  if (/^\/shops\/[0-9a-f-]{36}$/.test(path)) return 'shops.read';
  return null;
}

describe('every owner link leads somewhere the same reader may go', () => {
  test.each(['super_admin', 'billing', 'support', 'read_only'] as const)('%s', async (role) => {
    const { hasPermission } = await import('../lib/adminRoles');
    await signInAs(role);
    const known = [OWNER, OTHER_OWNER, MAIN, SECOND, THIRD, FOURTH, FIFTH, OTHER_SHOP, LONE];
    const parts = new Map<string, Set<string>>();
    const ownerPages = new Map<string, string>();

    for (const page of OWNER_LINK_PAGES) {
      const html = await page.draw();
      if (page.name === 'one owner') ownerPages.set('/accounts/' + OWNER, html);
      const links = ownerAndPharmacyLinks(html);
      // Each page offers this reader its way to an owner: the links under test are drawn.
      expect(links.some((link) => link.path.startsWith('/accounts')), page.name + ' as ' + role).toBe(true);
      for (const link of links) {
        const needed = permissionFor(link.path);
        const where = page.name + ' as ' + role + ' links to ' + link.href;
        expect(needed, where + ': no page answers it').not.toBeNull();
        expect(hasPermission(role, needed ?? ''), where + ' without ' + String(needed)).toBe(true);
        const id = link.path.split('/')[2];
        if (id !== undefined) expect(known, where + ': nobody by that id').toContain(id);
        if (link.part !== '') {
          expect(link.path, where).toMatch(/^\/accounts\/[0-9a-f-]{36}$/);
          parts.set(link.path, (parts.get(link.path) ?? new Set<string>()).add(link.part));
        }
      }
    }

    // "+N more" (#pharmacies) and "Give or extend plan" (#give-plan): the part
    // a link names is on the owner page it opens, for the same reader.
    expect([...parts.values()].some((named) => named.has('pharmacies'))).toBe(true);
    for (const [path, named] of parts) {
      const page =
        ownerPages.get(path) ?? (await renderWithParams('./accounts/[id]/page', { id: path.split('/')[2] ?? '' }));
      for (const part of named) expect(count(page, 'id="' + part + '"'), path + '#' + part + ' as ' + role).toBe(1);
    }
  }, PAGES_TIMEOUT_MS);

  test('a reader without accounts.read is offered no owner link on the dashboard, /pharmacies or a pharmacy', async () => {
    // Every real role holds accounts.read, so the narrowed session is made here.
    vi.doMock('../lib/adminAuthz', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../lib/adminAuthz')>();
      return {
        ...actual,
        requireAdminPermission: async (...args: Parameters<typeof actual.requireAdminPermission>) => {
          const session = await actual.requireAdminPermission(...args);
          return { ...session, permissions: session.permissions.filter((permission) => permission !== 'accounts.read') };
        },
      };
    });
    try {
      await signInAs('super_admin');

      for (const page of OWNER_LINK_PAGES.filter((entry) => !entry.gatedByAccounts)) {
        const links = ownerAndPharmacyLinks(await page.draw());
        expect(links.filter((link) => link.path.startsWith('/accounts')), page.name).toEqual([]);
        // The pharmacies themselves still open from the list.
        if (page.name === 'the pharmacy list') expect(links.length, page.name).toBeGreaterThan(0);
      }
    } finally {
      vi.doUnmock('../lib/adminAuthz');
    }
  }, PAGES_TIMEOUT_MS);
});

// ─────────────────────────────────────────────────────────────── the CSS

/** The rules a test can read; the layout itself is only measurable in a browser. */
const GLOBALS_CSS = readFileSync(join(import.meta.dirname, 'globals.css'), 'utf8');

/** The `@media` line a one-line rule sits under, or '' when it sits under none. */
function mediaOf(rule: string): string {
  const at = GLOBALS_CSS.indexOf(rule);
  expect(at, rule).toBeGreaterThan(-1);
  const media = GLOBALS_CSS.lastIndexOf('@media', at);
  const block = GLOBALS_CSS.slice(media, at);
  // Under it only when no block closed in between.
  return media === -1 || /\n {2}\}/.test(block) ? '' : block.slice(0, block.indexOf('{')).trim();
}

// ─────────────────────────────────────────────────────────────── the jump

describe('"+N more" opens the owner page AT the owner\'s pharmacies', () => {
  // The owner page streams in behind app/accounts/[id]/loading.tsx, so the
  // browser's own jump to "#pharmacies" found nothing yet and the page opened
  // at its top. ScrollToHash, INSIDE the card, makes the jump once the card is
  // there; lib/adminOwnerGrouping.test.ts pins what it does.
  test('the link names the card, and the card carries the jump', async () => {
    await signInAs('super_admin');

    const list = await render('./accounts/page');
    const more = /<a href="\/accounts\/([0-9a-f-]{36})#([a-z-]+)">\+2 more pharmacies<\/a>/.exec(list);
    expect(more?.[1]).toBe(OWNER);
    const part = more?.[2] ?? '';
    const page = await renderWithParams('./accounts/[id]/page', { id: OWNER });

    expect(count(page, 'id="' + part + '"')).toBe(1);
    expect(between(page, 'id="' + part + '"', '</section>')).toContain(
      '<span data-scroll-to-hash="' + part + '"></span>',
    );
    expect(count(page, 'data-scroll-to-hash="' + part + '"')).toBe(1);
  }, PAGES_TIMEOUT_MS);

  test('"Give or extend plan" opens the owner page AT the plan card, for a role that may give one', async () => {
    // The same streaming page, so the same lost jump after a click (2026-12-15).
    await signInAs('super_admin');

    const list = await render('./accounts/page');
    expect(list).toContain('href="/accounts/' + OWNER + '#give-plan"');
    const page = await renderWithParams('./accounts/[id]/page', { id: OWNER });

    expect(count(page, 'id="give-plan"')).toBe(1);
    expect(between(page, 'id="give-plan"', '</section>')).toContain('<span data-scroll-to-hash="give-plan"></span>');
    expect(count(page, 'data-scroll-to-hash="give-plan"')).toBe(1);

    // A role without subscriptions.write has no plan card, so neither the link nor the jump.
    await signInAs('read_only');
    expect(await render('./accounts/page')).not.toContain('#give-plan');
    const readOnlyPage = await renderWithParams('./accounts/[id]/page', { id: OWNER });
    expect(readOnlyPage).not.toContain('data-scroll-to-hash="give-plan"');
    expect(count(readOnlyPage, 'data-scroll-to-hash="pharmacies"')).toBe(1);
  }, PAGES_TIMEOUT_MS);

  test('an owner with no pharmacy linked: the empty card carries it too', async () => {
    changeShops((row) => (row.billing_account_id === OWNER ? null : row));
    await signInAs('super_admin');

    const page = await renderWithParams('./accounts/[id]/page', { id: OWNER });
    const card = between(page, 'id="pharmacies"', '</section>');

    expect(card).toContain('No pharmacy is linked to this owner yet.');
    expect(card).toContain('<span data-scroll-to-hash="pharmacies"></span>');
  });

  test('the jump lands with the heading clear of the window\'s top edge', () => {
    // The card heading is the element "#pharmacies" names (components/ui/Card.tsx).
    expect(GLOBALS_CSS).toMatch(/\.admin-card-title\[id\] \{ scroll-margin-top: [1-9][\d.]*rem; \}/);
  });
});

// ─────────────────────────────────────────────────────────────── the fit

describe('the two owner tables fit their card in Bengali on a wide screen', () => {
  // 2026-12-15: /pharmacies in Bengali at 1440px was 66px wider than its card,
  // so the open-arrow needed a sideways scroll; /accounts' pharmacy names broke
  // word by word. This pins the hooks the cells carry and the rules behind them.
  test('app/globals.css: two-line and tighter cells in Bengali on a wide screen only', () => {
    expect(mediaOf('.admin-table-scroll .admin-wrap-bn:lang(bn) { white-space: normal; }')).toBe(
      '@media (min-width: 1024px)',
    );
    expect(mediaOf('.admin-table-scroll .admin-dense-bn > :lang(bn) {')).toBe('@media (min-width: 1024px)');
    expect(mediaOf('.admin-table-scroll .admin-row-arrow { padding-left: 0; }')).toBe('');
  });

  test('/pharmacies: dense rows, the owner link and the longest header may wrap, the arrow takes no left padding', async () => {
    await signInAs('super_admin');

    const html = await render('./pharmacies/page');
    const table = between(html, 'aria-label="Pharmacy list"', '</table>');

    // The header row and the seven pharmacies.
    expect(count(table, '<tr class="admin-dense-bn')).toBe(8);
    expect(table).toContain('<th scope="col" class="admin-wrap-bn">Last update received</th>');
    expect(table).toContain('<th scope="col" class="admin-row-arrow"><span class="sr-only">Open pharmacy</span></th>');
    expect(count(table, '<td class="admin-nowrap admin-wrap-bn">')).toBe(7);
    expect(count(table, '<td class="admin-num admin-row-arrow">')).toBe(7);
  });

  test('/accounts: dense rows, a pharmacy list at least 10rem wide, a plain date line, an action that may wrap', async () => {
    await signInAs('super_admin');

    const html = await render('./accounts/page');
    const table = between(html, 'aria-label="Owner accounts"', '</table>');
    const row = between(table, 'href="/accounts/' + OWNER + '"', '</tr>');
    const worksUntil = between(row, '<td class="admin-nowrap">', '</td>');

    expect(count(table, '<tr class="admin-dense-bn">')).toBe(3);
    expect(count(table, '<ul class="m-0 grid min-w-[10rem] list-none gap-1 p-0">')).toBe(2);
    // The days-left line is not a name line, so it holds no 10rem of its own.
    expect(worksUntil).toMatch(/<span class="mt-0\.5 block text-xs text-midGray">\d+ days left\.<\/span>/);
    expect(worksUntil).not.toContain('admin-cell-sub');
    expect(row).toContain('<td class="admin-nowrap admin-wrap-bn"><a href="/accounts/' + OWNER + '#give-plan">');
  });
});
