// Migration 50 (founder 2026-12-15) — lib/adminAccountStore.ts, executed
// against a recording fake client.
//
// What has to be true, and is asserted one by one:
//
//  - a row is PARSED, never trusted: an unknown shape (super_admin above all,
//    a missing column, a malformed salt or hash) THROWS instead of reading as
//    "no such account";
//  - every read and write names its columns exactly, and the list and the
//    summary never carry the salt or hash, even when the client answers with
//    them (the local acceptance mock answers whole rows);
//  - absence is null or 'not_found', and a failed read or write THROWS, so a
//    sign-in or an access decision fails closed;
//  - every write validates its input BEFORE any client call, stamps
//    updated_at, and touches exactly one row or reports not_found;
//  - the revocation point only moves forward, and updated_at is always now;
//  - created_by takes any server-environment name (isAdminUsername, any
//    case), while the account's own username keeps the strict pattern;
//  - turning an account off ends its sessions, and turning it on again never
//    brings back a cookie issued before the turn-off;
//  - an owner's own password change loses to a reset that landed first;
//  - a log line carries an error code, never a driver message, detail or secret;
//  - and this module is the only shipped code that reaches the table.

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { isAdminUsername } from '@muthoy/validation';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { accountSessionIssuedAt, passwordChangeMark, resolveAccountAuthority } from './adminAccountRules';
import {
  ADMIN_ACCOUNT_LIST_LIMIT,
  ADMIN_ACCOUNT_RECORD_COLUMNS,
  ADMIN_ACCOUNT_ROLES,
  ADMIN_ACCOUNT_SUMMARY_COLUMNS,
  ADMIN_ACCOUNT_USERNAME_PATTERN,
  findAdminAccount,
  findAdminAccountForSignIn,
  insertAdminAccount,
  isAdminAccountRole,
  listAdminAccounts,
  parseAdminAccountRecordRow,
  parseAdminAccountSummaryRow,
  recordAdminAccountSignIn,
  revokeAdminAccountSessions,
  setAdminAccountActive,
  setAdminAccountPassword,
  updateAdminAccountRole,
  type AdminAccountStoreDeps,
  type NewAdminAccount,
} from './adminAccountStore';
import { HASH_HEX_LENGTH, SALT_HEX_LENGTH } from './adminIdentity';
import { AdminDataError } from './errors';

const ADMIN_ROOT = join(import.meta.dirname, '..');
const MIGRATION = join(
  ADMIN_ROOT, '..', '..', 'backend', 'supabase', 'migrations', '20261215000000_admin_accounts.sql',
);

const NOW = new Date('2026-12-15T06:00:00.000Z');
const NOW_ISO = NOW.toISOString();
/** Obviously synthetic hex, at the widths the table demands. */
const SALT = 'ab'.repeat(16);
const HASH = 'cd'.repeat(32);
/** The table's created_by check, verbatim (admin_accounts_created_by_check). */
const CREATED_BY_CHECK = '^\\S{1,64}$';
/** One character, three UTF-8 bytes: a limit counted in bytes would refuse 80 of them. */
const BENGALI_LETTER = 'অ';
/**
 * One character, two UTF-16 code units, four UTF-8 bytes: a limit counted in
 * string .length would refuse 41 of them. The table counts characters
 * (char_length), and so must every write.
 */
const EMOJI = '\u{1F600}';
/**
 * The password mark of a session signed in while the row's
 * password_changed_at is still null (passwordChangeMark in
 * lib/adminAccountRules.ts): every row below starts that way.
 */
const FIRST_PASSWORD = 0;

const SUMMARY_KEYS = [
  'createdAt', 'createdBy', 'displayName', 'isActive', 'lastSignInAt', 'mustChangePassword',
  'passwordChangedAt', 'role', 'sessionsRevokedAt', 'sessionsRevokedAtMs', 'updatedAt', 'username',
];

/** A row as PostgREST would answer it. An override of `undefined` REMOVES the column. */
function storedRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const row: Record<string, unknown> = {
    username: 'ops.desk',
    display_name: 'Ops Desk',
    role: 'support',
    is_active: true,
    must_change_password: true,
    sessions_revoked_at: null,
    password_changed_at: null,
    last_sign_in_at: null,
    created_by: 'founder',
    created_at: '2026-12-15T05:00:00.000Z',
    updated_at: '2026-12-15T05:00:00.000Z',
    password_salt: SALT,
    password_hash: HASH,
    ...overrides,
  };
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined));
}

interface FakeError { code: string; message: string; details?: string }

interface FakeCall {
  op: 'select' | 'insert' | 'update';
  table: string;
  columns?: string;
  values?: Record<string, unknown>;
  filters: { method: string; args: unknown[] }[];
}

interface FakeOptions {
  /** The `data` each SELECT answers, in order; the last one repeats. */
  selects?: unknown[];
  selectError?: FakeError;
  /** The `data` each INSERT/UPDATE ... RETURNING answers, in order; the last one repeats. */
  writes?: unknown[];
  writeError?: FakeError;
}

/**
 * A PostgREST-shaped fake, narrow on purpose: it answers exactly the shapes
 * lib/adminAccountStore.ts issues (select→eq/order→limit/range,
 * insert→select, update→eq/or→select) and records every call, so "no client
 * call happened" is a provable assertion rather than a belief.
 */
function createAccountClient(options: FakeOptions = {}) {
  const calls: FakeCall[] = [];
  let selectCount = 0;
  let writeCount = 0;

  function nth(list: unknown[] | undefined, index: number): unknown {
    if (list === undefined || list.length === 0) return [];
    return list[Math.min(index, list.length - 1)];
  }
  function selectAnswer() {
    const data = nth(options.selects, selectCount);
    selectCount += 1;
    return options.selectError ? { data: null, error: options.selectError } : { data, error: null };
  }
  function writeAnswer() {
    const data = nth(options.writes, writeCount);
    writeCount += 1;
    return options.writeError ? { data: null, error: options.writeError } : { data, error: null };
  }
  function builder(
    call: FakeCall,
    chained: readonly string[],
    terminal: Record<string, () => unknown>,
  ): Record<string, unknown> {
    const chain: Record<string, unknown> = {};
    for (const method of chained) {
      chain[method] = (...args: unknown[]) => {
        call.filters.push({ method, args });
        return chain;
      };
    }
    for (const [method, finish] of Object.entries(terminal)) {
      chain[method] = (...args: unknown[]) => {
        call.filters.push({ method, args });
        return Promise.resolve(finish());
      };
    }
    return chain;
  }

  const client = {
    from(table: string) {
      return {
        select(columns: string) {
          const call: FakeCall = { op: 'select', table, columns, filters: [] };
          calls.push(call);
          return builder(call, ['eq', 'order'], { limit: selectAnswer, range: selectAnswer });
        },
        insert(values: Record<string, unknown>) {
          const call: FakeCall = { op: 'insert', table, values, filters: [] };
          calls.push(call);
          return builder(call, [], { select: writeAnswer });
        },
        update(values: Record<string, unknown>) {
          const call: FakeCall = { op: 'update', table, values, filters: [] };
          calls.push(call);
          return builder(call, ['eq', 'or'], { select: writeAnswer });
        },
      };
    },
  };

  return { client: client as never, calls };
}

type TableRow = Record<string, unknown>;
type Where = (row: TableRow) => boolean;
interface ReadChain { eq(column: string, value: unknown): ReadChain; limit(count: number): Promise<unknown> }
interface WriteChain {
  eq(column: string, value: unknown): WriteChain;
  or(filter: string): WriteChain;
  select(columns: string): Promise<unknown>;
}

/** The only or() filter the store sends: the revocation point is unset or earlier. */
function earlierPoint(filter: string): Where {
  const match = /^sessions_revoked_at\.is\.null,sessions_revoked_at\.lt\."([^"]+)"$/.exec(filter);
  if (match === null) throw new Error('unexpected or() filter: ' + filter);
  const limit = Date.parse(match[1] ?? '');
  return (row) => row.sessions_revoked_at === null || Date.parse(String(row.sessions_revoked_at)) < limit;
}

/**
 * A one-table fake that APPLIES what it is sent, for following one row through
 * several writes: equality filters, the forward-only or() filter (any other
 * filter throws) and the update's values. Narrow like the recording fake: it
 * answers select→eq→limit and update→eq/or→select only.
 */
function createAccountTable(initial: readonly TableRow[]) {
  let rows: TableRow[] = initial.map((row) => ({ ...row }));
  const matching = (where: readonly Where[]) => rows.filter((row) => where.every((test) => test(row)));
  const answer = (data: unknown) => Promise.resolve({ data, error: null });

  const client = {
    from(table: string) {
      expect(table).toBe('admin_accounts');
      return {
        select(): ReadChain {
          const where: Where[] = [];
          const chain: ReadChain = {
            eq: (column, value) => { where.push((row) => row[column] === value); return chain; },
            limit: () => answer(matching(where).map((row) => ({ ...row }))),
          };
          return chain;
        },
        update(values: TableRow): WriteChain {
          const where: Where[] = [];
          const chain: WriteChain = {
            eq: (column, value) => { where.push((row) => row[column] === value); return chain; },
            or: (filter) => { where.push(earlierPoint(filter)); return chain; },
            select: () => {
              const touched = matching(where);
              rows = rows.map((row) => (touched.includes(row) ? { ...row, ...values } : row));
              return answer(touched.map((row) => ({ username: row.username })));
            },
          };
          return chain;
        },
      };
    },
  };

  return { client: client as never, row: (username: string) => rows.find((row) => row.username === username) };
}

function deps(client: AdminAccountStoreDeps['client']): AdminAccountStoreDeps {
  return { client, now: () => NOW };
}

function depsAt(now: Date, client: AdminAccountStoreDeps['client']): AdminAccountStoreDeps {
  return { client, now: () => now };
}

/** A driver error whose message and detail quote secrets, as a real one can. */
function leakyError(code: string): FakeError {
  return {
    code,
    message: 'new row violates check constraint, password_hash=' + HASH,
    details: 'Failing row contains (ops.desk, ' + SALT + ', ' + HASH + ')',
  };
}

const ONE_ROW = [{ username: 'ops.desk' }];
const FORWARD_ONLY = 'sessions_revoked_at.is.null,sessions_revoked_at.lt."' + NOW_ISO + '"';

let errorSpy: { mock: { calls: unknown[][] }; mockRestore: () => void };

beforeEach(() => {
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  errorSpy.mockRestore();
});

function logged(): string {
  return errorSpy.mock.calls.flat().map(String).join(' ');
}

function expectNoLeak(text: string): void {
  expect(text).not.toContain(SALT);
  expect(text).not.toContain(HASH);
  expect(text).not.toContain('Failing row');
  expect(text).not.toContain('check constraint');
}

describe('the row parsers refuse what they cannot read', () => {
  test('parses a record row, secrets included', () => {
    expect(parseAdminAccountRecordRow(storedRow({ sessions_revoked_at: '2026-12-15T05:30:00.000Z' }))).toEqual({
      username: 'ops.desk',
      displayName: 'Ops Desk',
      role: 'support',
      isActive: true,
      mustChangePassword: true,
      sessionsRevokedAt: '2026-12-15T05:30:00.000Z',
      sessionsRevokedAtMs: Date.parse('2026-12-15T05:30:00.000Z'),
      passwordChangedAt: null,
      lastSignInAt: null,
      createdBy: 'founder',
      createdAt: '2026-12-15T05:00:00.000Z',
      updatedAt: '2026-12-15T05:00:00.000Z',
      passwordSalt: SALT,
      passwordHash: HASH,
    });
  });

  test('a summary never carries the secrets, even from a row that holds them', () => {
    const summary = parseAdminAccountSummaryRow({ ...storedRow(), id: 'mock-row-id' });
    expect(Object.keys(summary).sort()).toEqual(SUMMARY_KEYS);
    expectNoLeak(JSON.stringify(summary));
  });

  test.each([
    ['null', null],
    ['a list', [storedRow()]],
    ['a string', 'ops.desk'],
  ])('refuses a row that is %s', (_label, value) => {
    expect(() => parseAdminAccountSummaryRow(value)).toThrow(AdminDataError);
  });

  test.each([
    ['a super_admin role', { role: 'super_admin' }],
    ['an unknown role', { role: 'owner' }],
    ['a missing role', { role: undefined }],
    ['an upper-case username', { username: 'Ops' }],
    ['a username the table cannot hold', { username: 'ops desk' }],
    ['an empty created_by', { created_by: '' }],
    ['a created_by with a space', { created_by: 'a b' }],
    ['a 65-character created_by', { created_by: 'x'.repeat(65) }],
    ['a missing created_by', { created_by: undefined }],
    ['a string where a flag belongs', { is_active: 'true' }],
    ['a missing flag', { must_change_password: undefined }],
    ['a revocation point that is not a time', { sessions_revoked_at: 'yesterday' }],
    ['a missing sign-in column', { last_sign_in_at: undefined }],
    ['a missing created_at', { created_at: undefined }],
    ['a blank display name', { display_name: '   ' }],
    ['an 81-character display name', { display_name: 'x'.repeat(81) }],
    ['a missing display name column', { display_name: undefined }],
    ['a number for a display name', { display_name: 7 }],
  ])('refuses %s instead of reading it as absent', (_label, overrides) => {
    expect(() => parseAdminAccountSummaryRow(storedRow(overrides))).toThrow(AdminDataError);
  });

  test.each([
    ['an upper-case salt', { password_salt: 'AB'.repeat(16) }],
    ['a short salt', { password_salt: 'ab'.repeat(15) }],
    ['a plain-text password as the hash', { password_hash: 'hunter2' }],
    ['a salt-width hash', { password_hash: SALT }],
    ['a missing hash', { password_hash: undefined }],
  ])('the sign-in parser refuses %s', (_label, overrides) => {
    expect(() => parseAdminAccountRecordRow(storedRow(overrides))).toThrow(AdminDataError);
  });

  test('reads a display name as stored, its limit counted in code points like char_length', () => {
    expect(parseAdminAccountSummaryRow(storedRow({ display_name: '  Ops Desk  ' })).displayName)
      .toBe('  Ops Desk  ');
    // 80 code points that are 160 UTF-16 units: the database says 80.
    const astral = '\u{1F600}'.repeat(80);
    expect(parseAdminAccountSummaryRow(storedRow({ display_name: astral })).displayName).toBe(astral);
    expect(() => parseAdminAccountSummaryRow(storedRow({ display_name: '\u{1F600}'.repeat(81) })))
      .toThrow(AdminDataError);
    // 80 Bengali letters are 240 bytes: the database says 80 here too.
    const bengali = BENGALI_LETTER.repeat(80);
    expect(parseAdminAccountSummaryRow(storedRow({ display_name: bengali })).displayName).toBe(bengali);
    expect(() => parseAdminAccountSummaryRow(storedRow({ display_name: BENGALI_LETTER.repeat(81) })))
      .toThrow(AdminDataError);
  });

  test.each(['Founder', 'admin@muthoy', 'x'.repeat(64)])(
    'reads created_by %j as stored: any server-environment name',
    (createdBy) => {
      expect(parseAdminAccountSummaryRow(storedRow({ created_by: createdBy })).createdBy).toBe(createdBy);
    },
  );
});

describe('the store and the table agree', () => {
  const sql = readFileSync(MIGRATION, 'utf8');

  test('the column lists name every table column exactly once, secrets only in the record list', () => {
    const start = sql.indexOf('create table public.admin_accounts (');
    const body = sql.slice(start, sql.indexOf('\n);', start));
    expect(start).toBeGreaterThan(-1);
    const tableColumns = [...body.matchAll(/^ {2}([a-z_]+) (?:text|boolean|timestamptz)\b/gm)]
      .map((match) => match[1]);
    const record = ADMIN_ACCOUNT_RECORD_COLUMNS.split(',');
    const summary = ADMIN_ACCOUNT_SUMMARY_COLUMNS.split(',');

    expect(tableColumns).toHaveLength(13);
    expect([...record].sort()).toEqual([...tableColumns].sort());
    expect(record).toEqual([...summary, 'password_salt', 'password_hash']);
    expect(ADMIN_ACCOUNT_SUMMARY_COLUMNS).not.toMatch(/password_salt|password_hash|\*/);
  });

  test('the username pattern and the role list are the database checks, verbatim', () => {
    expect(sql).toContain("check (username ~ '" + ADMIN_ACCOUNT_USERNAME_PATTERN.source + "')");
    expect(sql).toContain(
      'check (role in (' + ADMIN_ACCOUNT_ROLES.map((role) => "'" + role + "'").join(', ') + '))',
    );
    expect(isAdminAccountRole('super_admin')).toBe(false);
  });

  test('created_by takes any server-environment name, and the store is never looser than the table', () => {
    // The environment's rule, not the username pattern: a super_admin called
    // 'Founder' can add accounts.
    expect(sql).toContain("check (created_by ~ '" + CREATED_BY_CHECK + "')");
    const tableCheck = new RegExp(CREATED_BY_CHECK);
    const samples = [
      'Founder', 'admin@muthoy', 'ops.desk', 'রহিম', 'x'.repeat(64),
      '', 'a b', 'tab\there', 'line\n', 'x'.repeat(65),
    ];
    const accepted = samples.filter((sample) => isAdminUsername(sample));
    expect(accepted).toEqual(['Founder', 'admin@muthoy', 'ops.desk', 'রহিম', 'x'.repeat(64)]);
    for (const sample of accepted) expect(tableCheck.test(sample), JSON.stringify(sample)).toBe(true);
  });

  test('a salt and hash are the widths the server-environment accounts use', () => {
    // So one key-derivation output fits both kinds of account.
    const at = (salt: string, hash: string) =>
      () => parseAdminAccountRecordRow(storedRow({ password_salt: salt, password_hash: hash }));
    expect(at('a'.repeat(SALT_HEX_LENGTH), 'b'.repeat(HASH_HEX_LENGTH))).not.toThrow();
    expect(at('a'.repeat(SALT_HEX_LENGTH + 1), HASH)).toThrow(AdminDataError);
    expect(at(SALT, 'b'.repeat(HASH_HEX_LENGTH - 1))).toThrow(AdminDataError);
  });
});

describe('reading one account', () => {
  test('reads by username with the exact summary columns', async () => {
    const { client, calls } = createAccountClient({ selects: [[storedRow()]] });

    expect((await findAdminAccount('ops.desk', deps(client)))?.username).toBe('ops.desk');
    expect(calls).toEqual([{
      op: 'select',
      table: 'admin_accounts',
      columns: ADMIN_ACCOUNT_SUMMARY_COLUMNS,
      filters: [{ method: 'eq', args: ['username', 'ops.desk'] }, { method: 'limit', args: [2] }],
    }]);
  });

  test('the sign-in read is the only one that asks for the salt and hash', async () => {
    const { client, calls } = createAccountClient({ selects: [[storedRow()]] });

    const record = await findAdminAccountForSignIn('ops.desk', deps(client));
    expect(record?.passwordSalt).toBe(SALT);
    expect(record?.passwordHash).toBe(HASH);
    expect(calls[0]?.columns).toBe(ADMIN_ACCOUNT_RECORD_COLUMNS);
  });

  test('is null when there is no such account', async () => {
    const { client } = createAccountClient({ selects: [[]] });
    expect(await findAdminAccount('ops.desk', deps(client))).toBeNull();
    expect(await findAdminAccountForSignIn('ops.desk', deps(client))).toBeNull();
  });

  test.each(['', 'Ops', 'ops desk', 'a'.repeat(33), 'ops\n'])(
    'is null for %j without asking the database, which cannot hold it',
    async (username) => {
      const { client, calls } = createAccountClient({ selects: [[storedRow()]] });
      expect(await findAdminAccount(username, deps(client))).toBeNull();
      expect(await findAdminAccountForSignIn(username, deps(client))).toBeNull();
      expect(calls).toEqual([]);
    },
  );

  test('a failed read THROWS, so a sign-in fails closed, and logs only the code', async () => {
    const { client } = createAccountClient({ selectError: leakyError('57014') });

    const failure = await findAdminAccountForSignIn('ops.desk', deps(client)).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AdminDataError);
    expectNoLeak(String((failure as Error).message));
    expect(logged()).toContain('code 57014');
    expectNoLeak(logged());
  });

  test.each([
    ['a super_admin row', [storedRow({ role: 'super_admin' })]],
    ['two rows', [storedRow(), storedRow()]],
    ['a row for somebody else', [storedRow({ username: 'ops.two' })]],
    ['an answer that is not a list', null],
    ['an answer that is not rows', ['ops.desk']],
  ])('%s THROWS rather than reading as no account', async (_label, answer) => {
    const { client } = createAccountClient({ selects: [answer] });
    await expect(findAdminAccount('ops.desk', deps(client))).rejects.toBeInstanceOf(AdminDataError);
  });
});

describe('listing accounts', () => {
  test('lists by username, bounded, with the summary columns', async () => {
    const { client, calls } = createAccountClient({
      selects: [[storedRow(), storedRow({ username: 'ops.two', display_name: null })]],
    });

    const accounts = await listAdminAccounts(deps(client));
    expect(accounts.map((account) => account.username)).toEqual(['ops.desk', 'ops.two']);
    expect(ADMIN_ACCOUNT_LIST_LIMIT).toBe(200);
    expect(calls).toEqual([{
      op: 'select',
      table: 'admin_accounts',
      columns: ADMIN_ACCOUNT_SUMMARY_COLUMNS,
      filters: [
        { method: 'order', args: ['username', { ascending: true }] },
        { method: 'range', args: [0, ADMIN_ACCOUNT_LIST_LIMIT - 1] },
      ],
    }]);
  });

  test('never returns a salt or hash, even from a client that answers whole rows', async () => {
    // The local acceptance mock ignores the column list and answers every column.
    const { client } = createAccountClient({ selects: [[{ ...storedRow(), id: 'mock-row-id' }]] });

    const accounts = await listAdminAccounts(deps(client));
    expectNoLeak(JSON.stringify(accounts));
    for (const account of accounts) expect(Object.keys(account).sort()).toEqual(SUMMARY_KEYS);
  });

  test('a failed list throws, and one malformed row fails the whole list', async () => {
    const failing = createAccountClient({ selectError: leakyError('PGRST301') });
    await expect(listAdminAccounts(deps(failing.client))).rejects.toBeInstanceOf(AdminDataError);
    expectNoLeak(logged());

    const malformed = createAccountClient({ selects: [[storedRow(), storedRow({ role: 'super_admin' })]] });
    await expect(listAdminAccounts(deps(malformed.client))).rejects.toBeInstanceOf(AdminDataError);
  });
});

describe('adding an account', () => {
  const NEW_ACCOUNT: NewAdminAccount = {
    username: 'ops.desk',
    displayName: '  Ops Desk  ',
    role: 'support',
    passwordSalt: SALT,
    passwordHash: HASH,
    createdBy: 'founder',
  };

  test('writes exactly the new row, stamped now, and proves it landed', async () => {
    const { client, calls } = createAccountClient({ writes: [ONE_ROW] });

    expect(await insertAdminAccount(NEW_ACCOUNT, deps(client))).toBe('created');
    expect(calls).toEqual([{
      op: 'insert',
      table: 'admin_accounts',
      values: {
        username: 'ops.desk',
        display_name: 'Ops Desk',
        role: 'support',
        password_salt: SALT,
        password_hash: HASH,
        is_active: true,
        must_change_password: true,
        // From its creation: no session from before this row existed counts.
        sessions_revoked_at: NOW_ISO,
        password_changed_at: null,
        last_sign_in_at: null,
        created_by: 'founder',
        created_at: NOW_ISO,
        updated_at: NOW_ISO,
      },
      filters: [{ method: 'select', args: ['username'] }],
    }]);
  });

  test('honours mustChangePassword: false and a null display name', async () => {
    const { client, calls } = createAccountClient({ writes: [ONE_ROW] });

    await insertAdminAccount({ ...NEW_ACCOUNT, displayName: null, mustChangePassword: false }, deps(client));
    expect(calls[0]?.values).toMatchObject({ display_name: null, must_change_password: false });
  });

  test.each(['Founder', 'admin@muthoy'])(
    'records a creator called %j exactly: any server-environment name',
    async (createdBy) => {
      const { client, calls } = createAccountClient({ writes: [ONE_ROW] });

      expect(await insertAdminAccount({ ...NEW_ACCOUNT, createdBy }, deps(client))).toBe('created');
      expect(calls[0]?.values?.created_by).toBe(createdBy);
    },
  );

  test('takes a display name of 80 Bengali letters (240 bytes) and refuses 81', async () => {
    const { client, calls } = createAccountClient({ writes: [ONE_ROW] });

    expect(await insertAdminAccount({ ...NEW_ACCOUNT, displayName: BENGALI_LETTER.repeat(80) }, deps(client)))
      .toBe('created');
    expect(calls[0]?.values?.display_name).toBe(BENGALI_LETTER.repeat(80));
    await expect(insertAdminAccount({ ...NEW_ACCOUNT, displayName: BENGALI_LETTER.repeat(81) }, deps(client)))
      .rejects.toBeInstanceOf(AdminDataError);
    expect(calls).toHaveLength(1);
  });

  test('takes a display name of 80 emoji (160 UTF-16 code units) and refuses 81', async () => {
    const { client, calls } = createAccountClient({ writes: [ONE_ROW] });

    expect(EMOJI.repeat(80)).toHaveLength(160);
    expect(await insertAdminAccount({ ...NEW_ACCOUNT, displayName: EMOJI.repeat(80) }, deps(client)))
      .toBe('created');
    expect(calls[0]?.values?.display_name).toBe(EMOJI.repeat(80));
    await expect(insertAdminAccount({ ...NEW_ACCOUNT, displayName: EMOJI.repeat(81) }, deps(client)))
      .rejects.toBeInstanceOf(AdminDataError);
    expect(calls).toHaveLength(1);
  });

  test('a taken username is an outcome, not a failure', async () => {
    const { client } = createAccountClient({ writeError: leakyError('23505') });
    expect(await insertAdminAccount(NEW_ACCOUNT, deps(client))).toBe('username_taken');
  });

  test('any other failure throws, and neither the error nor the log quotes the row', async () => {
    const { client } = createAccountClient({ writeError: leakyError('42501') });

    const failure = await insertAdminAccount(NEW_ACCOUNT, deps(client)).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AdminDataError);
    expectNoLeak(String((failure as Error).message));
    expect(logged()).toContain('code 42501');
    expectNoLeak(logged());
  });

  test.each([
    ['no row', []],
    ['a different row', [{ username: 'ops.two' }]],
  ])('an insert that returns %s throws', async (_label, answer) => {
    const { client } = createAccountClient({ writes: [answer] });
    await expect(insertAdminAccount(NEW_ACCOUNT, deps(client))).rejects.toBeInstanceOf(AdminDataError);
  });

  test.each([
    ['a super_admin role', { role: 'super_admin' }],
    ['an unknown role', { role: 'owner' }],
    ['a username the table refuses', { username: 'Ops Desk' }],
    ['an empty creator', { createdBy: '' }],
    ['a creator with a space', { createdBy: 'a b' }],
    ['a 65-character creator', { createdBy: 'x'.repeat(65) }],
    ['an upper-case salt', { passwordSalt: 'AB'.repeat(16) }],
    ['a plain-text password as the hash', { passwordHash: 'hunter2' }],
    ['a blank display name', { displayName: '   ' }],
    ['an 81-character display name', { displayName: 'x'.repeat(81) }],
    ['a display name with a line break', { displayName: 'Ops\nDesk' }],
    ['a must-change flag that is not a boolean', { mustChangePassword: 'yes' }],
  ])('refuses %s before any client call', async (_label, overrides) => {
    const { client, calls } = createAccountClient({ writes: [ONE_ROW] });

    const failure = await insertAdminAccount({ ...NEW_ACCOUNT, ...overrides } as never, deps(client))
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AdminDataError);
    // The refusal names the field, never the value it refused.
    expect(String((failure as Error).message)).not.toContain('hunter2');
    expect(calls).toEqual([]);
  });
});

describe('the single-purpose updates', () => {
  type Run = (d: AdminAccountStoreDeps) => Promise<string>;
  // A turn-on is here on purpose: it writes is_active and updated_at alone and
  // never moves the revocation point. A turn-off is not (see the next describe).
  const UPDATES: [string, Run, Record<string, unknown>][] = [
    ['a role change', (d) => updateAdminAccountRole('ops.desk', 'billing', d), { role: 'billing', updated_at: NOW_ISO }],
    ['a turn-on', (d) => setAdminAccountActive('ops.desk', true, d), { is_active: true, updated_at: NOW_ISO }],
    ['a sign-in record', (d) => recordAdminAccountSignIn('ops.desk', d), { last_sign_in_at: NOW_ISO, updated_at: NOW_ISO }],
  ];
  const ALL_WRITES: [string, Run][] = [
    ...UPDATES.map(([label, run]): [string, Run] => [label, run]),
    ['a turn-off', (d) => setAdminAccountActive('ops.desk', false, d)],
  ];

  test.each(UPDATES)('%s writes exactly its column and updated_at, for one username', async (_label, run, values) => {
    const { client, calls } = createAccountClient({ writes: [ONE_ROW] });

    expect(await run(deps(client))).toBe('updated');
    expect(calls).toEqual([{
      op: 'update',
      table: 'admin_accounts',
      values,
      filters: [{ method: 'eq', args: ['username', 'ops.desk'] }, { method: 'select', args: ['username'] }],
    }]);
  });

  test.each(ALL_WRITES)('%s reports not_found when no row matched', async (_label, run) => {
    const { client } = createAccountClient({ writes: [[]] });
    expect(await run(deps(client))).toBe('not_found');
  });

  test.each(ALL_WRITES)('%s throws on a failed write, logging only the code', async (_label, run) => {
    const { client } = createAccountClient({ writeError: leakyError('40001') });
    await expect(run(deps(client))).rejects.toBeInstanceOf(AdminDataError);
    expect(logged()).toContain('code 40001');
    expectNoLeak(logged());
  });

  test.each(ALL_WRITES)('%s throws when the write touched another row', async (_label, run) => {
    const { client } = createAccountClient({ writes: [[{ username: 'ops.desk' }, { username: 'ops.two' }]] });
    await expect(run(deps(client))).rejects.toBeInstanceOf(AdminDataError);
  });

  test.each([
    ['a role change to super_admin', (d: AdminAccountStoreDeps) => updateAdminAccountRole('ops.desk', 'super_admin' as never, d)],
    ['an active flag that is not a boolean', (d: AdminAccountStoreDeps) => setAdminAccountActive('ops.desk', 'no' as never, d)],
    ['a role change for a malformed username', (d: AdminAccountStoreDeps) => updateAdminAccountRole('Ops', 'billing', d)],
    ['a turn-off for a malformed username', (d: AdminAccountStoreDeps) => setAdminAccountActive('', false, d)],
    ['a sign-in record for a malformed username', (d: AdminAccountStoreDeps) => recordAdminAccountSignIn('ops desk', d)],
    ['a revocation for a malformed username', (d: AdminAccountStoreDeps) => revokeAdminAccountSessions('Ops', d)],
  ])('refuses %s before any client call', async (_label, run) => {
    const { client, calls } = createAccountClient({ writes: [ONE_ROW] });
    await expect(run(deps(client))).rejects.toBeInstanceOf(AdminDataError);
    expect(calls).toEqual([]);
  });
});

describe('turning an account off ends its sessions, for good', () => {
  const OFF_VALUES = { is_active: false, updated_at: NOW_ISO };

  test('turns it off and moves the revocation point forward to now, in one write', async () => {
    const { client, calls } = createAccountClient({ writes: [ONE_ROW] });

    expect(await setAdminAccountActive('ops.desk', false, deps(client))).toBe('updated');
    expect(calls).toEqual([{
      op: 'update',
      table: 'admin_accounts',
      values: { ...OFF_VALUES, sessions_revoked_at: NOW_ISO },
      filters: [
        { method: 'eq', args: ['username', 'ops.desk'] },
        { method: 'or', args: [FORWARD_ONLY] },
        { method: 'select', args: ['username'] },
      ],
    }]);
  });

  test('keeps a later revocation point: the second write leaves it out', async () => {
    const { client, calls } = createAccountClient({ writes: [[], ONE_ROW] });

    expect(await setAdminAccountActive('ops.desk', false, deps(client))).toBe('updated');
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual({
      op: 'update',
      table: 'admin_accounts',
      values: OFF_VALUES,
      filters: [{ method: 'eq', args: ['username', 'ops.desk'] }, { method: 'select', args: ['username'] }],
    });
  });

  test('is not_found only when the second write matches nothing too', async () => {
    const { client, calls } = createAccountClient({ writes: [[], []] });
    expect(await setAdminAccountActive('ops.desk', false, deps(client))).toBe('not_found');
    expect(calls).toHaveLength(2);
  });

  test('off, then on again: a cookie issued before the turn-off is still refused', async () => {
    const OFF = new Date('2026-12-15T06:00:00.000Z');
    const ON = new Date('2026-12-15T06:10:00.000Z');
    const table = createAccountTable([storedRow({ must_change_password: false })]);

    expect(await setAdminAccountActive('ops.desk', false, depsAt(OFF, table.client))).toBe('updated');
    expect(await setAdminAccountActive('ops.desk', true, depsAt(ON, table.client))).toBe('updated');

    const account = await findAdminAccount('ops.desk', depsAt(ON, table.client));
    expect(account).toMatchObject({ isActive: true, sessionsRevokedAt: OFF.toISOString(), updatedAt: ON.toISOString() });
    // Issued well before the turn-off, and in the very millisecond of it.
    for (const issuedAt of [Date.parse('2026-12-15T05:30:00.000Z'), OFF.getTime()]) {
      expect(resolveAccountAuthority({ account, sessionIssuedAtMs: issuedAt, sessionPasswordMark: FIRST_PASSWORD }))
        .toEqual({ ok: false, reason: 'sessions_revoked' });
    }
    // The only way back in is a new sign-in, minted after the point.
    const signedInAgain = accountSessionIssuedAt(ON.getTime(), account?.sessionsRevokedAtMs ?? null);
    expect(signedInAgain).toBe(ON.getTime());
    expect(resolveAccountAuthority({ account, sessionIssuedAtMs: ON.getTime(), sessionPasswordMark: FIRST_PASSWORD }))
      .toMatchObject({ ok: true });
  });

  test('a turn-off never moves a later point back, and a turn-on never moves it at all', async () => {
    const LATER_POINT = '2026-12-15T07:00:00.000Z';
    const table = createAccountTable([storedRow({ sessions_revoked_at: LATER_POINT })]);

    expect(await setAdminAccountActive('ops.desk', false, deps(table.client))).toBe('updated');
    expect(table.row('ops.desk')).toMatchObject({ is_active: false, sessions_revoked_at: LATER_POINT });
    expect(await setAdminAccountActive('ops.desk', true, deps(table.client))).toBe('updated');
    expect(table.row('ops.desk')).toMatchObject({ is_active: true, sessions_revoked_at: LATER_POINT });
  });
});

describe('setting a password', () => {
  const NEW_SALT = 'ef'.repeat(16);
  const NEW_HASH = '01'.repeat(32);
  const PASSWORD = { username: 'ops.desk', passwordSalt: NEW_SALT, passwordHash: NEW_HASH, mustChangePassword: false };
  const SECRET_VALUES = {
    password_salt: NEW_SALT,
    password_hash: NEW_HASH,
    must_change_password: false,
    password_changed_at: NOW_ISO,
    updated_at: NOW_ISO,
  };

  test('writes the secrets and moves the revocation point forward, in one write', async () => {
    const { client, calls } = createAccountClient({ writes: [ONE_ROW] });

    expect(await setAdminAccountPassword(PASSWORD, deps(client))).toBe('updated');
    expect(calls).toEqual([{
      op: 'update',
      table: 'admin_accounts',
      values: { ...SECRET_VALUES, sessions_revoked_at: NOW_ISO },
      filters: [
        { method: 'eq', args: ['username', 'ops.desk'] },
        { method: 'or', args: [FORWARD_ONLY] },
        { method: 'select', args: ['username'] },
      ],
    }]);
  });

  test('keeps a later revocation point: the second write leaves it out', async () => {
    const { client, calls } = createAccountClient({ writes: [[], ONE_ROW] });

    expect(await setAdminAccountPassword(PASSWORD, deps(client))).toBe('updated');
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual({
      op: 'update',
      table: 'admin_accounts',
      values: SECRET_VALUES,
      filters: [{ method: 'eq', args: ['username', 'ops.desk'] }, { method: 'select', args: ['username'] }],
    });
  });

  test('is not_found only when the second write matches nothing too', async () => {
    const { client, calls } = createAccountClient({ writes: [[], []] });
    expect(await setAdminAccountPassword(PASSWORD, deps(client))).toBe('not_found');
    expect(calls).toHaveLength(2);
  });

  test('a failed write throws without quoting the secrets', async () => {
    const { client } = createAccountClient({ writeError: leakyError('23514') });
    const failure = await setAdminAccountPassword(PASSWORD, deps(client)).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AdminDataError);
    expectNoLeak(String((failure as Error).message));
    expectNoLeak(logged());
  });

  // An owner's own change: the hash it checked the current password against.
  const OWN_CHANGE = { ...PASSWORD, expectedPasswordHash: HASH };
  const HASH_MATCH = { method: 'eq', args: ['password_hash', HASH] };

  test('with expectedPasswordHash, the first write also matches the hash it checked', async () => {
    const { client, calls } = createAccountClient({ writes: [ONE_ROW] });

    expect(await setAdminAccountPassword(OWN_CHANGE, deps(client))).toBe('updated');
    expect(calls).toEqual([{
      op: 'update',
      table: 'admin_accounts',
      values: { ...SECRET_VALUES, sessions_revoked_at: NOW_ISO },
      filters: [
        { method: 'eq', args: ['username', 'ops.desk'] },
        HASH_MATCH,
        { method: 'or', args: [FORWARD_ONLY] },
        { method: 'select', args: ['username'] },
      ],
    }]);
  });

  test('with expectedPasswordHash, the second write matches it too', async () => {
    const { client, calls } = createAccountClient({ writes: [[], ONE_ROW] });

    expect(await setAdminAccountPassword(OWN_CHANGE, deps(client))).toBe('updated');
    expect(calls[1]).toEqual({
      op: 'update',
      table: 'admin_accounts',
      values: SECRET_VALUES,
      filters: [
        { method: 'eq', args: ['username', 'ops.desk'] },
        HASH_MATCH,
        { method: 'select', args: ['username'] },
      ],
    });
  });

  test('with expectedPasswordHash, a hash that changed underneath is not_found', async () => {
    const { client, calls } = createAccountClient({ writes: [[], []] });
    expect(await setAdminAccountPassword(OWN_CHANGE, deps(client))).toBe('not_found');
    expect(calls).toHaveLength(2);
    for (const call of calls) expect(call.filters).toContainEqual(HASH_MATCH);
  });

  test('a reset that lands between the owner\'s check and write wins', async () => {
    const RESET = {
      username: 'ops.desk', passwordSalt: '45'.repeat(16), passwordHash: '23'.repeat(32), mustChangePassword: true,
    };
    const table = createAccountTable([storedRow()]);

    // The owner checked the current password against HASH; then a super_admin reset it.
    expect(await setAdminAccountPassword(RESET, deps(table.client))).toBe('updated');
    expect(await setAdminAccountPassword(OWN_CHANGE, depsAt(new Date('2026-12-15T06:00:01.000Z'), table.client)))
      .toBe('not_found');
    expect(table.row('ops.desk')).toMatchObject({
      password_salt: RESET.passwordSalt,
      password_hash: RESET.passwordHash,
      must_change_password: true,
      sessions_revoked_at: NOW_ISO,
    });
  });

  test('every password write moves the mark a session is bound to (S1), so only the newest password\'s sessions pass', async () => {
    const RESET = {
      username: 'ops.desk', passwordSalt: '45'.repeat(16), passwordHash: '23'.repeat(32), mustChangePassword: true,
    };
    const OWN_AT = new Date('2026-12-15T06:20:00.000Z');
    const OWN = { ...PASSWORD, expectedPasswordHash: RESET.passwordHash };
    const table = createAccountTable([storedRow({ must_change_password: false })]);
    // Each session below was issued AFTER every revocation point, so only the mark can refuse it.
    const issuedLate = OWN_AT.getTime() + 60_000;
    const authority = async (now: Date, sessionPasswordMark: number) => resolveAccountAuthority({
      account: await findAdminAccount('ops.desk', depsAt(now, table.client)),
      sessionIssuedAtMs: issuedLate,
      sessionPasswordMark,
    });

    expect(await authority(NOW, FIRST_PASSWORD)).toMatchObject({ ok: true });

    // A reset by a super_admin (deps(): NOW) stamps password_changed_at.
    expect(await setAdminAccountPassword(RESET, deps(table.client))).toBe('updated');
    expect(table.row('ops.desk')).toMatchObject({ password_changed_at: NOW_ISO, sessions_revoked_at: NOW_ISO });
    expect(passwordChangeMark(NOW_ISO)).toBe(NOW.getTime());
    expect(await authority(NOW, FIRST_PASSWORD)).toEqual({ ok: false, reason: 'password_changed' });
    expect(await authority(NOW, NOW.getTime())).toMatchObject({ ok: true });

    // The owner's own change later stamps it again.
    expect(await setAdminAccountPassword(OWN, depsAt(OWN_AT, table.client))).toBe('updated');
    expect(table.row('ops.desk')).toMatchObject({ password_changed_at: OWN_AT.toISOString() });
    expect(await authority(OWN_AT, NOW.getTime())).toEqual({ ok: false, reason: 'password_changed' });
    expect(await authority(OWN_AT, FIRST_PASSWORD)).toEqual({ ok: false, reason: 'password_changed' });
    expect(await authority(OWN_AT, OWN_AT.getTime())).toMatchObject({ ok: true });
  });

  test('without expectedPasswordHash, neither write looks at the old hash', async () => {
    const { client, calls } = createAccountClient({ writes: [[], ONE_ROW] });

    expect(await setAdminAccountPassword(PASSWORD, deps(client))).toBe('updated');
    for (const call of calls) {
      expect(call.filters.some((filter) => filter.args[0] === 'password_hash')).toBe(false);
    }
  });

  test.each([
    ['a plain-text password as the hash', { passwordHash: 'hunter2' }],
    ['an upper-case salt', { passwordSalt: 'EF'.repeat(16) }],
    ['a missing must-change flag', { mustChangePassword: undefined }],
    ['a malformed username', { username: 'Ops Desk' }],
    ['a plain-text password as the expected hash', { expectedPasswordHash: 'hunter2' }],
    ['an upper-case expected hash', { expectedPasswordHash: 'CD'.repeat(32) }],
    ['a null expected hash', { expectedPasswordHash: null }],
  ])('refuses %s before any client call', async (_label, overrides) => {
    const { client, calls } = createAccountClient({ writes: [ONE_ROW] });
    await expect(setAdminAccountPassword({ ...PASSWORD, ...overrides } as never, deps(client)))
      .rejects.toBeInstanceOf(AdminDataError);
    expect(calls).toEqual([]);
  });
});

describe('revoking sessions', () => {
  test('moves the point forward and touches exactly two columns', async () => {
    const { client, calls } = createAccountClient({ writes: [ONE_ROW] });

    expect(await revokeAdminAccountSessions('ops.desk', deps(client))).toBe('revoked');
    expect(calls).toEqual([{
      op: 'update',
      table: 'admin_accounts',
      values: { sessions_revoked_at: NOW_ISO, updated_at: NOW_ISO },
      filters: [
        { method: 'eq', args: ['username', 'ops.desk'] },
        { method: 'or', args: [FORWARD_ONLY] },
        { method: 'select', args: ['username'] },
      ],
    }]);
  });

  test.each([
    ['later than now', '2026-12-15T07:00:00.000Z'],
    ['exactly now', NOW_ISO],
  ])('a point already %s is reported after a CHECKED read', async (_label, point) => {
    const { client, calls } = createAccountClient({
      writes: [[]],
      selects: [[storedRow({ sessions_revoked_at: point })]],
    });

    expect(await revokeAdminAccountSessions('ops.desk', deps(client))).toBe('already_revoked');
    expect(calls.map((call) => call.op)).toEqual(['update', 'select']);
  });

  test('no such account is not_found', async () => {
    const { client } = createAccountClient({ writes: [[]], selects: [[]] });
    expect(await revokeAdminAccountSessions('ops.desk', deps(client))).toBe('not_found');
  });

  test('an earlier point the update did not move is retried, then THROWS', async () => {
    // Reporting success here would be a revocation that revoked nothing.
    const { client, calls } = createAccountClient({
      writes: [[]],
      selects: [[storedRow({ sessions_revoked_at: '2026-12-15T05:00:00.000Z' })]],
    });

    await expect(revokeAdminAccountSessions('ops.desk', deps(client))).rejects.toBeInstanceOf(AdminDataError);
    expect(calls.map((call) => call.op)).toEqual(['update', 'select', 'update', 'select', 'update', 'select']);
  });

  test('a failed revocation write throws', async () => {
    const { client } = createAccountClient({ writeError: leakyError('08006') });
    await expect(revokeAdminAccountSessions('ops.desk', deps(client))).rejects.toBeInstanceOf(AdminDataError);
  });

  // Sign-out passes its cookie's issued-at as revokeAt.
  const COOKIE_ISSUED = new Date('2026-12-15T05:30:00.000Z');
  const COOKIE_ISSUED_ISO = COOKIE_ISSUED.toISOString();

  test('with revokeAt, the point and its filter use revokeAt while updated_at is still now', async () => {
    const { client, calls } = createAccountClient({ writes: [ONE_ROW] });

    expect(await revokeAdminAccountSessions('ops.desk', deps(client), COOKIE_ISSUED)).toBe('revoked');
    expect(calls).toEqual([{
      op: 'update',
      table: 'admin_accounts',
      values: { sessions_revoked_at: COOKIE_ISSUED_ISO, updated_at: NOW_ISO },
      filters: [
        { method: 'eq', args: ['username', 'ops.desk'] },
        { method: 'or', args: ['sessions_revoked_at.is.null,sessions_revoked_at.lt."' + COOKIE_ISSUED_ISO + '"'] },
        { method: 'select', args: ['username'] },
      ],
    }]);
  });

  test.each([
    ['exactly revokeAt', COOKIE_ISSUED_ISO],
    ['after revokeAt, though before now', '2026-12-15T05:45:00.000Z'],
  ])('with revokeAt, a point already %s is already_revoked', async (_label, point) => {
    const { client, calls } = createAccountClient({
      writes: [[]],
      selects: [[storedRow({ sessions_revoked_at: point })]],
    });

    expect(await revokeAdminAccountSessions('ops.desk', deps(client), COOKIE_ISSUED)).toBe('already_revoked');
    expect(calls.map((call) => call.op)).toEqual(['update', 'select']);
  });

  test('with revokeAt, an earlier point the update did not move is retried, then THROWS', async () => {
    const { client, calls } = createAccountClient({
      writes: [[]],
      selects: [[storedRow({ sessions_revoked_at: '2026-12-15T05:00:00.000Z' })]],
    });

    await expect(revokeAdminAccountSessions('ops.desk', deps(client), COOKIE_ISSUED))
      .rejects.toBeInstanceOf(AdminDataError);
    expect(calls).toHaveLength(6);
  });

  test.each([
    ['a date that is not a time', new Date(Number.NaN)],
    ['a number', COOKIE_ISSUED.getTime()],
    ['a string', COOKIE_ISSUED_ISO],
    ['null', null],
  ])('refuses a revokeAt that is %s before any client call', async (_label, revokeAt) => {
    const { client, calls } = createAccountClient({ writes: [ONE_ROW] });
    await expect(revokeAdminAccountSessions('ops.desk', deps(client), revokeAt as never))
      .rejects.toBeInstanceOf(AdminDataError);
    expect(calls).toEqual([]);
  });

  test('a sign-out ends that cookie and older ones, while a newer sign-in elsewhere survives', async () => {
    const table = createAccountTable([storedRow({ must_change_password: false })]);

    expect(await revokeAdminAccountSessions('ops.desk', deps(table.client), COOKIE_ISSUED)).toBe('revoked');
    expect(table.row('ops.desk')).toMatchObject({ sessions_revoked_at: COOKIE_ISSUED_ISO, updated_at: NOW_ISO });

    const account = await findAdminAccount('ops.desk', deps(table.client));
    for (const issuedAt of [COOKIE_ISSUED.getTime() - 60_000, COOKIE_ISSUED.getTime()]) {
      expect(resolveAccountAuthority({ account, sessionIssuedAtMs: issuedAt, sessionPasswordMark: FIRST_PASSWORD }))
        .toEqual({ ok: false, reason: 'sessions_revoked' });
    }
    expect(resolveAccountAuthority({
      account, sessionIssuedAtMs: COOKIE_ISSUED.getTime() + 60_000, sessionPasswordMark: FIRST_PASSWORD,
    })).toMatchObject({ ok: true });
  });
});

describe('this module is the only door to admin_accounts', () => {
  const IGNORED = new Set(['node_modules', '.next', '.turbo', 'test']);

  function shipped(directory: string): { path: string; code: string }[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const absolute = join(directory, entry.name);
      if (entry.isDirectory()) return IGNORED.has(entry.name) ? [] : shipped(absolute);
      if (!/\.(ts|tsx)$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) return [];
      const contents = readFileSync(absolute, 'utf8');
      return [{
        path: relative(ADMIN_ROOT, absolute).split(sep).join('/'),
        code: contents.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1'),
      }];
    });
  }

  const SOURCES = shipped(ADMIN_ROOT);
  const store = SOURCES.find((source) => source.path === 'lib/adminAccountStore.ts');

  test('only lib/adminAccountStore.ts reaches the table in shipped code', () => {
    expect(SOURCES.length).toBeGreaterThan(10);
    const reaching = SOURCES
      .filter((source) => /\.from\(\s*['"`]admin_accounts['"`]\s*\)/.test(source.code))
      .map((source) => source.path);
    expect(reaching).toEqual(['lib/adminAccountStore.ts']);
  });

  test('it never removes, never upserts and never selects *', () => {
    const code = store?.code ?? '';
    // Not vacuous: it does read, add and change rows.
    expect(code).toMatch(/\.select\(/);
    expect(code).toMatch(/\.insert\(/);
    expect(code).toMatch(/\.update\(/);
    expect(code).not.toMatch(/\.(delete|upsert)\s*\(/);
    expect(code).not.toMatch(/\.select\(\s*(['"`]\*['"`])?\s*\)/);
  });

  test('it is marked server-only', () => {
    const contents = readFileSync(join(ADMIN_ROOT, 'lib', 'adminAccountStore.ts'), 'utf8');
    expect(contents).toMatch(/^import 'server-only';$/m);
  });
});
