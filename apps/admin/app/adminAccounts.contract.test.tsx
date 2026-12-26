// Migration 50 (founder 2026-12-15) — giving a new person admin access: what a
// reader SEES. The pages are INVOKED and rendered with `react-dom/server`
// against a recording client, the way app/adminRoutes.contract.test.tsx does it
// (the harness below is a copy of its smallest part, plus `eq` filtering, so a
// panel-made session reads ITS OWN row). The decisions themselves are pinned
// in lib/adminAuthzAccounts.test.ts, lib/adminLoginAccounts.test.ts,
// lib/adminAccountActions.test.ts and lib/adminAccountRoutes.test.ts; this file
// pins:
//   - /admins: the panel-made accounts with their row actions, the server's
//     admins with none, "Add an admin", and never a salt or a hash;
//   - /account/password: the form for a panel-made account, the plain sentence
//     for an admin set on the server, and the first-sign-in state;
//   - /login: the three new sentences;
//   - a panel-made session gets its permissions from its ROW, every request.

import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const cookieStore = vi.hoisted(() => ({
  value: undefined as string | undefined,
  locale: undefined as string | undefined,
}));
const clientBox = vi.hoisted(() => ({
  calls: [] as { table: string; columns: string; filters: { method: string; args: unknown[] }[] }[],
  // Per table: a table nobody set answers empty.
  rowsByTable: {} as Record<string, Record<string, unknown>[]>,
  error: undefined as string | undefined,
  // The two tables that keep working while `error` fails every other one.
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

vi.mock('../lib/supabaseAdmin', () => ({
  getSupabaseAdmin: () => {
    const failing = (table: string) =>
      clientBox.error !== undefined && !clientBox.healthyTables.includes(table);

    const build = (table: string, columns: string) => {
      const filters: { method: string; args: unknown[] }[] = [];
      clientBox.calls.push({ table, columns, filters });
      const matching = () => (clientBox.rowsByTable[table] ?? []).filter((row) =>
        filters
          .filter((entry) => entry.method === 'eq')
          .every((entry) => String(row[String(entry.args[0])]) === String(entry.args[1])));
      const list = () => {
        if (failing(table)) return { data: null, error: { message: clientBox.error }, count: null };
        const rows = matching();
        const range = filters.find((entry) => entry.method === 'range');
        const [from, to] = (range?.args ?? [0, rows.length]) as [number, number];
        return { data: rows.slice(from, to + 1), error: null, count: rows.length };
      };
      const one = () => (failing(table)
        ? { data: null, error: { message: clientBox.error } }
        : { data: matching()[0] ?? null, error: null });
      const chain: Record<string, unknown> = {
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(list()).then(resolve),
        maybeSingle: () => Promise.resolve(one()),
        single: () => Promise.resolve(one()),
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
      rpc: () => Promise.resolve({ data: null, error: null }),
    };
  },
}));

const { newSessionPayload, signAdminSession } = await import('../lib/adminSession');

type Role = 'super_admin' | 'billing' | 'support' | 'read_only';

const SECRET = 'a'.repeat(32);
// Sentinels: if either ever reaches a page, the page leaked a secret column.
const SALT_SENTINEL = 'f00dfeed'.repeat(4);
const HASH_SENTINEL = 'c0ffee00'.repeat(8);

function setEnvironment(roles: Record<string, Role>): void {
  process.env.ADMIN_SESSION_SECRET = SECRET;
  process.env.ADMIN_ROLES = JSON.stringify(roles);
}

/** An admin set on the server: the cookie every other contract test mints. */
async function signInAs(username: string, role: Role): Promise<void> {
  cookieStore.value = await signAdminSession(
    newSessionPayload({ sub: username, role, epoch: 0, now: Date.now() }),
    SECRET,
  );
}

/** When accountRow()'s password was last set: what a sign-in with it binds the session to. */
const ROW_PASSWORD_CHANGED_AT = '2026-12-11T04:00:00.000Z';

/**
 * A panel-made account. Its permissions come from its row, not from this
 * cookie. The session is bound to the password it was signed in with (S1):
 * by default accountRow()'s, so the row admits it.
 */
async function signInAsPanelAccount(
  username: string,
  role: Role,
  mustChangePassword = false,
  passwordChangedAt: string | null = ROW_PASSWORD_CHANGED_AT,
): Promise<void> {
  const pwc = passwordChangedAt === null ? 0 : Date.parse(passwordChangedAt);
  cookieStore.value = await signAdminSession(
    newSessionPayload({ sub: username, role, epoch: 0, now: Date.now(), kind: 'db', mustChangePassword, pwc }),
    SECRET,
  );
}

function accountRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    username: 'rahim',
    display_name: 'Rahim Uddin',
    role: 'support',
    is_active: true,
    must_change_password: false,
    sessions_revoked_at: null,
    password_changed_at: ROW_PASSWORD_CHANGED_AT,
    last_sign_in_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    created_by: 'founder',
    created_at: '2026-12-10T04:00:00.000Z',
    updated_at: '2026-12-11T04:00:00.000Z',
    password_salt: SALT_SENTINEL,
    password_hash: HASH_SENTINEL,
    ...overrides,
  };
}

const HOUR_MS = 60 * 60 * 1000;

/** An instant `hours` before the real clock, as the table returns it. */
const hoursAgo = (hours: number): string => new Date(Date.now() - hours * HOUR_MS).toISOString();

/**
 * Two accounts: one working, one turned off that has not chosen its password.
 * karim was added an hour ago, so its one-time password is still inside its
 * 72 hours whatever day the suite runs.
 */
function seedAccounts(): void {
  clientBox.rowsByTable.admin_accounts = [
    accountRow({ username: 'karim', display_name: null, role: 'billing', is_active: false,
      must_change_password: true, last_sign_in_at: null, password_changed_at: null, created_at: hoursAgo(1) }),
    accountRow(),
  ];
}

/** One account's `<li>` in the card, found by its name heading. */
function accountItem(card: string, username: string): string {
  const heading = card.indexOf('>' + username + '</h3>');
  expect(heading, 'no account named ' + username).toBeGreaterThan(-1);
  const start = card.lastIndexOf('<li', heading);
  return card.slice(start, card.indexOf('</li>', heading));
}

/** Renders one page. `searchParams` is the promise Next hands a page. */
async function render(path: string, searchParams: Record<string, string> = {}): Promise<string> {
  const routeModule = (await import(path)) as {
    default: (props: { searchParams: Promise<Record<string, string>> }) => Promise<unknown>;
  };
  const build = () => routeModule.default({ searchParams: Promise.resolve(searchParams) });
  if (cookieStore.locale !== 'bn') return renderToStaticMarkup((await build()) as never);
  // In Bengali, every sentence the page asked for and the dictionary lacks fails the render.
  const { collectMissingTranslationsAsync } = await import('../i18n/translate');
  const { result, missing } = await collectMissingTranslationsAsync(async () =>
    renderToStaticMarkup((await build()) as never),
  );
  expect(missing, 'sentences with no Bengali entry').toEqual([]);
  return result;
}

const count = (text: string, part: string): number => text.split(part).length - 1;

/** What a reader sees or hears, minus the fine print the page marks as English. */
function readableText(html: string): string {
  const withoutFinePrint = html.replace(/<(span|p|dd)\b[^>]*\blang="en"[^>]*>[\s\S]*?<\/\1>/g, ' ');
  const names = [...withoutFinePrint.matchAll(/\baria-label="([^"]*)"/g)].map((match) => match[1] ?? '');
  const text = withoutFinePrint.replace(/<[^>]+>/g, ' ');
  return [text, ...names].join(' ').replace(/&[a-z#0-9]+;/gi, ' ');
}

/** English words left in a Bengali page, after the names and the clock's am/pm. */
function leftoverEnglish(html: string): string[] {
  return readableText(html)
    .replace(/Rahim Uddin|rahim|karim|founder|ops|Muthoy|\d\s?[ap]m\b/g, ' ')
    .match(/[A-Za-z]{2,}/g) ?? [];
}

/** From `id="<id>"` to the next card's id, or to the end. */
function section(html: string, id: string, nextId?: string): string {
  const start = html.indexOf('id="' + id + '"');
  expect(start, 'no element with id ' + id).toBeGreaterThan(-1);
  const end = nextId === undefined ? -1 : html.indexOf('id="' + nextId + '"', start);
  return end === -1 ? html.slice(start) : html.slice(start, end);
}

beforeEach(() => {
  cookieStore.value = undefined;
  cookieStore.locale = undefined;
  clientBox.calls = [];
  clientBox.rowsByTable = {};
  clientBox.error = undefined;
  clientBox.healthyTables = ['admin_role_assignments', 'admin_audit_log'];
  vi.resetModules();
});

describe('/admins: the admin accounts', () => {
  test('each panel-made account: its facts, its state, and never a salt or a hash', async () => {
    setEnvironment({ founder: 'super_admin', ops: 'billing' });
    await signInAs('founder', 'super_admin');
    seedAccounts();

    const html = await render('./admins/page');

    const card = section(html, 'admin-accounts', 'add-admin');
    expect(card).toContain('>rahim</h3>');
    expect(card).toContain('>karim</h3>');
    expect(card).toContain('Rahim Uddin');
    expect(card).toContain('Turned on');
    expect(card).toContain('Turned off');
    expect(count(card, 'Must choose a new password')).toBe(1);
    expect(card).toContain('Support');
    expect(card).toContain('Pharmacies, their medicine sheets, and support notes.');
    expect(card).toContain('Billing');
    expect(card).toContain('Plans and money pages.');
    expect(card).toContain('2 hr ago');
    expect(card).toContain('Has not signed in yet');
    expect(card).toContain('10 Dec 2026');
    // The list reads the summary columns only, and the page shows no secret.
    const reads = clientBox.calls.filter((call) => call.table === 'admin_accounts');
    expect(reads.length).toBeGreaterThan(0);
    for (const read of reads) {
      expect(read.columns).not.toContain('password_salt');
      expect(read.columns).not.toContain('password_hash');
    }
    expect(html).not.toContain(SALT_SENTINEL);
    expect(html).not.toContain(HASH_SENTINEL);
  });

  test('a one-time password older than 72 hours reads "Expired: make a new password"', async () => {
    setEnvironment({ founder: 'super_admin', ops: 'billing' });
    await signInAs('founder', 'super_admin');
    clientBox.rowsByTable.admin_accounts = [
      // Added 73 hours ago and never signed in: sign-in now refuses it.
      accountRow({ username: 'karim', must_change_password: true, last_sign_in_at: null, password_changed_at: null,
        created_at: hoursAgo(73) }),
      // Added long ago, but a new password was made an hour ago: still inside.
      accountRow({ must_change_password: true, password_changed_at: hoursAgo(1), created_at: hoursAgo(30 * 24) }),
    ];

    const html = await render('./admins/page');

    const card = section(html, 'admin-accounts', 'add-admin');
    const karim = accountItem(card, 'karim');
    const rahim = accountItem(card, 'rahim');
    expect(karim).toContain('Expired: make a new password');
    expect(karim).not.toContain('Must choose a new password');
    // The way back is the row's own "make a new password" action.
    expect(karim).toContain('Yes, make a new password');
    expect(rahim).toContain('Must choose a new password');
    expect(rahim).not.toContain('Expired');
  });

  test('turning an account off says it signs that person out everywhere', async () => {
    setEnvironment({ founder: 'super_admin', ops: 'billing' });
    await signInAs('founder', 'super_admin');
    seedAccounts();

    const html = await render('./admins/page');

    const rahim = accountItem(section(html, 'admin-accounts', 'add-admin'), 'rahim');
    expect(rahim).toContain('That person is signed out everywhere and cannot sign in. Nothing is deleted.');
    expect(html).not.toContain('from their next page on');
  });

  test('the server\'s admins are listed with no action: "change it there"', async () => {
    setEnvironment({ founder: 'super_admin', ops: 'billing' });
    await signInAs('founder', 'super_admin');
    seedAccounts();

    const html = await render('./admins/page');

    const card = section(html, 'admin-accounts', 'add-admin');
    const server = card.slice(card.indexOf('Set on the server</h3>'));
    expect(server).toContain('>founder</span>');
    expect(server).toContain('>ops</span>');
    expect(count(server, 'Set on the server; change it there.')).toBe(2);
    expect(server).not.toContain('<form');
    // No row action anywhere on the page names a server admin.
    expect(card).not.toContain('name="username" value="founder"');
    expect(card).not.toContain('name="username" value="ops"');
  });

  test('every panel-made account has its four actions, each behind a confirm', async () => {
    const { ADMIN_ACCOUNT_PATHS } = await import('../lib/adminAccountRules');
    setEnvironment({ founder: 'super_admin', ops: 'billing' });
    await signInAs('founder', 'super_admin');
    seedAccounts();

    const html = await render('./admins/page');

    const card = section(html, 'admin-accounts', 'add-admin');
    // Two for the server admins' own access forms, plus four per account.
    expect(count(html, 'class="admin-confirm"')).toBe(2 + 4 * 2);
    expect(count(card, 'action="' + ADMIN_ACCOUNT_PATHS.setRole + '"')).toBe(2);
    expect(count(card, 'action="' + ADMIN_ACCOUNT_PATHS.setActive + '"')).toBe(2);
    expect(count(card, 'action="' + ADMIN_ACCOUNT_PATHS.revokeSessions + '"')).toBe(2);
    // The role form offers the three panel roles only.
    const roleForm = card.slice(card.indexOf('action="' + ADMIN_ACCOUNT_PATHS.setRole + '"'));
    const firstRoleForm = roleForm.slice(0, roleForm.indexOf('</form>'));
    expect(firstRoleForm).toContain('name="username" value="karim"');
    expect(count(firstRoleForm, '<option')).toBe(3);
    expect(firstRoleForm).not.toContain('super_admin');
    // A working account is offered "Turn off" (posts false); a turned-off one "Turn on" (posts true).
    expect(card).toContain('name="isActive" value="true"');
    expect(card).toContain('name="isActive" value="false"');
    // The new password is the server's, behind its own confirm; nothing is shown before it is asked for.
    expect(count(card, 'Yes, make a new password')).toBe(2);
    expect(card).not.toContain('data-one-time-password');
    expect(card).not.toContain('type="password"');
  });

  test('"Add an admin": three roles, each with one plain line, and the password warning is not shown yet', async () => {
    setEnvironment({ founder: 'super_admin', ops: 'billing' });
    await signInAs('founder', 'super_admin');

    const html = await render('./admins/page');

    const card = section(html, 'add-admin', 'change-access');
    expect(card).toContain('Add an admin');
    expect(card).toContain('The panel makes a one-time password.');
    for (const line of ['Plans and money pages.', 'Pharmacies, their medicine sheets, and support notes.', 'Can only look. Cannot change anything.']) {
      expect(card).toContain(line);
    }
    expect(count(card, 'type="radio"')).toBe(3);
    // No role is chosen in advance.
    expect(card).not.toContain('checked=""');
    expect(card).not.toContain('Copy this password now');
    // An empty table is said plainly, with no alert.
    expect(html).toContain('No admin has been added from this panel yet.');
    expect(html).not.toContain('role="alert"');
  });

  test('when the accounts cannot be read, the card says so and the server admins still work', async () => {
    setEnvironment({ founder: 'super_admin', ops: 'billing' });
    await signInAs('founder', 'super_admin');
    clientBox.error = 'relation "admin_accounts" does not exist at db.internal';

    const html = await render('./admins/page');

    expect(html).toContain('The admin accounts could not be loaded.');
    expect(html).toContain('Admins set on the server can still sign in.');
    expect(html).not.toContain('does not exist');
    expect(html).not.toContain('db.internal');
    // The server's admins and their own forms are untouched by the failure.
    expect(html).toContain('>founder</h3>');
    expect(html).toContain('id="change-access"');
  });

  test('in Bengali, with accounts, no primary sentence is left in English', async () => {
    setEnvironment({ founder: 'super_admin', ops: 'billing' });
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');
    seedAccounts();

    const html = await render('./admins/page');

    expect(leftoverEnglish(html)).toEqual([]);
    expect(html).toContain('অ্যাডমিন অ্যাকাউন্ট');
    expect(html).not.toMatch(/[০-৯]/);
  });

  test('in Bengali, an expired one-time password reads in Bengali too', async () => {
    setEnvironment({ founder: 'super_admin', ops: 'billing' });
    cookieStore.locale = 'bn';
    await signInAs('founder', 'super_admin');
    clientBox.rowsByTable.admin_accounts = [
      accountRow({ username: 'karim', must_change_password: true, last_sign_in_at: null, password_changed_at: null,
        created_at: hoursAgo(73) }),
    ];

    const html = await render('./admins/page');

    expect(leftoverEnglish(html)).toEqual([]);
    expect(html).toContain('মেয়াদ শেষ: নতুন পাসওয়ার্ড তৈরি করুন');
    expect(html).not.toMatch(/[০-৯]/);
  });

  test('a panel-made account is refused /admins: only super_admin holds admins.read', async () => {
    setEnvironment({ founder: 'super_admin' });
    clientBox.rowsByTable.admin_accounts = [accountRow({ role: 'support' })];
    await signInAsPanelAccount('rahim', 'support');

    const html = await render('./admins/page');

    expect(html).toContain('does not have access');
    expect(html).not.toContain('id="add-admin"');
  });
});

describe('/account/password', () => {
  test('an admin set on the server is told where the password lives, and offered no form', async () => {
    setEnvironment({ founder: 'super_admin' });
    await signInAs('founder', 'super_admin');

    const html = await render('./account/password/page');

    expect(html).toContain('<h1 class="admin-hero-title">Change password</h1>');
    expect(html).toContain('Your password is set on the server. Ask the person who runs the server to change it.');
    expect(html).not.toContain('<form');
    expect(html).not.toContain('type="password"');
    expect(html).toContain('href="/"');
  });

  test('a panel-made account gets the three fields, bounded, posting to the change route', async () => {
    const { ADMIN_ACCOUNT_PATHS } = await import('../lib/adminAccountRules');
    setEnvironment({ founder: 'super_admin' });
    clientBox.rowsByTable.admin_accounts = [accountRow()];
    await signInAsPanelAccount('rahim', 'support');

    const html = await render('./account/password/page');

    const form = html.slice(html.indexOf('<form'), html.indexOf('</form>'));
    expect(form).toContain('method="post"');
    expect(form).toContain('action="' + ADMIN_ACCOUNT_PATHS.changePassword + '"');
    expect(count(form, 'type="password"')).toBe(3);
    for (const field of ['name="currentPassword"', 'name="newPassword"', 'name="confirmPassword"']) expect(form).toContain(field);
    expect(count(form, 'minLength="12"')).toBe(2);
    expect(count(form, 'maxLength="128"')).toBe(2);
    expect(form).toContain('autoComplete="new-password"');
    expect(html).toContain('At least 12 characters. Do not use your username.');
    expect(html).not.toContain('Choose your own password first.');
    expect(html).toContain('href="/"');
    // Its own row was read, as the gate, and nothing else of the platform.
    expect(new Set(clientBox.calls.map((call) => call.table))).toEqual(new Set(['admin_accounts']));
  });

  test('a first sign-in must choose a password, and is offered no way elsewhere', async () => {
    setEnvironment({ founder: 'super_admin' });
    clientBox.rowsByTable.admin_accounts = [accountRow({ must_change_password: true })];
    await signInAsPanelAccount('rahim', 'support', true);

    const html = await render('./account/password/page');

    expect(html).toContain('Choose your own password first.');
    expect(html).toContain('The one-time password you were given.');
    expect(html).not.toContain('href="/"');
  });

  test.each([
    ['too_short', 'The new password must be at least 12 characters long.'],
    ['contains_username', 'The new password must not contain your username.'],
    ['mismatch', 'The two new passwords are not the same.'],
    ['wrong_current', 'The current password is not right.'],
    ['throttled', 'Too many wrong tries. Wait a few minutes, then try again.'],
    ['failed', 'The password was not changed. Try again shortly.'],
  ])('?problem=%s says what to fix', async (problem, sentence) => {
    setEnvironment({ founder: 'super_admin' });
    clientBox.rowsByTable.admin_accounts = [accountRow()];
    await signInAsPanelAccount('rahim', 'support');

    const html = await render('./account/password/page', { problem });

    expect(html).toContain(sentence);
    expect(html).toContain('role="alert"');
  });

  test('an unknown ?problem= shows nothing at all', async () => {
    setEnvironment({ founder: 'super_admin' });
    clientBox.rowsByTable.admin_accounts = [accountRow()];
    await signInAsPanelAccount('rahim', 'support');

    const html = await render('./account/password/page', { problem: '<script>x</script>' });

    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain('<script>');
  });

  test('a panel-made session whose account is gone, or none at all, is refused', async () => {
    setEnvironment({ founder: 'super_admin' });
    await signInAsPanelAccount('rahim', 'support');

    expect(await render('./account/password/page')).toMatch(/session has ended/);

    cookieStore.value = undefined;
    expect(await render('./account/password/page')).toMatch(/session has ended/);
  });

  test('in Bengali, a first sign-in with a problem reads in Bengali', async () => {
    setEnvironment({ founder: 'super_admin' });
    cookieStore.locale = 'bn';
    clientBox.rowsByTable.admin_accounts = [accountRow({ must_change_password: true })];
    await signInAsPanelAccount('rahim', 'support', true);

    const html = await render('./account/password/page', { problem: 'too_short' });

    expect(leftoverEnglish(html)).toEqual([]);
    expect(html).toContain('পাসওয়ার্ড বদলান');
    expect(html).not.toMatch(/[০-৯]/);
  });
});

describe('/login: the new sentences', () => {
  // "Unavailable" follows only a RIGHT password that cannot be given a session
  // for a minute (a clock ahead). An unreadable account table answers the same
  // "not accepted" as any other failure (lib/adminLoginAccounts.test.ts).
  test('a right password that cannot get a session yet: one plain sentence, no detail', async () => {
    const html = await render('./login/page', { error: 'unavailable' });

    expect(html).toContain('Sign-in is unavailable right now. Try again shortly.');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('Those credentials were not accepted.');
  });

  test('a password change asks for a fresh sign-in, and says when it was not recorded', async () => {
    const recorded = await render('./login/page', { passwordChanged: '1' });
    expect(recorded).toContain('Password changed. Sign in again.');
    expect(recorded).not.toContain('role="alert"');

    const unrecorded = await render('./login/page', { passwordChanged: 'unrecorded' });
    expect(unrecorded).toContain('Password changed. Sign in again.');
    expect(unrecorded).toContain('The change was made, but it was not written to the activity log.');
    expect(unrecorded).toContain('role="alert"');

    expect(await render('./login/page', { passwordChanged: 'yes' })).not.toContain('Password changed.');
  });

  test('in Bengali', async () => {
    cookieStore.locale = 'bn';

    const cases: Record<string, string>[] = [{ error: 'unavailable' }, { passwordChanged: 'unrecorded' }];
    for (const params of cases) {
      const html = await render('./login/page', params);
      expect(leftoverEnglish(html)).toEqual([]);
      expect(html).not.toMatch(/[০-৯]/);
    }
  });
});

describe('a panel-made session is what its ROW says, on every request', () => {
  test('the row\'s role decides, not the cookie\'s claim', async () => {
    setEnvironment({ founder: 'super_admin' });
    await signInAsPanelAccount('rahim', 'support');

    // support holds maps.read; read only does not.
    clientBox.rowsByTable.admin_accounts = [accountRow({ role: 'support' })];
    const allowed = await render('./maps/page');
    expect(allowed).toContain('<h1 class="admin-hero-title">Maps</h1>');
    expect(allowed).not.toContain('does not have access');

    clientBox.calls = [];
    clientBox.rowsByTable.admin_accounts = [accountRow({ role: 'read_only' })];
    const narrowed = await render('./maps/page');
    expect(narrowed).toContain('does not have access');
    // Refused after reading only the account row (and recording the refusal).
    expect(clientBox.calls.map((call) => call.table).filter((table) => table !== 'admin_audit_log'))
      .toEqual(['admin_accounts']);
  });

  test('a turned-off account is signed out on its next page', async () => {
    setEnvironment({ founder: 'super_admin' });
    clientBox.rowsByTable.admin_accounts = [accountRow({ is_active: false })];
    await signInAsPanelAccount('rahim', 'support');

    expect(await render('./pharmacies/page')).toMatch(/session has ended/);
  });

  // S1: a sign-in still under way with the OLD password when the password
  // changed. Its cookie was issued after the change (nothing in this row's
  // sessions_revoked_at refuses it); only the password it carries does.
  test('a session signed in with a password the row no longer holds is signed out on its next page', async () => {
    setEnvironment({ founder: 'super_admin' });
    clientBox.rowsByTable.admin_accounts = [accountRow({ role: 'support' })];

    // Signed in with the password the account was made with, before the 2026-12-11 one.
    await signInAsPanelAccount('rahim', 'support', false, null);
    expect(await render('./maps/page')).toMatch(/session has ended/);

    // An older changed password is refused the same way.
    await signInAsPanelAccount('rahim', 'support', false, '2026-12-10T09:00:00.000Z');
    expect(await render('./maps/page')).toMatch(/session has ended/);

    // Control: the same row, a session signed in with the password it holds now.
    await signInAsPanelAccount('rahim', 'support');
    const admitted = await render('./maps/page');
    expect(admitted).toContain('<h1 class="admin-hero-title">Maps</h1>');
    expect(admitted).not.toMatch(/session has ended/);
  });

  test('an account that must choose its password can open no page but the password page', async () => {
    setEnvironment({ founder: 'super_admin' });
    clientBox.rowsByTable.admin_accounts = [accountRow({ must_change_password: true })];
    await signInAsPanelAccount('rahim', 'support', true);

    const html = await render('./pharmacies/page');

    expect(html).toContain('does not have access');
    expect(clientBox.calls.map((call) => call.table)).not.toContain('shops');
  });
});
