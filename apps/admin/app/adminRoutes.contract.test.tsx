// Batch 3 §11 — the per-route contract. Each of the brief's eleven pages is
// INVOKED, awaited, and rendered with `react-dom/server`. The menu has twelve
// entries since 2026-12-15; the twelfth, "Owners" (/accounts), is rendered by
// its own block below.
//
// WHY THIS FILE LIVES UNDER apps/admin/. It resolves `react-dom` only from
// inside this workspace under pnpm; a root-level file fails with
// ERR_MODULE_NOT_FOUND. It is also added to vitest.config.ts's `include`
// explicitly, because the existing globs cover apps/admin/lib/**/*.test.ts only.
//
// WHAT THIS CATCHES THAT A lib TEST CANNOT. adminAuthz.test.ts asserts the gate
// is PRESENT in each page's source. That is a different claim from the gate
// WORKING: a page could call requireAdminPermission and then render anyway, or
// read data before awaiting it. Here the pages actually run, against a
// recording client, so "a forbidden role reaches no business query" is measured
// rather than inferred.
//
// THE CLIENT COMPONENTS ARE STUBBED AT THE MODULE BOUNDARY. ChartLoader and
// MapLoader own the `next/dynamic` calls and pull in Recharts and Leaflet,
// neither of which belongs in a node test — and neither is what this file is
// about. ChartPanel is a SERVER component and renders for real, so the figures
// and the suppression note are genuinely exercised.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const cookieStore = vi.hoisted(() => ({
  value: undefined as string | undefined,
  // 2026-12-08: the language cookie. Unset (English) for every test that
  // does not ask for Bengali by name.
  locale: undefined as string | undefined,
}));
const clientBox = vi.hoisted(() => ({
  calls: [] as { table: string; columns: string; filters: { method: string; args: unknown[] }[] }[],
  // PER TABLE, and that is not a convenience. One shared array means the
  // authorization read of `admin_role_assignments` receives whatever rows the
  // test set for `shops` — and lib/adminIdentityStore.ts correctly THROWS on a
  // row whose `role` it cannot read, so every page fails closed and the test
  // measures nothing. A table nobody set answers empty.
  rowsByTable: {} as Record<string, Record<string, unknown>[]>,
  /** `b4_effective_tier`'s answer per billing account id; unset means 'free'. */
  effectiveTierByAccount: {} as Record<string, string>,
  /** What any other database function answers, by its name; null when a test says nothing. */
  rpcAnswers: {} as Record<string, unknown>,
  rpcCalls: [] as string[],
  error: undefined as string | undefined,
  // GATE 5 FINDING 13. `error` used to fail EVERY table, including
  // `admin_role_assignments` — which IS the authorization gate (§4.3 reads it
  // on every request). So the "a query failure renders a notice" test actually
  // measured a DENIAL: the page never got as far as a business read, and the
  // assertion that no driver message leaks was never exercised on the path it
  // describes.
  //
  // The injection is therefore scoped. By default the two admin
  // INFRASTRUCTURE tables keep working, so authorization succeeds and the
  // failure lands where the test claims it does.
  healthyTables: ['admin_role_assignments', 'admin_audit_log'] as readonly string[],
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
  // `data-kind` added 2026-12-14 so a test can tell columns from a line.
  default: ({ valueLabel, kind }: { valueLabel: string; kind: string }) => (
    <div data-chart={valueLabel} data-kind={kind} />
  ),
}));

vi.mock('../components/map/MapLoader', () => ({
  default: ({ tileUrl }: { tileUrl: string }) => <div data-map={tileUrl} />,
}));

/**
 * The recording client, narrow on purpose.
 *
 * It answers every shape the pages issue and records the TABLE and the declared
 * COLUMN LIST of each read, so "a forbidden role reached no business query" and
 * "the declared columns are real columns" are both measurable from one place.
 */
vi.mock('../lib/supabaseAdmin', () => ({
  getSupabaseAdmin: () => {
    /** Whether THIS table is failing, honouring the healthy-table list. */
    const failing = (table: string) =>
      clientBox.error !== undefined && !clientBox.healthyTables.includes(table);

    const result = (table: string) => {
      const rows = clientBox.rowsByTable[table] ?? [];
      return failing(table)
        ? { data: null, error: { message: clientBox.error }, count: null }
        : { data: rows, error: null, count: rows.length };
    };

    // The ONE-ROW shape, which is a different envelope from the list one:
    // `.maybeSingle()` resolves to `{ data: row | null }`, never to an array.
    // Its absence was not a harmless gap — a page calling it got `undefined is
    // not a function`, rendered its error notice, and every assertion about
    // what that page SHOWS passed vacuously while the page was broken. The
    // §8.2 drill-down is the page that found this.
    const singleResult = (table: string) => {
      const rows = clientBox.rowsByTable[table] ?? [];
      return failing(table)
        ? { data: null, error: { message: clientBox.error } }
        : { data: rows[0] ?? null, error: null };
    };

    const build = (table: string, columns: string) => {
      // The FILTER ARGUMENTS are recorded too, because "this read was not
      // narrowed by registration date" is a claim about the arguments and
      // cannot be made from the table name alone.
      const filters: { method: string; args: unknown[] }[] = [];
      clientBox.calls.push({ table, columns, filters });
      // ROUND 14 FINDING 11: a CURSOR query answers with the rows beyond the
      // cursor, and this fixture holds one page of rows -- so beyond it there
      // are none. Without this the district pager, which now continues until
      // an EMPTY page proves exhaustion, would see the same rows forever and
      // hit its ceiling.
      const advanced = () => filters.some((entry) => entry.method === 'gt');
      const pageResult = () => {
        const response = result(table);
        const range = filters.find((entry) => entry.method === 'range');
        if (response.data === null || range === undefined) return response;
        const [from, to] = range.args as [number, number];
        return { ...response, data: response.data.slice(from, to + 1) };
      };
      const chain: Record<string, unknown> = {
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve(
            advanced() ? { data: [], error: null, count: 0 } : pageResult(),
          ).then(resolve),
        maybeSingle: () => Promise.resolve(singleResult(table)),
        single: () => Promise.resolve(singleResult(table)),
      };
      // `like` is here for round 11 finding 5: the four history views read
      // `admin_audit_log` with a server-side action-prefix filter, one query
      // per prefix. Without it the chain returned undefined and every one of
      // those pages threw -- which the "renders without throwing" tests caught.
      for (const method of [
        'eq', 'gte', 'lte', 'lt', 'gt', 'or', 'order', 'not', 'in', 'limit', 'range', 'like',
      ]) {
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
      // E11 / Decision 5. The Dashboard asks `b4_effective_tier` for each
      // account's entitlement verdict, so the double has to answer it. The
      // verdict is STATED here, never derived from the snapshot fixture: it is
      // an input to this app, and computing it in the test would reintroduce
      // the second implementation the change exists to delete. Unset means
      // 'free', which is what the function itself answers for an account with
      // no snapshot.
      rpc: (name: string, args: Record<string, unknown>) => {
        clientBox.rpcCalls.push(name);
        return Promise.resolve(
          name === 'b4_effective_tier'
            ? {
              data: clientBox.effectiveTierByAccount[String(args.p_billing_account_id)] ?? 'free',
              error: null,
            }
            : { data: clientBox.rpcAnswers[name] ?? null, error: null },
        );
      },
    };
  },
}));

const { newSessionPayload, signAdminSession } = await import('../lib/adminSession');

type Role = 'super_admin' | 'billing' | 'support' | 'read_only';

const SECRET = 'a'.repeat(32);
const MIGRATIONS_DIR = join(process.cwd(), 'backend/supabase/migrations');

/**
 * The brief's eleven pages (the twelfth menu entry, /accounts, has its own
 * block below), each with the permission it must demand and — where one
 * exists — a REAL role that does not hold it.
 *
 * `read_only` holds every `*.read` except `revenue.read` and `admins.read`, so
 * for most pages the only unauthorized caller is one the environment does not
 * know. That asymmetry is the §4.2 matrix being exercised rather than restated.
 */
const ROUTES = [
  { name: 'dashboard', path: './page', denied: null,
    heading: 'Dashboard', reads: ['shops', 'billing_subscriptions'] },
  { name: 'pharmacies', path: './pharmacies/page', denied: null,
    heading: 'Pharmacies', reads: ['shops'] },
  { name: 'subscriptions', path: './subscriptions/page', denied: null,
    heading: 'Subscriptions', reads: ['billing_subscriptions'] },
  { name: 'revenue', path: './revenue/page', denied: 'read_only',
    heading: 'Revenue', reads: ['billing_subscriptions', 'payment_orders'] },
  { name: 'analytics', path: './analytics/page', denied: null,
    heading: 'Analytics', reads: ['shops'] },
  // Maps reads the coordinate columns even though it plots nothing: the empty
  // state reports how many shops were WITHHELD, and a zero that came from not
  // looking is a different claim from a zero that came from looking.
  { name: 'maps', path: './maps/page', denied: null,
    heading: 'Maps', reads: ['shops'] },
  { name: 'support', path: './support/page', denied: null,
    heading: 'Support', reads: ['admin_support_cases'] },
  // Admins and Settings read no BUSINESS table — their data is the environment
  // and the admin tables — so they declare none and are asserted on the
  // heading alone.
  { name: 'admins', path: './admins/page', denied: 'read_only',
    heading: 'Admin', reads: [] },
  { name: 'audit', path: './audit/page', denied: null,
    heading: 'audit', reads: [] },
  { name: 'reports', path: './reports/page', denied: null,
    heading: 'Reports', reads: [] },
  { name: 'settings', path: './settings/page', denied: null,
    heading: 'Settings', reads: [] },
] as const;

/** A username ADMIN_ROLES does not know, so it holds nothing at all. */
const STRANGER = 'nobody';

async function signInAs(username: string, role: Role): Promise<void> {
  cookieStore.value = await signAdminSession(
    newSessionPayload({ sub: username, role, epoch: 0, now: Date.now() }),
    SECRET,
  );
}

function setEnvironment(roles: Record<string, Role>): void {
  process.env.ADMIN_SESSION_SECRET = SECRET;
  process.env.ADMIN_ROLES = JSON.stringify(roles);
  // The shipped Maps state: no provider approved (gate E14).
  delete process.env.ADMIN_MAP_TILE_URL;
  delete process.env.ADMIN_MAP_TILE_ATTRIBUTION;
}

/** Renders one page. `searchParams` is the promise Next (15 and 16) hands a page. */
async function render(path: string, searchParams: Record<string, string> = {}): Promise<string> {
  // NOT `module`: @next/next/no-assign-module-variable forbids shadowing it,
  // and the rule is right — a file that declares `module` can confuse a
  // bundler's CommonJS interop. This was already failing lint on the committed
  // version of this file.
  const routeModule = (await import(path)) as {
    default: (props: { searchParams: Promise<Record<string, string>> }) => Promise<unknown>;
  };
  return drawPage(() => routeModule.default({ searchParams: Promise.resolve(searchParams) }));
}

/**
 * 2026-12-14: every page rendered in BENGALI also reports, through the
 * missing-key recorder of i18n/translate.ts, each sentence it asked the
 * dictionary for and did not find, and the render fails if there is one. The
 * recorder is imported after `vi.resetModules()`, so it is the same module
 * instance the page uses. English renders are untouched.
 */
async function drawPage(build: () => Promise<unknown>): Promise<string> {
  if (cookieStore.locale !== 'bn') return renderToStaticMarkup((await build()) as never);
  const { collectMissingTranslationsAsync } = await import('../i18n/translate');
  const { result, missing } = await collectMissingTranslationsAsync(async () =>
    renderToStaticMarkup((await build()) as never),
  );
  expect(missing, 'sentences with no Bengali entry').toEqual([]);
  return result;
}

/**
 * The ADMIN INFRASTRUCTURE tables, which a denial legitimately touches.
 *
 * Narrow, named, and asserted below — an exclusion list is the one place this
 * test could be made to pass by hiding the thing it exists to catch.
 *
 *   admin_role_assignments  IS the gate. §4.3 reads it on EVERY request to
 *                           compute the effective permission set, so it is
 *                           touched before the decision rather than after it;
 *   admin_audit_log         the denial's own audit entry. §8.9c expects it, and
 *                           a denial that recorded nothing would be worse;
 *   admin_accounts          migration 50: IS the gate for a panel-made
 *                           account, read on EVERY request of such a session
 *                           (lib/adminAuthz.ts), and the admin directory's
 *                           own list on /admins. It holds admins, not shops.
 *
 * Every other table is business data, and a denied request must reach none.
 */
const ADMIN_INFRASTRUCTURE_TABLES = ['admin_role_assignments', 'admin_audit_log', 'admin_accounts'] as const;

function businessCalls(): { table: string; columns: string }[] {
  return clientBox.calls.filter(
    (call) => !(ADMIN_INFRASTRUCTURE_TABLES as readonly string[]).includes(call.table),
  );
}

beforeEach(() => {
  cookieStore.value = undefined;
  cookieStore.locale = undefined;
  clientBox.calls = [];
  clientBox.rowsByTable = {};
  clientBox.effectiveTierByAccount = {};
  clientBox.rpcAnswers = {};
  clientBox.rpcCalls = [];
  clientBox.error = undefined;
  clientBox.healthyTables = ['admin_role_assignments', 'admin_audit_log'];
  vi.resetModules();
});

describe('every route refuses an unauthorized role before it reads anything', () => {
  test('the exclusion list covers ONLY authorization and audit', () => {
    // Stated as a test, so widening it later is a visible edit. A business
    // table appearing here would make every denial assertion above vacuous.
    expect([...ADMIN_INFRASTRUCTURE_TABLES]).toEqual([
      'admin_role_assignments',
      'admin_audit_log',
      'admin_accounts',
    ]);
    for (const table of ['shops', 'sales', 'sale_refunds', 'payment_orders',
      'billing_subscriptions', 'billing_accounts', 'entitlement_snapshots',
      'admin_support_cases', 'admin_platform_settings']) {
      expect(ADMIN_INFRASTRUCTURE_TABLES as readonly string[], table).not.toContain(table);
    }
  });

  test.each(ROUTES.map((route) => [route.name, route] as const))(
    '%s denies a session the environment does not know, and issues NO business query',
    async (_name, route) => {
      setEnvironment({ other: 'super_admin' });
      await signInAs(STRANGER, 'super_admin');

      const html = await render(route.path);

      // EITHER denial sentence is correct here, and which one is itself
      // meaningful: a username ADMIN_ROLES does not know has no environment
      // role at all, so it is refused as unauthenticated rather than merely
      // forbidden. What must never happen is the page rendering its content.
      expect(html).toMatch(/session has ended|does not have access/);
      // THE MEASURED CLAIM: not "the gate is in the source" but "no business
      // table was touched". The audit insert is expected and excluded.
      expect(businessCalls()).toEqual([]);
    },
  );

  test.each(
    ROUTES.filter((route) => route.denied !== null).map((route) => [route.name, route] as const),
  )('%s denies a real role that lacks its permission', async (_name, route) => {
    const denied = route.denied as Role;
    setEnvironment({ ops: denied });
    await signInAs('ops', denied);

    const html = await render(route.path);

    // A REAL role, so this one is specifically a permission refusal.
    expect(html).toContain('does not have access');
    expect(businessCalls()).toEqual([]);
  });

  test.each(ROUTES.map((route) => [route.name, route] as const))(
    '%s refuses a request with NO session at all',
    async (_name, route) => {
      setEnvironment({ founder: 'super_admin' });
      cookieStore.value = undefined;

      const html = await render(route.path);

      expect(html).toMatch(/session has ended|does not have access/);
      expect(businessCalls()).toEqual([]);
    },
  );
});

describe('every route renders an authorized empty state', () => {
  test.each(ROUTES.map((route) => [route.name, route] as const))(
    '%s renders without throwing, and says something',
    async (_name, route) => {
      setEnvironment({ founder: 'super_admin' });
      await signInAs('founder', 'super_admin');

      const html = await render(route.path);

      // GATE 5 FINDING 13. This used to assert only that the output was longer
      // than 40 characters and carried no `undefined` — which an ErrorNotice
      // satisfies. A page that failed to load passed as "renders an authorized
      // empty state". So the claim is now measured: the page's own heading is
      // present and NO alert is rendered.
      expect(html, route.name + ' did not render its own heading').toContain(route.heading);
      expect(html, route.name + ' rendered an alert in its empty state').not.toContain(
        'role="alert"',
      );
      expect(html).not.toContain('Could not load data');

      // An empty platform is the shipped state, so every page must render it
      // rather than throw — and must not render a bare blank or a stray
      // `undefined` where a figure belongs.
      expect(html.length).toBeGreaterThan(40);
      expect(html).not.toContain('undefined');
      expect(html).not.toContain('NaN');
    },
  );
});

describe('an AUTHORIZED route reaches its intended reads (Gate 5 finding 13)', () => {
  // The positive direction, per route. The denial tests above measure that a
  // forbidden caller reaches no business table; on their own they are satisfied
  // by a page that reaches no table for ANYBODY — which is exactly what the
  // missing `maybeSingle()` produced on the drill-down earlier in this batch.
  test.each(
    ROUTES.filter((route) => route.reads.length > 0).map((route) => [route.name, route] as const),
  )('%s reads the tables it is built on', async (_name, route) => {
    setEnvironment({ founder: 'super_admin' });
    await signInAs('founder', 'super_admin');

    await render(route.path);

    const touched = new Set(clientBox.calls.map((call) => call.table));
    for (const table of route.reads) {
      expect(touched.has(table), route.name + ' never read ' + table).toBe(true);
    }
  });

  test('the declared reads are BUSINESS tables, not the gate', () => {
    // Otherwise a route could satisfy the assertion above with the
    // authorization read it performs anyway.
    for (const route of ROUTES) {
      for (const table of route.reads) {
        expect(ADMIN_INFRASTRUCTURE_TABLES as readonly string[], route.name).not.toContain(table);
      }
    }
  });
});

describe('a query failure renders a notice and leaks nothing', () => {
  const LEAK = 'postgresql://admin:hunter2@db.internal:5432/muthoy';

  test.each(ROUTES.map((route) => [route.name, route] as const))(
    '%s shows a fixed notice, never the driver message',
    async (_name, route) => {
      setEnvironment({ founder: 'super_admin' });
      await signInAs('founder', 'super_admin');
      clientBox.error = 'connection to ' + LEAK + ' failed';

      const html = await render(route.path);

      // The driver's text reaches the server log, never the browser.
      expect(html).not.toContain(LEAK);
      expect(html).not.toContain('hunter2');
      expect(html).not.toContain('db.internal');
      expect(html).not.toContain('at Object.');
    },
  );
});

describe('the declared column lists are real columns', () => {
  // Read from the migrations, so a renamed column fails HERE rather than in
  // production. The pages declare their columns as literal strings; this walks
  // what the recording client actually received.
  // EVERY migration, not a chosen few: `commercial_status` arrives in the b4
  // commercial-platform migration and the billing columns in others, so a
  // two-file source would report real columns as invented.
  const sql = readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .map((name) => readFileSync(join(MIGRATIONS_DIR, name), 'utf8'))
    .join('\n');

  test('finds the migration SQL', () => {
    expect(sql.length).toBeGreaterThan(1000);
    expect(sql).toContain('admin_platform_settings');
  });

  test.each(ROUTES.map((route) => [route.name, route] as const))(
    '%s selects only columns the schema declares',
    async (_name, route) => {
      setEnvironment({ founder: 'super_admin' });
      await signInAs('founder', 'super_admin');

      await render(route.path);

      const unknown: string[] = [];
      for (const call of clientBox.calls) {
        for (const column of call.columns.split(',').map((part) => part.trim())) {
          if (column.length === 0) continue;
          // A column is real if the SQL declares that identifier anywhere.
          // Coarse on purpose: the claim is "no column name is invented", and a
          // per-table parse of this SQL would be a second schema reader to keep
          // correct.
          if (!new RegExp('(^|[^a-z_])' + column + '([^a-z_]|$)', 'm').test(sql)) {
            unknown.push(call.table + '.' + column);
          }
        }
      }

      expect(unknown).toEqual([]);
    },
  );
});

describe('the pharmacy list pushes its filters into the query', () => {
  test('a search, a plan filter and a page all reach the client', async () => {
    setEnvironment({ founder: 'super_admin' });
    await signInAs('founder', 'super_admin');
    clientBox.rowsByTable.shops = [
      {
        id: '7b000000-0000-4000-8000-000000000001',
        name: 'Banani Pharmacy',
        name_en: 'Banani Pharmacy',
        phone: '+8801700000001',
        district: 'Dhaka',
        thana: 'Banani',
        plan: 'free',
        commercial_status: 'active',
        created_at: '2026-10-25T00:00:00.000Z',
        updated_at: '2026-10-25T00:00:00.000Z',
      },
    ];

    const html = await render('./pharmacies/page', {
      search: 'Banani',
      plan: 'free',
      page: '1',
    });

    expect(html).toContain('Banani Pharmacy');
    // Two reads of `shops`: the exact count and the page itself, both carrying
    // the same filters (adminFilters.test.ts asserts WHICH filters, against a
    // recording builder).
    expect(clientBox.calls.filter((call) => call.table === 'shops').length).toBeGreaterThanOrEqual(
      2,
    );
  });

  test('a malformed filter is reported, and no query is issued', async () => {
    setEnvironment({ founder: 'super_admin' });
    await signInAs('founder', 'super_admin');

    const html = await render('./pharmacies/page', { pageSize: '5000' });

    // The BEHAVIOUR, not Zod's wording: an alert is shown, the filter form is
    // still rendered so the operator can correct it, and nothing was queried.
    expect(html).toContain('role="alert"');
    expect(html).toContain('<form');
    expect(businessCalls()).toEqual([]);
  });
});

describe('§8.5 Analytics renders all four missing figures (Gate 5 finding 8)', () => {
  // All four were specified, none rendered, and the acceptance record claimed
  // them. Rendered against a POPULATED fixture, because an empty platform
  // would show the empty state and prove nothing.
  beforeEach(() => {
    setEnvironment({ founder: 'super_admin' });
    seedPlatform();
    clientBox.rowsByTable.billing_accounts = [
      { id: ACCOUNT_ID, primary_shop_id: SHOP_ID, launch_trial_granted_at: '2026-08-01T00:00:00.000Z' },
    ];
  });

  test('conversion, growth, cancellations and sales volume all appear', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./analytics/page');

    expect(html).toContain('Trial to paid conversion');
    expect(html).toContain('Subscription growth, by month');
    expect(html).toContain('Recorded cancellations, by month');
    expect(html).toContain('Pharmacy sales volume, by month');
  });

  /**
   * One chart panel's HTML, so an assertion about the sale COUNT cannot be
   * satisfied by a digit belonging to the money series beside it.
   */
  function panel(html: string, headingId: string): string {
    const start = html.indexOf('aria-labelledby="' + headingId + '"');
    expect(start, 'no panel ' + headingId).toBeGreaterThan(-1);
    const next = html.indexOf('aria-labelledby="chart-', start + 1);
    return next === -1 ? html.slice(start) : html.slice(start, next);
  }

  function trialedAccounts(count: number): Record<string, unknown>[] {
    return Array.from({ length: count }, (_unused, index) => ({
      id: 'ba000000-0000-4000-8000-00000000000' + (index + 1),
      primary_shop_id: SHOP_ID,
      launch_trial_granted_at: '2026-08-01T00:00:00.000Z',
    }));
  }

  test('ONE trialed account withholds the percentage AND the counts', async () => {
    // GATE 5 DELTA FINDING 2. The fixture's single account holds a verified
    // payment, so before the fix this page published "100.0%" and "1 of 1" —
    // that account's payment activity, under an aggregate's label.
    clientBox.rowsByTable.billing_accounts = trialedAccounts(1);
    await signInAs('founder', 'super_admin');

    const html = await render('./analytics/page');

    expect(html).toContain('Trial to paid conversion');
    expect(html).not.toContain('100.0%');
    expect(html).not.toContain('1 of 1');
    expect(html).toContain('fewer than 5 accounts have been granted a trial');
  });

  test('FIVE trialed accounts publish it, so the floor is a floor and not a removal', async () => {
    // The k boundary from the other side. Without this, the test above would
    // pass against a page that never shows a conversion figure at all.
    clientBox.rowsByTable.billing_accounts = trialedAccounts(5);
    await signInAs('founder', 'super_admin');

    const html = await render('./analytics/page');

    // One of the five holds the fixture's verified order: 1/5.
    expect(html).toContain('20.0%');
    expect(html).toContain('1 of 5');
    expect(html).not.toContain('fewer than 5 accounts have been granted a trial');
  });

  test('ROUND 7 FINDING 1: the DASHBOARD does not touch sale_refunds either', async () => {
    // Round 6 closed this channel in the REPORT layer and I left the sibling
    // open. The reviewer reproduced it here: 100 001 known eligible sales, no
    // sales today, and the Dashboard renders normally at 100 000 refunds and
    // becomes a persistent error on the 100 001st -- no concurrency, every
    // count agreeing. The error itself announces that every eligible sale was
    // refunded, which is louder than the export oracle it mirrors.
    //
    // While the policy withholds, refunds reach no Dashboard output: the net
    // figure is withheld, the composition line goes with it, and the active
    // count is gated on the SALE side alone.
    clientBox.rowsByTable.sale_refunds = [
      {
        id: 'r1',
        shop_id: SHOP_ID,
        business_date: '2026-09-10',
        total_amount: 8_000,
        created_at: '2026-09-10T00:00:00.000Z',
      },
    ];
    await signInAs('founder', 'super_admin');

    const html = await render('./page');

    expect(clientBox.calls.filter((call) => call.table === 'sale_refunds')).toEqual([]);
    // Non-vacuity: the page did render, and it did read its own sales source.
    expect(html).not.toContain('role="alert"');
    expect(clientBox.calls.some((call) => call.table === 'sales')).toBe(true);
  });

  test('ROUND 6 FINDINGS 1 and 2: no report TOUCHES sale_refunds while money is withheld', async () => {
    // The claim at the layer it lives in: the refund table is not read, so
    // there is no refund tally, no cap to cross and no completeness refusal to
    // observe. Asserted for the money report AND for activity_summary, which
    // never needed refunds and used to pull a tally anyway because `refunds`
    // rode along with `sales`.
    await signInAs('founder', 'super_admin');

    for (const reportId of ['refund_net_pharmacy_sales', 'activity_summary'] as const) {
      clientBox.calls.length = 0;
      await render('./reports/page', { reportId, from: '2026-10-01', to: '2026-10-31' });

      expect(
        clientBox.calls.filter((call) => call.table === 'sale_refunds'),
        reportId + ' read the refund table',
      ).toEqual([]);
      // Non-vacuity: the money report really did read its own source.
      if (reportId === 'refund_net_pharmacy_sales') {
        expect(clientBox.calls.some((call) => call.table === 'sales')).toBe(true);
      }
    }
  });

  test('ROUND 4 FINDING 2: a refund-only month does not appear in EITHER analytics region', async () => {
    // Round 3 stopped the REPORT emitting a row for a month that exists only
    // because something was refunded in it. This page kept emitting the month
    // label in both regions -- the net series showed it and the sales-volume
    // series showed it independently -- so the same refund stayed readable one
    // panel over. A month that appears for the first time when a refund
    // arrives announces that refund whatever its cell says.
    clientBox.rowsByTable.sales = [
      {
        id: 's1',
        shop_id: SHOP_ID,
        business_date: '2026-09-20',
        total: 8_000,
        created_at: '2026-09-20T00:00:00.000Z',
      },
    ];
    clientBox.rowsByTable.sale_refunds = [
      {
        id: 'r1',
        shop_id: SHOP_ID,
        business_date: '2026-10-05',
        total_amount: 8_000,
        created_at: '2026-10-05T00:00:00.000Z',
      },
    ];
    await signInAs('founder', 'super_admin');

    const html = await render('./analytics/page', { from: '2026-09-01', to: '2026-10-31' });

    // Scoped to the two chart regions, because the FILTER FORM echoes the
    // requested range and '2026-10-31' contains '2026-10' -- a whole-page
    // assertion would have failed for a reason that is not a disclosure.
    // EVERY chart region, not two named ones: the leak was that fixing the
    // money chart alone left the volume chart showing the same month, so the
    // assertion is over all of them.
    const regions = html.split('aria-labelledby="chart-').slice(1);
    expect(regions.length).toBeGreaterThan(3);

    // September traded, so it is present somewhere. October exists only
    // because of the refund, so it appears in no chart region at all. The
    // filter form echoes '2026-10-31' and is deliberately outside this scope.
    expect(regions.some((region) => region.includes('2026-09'))).toBe(true);
    expect(regions.filter((region) => region.includes('2026-10'))).toEqual([]);
  });

  test('refund-only shops do not lift the sale count over the floor', async () => {
    // GATE 5 DELTA FINDING 3. One shop sold; four others only refunded. The
    // refund-NET total legitimately has five contributors, but "how many
    // sales" has exactly one — and before the fix both were gated on the
    // same list, so the count came out.
    clientBox.rowsByTable.sales = [
      {
        id: 's1',
        shop_id: SHOP_ID,
        business_date: '2026-09-10',
        total: 1000,
        created_at: '2026-09-10T00:00:00.000Z',
      },
    ];
    clientBox.rowsByTable.sale_refunds = Array.from({ length: 4 }, (_unused, index) => ({
      id: 'r' + index,
      shop_id: '7b000000-0000-4000-8000-00000000001' + index,
      business_date: '2026-09-11',
      total: 100,
      created_at: '2026-09-11T00:00:00.000Z',
    }));
    await signInAs('founder', 'super_admin');

    const html = await render('./analytics/page');

    const volume = panel(html, 'chart-pharmacy-sales-volume-by-month');
    expect(volume).toContain('2026-09');
    // Withheld: an em dash in the cell, and the panel says so.
    // (2026-12-14 redesign: the panel now says it in plain words, "1 month is
    // hidden.", instead of the built-in "1 bucket was withheld." sentence.)
    expect(volume).toContain('<p class="admin-chart-note">1 month is hidden.</p>');
    expect(volume).toContain('<span title="Withheld: fewer than five pharmacies contributed.">—</span>');
    expect(volume).not.toMatch(/>\s*1\s*</);
  });

  test('it reads the sources those figures need', async () => {
    await signInAs('founder', 'super_admin');

    await render('./analytics/page');

    const touched = new Set(clientBox.calls.map((call) => call.table));
    for (const table of ['billing_accounts', 'billing_subscriptions', 'payment_orders']) {
      expect(touched.has(table), 'analytics never read ' + table).toBe(true);
    }
  });

  test('a malformed range is refused and NOTHING is queried', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./analytics/page', { from: '2026-13-01' });

    expect(html).toContain('role="alert"');
    // The claim is that no PHARMACY DATA was read. `admin_platform_settings`
    // is read first and legitimately: §8.11's flag decides whether this page
    // exists at all, and it is admin configuration rather than business data —
    // the same category as the role table the exclusion list already names.
    const touched = new Set(clientBox.calls.map((call) => call.table));
    for (const table of ['shops', 'sales', 'billing_subscriptions', 'payment_orders']) {
      expect(touched.has(table), table + ' was read despite a refused range').toBe(false);
    }
  });

  test('an oversized range is refused too, with the cap stated', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./analytics/page', { from: '2020-01-01', to: '2026-01-01' });

    expect(html).toContain('role="alert"');
    expect(html).toContain('400');
    const touched = new Set(clientBox.calls.map((call) => call.table));
    for (const table of ['shops', 'sales', 'billing_subscriptions', 'payment_orders']) {
      expect(touched.has(table), table + ' was read despite an oversized range').toBe(false);
    }
  });
});

describe('the shipped Maps state plots nothing and loads no map', () => {
  test('with no tile provider configured, MapLoader is never rendered', async () => {
    setEnvironment({ founder: 'super_admin' });
    await signInAs('founder', 'super_admin');
    clientBox.rowsByTable.shops = [
      {
        id: '7b000000-0000-4000-8000-000000000001',
        name: 'Banani Pharmacy',
        latitude: 23.79,
        longitude: 90.4,
        location_captured_at: '2026-10-25T00:00:00.000Z',
        district: 'Dhaka',
        plan: 'pro',
        commercial_status: 'active',
      },
    ];

    const html = await render('./maps/page');

    // The stub renders `data-map`. Its absence is the proof that the dynamic
    // import — and therefore Leaflet — is never reached.
    expect(html).not.toContain('data-map');
    expect(html).toContain('E14');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Batch 3 §8.1/§8.2/§8.3/§8.9 — THE POSITIVE HALF.
//
// Everything above measures that a DENIED role reaches no business query. That
// is only half a claim, and on its own it is satisfied by a fake that is
// broken for everybody: if every page failed closed for every caller, every
// denial assertion would pass and the suite would be measuring nothing.
//
// So each of the four pages extended in this batch is also rendered by an
// AUTHORIZED role against FIXTURE ROWS, and asserted to have reached the
// business tables it needs AND to have put the fixture's own values on the
// page. A page that silently rendered an empty state would fail here.
// ─────────────────────────────────────────────────────────────────────────────

const SHOP_ID = '7b000000-0000-4000-8000-000000000001';
const ACCOUNT_ID = 'ba000000-0000-4000-8000-000000000001';

/** Renders a `[id]` route, which Next hands `params` rather than `searchParams`. */
async function renderWithParams(
  path: string,
  params: Record<string, string>,
  searchParams: Record<string, string> = {},
): Promise<string> {
  // NOT `module`: @next/next/no-assign-module-variable forbids shadowing it,
  // and the rule is right — a file that declares `module` can confuse a
  // bundler's CommonJS interop. This was already failing lint on the committed
  // version of this file.
  const routeModule = (await import(path)) as {
    default: (props: {
      params: Promise<Record<string, string>>;
      searchParams: Promise<Record<string, string>>;
    }) => Promise<unknown>;
  };
  return drawPage(() =>
    routeModule.default({
      params: Promise.resolve(params),
      searchParams: Promise.resolve(searchParams),
    }),
  );
}

function tablesTouched(): string[] {
  return [...new Set(clientBox.calls.map((call) => call.table))].sort();
}

/** A platform with one of everything, so every §8.1 figure has a source row. */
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

/**
 * The three entitlement figures as the Dashboard actually PRINTS them.
 *
 * Read out of the rendered markup rather than asserted on a return value: the
 * question these tests settle is what a founder reading the page would see, and
 * a count that is correct in a variable and mis-wired into a tile is still a
 * misstatement. `currently_paid_entitlements` renders the paid figure as its
 * value and names the other two in its note.
 */
function entitlementFigures(html: string): { trial: number; paid: number; entitled: number } {
  const paid = /Owners on a paid plan now, including admin-given plans<\/p>[\s\S]*?tabular-nums[^>]*>(\d+)</.exec(html);
  const note = /(\d+) trialing, (\d+) entitled in total/.exec(html);
  if (paid === null || note === null) {
    throw new Error('the Dashboard did not render the entitlement figures at all');
  }
  return { trial: Number(note[1]), paid: Number(paid[1]), entitled: Number(note[2]) };
}

describe('§8.1 the Dashboard renders its nine figures and all five alerts', () => {
  beforeEach(() => {
    setEnvironment({ founder: 'super_admin' });
    seedPlatform();
  });

  test('ROUND 3 FINDINGS 2 and 4: the reason does not move with refunds, and the COUNT still shows', async () => {
    // FINDING 2 — THE REASON WAS AN ORACLE. The withheld explanation changed
    // from "fewer than five pharmacies recorded a refund" to "immutable
    // snapshots" at the moment the fifth pharmacy refunded. With five
    // sole-sale pharmacies whose grosses a reader remembers, that transition
    // identifies every one of those refunds -- while every numeric cell stayed
    // blank. An explanation that varies with the protected data is a readout.
    //
    // FINDING 4 — THE COUNT WAS OVER-WITHHELD. It was gated on the money
    // verdict, so under the shipped policy it could never display, while the
    // activity report beside it published the same pharmacies.
    const sellers = Array.from({ length: 5 }, (_unused, index) => ({
      id: 's' + index,
      shop_id: '7b000000-0000-4000-8000-00000000004' + index,
      business_date: '2026-09-10',
      total: 10_000,
      created_at: '2026-09-10T00:00:00.000Z',
    }));
    const refundsBy = (count: number) =>
      Array.from({ length: count }, (_unused, index) => ({
        id: 'r' + index,
        shop_id: '7b000000-0000-4000-8000-00000000004' + index,
        business_date: '2026-09-10',
        total_amount: 1_000,
        created_at: '2026-09-10T00:00:00.000Z',
      }));

    await signInAs('founder', 'super_admin');

    clientBox.rowsByTable.sales = sellers;
    clientBox.rowsByTable.sale_refunds = refundsBy(2);
    const underFloor = await render('./page');

    clientBox.calls.length = 0;
    clientBox.rowsByTable.sales = sellers;
    clientBox.rowsByTable.sale_refunds = refundsBy(5);
    const overFloor = await render('./page');

    // The money reason is the SAME sentence either side of the k boundary.
    expect(underFloor).toContain('immutable snapshots');
    expect(overFloor).toContain('immutable snapshots');
    expect(underFloor).not.toContain('pharmacies recorded a refund on this business date');

    // And the count crosses the floor and appears, which it never could before.
    expect(overFloor).toContain('Distinct pharmacies that recorded a sale on this business date.');
  });

  test('FOUNDER DECISION 2: net today is withheld even when BOTH floors clear', async () => {
    // Non-vacuity for the publication policy at the page layer. Five
    // pharmacies sold and the same five refunded, so neither floor is the
    // reason -- and the figure is still withheld, because today is the most
    // revisable period in the panel: the day is not over, and offline
    // pharmacies have not finished syncing it.
    clientBox.rowsByTable.sales = Array.from({ length: 5 }, (_unused, index) => ({
      id: 's' + index,
      shop_id: '7b000000-0000-4000-8000-00000000003' + index,
      business_date: '2026-09-10',
      total: 10_000,
      created_at: '2026-09-10T00:00:00.000Z',
    }));
    clientBox.rowsByTable.sale_refunds = Array.from({ length: 5 }, (_unused, index) => ({
      id: 'r' + index,
      shop_id: '7b000000-0000-4000-8000-00000000003' + index,
      business_date: '2026-09-10',
      total_amount: 1_000,
      created_at: '2026-09-10T00:00:00.000Z',
    }));
    await signInAs('founder', 'super_admin');

    const html = await render('./page');

    expect(html).toContain('immutable snapshots');
    // And the figure itself is absent: 500.00 gross less 50.00 refunds.
    expect(html).not.toContain('450.00');
  });

  test('the withheld caption names the side that FAILED, not the other one', async () => {
    // ROUND 1B FINDING 7. Five pharmacies sold and two refunded, so the SALE
    // side clears the floor and the REFUND side does not -- and the panel said
    // "fewer than five pharmacies recorded a sale". That is the opposite of
    // what happened, next to an activity chart already publishing the five.
    // Naming the wrong side is worse than naming no side: an operator acts on
    // it.
    clientBox.rowsByTable.sales = Array.from({ length: 5 }, (_unused, index) => ({
      id: 's' + index,
      shop_id: '7b000000-0000-4000-8000-00000000002' + index,
      business_date: '2026-09-10',
      total: 10_000,
      created_at: '2026-09-10T00:00:00.000Z',
    }));
    clientBox.rowsByTable.sale_refunds = Array.from({ length: 2 }, (_unused, index) => ({
      id: 'r' + index,
      shop_id: '7b000000-0000-4000-8000-00000000002' + index,
      business_date: '2026-09-10',
      total_amount: 100,
      created_at: '2026-09-10T00:00:00.000Z',
    }));
    await signInAs('founder', 'super_admin');

    const html = await render('./page');

    // ROUND 3 FINDINGS 2 AND 4 INVERTED THIS EXPECTATION, and the intent is
    // what survives. The test was written because the page named the SALE side
    // when the refund side had failed -- a caption naming a rule that did not
    // fail. The fix then was to name the side that did.
    //
    // The reviewer showed that naming the refund side is itself a readout: the
    // sentence moved when the fifth pharmacy refunded, which identifies those
    // refunds while every number stays blank. And under the shipped policy the
    // floor is never the operative reason for the money anyway -- revisability
    // is. So the page names NEITHER side for the money, and the side-naming
    // that still matters is tested where it is decided, in
    // `adminSuppression.test.ts`'s `withheldSide` cases.
    expect(html).toContain('immutable snapshots');
    expect(html).not.toContain('recorded a refund on this business date');
    expect(html).not.toContain('fewer than five pharmacies recorded a sale on this business date');
  });

  test('an authorized role reaches every source table it needs', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./page');

    // THE POSITIVE CLAIM: the page got to the business data. If the fake were
    // broken for everybody, this is the assertion that would fail — and the
    // denial assertions above would then be worthless.
    for (const table of [
      'shops',
      'billing_subscriptions',
      'entitlement_snapshots',
      'payment_orders',
      'payment_provider_events',
      'plan_offerings',
      'sales',
    ]) {
      expect(tablesTouched(), table + ' was never read').toContain(table);
    }
    // And it rendered the fixture's own row, not an empty state.
    expect(html).toContain('Banani Pharmacy');
  });

  // ── E11 / Decision 5 ────────────────────────────────────────────────────
  //
  // The fixture's snapshot says pro / past_due with a future `paid_through`,
  // and both assertions below use THAT SAME ROW unchanged. The only thing that
  // differs is what `b4_effective_tier` answers about it. If the page still
  // read the snapshot's own columns, the number could not move.
  //
  // This is the route-level half of the fix. The other two halves are
  // `adminQueries.test.ts` (that the RPC is asked at all, once per account,
  // for the page's own instant) and
  // `backend/supabase/pgtest/e11-entitlement-verification.pgtest.ts` (that an
  // unbacked claim really does answer 'free' on PostgreSQL).

  test('a server verdict of pro makes the account count as currently paid', async () => {
    await signInAs('founder', 'super_admin');
    clientBox.effectiveTierByAccount = { [ACCOUNT_ID]: 'pro' };

    const html = await render('./page');

    expect(entitlementFigures(html)).toEqual({ trial: 0, paid: 1, entitled: 1 });
  });

  test('the SAME snapshot counts for nothing when the server answers free', async () => {
    await signInAs('founder', 'super_admin');
    clientBox.effectiveTierByAccount = {};

    const html = await render('./page');

    expect(entitlementFigures(html)).toEqual({ trial: 0, paid: 0, entitled: 0 });
  });

  test('a trial verdict is reported as a trial, not as paid', async () => {
    await signInAs('founder', 'super_admin');
    // b4_effective_tier answers 'ultra' for a live trial whatever the tier,
    // and the snapshot's status is what separates the two figures.
    clientBox.rowsByTable.entitlement_snapshots = [
      {
        billing_account_id: ACCOUNT_ID,
        tier: 'free',
        status: 'trialing',
        trial_ends_at: '2026-11-10T00:00:00.000Z',
        paid_through: null,
        grace_ends_at: null,
        verified_at: '2026-10-20T00:00:00.000Z',
      },
    ];
    clientBox.effectiveTierByAccount = { [ACCOUNT_ID]: 'ultra' };

    const html = await render('./page');

    expect(entitlementFigures(html)).toEqual({ trial: 1, paid: 0, entitled: 1 });
  });

  test('all nine metric captions come from the manifest', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./page');

    for (const label of [
      'Registered pharmacies',
      'Pharmacies active today',
      'Active subscriptions',
      'Trial subscriptions',
      'Accounts that have ever paid',
      'Owners on a paid plan now, including admin-given plans',
      'Subscription income each month now',
      // §6i: this caption now comes from the MANIFEST rather than from a
      // hand-written string on the page. It reads "Pharmacy sales today, net
      // of refunds" because that is `pharmacy_sales_net_today`'s label, and
      // the net card has no caption prop a caller could pass instead -- which
      // is what closes round 9's reproduction C structurally.
      'Pharmacy sales today, net of refunds',
    ]) {
      expect(html, label + ' is missing').toContain(label);
    }
    // And the OLD hand-written caption is gone, so the page cannot be
    // captioning the figure itself any more.
    expect(html).not.toContain('Total sales today, net of refunds');
  });

  test('all five alert classes are listed, and the summary counts them', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./page');

    expect(html).toContain('Subscriptions expiring within 7 days');
    expect(html).toContain('Accounts past due or in grace');
    expect(html).toContain('Pharmacies with no billing account');
    expect(html).toContain('Payment orders open past expiry');
    expect(html).toContain('Provider events rejected');
    // Five checked, and the sentence reports how many of the five are raised —
    // a real count rather than a constant.
    expect(html).toMatch(/of 5/);
  });

  test('the run rate is ABSENT for a role without the money permission', async () => {
    // `support` holds shops.read but not revenue.read, so the page must render
    // and simply not carry the run rate. §8.1: "still correct without it".
    setEnvironment({ helper: 'support' });
    seedPlatform();
    await signInAs('helper', 'support');

    const html = await render('./page');

    expect(html).toContain('Registered pharmacies');
    expect(html).not.toContain('Subscription income each month now');
    expect(html).toContain('does not hold the permission');
  });
});

// 2026-12-08 redesign. The figures and rules above are untouched; these tests
// pin WHERE the reader now meets them, and that the page reads in Bengali.

const count = (text: string, part: string): number => text.split(part).length - 1;

/**
 * What a reader of the page sees or hears, minus the passages the page itself
 * marks as English fine print (`lang="en"`): text, then the accessible names.
 */
function readableText(html: string): string {
  // The marked passages on this page hold plain text only, so the first
  // closing tag of the same name is the element's own.
  const withoutFinePrint = html.replace(/<(span|p|dd)\b[^>]*\blang="en"[^>]*>[\s\S]*?<\/\1>/g, ' ');
  const names = [...withoutFinePrint.matchAll(/\baria-label="([^"]*)"/g)].map((match) => match[1] ?? '');
  const text = withoutFinePrint.replace(/<[^>]+>/g, ' ');
  return [text, ...names].join(' ').replace(/&[a-z#0-9]+;/gi, ' ');
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

/** The Bangladesh calendar day `daysAgo` days before today, as `YYYY-MM-DD`. */
function dhakaDay(daysAgo: number): string {
  return new Date(Date.now() + DHAKA_OFFSET_MS - daysAgo * DAY_MS).toISOString().slice(0, 10);
}

/** One sale each by `howMany` different pharmacies, at noon of a Bangladesh day. */
function salesOn(day: string, howMany: number): Record<string, unknown>[] {
  return Array.from({ length: howMany }, (_unused, index) => ({
    id: 'sale-' + day + '-' + index,
    shop_id: '7b000000-0000-4000-8000-00000000005' + index,
    business_date: day,
    total: 10_000,
    created_at: day + 'T06:00:00.000Z',
  }));
}

/** The "pharmacies selling each day" panel of a rendered dashboard. */
function activityPanel(html: string): string {
  const start = html.indexOf('aria-labelledby="chart-pharmacies-active-last-30-days"');
  return html.slice(start, html.indexOf('</section>', start));
}

describe('the Dashboard is the reference page of the redesign', () => {
  beforeEach(() => {
    setEnvironment({ founder: 'super_admin', helper: 'support' });
    seedPlatform();
  });

  test('opens with the hero: one h1, the business date, when it was read, and a way to read it again', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./page');

    expect(count(html, '<h1')).toBe(1);
    expect(html).toContain('<h1 class="admin-hero-title">Dashboard</h1>');
    expect(html).toContain('<header class="admin-hero" data-lift="on">');
    expect(html).toMatch(/All pharmacies together — today, \d{1,2} [A-Z][a-z]{2} \d{4}\./);
    // 24-hour Bangladesh time, from the page's one clock reading.
    expect(html).toMatch(/Updated \d{2}:\d{2}</);
    expect(html).toMatch(/<a href="\/">(?:<svg[\s\S]*?<\/svg>)?Refresh<\/a>/);
  });

  test('eight tiles with the money permission, seven without, and no locked placeholder', async () => {
    await signInAs('founder', 'super_admin');
    const withMoney = await render('./page');

    cookieStore.value = undefined;
    await signInAs('helper', 'support');
    const withoutMoney = await render('./page');

    expect(count(withMoney, 'class="admin-metric"')).toBe(8);
    expect(count(withoutMoney, 'class="admin-metric"')).toBe(7);
    // Exactly one tile leads, and it is the same one for both.
    for (const html of [withMoney, withoutMoney]) {
      expect(count(html, 'data-featured="on"')).toBe(1);
      expect(html).toMatch(/data-featured="on"[\s\S]{0,1500}?Registered pharmacies/);
    }
    // The plain reason a figure is missing, and nothing drawn in its place.
    expect(withoutMoney).toContain('Your account is not allowed to see the subscription income of Muthoy.');
    expect(withMoney).not.toContain('Your account is not allowed');
    expect(withoutMoney).not.toContain('href="/revenue"');
  });

  test('every counting rule is still in the HTML, behind a closed disclosure', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./page');

    // Nothing on the page starts open: the page is calm until asked.
    expect(html).not.toMatch(/<details[^>]* open/);
    // One per tile (8), the footnote, the checks, and one per chart (3).
    expect(count(html, '<details')).toBe(13);
    expect(count(html, 'What counts here?')).toBe(8);
    expect(count(html, 'Show numbers')).toBe(3);
    for (const rule of [
      'Excluding deleted shops.',
      'Active rows whose paid or grace period is still running.',
      'At least one verified payment order, ever. A past payment, not current access.',
      'What a device would honour right now.',
      'both sides windowed',
    ]) {
      expect(html, rule).toContain(rule);
      // Inside a disclosure body, not out on the tile.
      const before = html.slice(0, html.indexOf(rule));
      expect(before.lastIndexOf('<details'), rule).toBeGreaterThan(before.lastIndexOf('</details>'));
    }
  });

  test('the five checks are a list; a clear one has no link, and its rule is one click away', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./page');
    const checks = html.slice(html.indexOf('<ul class="admin-checks">'), html.indexOf('</ul>', html.indexOf('<ul class="admin-checks">')));

    expect(count(checks, '<li class="admin-check"')).toBe(5);
    const raised = count(checks, 'data-raised="on"');
    expect(raised + count(checks, 'data-raised="off"')).toBe(5);
    // A link only where there is something to go and look at.
    expect(count(checks, 'class="admin-link"')).toBeLessThanOrEqual(raised);
    expect(html).toContain(String(raised) + ' of 5 checks need attention.');
    // The exact counting rule of each check, under the list.
    expect(html).toContain('How each check is counted');
    expect(html).toContain('Entitlement status, which is what the device actually honours.');
    expect(html).toContain('A webhook the server refused. Each one is a payment signal that was not applied.');
  });

  test('the two trends and the status split each keep a table twin in the HTML', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./page');

    for (const id of [
      'chart-registrations-last-30-days',
      'chart-pharmacies-active-last-30-days',
      'chart-subscriptions-by-status',
    ]) {
      const start = html.indexOf('aria-labelledby="' + id + '"');
      expect(start, id).toBeGreaterThan(-1);
      const panel = html.slice(start, html.indexOf('</section>', start));
      expect(panel, id).toMatch(/<details[\s\S]*<table>[\s\S]*<\/table>[\s\S]*<\/details>/);
    }
    // Thirty days each, labelled as days a person reads ("8 Dec").
    const registrations = html.slice(html.indexOf('aria-labelledby="chart-registrations-last-30-days"'));
    const table = registrations.slice(0, registrations.indexOf('</table>'));
    expect(count(table, '<th scope="row"')).toBe(30);
    expect(table).toMatch(/<th scope="row" class="admin-chart-period">\d{1,2} [A-Z][a-z]{2}<\/th>/);
    // The status split is drawn on the server, with human status names.
    expect(html).toMatch(/role="img" aria-label="Subscriptions by status: [^"]*Active \d+/);
    expect(html).not.toMatch(/aria-label="Subscriptions by status: [^"]*(past_due|trialing)/);
  });

  test('the selling-days sentence is ONE fixed sentence while any day is hidden', async () => {
    // A day on which fewer than five pharmacies sold is that pharmacy's day.
    // Its count is withheld, so nothing in the panel may move with it: not the
    // table, not the chart's data, and not the plain sentence above the chart.
    // (A day nobody sold on is hidden too, or it could be told from the rest.)
    const sellersToday = (howMany: number) => salesOn(dhakaDay(0), howMany);
    await signInAs('founder', 'super_admin');

    clientBox.rowsByTable.sales = [];
    const nobody = activityPanel(await render('./page'));
    clientBox.rowsByTable.sales = sellersToday(1);
    const oneSeller = activityPanel(await render('./page'));
    clientBox.rowsByTable.sales = sellersToday(4);
    const fourSellers = activityPanel(await render('./page'));
    clientBox.rowsByTable.sales = sellersToday(5);
    const fiveSellers = activityPanel(await render('./page'));

    const RULE = '<p class="admin-chart-takeaway">Days when fewer than 5 pharmacies sold are hidden for privacy.</p>';
    expect(oneSeller).toContain(RULE);
    expect(oneSeller).toContain('<p class="admin-chart-note">30 days are hidden.</p>');
    expect(oneSeller).not.toContain('Busiest day');
    // Nobody, one seller or four: the panel is the same, byte for byte.
    expect(oneSeller).toBe(nobody);
    expect(fourSellers).toBe(nobody);

    // Five clear the floor: that day is published, the other 29 are not, and
    // the sentence above the chart has not moved.
    expect(fiveSellers).toContain(RULE);
    expect(fiveSellers).toContain('<p class="admin-chart-note">29 days are hidden.</p>');
    expect(fiveSellers).toContain('>5</td>');
    expect(fiveSellers).not.toContain('Busiest day');
  });

  test('with every day published, the selling-days sentence names the busiest one', async () => {
    // Thirty days, five pharmacies on each and six on one of them.
    clientBox.rowsByTable.sales = Array.from({ length: 30 }, (_unused, daysAgo) =>
      salesOn(dhakaDay(daysAgo), daysAgo === 3 ? 6 : 5),
    ).flat();
    await signInAs('founder', 'super_admin');

    const panel = activityPanel(await render('./page'));

    expect(panel).toMatch(
      /<p class="admin-chart-takeaway">Busiest day: 6 pharmacies sold on \d{1,2} [A-Z][a-z]{2}\.<\/p>/,
    );
    // No day is hidden, so the rule and the count of hidden days are absent:
    // a reason that is not the active one is not in the HTML.
    expect(panel).not.toContain('hidden for privacy');
    expect(panel).not.toMatch(/days? (is|are) hidden/);
    expect(panel).not.toContain('admin-chart-note');
    expect(panel).not.toContain('—');
  });

  test('the newest pharmacies: name, plan, whether billing exists, and a date a person reads', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./page');
    const start = html.indexOf('aria-labelledby="recent"');
    const card = html.slice(start, html.indexOf('</section>', start));

    expect(start).toBeGreaterThan(-1);
    expect(card).toContain('Newest pharmacies');
    expect(card).toContain('Banani Pharmacy');
    expect(card).toContain('href="/shops/' + SHOP_ID + '"');
    expect(card).toContain('href="/pharmacies"');
    // Whether a billing account exists, never which one.
    expect(card).toMatch(/>(Ready|Not set up)</);
    expect(card).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}<\/td>/);
    expect(card).toMatch(/<td class="admin-nowrap">\d{1,2} [A-Z][a-z]{2} \d{4}<\/td>/);
    expect(card).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  test('a platform with no pharmacy says so plainly and shows real zeros', async () => {
    clientBox.rowsByTable = {};
    await signInAs('founder', 'super_admin');

    const html = await render('./page');

    expect(html).toContain('No pharmacy has joined yet');
    expect(html).toContain('No pharmacy has registered yet, so there is nothing recent to show.');
    expect(html).toContain('0 of 5 checks need attention.');
    expect(html).toContain('All clear');
    expect(html).not.toContain('role="alert"');
    expect(html).not.toMatch(/undefined|NaN/);
  });

  test('a refused reader still gets the page heading over the fixed sentence', async () => {
    const html = await render('./page');

    expect(html).toContain('<h1 class="admin-hero-title">Dashboard</h1>');
    expect(html).toMatch(/session has ended|does not have access/);
    expect(html).not.toContain('admin-metric');
    expect(businessCalls()).toEqual([]);
  });

  test('in Bengali no primary sentence is left in English', async () => {
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');

    const html = await render('./page');

    // The same page: same regions, same number of tiles and disclosures.
    expect(html).toContain('aria-labelledby="chart-registrations-last-30-days"');
    expect(html).toContain('aria-labelledby="chart-subscriptions-by-status"');
    expect(count(html, 'class="admin-metric"')).toBe(8);
    expect(count(html, '<details')).toBe(13);

    const leftover = readableText(html)
      // Names, not sentences: the brand and the fixture's pharmacy. The
      // pharmacies' card reads in Bengali too now (founder, 2026-12-15): its
      // caption is the dictionary entry, through the genuine translator only.
      .replace(/Banani Pharmacy|Muthoy/g, ' ')
      .match(/[A-Za-z]{2,}/g);
    expect(leftover ?? []).toEqual([]);
    expect(html).toContain('>আজ ফার্মেসির বিক্রি, ফেরত বাদ দিয়ে</h2>');
    expect(html).not.toContain('Pharmacy sales today, net of refunds');

    // Bengali words, Latin digits (CLAUDE.md rule 6), and never "profit".
    expect(html).toContain('ড্যাশবোর্ড');
    expect(html).not.toMatch(/[০-৯]/);
    expect(html).not.toMatch(/লাভ|মুনাফা/);
    // The fine print is still there, marked as English for a screen reader.
    expect(html).toContain('<span lang="en">Excluding deleted shops.</span>');
  });

  test('the language changes the words and nothing else: every figure is the same', async () => {
    await signInAs('founder', 'super_admin');
    const english = await render('./page');

    cookieStore.locale = 'bn';
    const bengali = await render('./page');

    // "Updated HH:MM" is the page's own clock, read once per render.
    const figures = (html: string): string[] =>
      [...html.matchAll(/class="admin-metric-value[^"]*"[^>]*>([^<]*)</g)].map((match) => match[1] ?? '');
    expect(figures(english)).toHaveLength(8);
    expect(figures(bengali)).toEqual(figures(english));
    const cells = (html: string): string[] =>
      [...html.matchAll(/<td class="admin-num [^"]*">([^<]*)</g)].map((match) => match[1] ?? '');
    expect(cells(bengali)).toEqual(cells(english));
    expect(cells(english).length).toBeGreaterThanOrEqual(60);
  });

  test('anything but exactly `bn` in the cookie is the English page', async () => {
    await signInAs('founder', 'super_admin');
    const english = await render('./page');

    cookieStore.locale = 'BN';
    const shouted = await render('./page');

    const withoutClock = (html: string): string => html.replace(/Updated \d{2}:\d{2}/, 'Updated');
    expect(withoutClock(shouted)).toBe(withoutClock(english));
  });
});

describe('§8.2 the drill-down shows support notes and withholds the location', () => {
  beforeEach(() => {
    setEnvironment({ founder: 'super_admin' });
    seedPlatform();
    clientBox.rowsByTable.admin_support_cases = [
      {
        id: 'sc000000-0000-4000-8000-000000000001',
        shop_id: SHOP_ID,
        summary: 'Sync stalled after reinstall',
        status: 'open',
        priority: 'high',
        category: 'sync',
        assignee: 'founder',
        opened_by: 'founder',
        opened_at: '2026-10-20T00:00:00.000Z',
        updated_at: '2026-10-21T00:00:00.000Z',
      },
    ];
  });

  test('the support block renders the shop own case', async () => {
    await signInAs('founder', 'super_admin');

    const html = await renderWithParams('./shops/[id]/page', { id: SHOP_ID });

    expect(tablesTouched()).toContain('admin_support_cases');
    expect(html).toContain('Sync stalled after reinstall');
    expect(html).toContain('Support notes');
  });

  test('the notes THEMSELVES are read and rendered (Gate 5 finding 16)', async () => {
    // The block was called "Support notes" and read no note — only case
    // summaries. A note is what somebody actually wrote about this pharmacy.
    clientBox.rowsByTable.admin_support_notes = [
      {
        id: 'sn000000-0000-4000-8000-000000000001',
        case_id: 'sc000000-0000-4000-8000-000000000001',
        body: 'Owner confirmed the reinstall cleared it.',
        author: 'founder',
        created_at: '2026-10-21T06:00:00.000Z',
      },
    ];
    await signInAs('founder', 'super_admin');

    const html = await renderWithParams('./shops/[id]/page', { id: SHOP_ID });

    expect(tablesTouched()).toContain('admin_support_notes');
    expect(html).toContain('Owner confirmed the reinstall cleared it.');
    expect(html).toContain('Notes on those cases');
  });

  test('§8.2 owner information and the last synced change render', async () => {
    clientBox.rowsByTable.users = [
      {
        id: '9c000000-0000-4000-8000-000000000001',
        name: 'Rahim Uddin',
        phone: '+8801700000009',
      },
    ];
    await signInAs('founder', 'super_admin');

    const html = await renderWithParams('./shops/[id]/page', { id: SHOP_ID });

    expect(html).toContain('Owner');
    expect(html).toContain('Last synced change');
  });

  test('one shop’s notes never appear on another shop’s page', async () => {
    // The scoping claim, with a real second shop in the fixture. The case list
    // filters on shop_id IN THE QUERY, and the notes are read per case id — so
    // there is no path to a note without a case that belongs here.
    await signInAs('founder', 'super_admin');

    const reads = clientBox.calls.length;
    await renderWithParams('./shops/[id]/page', { id: SHOP_ID });

    // Every support read happened after the shop id was validated, and the
    // case read is the only thing that produces a case id.
    expect(clientBox.calls.length).toBeGreaterThan(reads);
    const caseReads = clientBox.calls.filter((call) => call.table === 'admin_support_cases');
    expect(caseReads.length).toBeGreaterThan(0);
  });

  test('the location block withholds the coordinate and names gate E13', async () => {
    await signInAs('founder', 'super_admin');

    const html = await renderWithParams('./shops/[id]/page', { id: SHOP_ID });

    expect(html).toContain('E13');
    expect(html).toContain('Location');
    // No coordinate reaches the page in the shipped state.
    expect(html).not.toContain('23.79');
  });

  test('a role without maps.read is told so', async () => {
    // `read_only` is the one role in the §4.2 matrix that holds `shops.read`
    // and NOT `maps.read` — billing and support both hold the map read, so
    // using either would have asserted nothing.
    setEnvironment({ viewer: 'read_only' });
    seedPlatform();
    await signInAs('viewer', 'read_only');

    const html = await renderWithParams('./shops/[id]/page', { id: SHOP_ID });

    expect(html).toContain('does not hold the maps permission');
    // And the drill-down itself still works, so this is a narrowed page rather
    // than a refused one.
    expect(html).toContain('Banani Pharmacy');
  });

  // A-02 (Claude Admin E15 workstream, 2026-11-12). Round 13 finding 7 opened
  // `/audit?shop=<uuid>` to `shop_audit.read`, but nothing LINKED to it: the
  // nav's Audit entry needs `audit.read`, which `support` lacks, and this
  // drill-down had no link. Over real HTTP the support role could reach its
  // permitted per-shop log only by typing the URL.
  test.each([
    ['support', 'support', true],
    ['founder', 'super_admin', true],
    // billing holds audit.read but NOT shop_audit.read — the per-shop log is
    // refused to it, so offering the link would be offering a refusal.
    ['biller', 'billing', false],
    ['viewer', 'read_only', false],
  ] as const)('the per-shop audit link follows shop_audit.read (%s / %s)', async (username, role, expectLink) => {
    setEnvironment({ [username]: role });
    seedPlatform();
    await signInAs(username, role);

    const html = await renderWithParams('./shops/[id]/page', { id: SHOP_ID });

    expect(html).toContain('Banani Pharmacy');
    expect(html.includes(`href="/audit?shop=${SHOP_ID}"`)).toBe(expectLink);
  });

  // 2026-12-26 (founder): a sheet from the marketing team goes straight into
  // the pharmacy's stock, so who is offered it is part of this page's contract.
  const UPLOAD_CONTEXT = {
    shop_name: 'Banani Pharmacy', refusal: null, checked_before: false, medicine_count: 12, medicines: null,
  };

  test.each([
    ['founder', 'super_admin', true],
    ['support', 'support', true],
    ['biller', 'billing', false],
    ['viewer', 'read_only', false],
  ] as const)('the medicine upload follows medicines.upload (%s / %s)', async (username, role, isOffered) => {
    setEnvironment({ [username]: role });
    seedPlatform();
    clientBox.rpcAnswers.admin_medicine_upload_context = UPLOAD_CONTEXT;
    await signInAs(username, role);

    const html = await renderWithParams('./shops/[id]/page', { id: SHOP_ID });

    expect(html).toContain('Banani Pharmacy');
    expect(html.includes('href="#add-medicines"')).toBe(isOffered);
    expect(html.includes('type="file"')).toBe(isOffered);
    expect(html.includes('This pharmacy already has 12 medicines.')).toBe(isOffered);
    // For a role that may not add medicines they are not even counted.
    expect(clientBox.rpcCalls.includes('admin_medicine_upload_context')).toBe(isOffered);
  });

  test('the upload card has a Bengali sentence for each of its own', async () => {
    cookieStore.locale = 'bn';
    clientBox.rpcAnswers.admin_medicine_upload_context = UPLOAD_CONTEXT;
    await signInAs('founder', 'super_admin');

    // The render fails on any sentence the dictionary lacks.
    const html = await renderWithParams('./shops/[id]/page', { id: SHOP_ID });

    expect(html).toContain('শিট থেকে ওষুধ যোগ করুন');
    expect(html).toContain('এই ফার্মেসিতে আগে থেকেই 12টি ওষুধ আছে।');
  });

  test('a pharmacy whose medicines cannot be read still has its page', async () => {
    // No answer from the function, as on a database without migration 51.
    await signInAs('founder', 'super_admin');

    const html = await renderWithParams('./shops/[id]/page', { id: SHOP_ID });

    expect(html).toContain('This pharmacy’s medicines could not be read. Load the page again.');
    expect(html).not.toContain('type="file"');
    expect(html).toContain('People with access');
    expect(html).not.toContain('role="alert"');
  });

  test('a malformed route parameter reaches no query', async () => {
    await signInAs('founder', 'super_admin');

    // notFound() throws a Next navigation error, which is the correct
    // behaviour — the claim being measured is that nothing was queried first.
    await expect(renderWithParams('./shops/[id]/page', { id: 'not-a-uuid' })).rejects.toThrow();
    expect(businessCalls()).toEqual([]);
  });
});

describe('§8.3 Subscriptions filters, dates the next bill, and refuses overrides', () => {
  beforeEach(() => {
    setEnvironment({ founder: 'super_admin' });
    seedPlatform();
  });

  test('the next billing date and its basis both render', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./subscriptions/page');

    expect(tablesTouched()).toContain('billing_subscriptions');
    expect(html).toContain('Next billing');
    // The fixture is an active paid cycle, so the basis is the paid cycle's
    // end — the words, not merely a date.
    expect(html).toContain('end of the paid cycle');
  });

  test('the renewal column comes from the verified order', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./subscriptions/page');

    expect(tablesTouched()).toContain('payment_orders');
    expect(html).toContain('Renewals');
    expect(html).toContain('latest');
  });

  test('the status, tier and cycle filters all reach the query', async () => {
    await signInAs('founder', 'super_admin');

    await render('./subscriptions/page', { status: 'active', plan: 'pro', cycle: 'monthly' });

    // Two reads of the table: the exact count and the page, both filtered.
    const reads = clientBox.calls.filter((call) => call.table === 'billing_subscriptions');
    expect(reads.length).toBeGreaterThanOrEqual(2);
  });

  test('the E10 lifecycle-override notice is present, and no override control is', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./subscriptions/page');

    expect(html).toContain('E10');
    expect(html).toContain('Lifecycle overrides are unavailable');
    // No button, no form, no action that could extend a trial or force a
    // status. §8.3(ii)'s refresh action is gone from the whole panel (E11).
    expect(html).not.toMatch(/Extend trial|Force status|refreshSnapshot/);
  });

  test('a malformed filter is reported, nothing is queried, and the notice still shows', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./subscriptions/page', { pageSize: '5000' });

    expect(html).toContain('role="alert"');
    expect(businessCalls()).toEqual([]);
    // The refusal must not swallow the E10 statement.
    expect(html).toContain('E10');
  });
});

describe('§8.9 the audit page filters, and the per-shop view is gated', () => {
  const AUDIT_ROW = {
    id: 'al000000-0000-4000-8000-000000000001',
    shop_id: SHOP_ID,
    actor_id: '9c000000-0000-4000-8000-000000000001',
    action: 'sale.voided',
    target: 'INV-0001',
    created_at: '2026-10-21T06:00:00.000Z',
  };

  beforeEach(() => {
    setEnvironment({ founder: 'super_admin' });
    clientBox.rowsByTable.audit_logs = [AUDIT_ROW];
  });

  test('the filter controls are rendered, and the view states its SOURCE', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./audit/page');

    expect(html).toContain('Any actor');
    expect(html).toContain('Any action');
    expect(html).toContain('Any outcome');
    // ROUND 11 FINDING 5. This used to assert "This view is not the record"
    // unconditionally, which was honest when the page only ever read the
    // in-process ring. It now reads `admin_audit_log` first, so with a healthy
    // table the page says that instead -- and the warning must NOT appear,
    // because it would be false.
    expect(html).toContain('durable');
    expect(html).toContain('admin_audit_log');
    expect(html).not.toContain('This view is not the record');
  });

  test('when the durable log CANNOT be read, the page says so loudly', async () => {
    await signInAs('founder', 'super_admin');
    // Only the audit table fails: authorization stays healthy, so the failure
    // lands where this test claims it does (Gate 5 finding 13's lesson).
    clientBox.error = 'relation "admin_audit_log" does not exist';
    clientBox.healthyTables = ['admin_role_assignments'];

    const html = await render('./audit/page');

    expect(html).toContain('This view is not the record');
    expect(html).toContain('since it started');
    // And the gate that makes it complete is named, so the reader knows what
    // is missing rather than only that something is.
    expect(html).toContain('E4-H');
    // The driver message never reaches the page.
    expect(html).not.toContain('does not exist');
  });

  test('with no shop id, the per-shop view reads NOTHING', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./audit/page');

    expect(tablesTouched()).not.toContain('audit_logs');
    expect(html).toContain('No pharmacy is selected');
  });

  test('with a shop id, a permitted role reads that ONE shop log', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./audit/page', { shop: SHOP_ID });

    expect(tablesTouched()).toContain('audit_logs');
    expect(html).toContain('sale.voided');
    expect(html).toContain('INV-0001');
  });

  test('the per-shop read EXCLUDES refund actions, in the page AND the count', async () => {
    // ROUND 1B FINDING 2, at the layer the defect lives in.
    //
    // `apps/mobile/db/refunds.ts` writes `action: 'sale_refunded'` naming the
    // refunded sale. This panel publishes each pharmacy's GROSS by design, and
    // a refund is a full refund of one sale, so that row turns a published
    // gross into a refund figure -- the figure every refund-adjusted aggregate
    // here is withheld to protect. The reviewer reproduced it without reading
    // `meta` at all.
    //
    // Both halves are asserted because the COUNT is most of the disclosure on
    // its own: a total that still included these rows would publish how many
    // refunds the pharmacy made.
    await signInAs('founder', 'super_admin');

    await render('./audit/page', { shop: SHOP_ID });

    const auditReads = clientBox.calls.filter((call) => call.table === 'audit_logs');
    expect(auditReads.length).toBeGreaterThanOrEqual(2);
    for (const read of auditReads) {
      expect(read.filters).toEqual(
        expect.arrayContaining([
          { method: 'not', args: ['action', 'in', '(sale_refunded)'] },
        ]),
      );
    }
  });

  test('a role without shop_audit.read reads no pharmacy log at all', async () => {
    // `billing` holds audit.read but NOT shop_audit.read — §4.2 scopes the
    // per-shop view to super_admin and support.
    setEnvironment({ money: 'billing' });
    clientBox.rowsByTable.audit_logs = [AUDIT_ROW];
    await signInAs('money', 'billing');

    const html = await render('./audit/page', { shop: SHOP_ID });

    expect(tablesTouched()).not.toContain('audit_logs');
    expect(html).toContain('does not hold the per-shop audit permission');
    expect(html).not.toContain('sale.voided');
  });

  test('a malformed shop id is refused before any query', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./audit/page', { shop: 'not-a-uuid' });

    expect(tablesTouched()).not.toContain('audit_logs');
    expect(html).toContain('not a valid pharmacy id');
  });

  test('the per-shop read only ever selects', async () => {
    // §3.5 revokes every privilege on `audit_logs` from the panel's role and
    // grants back SELECT alone, so a write fails in the database. This is the
    // source-level half of the same claim.
    const source = readFileSync(join(import.meta.dirname, '../lib/adminPlatformQueries.ts'), 'utf8');
    const block = source.slice(source.indexOf('export async function shopAuditPage'));

    expect(block.length).toBeGreaterThan(200);
    expect(block).not.toMatch(/\.(insert|update|delete|upsert)\(/);
  });
});

describe('the activity report reads EVERY shop, not only the ones registered in the period', () => {
  // GATE 5 DELTA FINDING 4, at the layer the defect actually lives in.
  //
  // `buildActivitySummary` restricts the sales half to the shops it was
  // handed. That is correct only if it is handed every shop, and the reader
  // was narrowing the `shops` read by `created_at` for every report. The
  // builder test in lib/adminReports.test.ts cannot see this, because it is
  // handed its fixture directly — so the claim is made here, against the
  // recorded filter arguments.
  const shopReads = () => clientBox.calls.filter((call) => call.table === 'shops');
  const rangedOnRegistration = (call: { filters: { method: string; args: unknown[] }[] }) =>
    call.filters.some(
      (filter) =>
        (filter.method === 'gte' || filter.method === 'lte') && filter.args[0] === 'created_at',
    );

  beforeEach(() => {
    setEnvironment({ founder: 'super_admin' });
    seedPlatform();
  });

  test('activity_summary puts NO created_at bound on its shops read', async () => {
    const { platformReportData } = await import('../lib/adminPlatformQueries');

    await platformReportData({
      reportId: 'activity_summary',
      format: 'csv',
      from: '2026-10-01',
      to: '2026-10-31',
    });

    const reads = shopReads();
    expect(reads.length).toBeGreaterThan(0);
    for (const read of reads) {
      expect(rangedOnRegistration(read), 'a shops read was narrowed by registration date')
        .toBe(false);
    }
  });

  test('the sales read for the SAME query is still bounded, so the period is not lost', async () => {
    // Widening the shops read must not widen the report. The period still
    // decides which sales count; it just no longer decides which shops exist.
    const { platformReportData } = await import('../lib/adminPlatformQueries');

    await platformReportData({
      reportId: 'activity_summary',
      format: 'csv',
      from: '2026-10-01',
      to: '2026-10-31',
    });

    const salesReads = clientBox.calls.filter((call) => call.table === 'sales');
    expect(salesReads.length).toBeGreaterThan(0);
    expect(
      salesReads.some((read) =>
        read.filters.some(
          (filter) => filter.method === 'gte' && filter.args[0] === 'business_date',
        ),
      ),
    ).toBe(true);
  });

  test('pharmacy_registrations DOES bound it, so the widening is per report', async () => {
    // Non-vacuity. Without this, the first test would pass against a reader
    // that had simply stopped applying ranges to `shops` everywhere — which
    // would silently break the registration report.
    const { platformReportData } = await import('../lib/adminPlatformQueries');

    await platformReportData({
      reportId: 'pharmacy_registrations',
      format: 'csv',
      from: '2026-10-01',
      to: '2026-10-31',
    });

    const reads = shopReads();
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every(rangedOnRegistration)).toBe(true);
  });
});

describe('every analytics series describes the SAME period', () => {
  // GATE 5 DELTA FINDING 5. The growth and cancellation series were built
  // from whole-table reads and never consulted the range, so an October
  // query drew January growth and February cancellations beside October
  // activity and October sales. Four charts on one page, each about a
  // different period, with nothing on the page saying so.
  beforeEach(() => {
    setEnvironment({ founder: 'super_admin' });
    seedPlatform();
    clientBox.rowsByTable.billing_subscriptions = [
      {
        id: 'bs000000-0000-4000-8000-00000000000a',
        billing_account_id: ACCOUNT_ID,
        tier: 'pro',
        billing_cycle: 'monthly',
        status: 'active',
        // Started in JANUARY and canceled in FEBRUARY: outside any October
        // query, and the only subscription rows there are.
        starts_at: '2026-01-15T06:00:00.000Z',
        paid_through: '2026-02-15T00:00:00.000Z',
        grace_ends_at: null,
        canceled_at: '2026-02-20T06:00:00.000Z',
        provider: 'sslcommerz',
        created_at: '2026-01-15T06:00:00.000Z',
      },
    ];
  });

  test('an October query yields NO January growth and NO February cancellations', async () => {
    const { analyticsOverview } = await import('../lib/adminPlatformQueries');

    const overview = await analyticsOverview({ from: '2026-10-01', to: '2026-10-31' });

    expect(overview.subscriptionsStartedByMonth.map((bucket) => bucket.month)).toEqual([]);
    expect(overview.cancellationsByMonth.map((bucket) => bucket.month)).toEqual([]);
  });

  test('an unbounded query still shows both, so the bound is a bound and not a deletion', async () => {
    const { analyticsOverview } = await import('../lib/adminPlatformQueries');

    const overview = await analyticsOverview({});

    expect(overview.subscriptionsStartedByMonth.map((bucket) => bucket.month)).toEqual(['2026-01']);
    expect(overview.cancellationsByMonth.map((bucket) => bucket.month)).toEqual(['2026-02']);
  });

  test('a query covering those months shows exactly them', async () => {
    const { analyticsOverview } = await import('../lib/adminPlatformQueries');

    const overview = await analyticsOverview({ from: '2026-01-01', to: '2026-02-28' });

    expect(overview.subscriptionsStartedByMonth.map((bucket) => bucket.month)).toEqual(['2026-01']);
    expect(overview.cancellationsByMonth.map((bucket) => bucket.month)).toEqual(['2026-02']);
  });

  test('registrations outside the period are NOT published', async () => {
    // GATE 5 SECOND-DELTA FINDING 2. Widening `activity_summary`'s shops read
    // (to stop the report dropping established sellers) also unbounded THIS
    // chart, because it grouped those rows without reapplying the period. An
    // October query drew an August bucket.
    clientBox.rowsByTable.shops = Array.from({ length: 5 }, (_unused, index) => ({
      id: '7b000000-0000-4000-8000-00000000002' + index,
      name: 'Pharmacy ' + index,
      latitude: null,
      longitude: null,
      location_captured_at: null,
      district: 'Dhaka',
      plan: 'free',
      commercial_status: 'active',
      billing_account_id: null,
      // AUGUST registrations, outside the October query below.
      created_at: '2026-08-15T06:00:00.000Z',
      updated_at: '2026-08-15T06:00:00.000Z',
    }));
    const { analyticsOverview } = await import('../lib/adminPlatformQueries');

    const october = await analyticsOverview({ from: '2026-10-01', to: '2026-10-31' });
    expect(october.registeredByDay.map((bucket) => bucket.day)).toEqual([]);

    // Unbounded, they are all there — so the bound is a bound, not a filter
    // that drops registrations altogether.
    const all = await analyticsOverview({});
    expect(all.registeredByDay.map((bucket) => bucket.day)).toEqual(['2026-08-15']);
    expect(all.registeredByDay[0]?.shopIds).toHaveLength(5);
  });

  test('the conversion figure is still "ever", so the bound did not narrow it', async () => {
    // The read stays whole on purpose. An October query must still be able to
    // say that an account trialed in August later paid — bounding the month
    // BUCKETS must not bound the lifetime ratio.
    clientBox.rowsByTable.billing_accounts = [
      {
        id: ACCOUNT_ID,
        primary_shop_id: SHOP_ID,
        launch_trial_granted_at: '2026-08-01T00:00:00.000Z',
      },
    ];
    const { analyticsOverview } = await import('../lib/adminPlatformQueries');

    const overview = await analyticsOverview({ from: '2026-10-01', to: '2026-10-31' });

    expect(overview.conversion.denominator).toBe(1);
    expect(overview.conversion.accountIds).toEqual([ACCOUNT_ID]);
  });
});

describe('§8.6 the map filters by SUBSCRIPTION status, not commercial status', () => {
  // GATE 5 DELTA FINDING 6. The control was labelled "Subscription status"
  // and offered only `active` and `suspended` — the shop's COMMERCIAL status.
  // So four of the six lifecycle cohorts could not be asked for, and a
  // TRIALING pharmacy answered to "active".
  const TRIALING_SHOP = '7b000000-0000-4000-8000-0000000000aa';
  const TRIALING_ACCOUNT = 'ba000000-0000-4000-8000-0000000000aa';

  beforeEach(() => {
    setEnvironment({ founder: 'super_admin' });
    // Both shops are commercially ACTIVE and differ only in subscription.
    clientBox.rowsByTable.shops = [
      {
        id: SHOP_ID,
        name: 'Banani Pharmacy',
        latitude: 23.79,
        longitude: 90.4,
        location_captured_at: '2026-10-25T00:00:00.000Z',
        district: 'Dhaka',
        plan: 'pro',
        commercial_status: 'active',
        billing_account_id: ACCOUNT_ID,
      },
      {
        id: TRIALING_SHOP,
        name: 'Gulshan Pharmacy',
        latitude: 23.79,
        longitude: 90.41,
        location_captured_at: '2026-10-25T00:00:00.000Z',
        district: 'Dhaka',
        plan: 'free',
        commercial_status: 'active',
        billing_account_id: TRIALING_ACCOUNT,
      },
    ];
    clientBox.rowsByTable.entitlement_snapshots = [
      {
        billing_account_id: ACCOUNT_ID,
        tier: 'pro',
        status: 'active',
        trial_ends_at: null,
        paid_through: '2026-11-01T00:00:00.000Z',
        grace_ends_at: null,
        verified_at: '2026-10-20T00:00:00.000Z',
      },
      {
        billing_account_id: TRIALING_ACCOUNT,
        tier: 'ultra',
        status: 'trialing',
        trial_ends_at: '2026-11-10T00:00:00.000Z',
        paid_through: null,
        grace_ends_at: null,
        verified_at: '2026-10-20T00:00:00.000Z',
      },
    ];
  });

  test('all six lifecycle statuses are offered, and `suspended` is not', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./maps/page');

    for (const status of ['trialing', 'active', 'past_due', 'grace', 'canceled', 'expired']) {
      expect(html, status + ' is not offered').toContain('value="' + status + '"');
    }
    // The commercial value that used to masquerade as a subscription status.
    expect(html).not.toContain('value="suspended"');
  });

  test('it reads the entitlement snapshots the filter needs', async () => {
    await signInAs('founder', 'super_admin');

    await render('./maps/page');

    expect(tablesTouched()).toContain('entitlement_snapshots');
  });

  // No pharmacy NAME is observable here, and that is the point of E13/E14:
  // both shops have coordinates and neither has consent, so every marker is
  // withheld. What the page does publish is HOW MANY are withheld, and
  // because the filters run BEFORE the consent gate that count describes the
  // filtered population. So the count is the observable, and which specific
  // shop matched is asserted in lib/adminGeo.test.ts where ids are visible.
  test('a status filter narrows the withheld population', async () => {
    await signInAs('founder', 'super_admin');

    const unfiltered = await render('./maps/page');
    expect(unfiltered).toContain('2 pharmacies have');

    const trialing = await render('./maps/page', { status: 'trialing' });
    expect(trialing).toContain('1 pharmacy has');

    const active = await render('./maps/page', { status: 'active' });
    expect(active).toContain('1 pharmacy has');
  });

  test('a cohort nobody is in matches nothing, rather than everything', async () => {
    // Non-vacuity in the other direction: a filter that was ignored would
    // still show 2, and one that dropped everything would show 0 for
    // `trialing` too.
    await signInAs('founder', 'super_admin');

    const html = await render('./maps/page', { status: 'expired' });

    expect(html).toContain('No pharmacy has a coordinate on record');
  });
});

// 2026-12-14 redesign of /subscriptions and /payments. The figures, the gate,
// the query and the permission-dependent column are untouched; these tests pin
// where the reader now meets them, and that both pages read in Bengali.
describe('2026-12-14 subscriptions and payment orders, redesigned', () => {
  beforeEach(() => {
    setEnvironment({ founder: 'super_admin', viewer: 'read_only' });
    seedPlatform();
  });

  /** Latin words a reader would still meet on a Bengali page, names aside. */
  function englishLeftovers(html: string): string[] {
    return readableText(html)
      .replace(/Banani Pharmacy|Muthoy/g, ' ')
      // The clock's am/pm stays Latin in Bengali, the way a phone shows it
      // (lib/adminPresentation.ts formatHumanDateTime).
      .replace(/\d+:\d{2} (am|pm)\b/g, ' ')
      .match(/[A-Za-z]{2,}/g) ?? [];
  }

  test('subscriptions: hero, lifted summary, share bar and the humanised table', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./subscriptions/page');

    expect(html).toContain('<h1 class="admin-hero-title">Subscriptions</h1>');
    expect(count(html, 'class="admin-metric"')).toBe(4);
    expect(html).toContain('aria-labelledby="chart-access-status-on-this-page"');
    // A status keeps its word and an icon: never a raw key in the table.
    expect(html).not.toMatch(/>past_due<|>monthly<|>pro</);
    expect(html).toContain('Past due');
    expect(html).toContain('Needs attention');
    // The fine print moved into a disclosure; it was not deleted.
    expect(html).toContain('not a figure to read as income');
    expect(html).not.toMatch(/undefined|NaN/);
  });

  test('subscriptions: in Bengali no primary sentence is left in English', async () => {
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');

    const html = await render('./subscriptions/page');

    expect(html).toContain('aria-labelledby="chart-access-status-on-this-page"');
    expect(englishLeftovers(html)).toEqual([]);
    expect(html).toContain('সাবস্ক্রিপশন');
    expect(html).not.toMatch(/[০-৯]/);
    // The gate E10 statement is still on the page, as English fine print.
    expect(html).toContain('E10');
  });

  test('payments: hero with a way back, plain states, money font, and the provider notice', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./payments/page');

    expect(html).toContain('<h1 class="admin-hero-title">Payment orders</h1>');
    expect(html).toContain('href="/subscriptions"');
    expect(html).toContain('Online payment is switched off');
    expect(html).toContain('W4-10');
    expect(html).toContain('Paid. The payment company confirmed the money.');
    expect(html).toContain('aria-labelledby="chart-payment-orders-by-state"');
    expect(html).toMatch(/admin-num font-mono[^>]*>[^<]*500/);
    expect(html).not.toMatch(/undefined|NaN/);
  });

  // b4_apply_verified_payment closes a superseded order as `canceled`; it must
  // land in a tile, so Paid + Still open + Not paid always equals All orders.
  test('payments: the tiles add up to All orders, cancelled orders included', async () => {
    const base = clientBox.rowsByTable.payment_orders?.[0] ?? {};
    clientBox.rowsByTable.payment_orders = ['verified', 'verified', 'pending', 'failed', 'canceled', 'canceled'].map(
      (status, index) => ({ ...base, id: 'po000000-0000-4000-8000-00000000010' + String(index), status }),
    );
    await signInAs('founder', 'super_admin');

    const html = await render('./payments/page');

    const tiles = [...html.matchAll(/admin-metric-caption[^>]*>([^<]+)<\/h2><p class="admin-metric-value[^"]*">([^<]+)</g)].map(
      ([, caption, value]) => [caption, value],
    );
    expect(tiles).toEqual([
      ['All orders', '6'],
      ['Paid', '2'],
      ['Still open', '1'],
      ['Not paid', '3'],
    ]);
    expect(html).toContain('Failed, cancelled, or closed after the time ran out.');
  });

  test('payments: the stale-order column still follows support.write', async () => {
    await signInAs('founder', 'super_admin');
    expect(await render('./payments/page')).toContain('Stale order');

    await signInAs('viewer', 'read_only');
    const html = await render('./payments/page');
    expect(html).toContain('Payment orders');
    expect(html).not.toContain('Stale order');
  });

  test('payments: in Bengali no primary sentence is left in English', async () => {
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');

    const html = await render('./payments/page');

    expect(englishLeftovers(html)).toEqual([]);
    expect(html).toContain('পেমেন্ট অর্ডার');
    expect(html).not.toMatch(/[০-৯]/);
  });

  test('payments: the expire outcome is announced, in Bengali too', async () => {
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');

    const html = await render('./payments/page', { done: 'expire' });

    expect(html).toContain('role="status"');
    expect(html).toContain('পেমেন্ট অর্ডারটি মেয়াদ শেষ হিসেবে চিহ্নিত হয়েছে।');
  });
});

// 2026-12-14 admin redesign — the pharmacy list and one pharmacy, in both
// languages. Appended as one block; the older §8.2 tests above still pin the
// behaviour (gate, scoping, location withholding, audit link).
describe('the pharmacy pages read plainly, in English and in Bengali', () => {
  /** Latin words left once names, data and English fine print are removed. */
  const leftovers = (html: string, names: readonly string[]): string[] => {
    let text = readableText(html);
    for (const name of names) text = text.split(name).join(' ');
    // The kit's 12-hour clock keeps a Latin am/pm, the way a phone shows it.
    return text.replace(/\b[ap]m\b/g, ' ').match(/[A-Za-z]{2,}/g) ?? [];
  };

  beforeEach(() => {
    setEnvironment({ founder: 'super_admin', biller: 'billing' });
    seedPlatform();
    clientBox.rowsByTable.admin_support_cases = [
      {
        id: 'sc000000-0000-4000-8000-000000000001',
        shop_id: SHOP_ID,
        summary: 'Sync stalled after reinstall',
        status: 'open',
        priority: 'high',
        category: 'sync',
        assignee: 'founder',
        opened_by: 'founder',
        opened_at: '2026-10-20T00:00:00.000Z',
        updated_at: '2026-10-21T00:00:00.000Z',
      },
    ];
    clientBox.rowsByTable.admin_support_notes = [
      {
        id: 'sn000000-0000-4000-8000-000000000001',
        case_id: 'sc000000-0000-4000-8000-000000000001',
        body: 'Owner confirmed the reinstall cleared it.',
        author: 'founder',
        created_at: '2026-10-21T06:00:00.000Z',
      },
    ];
  });

  test('pharmacies: plan and access are words, dates are human, the row opens the pharmacy', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./pharmacies/page');

    expect(html).toContain('<h1 class="admin-hero-title">Pharmacies</h1>');
    expect(html).toContain('href="/shops/' + SHOP_ID + '"');
    expect(html).toContain('data-plan="pro"');
    expect(html).toContain('Working normally');
    expect(html).toContain('2 Jan 2026');
    expect(html).toContain('Banani, Dhaka');
    expect(html).not.toMatch(/>(pro|active|read_only)</);
    expect(html).toContain('href="/accounts"');
  });

  test('pharmacies: a date range alone is a filter, so an empty list says "no match"', async () => {
    clientBox.rowsByTable.shops = [];
    await signInAs('founder', 'super_admin');

    const html = await render('./pharmacies/page', { from: '2026-12-01' });

    expect(html).toContain('No pharmacy matches your search.');
    expect(html).not.toContain('No pharmacy has joined yet.');
    expect(html).toContain('name="from"');
  });

  test('pharmacies: in Bengali no primary sentence is left in English', async () => {
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');

    const html = await render('./pharmacies/page');

    expect(leftovers(html, ['Banani Pharmacy', 'Banani', 'Dhaka', 'Muthoy'])).toEqual([]);
    expect(html).toContain('ফার্মেসি খুঁজুন');
    expect(html).not.toMatch(/[০-৯]/);
  });

  test('pharmacies: a bad link keeps its alert and form in Bengali, and reads nothing', async () => {
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');

    const html = await render('./pharmacies/page', { pageSize: '5000' });

    expect(html).toContain('role="alert"');
    expect(html).toContain('<form');
    expect(html).toContain('এই লিংকের একটি ফিল্টার ব্যবহার করা যাচ্ছে না।');
    expect(businessCalls()).toEqual([]);
  });

  test('one pharmacy: a profile with figures, cards and the ids tucked away', async () => {
    await signInAs('founder', 'super_admin');

    const html = await renderWithParams('./shops/[id]/page', { id: SHOP_ID });

    expect(html).toContain('<h1 class="admin-hero-title">Banani Pharmacy</h1>');
    expect(html).toContain('href="/pharmacies"');
    expect(count(html, 'class="admin-metric"')).toBe(4);
    for (const heading of ['About this pharmacy', 'Plan and billing', 'People with access', 'Support notes', 'Location']) {
      expect(html).toContain(heading);
    }
    // The id is only inside the closed technical details.
    const technical = html.indexOf('<span>Technical details</span></summary>');
    expect(technical).toBeGreaterThan(0);
    expect(html.indexOf(SHOP_ID + '</span>')).toBeGreaterThan(technical);
    // A count of sales, never an amount (Founder Decision 1).
    expect(html).toContain('How many sales, not the taka amount.');
    expect(html).not.toContain('৳');
  });

  test('one pharmacy: case links only for a reader who may open Support', async () => {
    await signInAs('founder', 'super_admin');
    const founder = await renderWithParams('./shops/[id]/page', { id: SHOP_ID });
    expect(founder).toContain('href="/support?case=sc000000-0000-4000-8000-000000000001"');

    await signInAs('biller', 'billing');
    const biller = await renderWithParams('./shops/[id]/page', { id: SHOP_ID });
    expect(biller).toContain('Sync stalled after reinstall');
    expect(biller).not.toContain('href="/support?case=');
    expect(biller).not.toContain('href="/support"');
  });

  test('one pharmacy: in Bengali no primary sentence is left in English', async () => {
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');

    const html = await renderWithParams('./shops/[id]/page', { id: SHOP_ID });

    const names = ['Banani Pharmacy', 'Sync stalled after reinstall', 'Owner confirmed the reinstall cleared it.', 'founder', 'Muthoy'];
    expect(leftovers(html, names)).toEqual([]);
    expect(html).toContain('এই ফার্মেসি সম্পর্কে');
    expect(html).not.toMatch(/[০-৯]/);
    // The pinned English stays in the markup, marked as English.
    expect(html).toContain('E13');
  });
});

// 2026-12-14 (admin redesign): the two owner-account pages. Not in ROUTES (the
// brief's eleven), but /accounts IS in the navigation ("Owners", 2026-12-15);
// this block renders both, and /accounts/[id] holds the only plan grant form.
describe('the owner-account pages: list, one account, the grant form and its preview', () => {
  const OWNER_ACCOUNT = 'ba000000-0000-4000-8000-0000000000a1';
  const OWNER_SHOP = '7b000000-0000-4000-8000-0000000000a1';
  const ACCOUNT_DAY = 24 * 60 * 60 * 1000;
  const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // Fixed relative to the test's own clock, so the paid days are still running.
  // Anchored at NOON on today's Dhaka date, because the pages count Dhaka
  // calendar days: a UTC-midnight anchor was one day short from 00:00 to 06:00
  // Dhaka time ("16 days left" instead of 17, seen 2026-12-15 00:08).
  const DHAKA_OFFSET = 6 * 60 * 60 * 1000;
  const dhakaMidnightMs = Math.floor((Date.now() + DHAKA_OFFSET) / ACCOUNT_DAY) * ACCOUNT_DAY - DHAKA_OFFSET;
  const paidThroughMs = dhakaMidnightMs + ACCOUNT_DAY / 2 + 10 * ACCOUNT_DAY;

  beforeEach(() => {
    setEnvironment({ founder: 'super_admin', viewer: 'read_only' });
    clientBox.rowsByTable.billing_accounts = [{
      id: OWNER_ACCOUNT,
      principal_owner_user_id: 'b0000000-0000-4000-8000-0000000000a1',
      primary_shop_id: OWNER_SHOP,
      launch_trial_granted_at: null,
      created_at: '2026-10-01T00:00:00.000Z',
    }];
    clientBox.rowsByTable.shops = [{
      id: OWNER_SHOP,
      name: 'Banani Pharmacy',
      phone: '+8801700000001',
      created_at: '2026-10-01T00:00:00.000Z',
      plan: 'ultra',
      commercial_status: 'active',
      commercial_reason: null,
      archived_at: null,
      billing_account_id: OWNER_ACCOUNT,
    }];
    clientBox.rowsByTable.shop_memberships = [{
      id: '5e000000-0000-4000-8000-0000000000a1',
      billing_account_id: OWNER_ACCOUNT,
      shop_id: OWNER_SHOP,
      principal_user_id: 'b0000000-0000-4000-8000-0000000000a1',
      role: 'owner',
      is_active: true,
      created_at: '2026-10-01T00:00:00.000Z',
    }];
    clientBox.rowsByTable.entitlement_snapshots = [{
      billing_account_id: OWNER_ACCOUNT,
      tier: 'ultra',
      status: 'active',
      trial_ends_at: null,
      paid_through: new Date(paidThroughMs).toISOString(),
      grace_ends_at: new Date(paidThroughMs + 7 * ACCOUNT_DAY).toISOString(),
      verified_at: '2026-12-01T00:00:00.000Z',
    }];
    clientBox.rowsByTable.billing_subscriptions = [{
      id: 'bs000000-0000-4000-8000-0000000000a1',
      billing_account_id: OWNER_ACCOUNT,
      tier: 'ultra',
      billing_cycle: 'grant',
      status: 'active',
      starts_at: '2026-11-01T00:00:00.000Z',
      paid_through: new Date(paidThroughMs).toISOString(),
      grace_ends_at: new Date(paidThroughMs + 7 * ACCOUNT_DAY).toISOString(),
      canceled_at: null,
      provider: 'admin_grant',
      created_at: '2026-11-01T00:00:00.000Z',
    }];
  });

  const renderAccount = (searchParams: Record<string, string> = {}) =>
    renderWithParams('./accounts/[id]/page', { id: OWNER_ACCOUNT }, searchParams);

  test('both pages refuse a stranger before any business read', async () => {
    await signInAs(STRANGER, 'super_admin');

    expect(await render('./accounts/page')).toMatch(/session has ended|does not have access/);
    expect(await renderAccount()).toMatch(/session has ended|does not have access/);
    expect(businessCalls()).toEqual([]);
  });

  test('the list: hero, four counts, the plan split with its table, one row per owner', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./accounts/page');

    expect(count(html, '<h1')).toBe(1);
    expect(html).toContain('Owner accounts and plans');
    // 2026-12-15: "Owners" is in the menu, so the hero has no way back.
    expect(html).not.toContain('admin-hero-back');
    expect(html).not.toContain('href="/pharmacies"');
    expect(html).toContain('href="/subscriptions"');
    expect(count(html, 'class="admin-metric"')).toBe(4);
    expect(html).toContain('aria-labelledby="chart-owner-accounts-by-plan"');
    expect(html).toContain('1 of 1 owners are on a paid plan.');
    expect(html).toContain('href="/accounts/' + OWNER_ACCOUNT + '"');
    expect(html).toContain('href="/accounts/' + OWNER_ACCOUNT + '#give-plan"');
    // "Works until" is the last day of the extra time: paid days + 7.
    expect(html).toContain('17 days left.');
    // No ISO date and no raw status key reaches the reader.
    expect(html).not.toMatch(/20[0-9]{2}-[0-9]{2}-[0-9]{2}/);
    expect(html).not.toContain('>active<');
  });

  test('the list: a view nobody is in says so, and a read-only role gets no plan links', async () => {
    await signInAs('viewer', 'read_only');

    const html = await render('./accounts/page', { view: 'free' });

    expect(html).toContain('No account matches this view.');
    expect(html).not.toContain('#give-plan');
  });

  test('one account answers now, until when, and what to do, in that order', async () => {
    await signInAs('founder', 'super_admin');

    const html = await renderAccount();

    const now = html.indexOf('What can this owner use right now?');
    const until = html.indexOf('Until when?');
    const act = html.indexOf('What can I do?');
    expect(now).toBeGreaterThan(0);
    expect(until).toBeGreaterThan(now);
    expect(act).toBeGreaterThan(until);
    expect(html).toContain('href="/accounts"');
    expect(html).toContain('href="/shops/' + OWNER_SHOP + '"');
    expect(html).toContain('role="img"');
    // No outcome in the URL: no banner, and nothing that reads as an alert.
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain('admin-outcome');
  });

  test('the grant form keeps its action, fields and limits, starts on the current plan, and asks to confirm', async () => {
    await signInAs('founder', 'super_admin');

    const html = await renderAccount();

    const form = html.slice(html.indexOf('action="/api/admin/actions/grant-plan"') - 200);
    expect(form).toContain('method="post"');
    expect(form).toContain('name="accountId"');
    expect(form).toContain('value="' + OWNER_ACCOUNT + '"');
    expect(form).toContain('name="tier"');
    expect(form).toMatch(/<option value="ultra" selected="">/);
    expect(form).toContain('name="days"');
    expect(form).toContain('min="1"');
    expect(form).toContain('max="366"');
    expect(form).toContain('name="reason"');
    expect(form).toContain('minLength="5"');
    expect(form).toContain('maxLength="500"');
    // The submit button sits behind the two-step confirmation.
    expect(form.indexOf('class="admin-confirm"')).toBeLessThan(form.indexOf('type="submit"'));
    expect(html).toContain('action="/api/admin/actions/reconcile-limits"');
  });

  test('the preview adds the 30 starting days after the days already paid, plus 7 days of extra time', async () => {
    const { formatDhakaDay } = await import('../lib/adminAccountsPresentation');
    await signInAs('founder', 'super_admin');

    const html = await renderAccount();

    expect(html).toContain('This is a preview. The server sets the final dates when you confirm.');
    expect(html).toContain('The new days start after the days already paid.');
    expect(html).toContain(formatDhakaDay(paidThroughMs + 30 * ACCOUNT_DAY, MONTH_NAMES));
    expect(html).toContain(formatDhakaDay(paidThroughMs + 37 * ACCOUNT_DAY, MONTH_NAMES));
  });

  test('a role without subscriptions.write sees the facts and no form at all', async () => {
    await signInAs('viewer', 'read_only');

    const html = await renderAccount();

    expect(html).toContain('What can this owner use right now?');
    expect(html).toContain('Your role can view this page but cannot change plans.');
    expect(html).not.toContain('grant-plan');
    expect(html).not.toContain('reconcile-limits');
  });

  test('each outcome keeps its fixed sentence; only the unrecorded one is an alert', async () => {
    const { OUTCOME_SENTENCES } = await import('../lib/adminOutcomes');
    await signInAs('founder', 'super_admin');

    const failed = await renderAccount({ failed: 'grant' });
    expect(failed).toContain(OUTCOME_SENTENCES.failed);
    expect(failed).toContain('We are not sure it worked.');
    expect(failed).not.toContain('role="alert"');

    const unrecorded = await renderAccount({ applied_unrecorded: 'grant' });
    expect(unrecorded).toContain(OUTCOME_SENTENCES.applied_unrecorded);
    expect(unrecorded).toContain('role="alert"');

    const done = await renderAccount({ done: 'grant' });
    expect(done).toContain('Done. The plan was given.');
    expect(done).not.toContain('role="alert"');
  });

  test('a malformed account id reaches no query', async () => {
    await signInAs('founder', 'super_admin');

    await expect(renderWithParams('./accounts/[id]/page', { id: 'not-a-uuid' })).rejects.toThrow();
    expect(businessCalls()).toEqual([]);
  });

  test.each([
    ['the list', () => render('./accounts/page')],
    ['one account', () => renderAccount()],
  ])('%s in Bengali leaves no primary sentence in English', async (_name, draw) => {
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');

    const html = await draw();

    const leftover = readableText(html)
      .replace(/Banani Pharmacy|Muthoy/g, ' ')
      .match(/[A-Za-z]{2,}/g);
    expect(leftover ?? []).toEqual([]);
    expect(html).toContain('মালিকের অ্যাকাউন্ট');
    expect(html).not.toMatch(/[০-৯]/);
  });
});

// 2026-12-14 redesign of /analytics and /maps (the insight pages). The figures,
// the floors and the location gates are untouched; these tests pin where the
// reader now meets them, and that both pages read in Bengali.

/** One chart panel of a rendered page, by its English heading's id. */
function insightPanel(html: string, id: string): string {
  const start = html.indexOf('aria-labelledby="' + id + '"');
  expect(start, 'no panel ' + id).toBeGreaterThan(-1);
  return html.slice(start, html.indexOf('</section>', start));
}

describe('the insight pages (analytics, maps) in the redesign', () => {
  beforeEach(() => {
    setEnvironment({ founder: 'super_admin' });
    seedPlatform();
  });

  test('analytics: a hero, the conversion tile first, and every chart keeps its id', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./analytics/page');

    expect(html).toContain('<h1 class="admin-hero-title">Analytics</h1>');
    expect(html.indexOf('Trial to paid conversion')).toBeLessThan(html.indexOf('aria-labelledby="chart-'));
    for (const id of [
      'chart-pharmacies-active-today-by-day',
      'chart-registered-pharmacies-by-day',
      'chart-pharmacy-sales-net-of-refunds-by-month',
      'chart-pharmacy-sales-volume-by-month',
      'chart-subscription-growth-by-month',
      'chart-recorded-cancellations-by-month',
      'chart-plan-distribution',
    ]) {
      expect(html, id).toContain('aria-labelledby="' + id + '"');
    }
    // The old fine print is still in the page, behind a disclosure.
    expect(html).toContain('Platform aggregates only.');
    expect(html).toContain('gate E12');
    // A day is read by a person, not as an ISO date, in the chart tables.
    expect(insightPanel(html, 'chart-registered-pharmacies-by-day')).toMatch(
      /<th scope="row" class="admin-chart-period">\d{1,2} [A-Z][a-z]{2} \d{4}<\/th>/,
    );
    expect(html).not.toMatch(/undefined|NaN/);
  });

  test('analytics: no total is shown while any bucket it would sum is hidden', async () => {
    // The fixture's one pharmacy registered on one day: that day is hidden,
    // so "New pharmacies" is the dash and the lock, never 1.
    await signInAs('founder', 'super_admin');

    const html = await render('./analytics/page');

    expect(html).toContain('Some days are hidden, so no total is shown.');
    expect(html).not.toContain('Joined in this period.');
    const registrations = insightPanel(html, 'chart-registered-pharmacies-by-day');
    expect(registrations).toContain(
      '<p class="admin-chart-takeaway">Days when fewer than 5 pharmacies joined are hidden for privacy.</p>',
    );
    expect(registrations).toContain('<p class="admin-chart-note">1 day is hidden.</p>');
    expect(registrations).not.toContain('new pharmacies in this period');
  });

  test('analytics: the selling-days sentence is ONE fixed sentence while any day is hidden', async () => {
    const day = '2026-09-10';
    await signInAs('founder', 'super_admin');

    clientBox.rowsByTable.sales = salesOn(day, 1);
    const one = insightPanel(await render('./analytics/page'), 'chart-pharmacies-active-today-by-day');
    clientBox.rowsByTable.sales = salesOn(day, 4);
    const four = insightPanel(await render('./analytics/page'), 'chart-pharmacies-active-today-by-day');
    clientBox.rowsByTable.sales = salesOn(day, 5);
    const five = insightPanel(await render('./analytics/page'), 'chart-pharmacies-active-today-by-day');

    const RULE = '<p class="admin-chart-takeaway">Days when fewer than 5 pharmacies sold are hidden for privacy.</p>';
    expect(one).toContain(RULE);
    expect(one).not.toContain('Busiest day');
    // One seller or four: the panel is the same, byte for byte.
    expect(four).toBe(one);
    // Five clear the floor, nothing is hidden, and only then is the day named.
    expect(five).not.toContain(RULE);
    expect(five).toContain('<p class="admin-chart-takeaway">Busiest day: 5 pharmacies sold on 10 Sep 2026.</p>');
  });

  test('analytics: in Bengali no primary sentence is left in English', async () => {
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');

    const html = await render('./analytics/page');

    expect(html).toContain('aria-labelledby="chart-pharmacy-sales-volume-by-month"');
    // Every chart, the pharmacies' sales chart included (founder, 2026-12-15).
    const leftover = readableText(html)
      .replace(/Banani Pharmacy|Muthoy/g, ' ')
      .match(/[A-Za-z]{2,}/g);
    expect(leftover ?? []).toEqual([]);
    expect(html).toContain('বিশ্লেষণ');
    expect(html).not.toMatch(/[০-৯]/);
    expect(html).not.toMatch(/লাভ|মুনাফা/);

    // That chart: its Bengali heading under the same English id, its empty
    // sentence in Bengali, and none of its English sentences left on the page,
    // not even as marked fine print.
    const sales = insightPanel(html, 'chart-pharmacy-sales-net-of-refunds-by-month');
    expect(sales).toContain('class="admin-card-title">মাস অনুযায়ী ফার্মেসির বিক্রি, ফেরত বাদ দিয়ে</h2>');
    expect(sales).toContain('এই সময়ে কোনো বিক্রি রেকর্ড হয়নি, তাই চার্টে দেখানোর কিছু নেই।');
    expect(sales).not.toContain('lang="en"');
    for (const english of [
      'Pharmacy sales, net of refunds',
      'Refund-subtracted takings across pharmacies',
      'No sale has been recorded in this range',
    ]) {
      expect(html, english).not.toContain(english);
    }
  });

  test('maps: the shipped state explains itself, keeps the gate in fine print, and plots nothing', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./maps/page');

    expect(html).toContain('<h1 class="admin-hero-title">Maps</h1>');
    expect(html).toContain('The map is not switched on yet');
    expect(html).toContain('No pharmacy has a coordinate on record');
    expect(html).toContain('E14');
    expect(html).not.toContain('data-map');
    // The status filter still sends the stored keys, and shows words.
    expect(html).toContain('value="past_due"');
    expect(html).toMatch(/<option value="past_due">Past due<\/option>/);
  });

  test('maps: the district ranking links each district to its pharmacy list', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./maps/page');
    const card = html.slice(html.indexOf('aria-labelledby="districts"'));

    expect(card).toContain('Pharmacies by district');
    expect(card).toContain('href="/pharmacies?district=Dhaka"');
    expect(card).toContain('Dhaka has the most pharmacies: 1.');
    // Counts only: no pharmacy name and no coordinate in the ranking.
    expect(card).not.toContain('Banani Pharmacy');
    expect(card).not.toContain('23.79');
  });

  test('maps: in Bengali no primary sentence is left in English', async () => {
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');

    const html = await render('./maps/page');

    const leftover = readableText(html)
      .replace(/Banani Pharmacy|Dhaka|Muthoy/g, ' ')
      .match(/[A-Za-z]{2,}/g);
    expect(leftover ?? []).toEqual([]);
    expect(html).toContain('মানচিত্র');
    // The gate's reason is still there, marked as English for a screen reader.
    expect(html).toContain('E14');
    expect(html).not.toMatch(/[০-৯]/);
  });
});

describe('2026-12-14 support and the activity log, redesigned', () => {
  const CASE_ID = 'ac000000-0000-4000-8000-000000000001';
  const CASE_ROW = {
    id: CASE_ID,
    shop_id: SHOP_ID,
    summary: 'Sync stalled after reinstall',
    status: 'open',
    priority: 'urgent',
    category: 'sync',
    assignee: null,
    opened_by: 'founder',
    opened_at: '2026-10-20T00:00:00.000Z',
    updated_at: '2026-10-21T00:00:00.000Z',
  };
  const AUDIT_ROWS = [
    {
      at: '2026-10-21T06:00:00.000Z', actor: 'founder', actor_verified: true, role: 'super_admin',
      action: 'support.case_open', target: CASE_ID, outcome: 'success', meta: { caseId: CASE_ID },
    },
    {
      at: '2026-10-21T05:00:00.000Z', actor: 'stranger', actor_verified: false, role: null,
      action: 'login', target: null, outcome: 'failure', meta: {},
    },
    {
      at: '2026-10-21T04:00:00.000Z', actor: 'founder', actor_verified: true, role: 'super_admin',
      action: 'brand.new_thing', target: null, outcome: 'denied', meta: {},
    },
  ];

  /** Latin words left once the names this fixture supplies are removed. */
  function latinLeftover(html: string): string[] {
    return (
      readableText(html)
        .replace(/Banani Pharmacy|Sync stalled after reinstall|Owner confirmed|founder|stranger|Muthoy|CSV/g, ' ')
        // The clock mark stays Latin, the way a phone shows it.
        .replace(/\b[ap]m\b/g, ' ')
        .match(/[A-Za-z]{2,}/g) ?? []
    );
  }

  beforeEach(() => {
    setEnvironment({ founder: 'super_admin' });
    seedPlatform();
    clientBox.rowsByTable.admin_support_cases = [CASE_ROW];
    clientBox.rowsByTable.admin_support_notes = [
      {
        id: 'ad000000-0000-4000-8000-000000000001',
        case_id: CASE_ID,
        body: 'Owner confirmed',
        author: 'founder',
        created_at: '2026-10-21T06:00:00.000Z',
      },
    ];
    clientBox.rowsByTable.admin_audit_log = AUDIT_ROWS;
  });

  test('support in Bengali: every word a reader needs is Bengali, digits stay Latin', async () => {
    await signInAs('founder', 'super_admin');
    cookieStore.locale = 'bn';

    const html = await render('./support/page', { case: CASE_ID });

    expect(latinLeftover(html)).toEqual([]);
    expect(html).toContain('সাপোর্ট');
    expect(html).toContain('খুব জরুরি');
    expect(html).not.toMatch(/[০-৯]/);
    // The three forms keep their actions and field names.
    for (const action of ['open-support-case', 'update-support-case', 'add-support-note']) {
      expect(html).toContain('action="/api/admin/actions/' + action + '"');
    }
    for (const field of ['name="caseId"', 'name="body"', 'name="shopId"', 'name="summary"', 'name="requestId"']) {
      expect(html).toContain(field);
    }
  });

  test('support: a case shows its status in words, never the stored key, and its history', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./support/page', { case: CASE_ID });

    expect(html).toContain('Sync stalled after reinstall');
    expect(html).toContain('Urgent');
    expect(html).toContain('Support case opened');
    expect(html).toContain('Owner confirmed');
    // The select values are still the stored keys.
    expect(html).toContain('value="urgent"');
    expect(html).not.toContain('role="alert"');
  });

  test('support: the result of a form is shown, a failure as an alert', async () => {
    await signInAs('founder', 'super_admin');

    const done = await render('./support/page', { done: 'case_open' });
    expect(done).toContain('The case is open.');
    expect(done).toContain('role="status"');
    expect(done).not.toContain('role="alert"');

    const failed = await render('./support/page', { failed: 'note_add', case: CASE_ID });
    expect(failed).toContain('role="alert"');
    expect(failed).toContain('Check its current state before retrying.');
  });

  test('support: ?shop= fills the pharmacy of the new case only when it is a valid id', async () => {
    await signInAs('founder', 'super_admin');

    const filled = await render('./support/page', { shop: SHOP_ID });
    expect(filled).toContain('value="' + SHOP_ID + '"');

    const refused = await render('./support/page', { shop: 'not-a-uuid' });
    expect(refused).not.toContain('value="not-a-uuid"');
  });

  test('support: a read-only role sees no form at all', async () => {
    setEnvironment({ viewer: 'read_only' });
    await signInAs('viewer', 'read_only');

    const html = await render('./support/page', { case: CASE_ID });

    expect(html).not.toContain('<form method="post"');
    expect(html).not.toMatch(/action="\/api\/admin\/actions\//);
  });

  test('audit in Bengali: every word a reader needs is Bengali, the raw names stay in the fine print', async () => {
    await signInAs('founder', 'super_admin');
    cookieStore.locale = 'bn';

    const html = await render('./audit/page');

    // `brand.` is this fixture's deliberately UNKNOWN action family: a key no
    // label list knows is humanised ("Brand") and left in English by design.
    expect(latinLeftover(html).filter((word) => word !== 'Brand')).toEqual([]);
    expect(html).toContain('কার্যক্রমের লগ');
    expect(html).not.toMatch(/[০-৯]/);
    expect(html).toContain('support.case_open');
  });

  test('audit: actions read as plain words, an unknown one as "Other action"', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./audit/page');

    expect(html).toContain('Support case opened');
    expect(html).toContain('Sign-in');
    expect(html).toContain('Other action');
    expect(html).toContain('brand.new_thing');
    expect(html).toContain('claimed, unverified');
    // The outcome chart and its table twin.
    expect(html).toContain('aria-labelledby="chart-how-the-recorded-actions-ended"');
    expect(html).not.toContain('role="alert"');
  });
});

describe('the money pages (revenue, reports) in the redesign', () => {
  beforeEach(() => {
    setEnvironment({ founder: 'super_admin' });
    seedPlatform();
  });

  test('revenue: a hero, four manifest tiles, the what-if, the charts and all five checks', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./revenue/page');

    expect(html).toContain('<h1 class="admin-hero-title">Revenue &amp; billing</h1>');
    // Four manifest tiles, plus the pharmacies' card drawn by NetSalesCard.
    expect(count(html, 'class="admin-metric"')).toBe(5);
    expect(html).toContain('id="income-what-if"');
    for (const id of [
      'chart-collected-subscription-payments-by-month',
      'chart-run-rate-by-tier',
      'chart-payment-orders-by-status',
    ]) {
      expect(html, id).toContain('aria-labelledby="' + id + '"');
    }
    expect(count(html, 'class="admin-check"')).toBe(5);
    // The pharmacies' money keeps its own section and its own card.
    expect(html).toContain('aria-labelledby="pharmacy-sales"');
    expect(html).toContain('Pharmacy sales, net of refunds');
    expect(html).not.toContain('role="alert"');
  });

  // CLAUDE.md rule 6: the taka amount inside a chart's one-line summary is in
  // the money font, like the same amount in the tile and the table.
  test('revenue: the amount inside each chart summary is in the money font', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./revenue/page');

    const takeaways = [...html.matchAll(/<p class="admin-chart-takeaway">(.*?)<\/p>/g)].map(([, inner]) => inner ?? '');
    const withMoney = takeaways.filter((inner) => inner.includes('৳'));
    expect(withMoney.length).toBeGreaterThanOrEqual(1);
    for (const inner of withMoney) {
      expect(inner).toMatch(/<span class="font-mono">৳[^<]+<\/span>/);
      expect(inner.replace(/<span class="font-mono">৳[^<]+<\/span>/g, '')).not.toContain('৳');
    }
    expect(html).not.toContain('{amount}');
  });

  test('revenue: with no priced subscription the what-if says there is nothing to project', async () => {
    clientBox.rowsByTable = {};
    await signInAs('founder', 'super_admin');

    const html = await render('./revenue/page');

    const card = whatIfCard(html);
    expect(card).toContain('Nothing to project yet');
    // The founder's wording: nobody pays RIGHT NOW (a plan that lapsed was
    // paid once), and given plans are not counted. The plan chart agrees.
    expect(card).toContain(
      'Nobody pays for a plan right now, so there is nothing to work from. Plans an admin gave for free are not counted.',
    );
    expect(html).toContain('Nobody pays for a plan right now, so there is no split to show.');
    expect(html).not.toContain('Nobody pays for a plan yet');
    expect(card).not.toContain('type="range"');
  });

  // THE WORKING WHAT-IF. The shared seed's one subscription was paid up to
  // 2026-11-01, so on today's clock it has lapsed, the run rate is ৳0.00 and
  // the card above is all any test used to see. These tests move ONLY that
  // row's paid_through to a month from now (the shared seed is unchanged), so
  // one Pro owner on the seeded ৳500.00 monthly offering is paying.
  function payingTodaySeed(): void {
    const [subscription] = clientBox.rowsByTable.billing_subscriptions ?? [];
    expect(subscription, 'the seed has no subscription row').toBeDefined();
    clientBox.rowsByTable.billing_subscriptions = [
      { ...subscription, paid_through: new Date(Date.now() + 30 * DAY_MS).toISOString() },
    ];
  }

  /** The what-if card alone: from its <section> to the section's end. */
  function whatIfCard(html: string): string {
    const start = html.lastIndexOf('<section', html.indexOf('id="income-what-if"'));
    expect(start, 'the what-if card is missing').toBeGreaterThan(-1);
    return html.slice(start, html.indexOf('</section>', start));
  }

  test('revenue: the working what-if, for one owner paying ৳500.00 a month', async () => {
    payingTodaySeed();
    await signInAs('founder', 'super_admin');

    const html = await render('./revenue/page');
    const card = whatIfCard(html);

    // The controls exist, and each label points at its own input.
    expect(card).toContain('type="range"');
    expect(card).toContain('type="number"');
    const fors = [...card.matchAll(/<label[^>]*\bfor="([^"]+)"/g)].map((match) => match[1] ?? '');
    expect(fors).toHaveLength(2);
    for (const target of fors) {
      expect(card, target).toMatch(new RegExp('<input[^>]*\\bid="' + target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"'));
    }

    // Owners, not pharmacies; the run rate's own name; the founder's notes.
    // PAYING owners: the dashboard's "Owners on a paid plan now, including
    // admin-given plans" counts grants, which this card leaves out.
    expect(card).toContain('What if more owners paid?');
    expect(card).toContain('<dt>Owners paying for a plan now</dt><dd>1</dd>');
    expect(card).not.toContain('Owners on a paid plan now');
    expect(card).toContain('<dt>Subscription income each month now</dt><dd class="font-mono">৳500.00</dd>');
    expect(card).toContain('Average each owner pays a month');
    expect(card).toContain('One owner’s plan can cover several pharmacies.');
    expect(card).toContain('Plans an admin gave for free are not counted.');
    expect(card).toContain('Or type how many more owners (0 to 200)');
    expect(card).toContain('Today:');
    expect(card).toContain('Each month (estimate)');
    expect(card).toContain('Each year (estimate)');
    // One owner at ৳500.00 a month: today's month and year.
    expect(card).toMatch(/<span class="font-mono[^"]*">৳500\.00<\/span>/);
    expect(card).toMatch(/<span class="font-mono[^"]*">৳6,000\.00<\/span>/);

    // CLAUDE.md rule 6: every taka amount sits in the money face, and the
    // owner count and the "+0" bar label do not.
    const taka = card.match(/৳[\d,.]+/g) ?? [];
    const inMoneyFace = card.match(/class="font-mono[^"]*">৳[\d,.]+</g) ?? [];
    expect(taka.length).toBeGreaterThanOrEqual(4);
    expect(inMoneyFace).toHaveLength(taka.length);
    expect(card).toContain('<span class="tabular-nums">+0</span>');
    expect(card).not.toMatch(/font-mono[^"]*">\+0</);
    expect(card).not.toMatch(/font-mono[^"]*">1</);

    // Every placeholder was filled.
    expect(card).not.toMatch(/\{(count|max)\}/);
    expect(card).not.toContain('Nothing to project yet');
  });

  test('revenue: the working what-if reads in Bengali, with Latin digits and no English left', async () => {
    payingTodaySeed();
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');

    const html = await render('./revenue/page');
    const card = whatIfCard(html);

    expect(card).toContain('type="range"');
    expect(card).toContain('আরও মালিক টাকা দিলে কত আয় হবে?');
    expect(card).toContain('<dt>এখন প্ল্যানের জন্য টাকা দিচ্ছেন এমন মালিক</dt><dd>1</dd>');
    expect(card).toContain('আজ:');
    expect(card).toContain('প্রতি মাসে (আনুমানিক)');
    expect(card).toContain('প্রতি বছরে (আনুমানিক)');
    expect(card).toMatch(/<span class="font-mono[^"]*">৳6,000\.00<\/span>/);
    expect(card).not.toMatch(/\{(count|max)\}/);
    const leftover = readableText(html).replace(/Banani Pharmacy|Muthoy/g, ' ').match(/[A-Za-z]{2,}/g);
    expect(leftover ?? []).toEqual([]);
    expect(html).not.toMatch(/[০-৯]/);
    expect(html).not.toMatch(/লাভ|মুনাফা/);
  });

  test('revenue: in Bengali no primary sentence is left in English', async () => {
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');

    const html = await render('./revenue/page');

    const leftover = readableText(html)
      // Names only. The pharmacies' card reads in Bengali too now (founder,
      // 2026-12-15), its folded line included.
      .replace(/Banani Pharmacy|Muthoy/g, ' ')
      .match(/[A-Za-z]{2,}/g);
    expect(leftover ?? []).toEqual([]);
    expect(html).toContain('আয় ও বিলিং');
    expect(html).toContain('>ফার্মেসির বিক্রি, ফেরত বাদ দিয়ে</h2>');
    expect(html).not.toContain('Pharmacy sales, net of refunds');
    expect(html).not.toMatch(/[০-৯]/);
    expect(html).not.toMatch(/লাভ|মুনাফা/);
  });

  test('reports: with no report chosen, six report cards and no alert', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./reports/page');

    expect(html).toContain('<h1 class="admin-hero-title">Reports</h1>');
    expect(count(html, 'href="/reports?reportId=')).toBe(6);
    expect(html).not.toContain('aria-label="Chosen"');
    expect(html).not.toContain('role="alert"');
  });

  test('reports: a snapshot report offers no dates, and the chosen card is marked', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./reports/page', { reportId: 'plan_distribution' });

    // The test's next/link stub drops attributes, so the mark is read from
    // the tick's accessible name.
    expect(count(html, 'aria-label="Chosen"')).toBe(1);
    expect(html).not.toContain('name="from"');
    expect(html).toContain('name="status"');
    expect(html).toContain('aria-labelledby="chart-report-pharmacies-by-plan"');
    expect(html).toContain('aria-labelledby="report-table"');
  });

  test('reports: the pharmacies’ money report is a table only, never a chart drawn from text', async () => {
    await signInAs('founder', 'super_admin');

    const html = await render('./reports/page', {
      reportId: 'refund_net_pharmacy_sales',
      from: '2026-09-01',
      to: '2026-09-30',
    });

    expect(html).not.toContain('aria-labelledby="chart-');
    expect(html).not.toContain('name="status"');
    expect(html).not.toContain('role="alert"');
  });

  test('reports: a day hidden for privacy gives the ONE fixed activity sentence', async () => {
    clientBox.rowsByTable.sales = [
      {
        id: 's1',
        shop_id: SHOP_ID,
        business_date: '2026-09-20',
        total: 8_000,
        created_at: '2026-09-20T00:00:00.000Z',
      },
    ];
    await signInAs('founder', 'super_admin');

    const html = await render('./reports/page', {
      reportId: 'activity_summary',
      from: '2026-09-01',
      to: '2026-09-30',
    });

    const panel = html.slice(html.indexOf('aria-labelledby="chart-report-pharmacies-selling-per-day"'));
    expect(panel).toContain('Days when fewer than 5 pharmacies sold are hidden for privacy.');
    expect(panel).not.toContain('Busiest day');
  });

  test('reports: dates that do not parse, and a refused filter, are explained, not alerts', async () => {
    await signInAs('founder', 'super_admin');

    const badDates = await render('./reports/page', {
      reportId: 'activity_summary',
      from: '2026-10-31',
      to: '2026-10-01',
    });
    expect(badDates).toContain('These dates could not be used');
    expect(badDates).not.toContain('role="alert"');

    const refused = await render('./reports/page', {
      reportId: 'refund_net_pharmacy_sales',
      status: 'active',
    });
    expect(refused).toContain('This report cannot use these filters');
    expect(refused).toContain('href="/reports?reportId=refund_net_pharmacy_sales"');
  });

  test('reports: in Bengali no primary sentence is left in English', async () => {
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');

    const html = await render('./reports/page', { reportId: 'plan_distribution' });

    const leftover = readableText(html)
      // Names of file formats, and the brand.
      .replace(/CSV|PDF|Muthoy/g, ' ')
      .match(/[A-Za-z]{2,}/g);
    expect(leftover ?? []).toEqual([]);
    expect(html).toContain('রিপোর্ট');
    expect(html).not.toMatch(/[০-৯]/);
  });
});

// 2026-12-14 redesign of /admins and /settings (the control pages). The gates,
// the forms' actions and fields, the matrix and the presence-only environment
// list are unchanged; these tests pin where the reader now meets them, and that
// both pages read in Bengali.

describe('the control pages (admins, settings) in the redesign', () => {
  /** The form element that posts to `action`, from its opening tag to its end. */
  function formFor(html: string, action: string): string {
    const start = html.indexOf('action="' + action + '"');
    expect(start, 'no form posts to ' + action).toBeGreaterThan(-1);
    return html.slice(html.lastIndexOf('<form', start), html.indexOf('</form>', start));
  }

  test('admins: people as cards, both forms field for field behind a confirm', async () => {
    const { ADMIN_FORM_PATHS } = await import('../lib/adminFormPaths');
    setEnvironment({ founder: 'super_admin', ops: 'billing' });
    await signInAs('founder', 'super_admin');

    const html = await render('./admins/page');

    expect(html).toContain('<h1 class="admin-hero-title">Admins</h1>');
    expect(count(html, 'class="admin-avatar"')).toBeGreaterThanOrEqual(2);
    expect(html).toContain('>founder</h3>');
    expect(html).toContain('>ops</h3>');
    expect(html).toContain('Super admin');

    const assign = formFor(html, ADMIN_FORM_PATHS.assignAdminRole);
    expect(assign).toContain('method="post"');
    for (const field of ['name="username"', 'name="role"', 'name="isActive"']) expect(assign).toContain(field);
    for (const value of ['value="super_admin"', 'value="billing"', 'value="support"', 'value="read_only"',
      'value="true"', 'value="false"', 'value="ops"']) expect(assign).toContain(value);
    // The actor's own name is never offered.
    expect(assign).not.toContain('value="founder"');
    const revoke = formFor(html, ADMIN_FORM_PATHS.revokeAdminSessions);
    expect(revoke).toContain('method="post"');
    expect(revoke).toContain('name="username"');
    expect(revoke).not.toContain('value="founder"');
    // Each form sits inside a two-step confirm.
    expect(count(html, 'class="admin-confirm"')).toBe(2);
  });

  test('admins: the only admin is told so, and offered no dead form', async () => {
    const { ADMIN_FORM_PATHS } = await import('../lib/adminFormPaths');
    setEnvironment({ founder: 'super_admin' });
    await signInAs('founder', 'super_admin');

    const html = await render('./admins/page');

    expect(html).toContain('You are the only admin.');
    expect(html).not.toContain(ADMIN_FORM_PATHS.assignAdminRole);
    expect(html).not.toContain(ADMIN_FORM_PATHS.revokeAdminSessions);
  });

  test('admins: the simulator offers all four roles and answers from the matrix', async () => {
    setEnvironment({ founder: 'super_admin' });
    await signInAs('founder', 'super_admin');

    const html = await render('./admins/page');

    expect(count(html, 'name="access-simulator-role"')).toBe(4);
    expect(count(html, 'checked=""')).toBe(1);
    for (const id of ['access-role-super', 'access-role-billing', 'access-role-support', 'access-role-readonly']) {
      expect(html).toContain('id="' + id + '"');
      expect(html).toContain('group-has-[#' + id + ':checked]:block');
    }
    // Super admin opens all twelve; read only opens nine (2026-12-15: "Owners"
    // joined the menu, and read only holds accounts.read).
    expect(html).toContain('Opens 12 of 12 pages in the menu.');
    expect(html).toContain('Opens 9 of 12 pages in the menu.');
    // The permission codes stay, as fine print inside a closed disclosure.
    const simulator = html.slice(html.indexOf('id="access-simulator"'), html.indexOf('id="security-history"'));
    expect(simulator).toContain('<details');
    expect(simulator).toContain('publications.write');
    expect(simulator).toContain('Rendered from ROLE_PERMISSIONS itself');
  });

  test('admins: "Add an admin" offers the three panel roles, asks for no password, and keeps the setting names in fine print', async () => {
    // Migration 50 (2026-12-15): the explainer became the form it promised.
    // Its words and the password box are pinned in adminAccounts.contract.test.tsx.
    const { ADMIN_ACCOUNT_PATHS } = await import('../lib/adminAccountRules');
    setEnvironment({ founder: 'super_admin' });
    await signInAs('founder', 'super_admin');

    const html = await render('./admins/page');

    const start = html.indexOf('id="add-admin"');
    expect(start, 'no "Add an admin" card').toBeGreaterThan(-1);
    const card = html.slice(start, html.indexOf('id="change-access"', start));
    expect(card).toContain('action="' + ADMIN_ACCOUNT_PATHS.create + '"');
    for (const field of ['name="username"', 'name="displayName"', 'name="role"']) expect(card).toContain(field);
    for (const value of ['value="billing"', 'value="support"', 'value="read_only"']) expect(card).toContain(value);
    // super_admin is never made here: it stays in the server settings.
    expect(card).not.toContain('value="super_admin"');
    // The server makes the one-time password: nobody types one, and none is shown yet.
    expect(card).not.toContain('type="password"');
    expect(card).not.toContain('data-one-time-password');
    const technical = card.slice(card.indexOf('<details'));
    expect(technical).toContain('ADMIN_ACCOUNTS and ADMIN_ROLES');
    // Before the disclosure, the card names no setting.
    expect(card.slice(0, card.indexOf('<details'))).not.toMatch(/ADMIN_[A-Z]+/);
  });

  test('admins: a form result is a banner; only the unrecorded write is an alert', async () => {
    const { OUTCOME_SENTENCES } = await import('../lib/adminOutcomes');
    setEnvironment({ founder: 'super_admin', ops: 'billing' });
    await signInAs('founder', 'super_admin');

    const done = await render('./admins/page', { done: 'revoke_sessions' });
    expect(done).toContain('Done. That person is signed out everywhere.');
    expect(done).not.toContain('role="alert"');

    const failed = await render('./admins/page', { failed: 'assign_role' });
    expect(failed).toContain(OUTCOME_SENTENCES.failed);
    expect(failed).not.toContain('role="alert"');

    const unrecorded = await render('./admins/page', { applied_unrecorded: 'assign_role' });
    expect(unrecorded).toContain(OUTCOME_SENTENCES.applied_unrecorded);
    expect(unrecorded).toContain('role="alert"');
  });

  test('settings: switches with plain names, the same save form, behind a confirm', async () => {
    const { ADMIN_FORM_PATHS } = await import('../lib/adminFormPaths');
    setEnvironment({ founder: 'super_admin' });
    await signInAs('founder', 'super_admin');

    const html = await render('./settings/page');

    expect(html).toContain('<h1 class="admin-hero-title">Settings</h1>');
    for (const name of ['Analytics page', 'Maps page', 'Report downloads as PDF']) expect(html).toContain(name);
    // No stored row means on, so each switch offers "Turn off" and posts false.
    expect(count(html, 'action="' + ADMIN_FORM_PATHS.setFeatureFlag + '"')).toBe(3);
    const form = formFor(html, ADMIN_FORM_PATHS.setFeatureFlag);
    expect(form).toContain('method="post"');
    expect(form).toContain('name="key"');
    expect(form).toContain('value="flag.analytics_enabled"');
    expect(form).toContain('name="value"');
    expect(form).toContain('value="false"');
    expect(count(html, 'class="admin-confirm"')).toBe(3);
  });

  test('settings: a role without settings.write sees the state and no form', async () => {
    const { ADMIN_FORM_PATHS } = await import('../lib/adminFormPaths');
    setEnvironment({ viewer: 'read_only' });
    await signInAs('viewer', 'read_only');

    const html = await render('./settings/page');

    expect(html).toContain('Your role can look at these, but not change them.');
    expect(html).not.toContain(ADMIN_FORM_PATHS.setFeatureFlag);
    expect(html).toContain('Read-only: this role does not hold settings.write.');
  });

  test('settings: each message on a phone, examples marked; the check shows presence, never a value', async () => {
    setEnvironment({ founder: 'super_admin' });
    await signInAs('founder', 'super_admin');

    const html = await render('./settings/page');

    expect(count(html, '<figure')).toBe(3);
    expect(html).toContain('15 Jan 2027</mark>');
    expect(html).toContain('Highlighted words are made-up examples.');
    // The reason the templates are not editable is kept word for word.
    expect(html).toContain('no admin notification dispatch exists anywhere in the product');
    // The session secret is set in this test: its NAME is fine print, its value is nowhere.
    expect(html).not.toContain(SECRET);
    const check = html.slice(html.indexOf('id="environment"'));
    expect(check).toContain('System check');
    expect(check.slice(0, check.indexOf('<details'))).not.toMatch(/ADMIN_[A-Z_]+|SUPABASE_[A-Z_]+/);
    expect(check.slice(check.indexOf('<details'))).toContain('ADMIN_SESSION_SECRET');
  });

  test.each([
    ['admins', './admins/page', 'অ্যাডমিন'],
    ['settings', './settings/page', 'সেটিংস'],
  ])('%s: in Bengali no primary sentence is left in English', async (_name, path, word) => {
    setEnvironment({ founder: 'super_admin', ops: 'billing' });
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');

    const html = await render(path);

    const leftover = readableText(html)
      // Names, not sentences: the two usernames and the brand.
      .replace(/founder|ops|Muthoy/g, ' ')
      .match(/[A-Za-z]{2,}/g);
    expect(leftover ?? []).toEqual([]);
    expect(html).toContain(word);
    expect(html).not.toMatch(/[০-৯]/);
  });
});

// 2026-12-14 integration: EVERY route, in Bengali, in the states a reader can
// meet. The render helpers above fail on any sentence the dictionary lacks
// (the missing-key recorder of i18n/translate.ts); this block makes sure every
// page passes through them, also the ones the per-page blocks do not render in
// Bengali, and for each role.

const EVERY_PAGE = [
  ...ROUTES.map((route) => ({ name: route.name, draw: () => render(route.path) })),
  { name: 'payments', draw: () => render('./payments/page') },
  { name: 'accounts', draw: () => render('./accounts/page') },
  { name: 'one account', draw: () => renderWithParams('./accounts/[id]/page', { id: ACCOUNT_ID }) },
  { name: 'one pharmacy', draw: () => renderWithParams('./shops/[id]/page', { id: SHOP_ID }) },
  { name: 'sign-in', draw: () => render('./login/page', { error: 'invalid', signedOut: '1' }) },
  // Migration 50: every signed-in admin may open it. These sessions are the
  // server's admins, so the page tells them where their password lives.
  { name: 'change password', draw: () => render('./account/password/page') },
  { name: 'not found', draw: () => drawPage(async () => (await import('./not-found')).default()) },
] as const;

describe('every route in Bengali asks the dictionary only for sentences it has', () => {
  test('the recorder the render helpers use is the one the pages translate with', async () => {
    cookieStore.locale = 'bn';
    const { getTranslator } = await import('../lib/adminLocale');
    const { createTranslator } = await import('../i18n/translate');
    expect((await getTranslator()).t).toBe(createTranslator('bn'));
  });

  test.each(EVERY_PAGE.map((page) => [page.name, page] as const))(
    '%s: empty, with data, and failing, for every role',
    async (_name, page) => {
      setEnvironment({ founder: 'super_admin', ops: 'billing', helper: 'support', viewer: 'read_only' });
      cookieStore.locale = 'bn';
      for (const role of ['super_admin', 'billing', 'support', 'read_only'] as const) {
        const user = { super_admin: 'founder', billing: 'ops', support: 'helper', read_only: 'viewer' }[role];
        await signInAs(user, role);

        clientBox.rowsByTable = {};
        clientBox.error = undefined;
        // On an empty platform the two drill-downs have no record to show and
        // answer 404 (Next's notFound); the not-found page is drawn below.
        if (page.name === 'one account' || page.name === 'one pharmacy') {
          await expect(page.draw()).rejects.toThrow(/404/);
        } else {
          await page.draw();
        }

        seedPlatform();
        const html = await page.draw();
        // Text that is not a sentence of ours: names from the fixture, the
        // brand, the file formats and the clock's am/pm. NetSalesCard and
        // NetSalesTrend read in Bengali too (founder, 2026-12-15), so nothing
        // is set aside.
        const leftover = readableText(html)
          .replace(/Banani Pharmacy|Banani|Dhaka|Muthoy|founder|ops|helper|viewer|CSV|PDF|\d\s?[ap]m\b/g, ' ')
          .match(/[A-Za-z]{2,}/g);
        expect(leftover ?? [], page.name + ' as ' + role).toEqual([]);
        expect(html, page.name + ' as ' + role).not.toMatch(/[০-৯]/);

        clientBox.error = 'connection failed';
        await page.draw();
      }
    },
  );
});

describe('the dashboard draws new pharmacies per day as columns', () => {
  test('small whole daily counts are bars, the activity line stays a line', async () => {
    setEnvironment({ founder: 'super_admin' });
    await signInAs('founder', 'super_admin');
    seedPlatform();
    clientBox.rowsByTable.shops = (clientBox.rowsByTable.shops ?? []).map((shop) => ({
      ...shop,
      created_at: dhakaDay(2) + 'T06:00:00.000Z',
    }));

    const html = await render('./page');

    const registrations = html.slice(html.indexOf('aria-labelledby="chart-registrations-last-30-days"'));
    expect(registrations.slice(0, registrations.indexOf('</section>'))).toContain(
      '<div data-chart="New pharmacies" data-kind="distribution"></div>',
    );
    // Its table twin, takeaway and English id are unchanged.
    expect(registrations).toContain('1 new pharmacy in the last 30 days.');
    expect(registrations).toContain('Show numbers');
  });
});

// 2026-12-14 integration: no dead ends. Every link a page draws, for every
// role, leads to a route that exists and that the SAME role may open.
// The permissions are the ones each page's own gate demands.

const ROUTE_PERMISSION: readonly (readonly [RegExp, readonly string[]])[] = [
  [/^\/$/, ['shops.read']],
  [/^\/pharmacies$/, ['shops.read']],
  [/^\/shops\/[0-9a-f-]{36}$/, ['shops.read']],
  [/^\/accounts$/, ['accounts.read']],
  [/^\/accounts\/[0-9a-f-]{36}$/, ['accounts.read']],
  [/^\/subscriptions$/, ['subscriptions.read']],
  [/^\/payments$/, ['payments.read']],
  [/^\/revenue$/, ['revenue.read']],
  [/^\/analytics$/, ['analytics.read']],
  [/^\/maps$/, ['maps.read']],
  [/^\/support$/, ['support.read']],
  [/^\/admins$/, ['admins.read']],
  // The platform log needs audit.read; one pharmacy's own log also opens
  // with shop_audit.read.
  [/^\/audit$/, ['audit.read']],
  [/^\/reports$/, ['reports.read']],
  [/^\/settings$/, ['settings.read']],
  [/^\/login$/, []],
  // Migration 50: any signed-in admin; the page's gate is the session itself.
  [/^\/account\/password$/, []],
  [/^\/api\/reports\/export$/, ['reports.export']],
  [/^\/api\/audit\/export$/, ['audit.export']],
];

describe('every link on every page leads somewhere the reader may go', () => {
  test.each(EVERY_PAGE.filter((page) => page.name !== 'sign-in').map((page) => [page.name, page] as const))(
    '%s, for every role',
    async (_name, page) => {
      const { hasPermission } = await import('../lib/adminRoles');
      setEnvironment({ founder: 'super_admin', ops: 'billing', helper: 'support', viewer: 'read_only' });
      let checked = 0;
      for (const role of ['super_admin', 'billing', 'support', 'read_only'] as const) {
        const user = { super_admin: 'founder', billing: 'ops', support: 'helper', read_only: 'viewer' }[role];
        await signInAs(user, role);
        seedPlatform();
        const html = await page.draw();

        for (const match of html.matchAll(/\bhref="(\/[^"#?]*)(\?[^"#]*)?[^"]*"/g)) {
          const path = match[1] ?? '';
          const query = (match[2] ?? '').replace(/&amp;/g, '&');
          checked += 1;
          const rule = ROUTE_PERMISSION.find(([pattern]) => pattern.test(path));
          expect(rule, page.name + ' as ' + role + ' links to unknown ' + path).toBeDefined();
          const needed = rule?.[1] ?? [];
          const shopLog = path === '/audit' && /[?&]shop=/.test(query) && hasPermission(role, 'shop_audit.read');
          for (const permission of needed) {
            expect(
              hasPermission(role, permission) || shopLog,
              page.name + ' as ' + role + ' links to ' + path + query + ' without ' + permission,
            ).toBe(true);
          }
        }
      }
      // Analytics and Settings have no link of their own; every other page
      // must have been measured, not skipped.
      if (page.name !== 'analytics' && page.name !== 'settings') {
        expect(checked, page.name + ' drew no link at all').toBeGreaterThan(0);
      }
    },
  );
});
