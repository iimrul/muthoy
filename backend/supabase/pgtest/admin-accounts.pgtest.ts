import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createBareHarness,
  createHarness,
  migrationFiles,
  migrationSql,
  type Harness,
} from './harness';

// Migration 50 — admin sign-in accounts made in the panel (founder
// 2026-12-15), measured on a real Postgres.
//
// Three layers, the way e4-admin-platform.pgtest.ts measures migration 35:
//
//   1. the CATALOGUE: the columns, the six named checks, RLS on with no
//      policy, no foreign key and no trigger;
//   2. the CHECKS refusing what they exist to refuse (a super_admin row, a
//      malformed username, salt or hash, a plain-text password, a creator
//      that is no server-environment name), and still accepting the
//      boundaries they must accept;
//   3. the PRIVILEGES, as the catalogue states them AND as the database
//      enforces them: anon and authenticated can do nothing at all, and
//      service_role can read, add, and change only the ten granted columns,
//      never username, created_by or created_at, and can never delete.
//
// The last describe applies the migration on its own on top of the HOSTED
// default privileges (every new public table granted to the API roles and to
// service_role). The full harness grants service_role nothing by default, so
// on its own it could not tell the migration's revoke from an absence.

const M50 = '20261215000000_admin_accounts.sql';
const TABLE = 'public.admin_accounts';

/** Obviously synthetic hex, at exactly the widths the checks demand. */
const SALT = 'ab'.repeat(16);
const HASH = 'cd'.repeat(32);

/** The update grant, sorted. */
const UPDATABLE = [
  'display_name',
  'is_active',
  'last_sign_in_at',
  'must_change_password',
  'password_changed_at',
  'password_hash',
  'password_salt',
  'role',
  'sessions_revoked_at',
  'updated_at',
];
/** The attribution: outside the update grant, sorted. */
const FROZEN = ['created_at', 'created_by', 'username'];

const TABLE_PRIVILEGES = [
  'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN',
];

type Row = Record<string, unknown>;
interface Statement { sql: string; params: unknown[] }
interface Refusal { code: string | null; message: string }

function sqlState(error: unknown): string | null {
  return error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : null;
}

/** A valid row for `username`, with any column overridden. */
function account(username: unknown, overrides: Row = {}): Row {
  return {
    username,
    role: 'support',
    password_salt: SALT,
    password_hash: HASH,
    created_by: 'founder',
    ...overrides,
  };
}

function insertOf(row: Row): Statement {
  const columns = Object.keys(row);
  return {
    sql: `insert into ${TABLE} (${columns.join(', ')}) values (${
      columns.map((_, index) => '$' + (index + 1)).join(', ')
    })`,
    params: columns.map((column) => row[column]),
  };
}

/** Runs `statement` as `role` (null = the owner) and reports the SQLSTATE rather than throwing. */
async function attemptOn(h: Harness, role: string | null, statement: Statement): Promise<Refusal | null> {
  const run = async (): Promise<Refusal | null> => {
    try {
      await h.all(statement.sql, statement.params);
      return null;
    } catch (error) {
      return { code: sqlState(error), message: error instanceof Error ? error.message : String(error) };
    }
  };
  return role === null ? run() : h.as(role, null, run);
}

/** The table-level privileges `role` holds, in TABLE_PRIVILEGES order. */
async function heldTablePrivileges(h: Harness, role: string, table: string): Promise<string[]> {
  const rows = await h.all<{ privilege: string; held: boolean }>(
    `select p.privilege, has_table_privilege('${role}', '${table}', p.privilege) as held
       from unnest(array['${TABLE_PRIVILEGES.join("','")}']) with ordinality as p(privilege, n)
      order by p.n`,
  );
  return rows.filter((row) => row.held).map((row) => row.privilege);
}

describe('migration 50: admin_accounts on the real chain', () => {
  let h: Harness;
  let serial = 0;

  /** A username no other test in this file uses. */
  function fresh(): string {
    serial += 1;
    return 'acct.' + serial;
  }

  const attempt = (role: string | null, statement: Statement) => attemptOn(h, role, statement);
  const byUsername = (sql: string, username: string): Statement => ({ sql, params: [username] });

  async function seed(overrides: Row = {}): Promise<string> {
    const username = fresh();
    const refusal = await attempt(null, insertOf(account(username, overrides)));
    expect(refusal).toBeNull();
    return username;
  }

  beforeAll(async () => {
    h = await createHarness();
  }, 180_000);
  afterAll(async () => { await h?.close(); });

  it('is a migration on disk, so createHarness applied it', () => {
    expect(migrationFiles()).toContain(M50);
  });

  // ───────────────────────────────── 1. the catalogue

  it('has exactly the declared columns, types, nullability and defaults', async () => {
    const columns = await h.all(
      `select column_name, data_type, is_nullable, column_default
         from information_schema.columns
        where table_schema = 'public' and table_name = 'admin_accounts'
        order by ordinal_position`,
    );
    const text = (name: string, nullable = false) =>
      ({ column_name: name, data_type: 'text', is_nullable: nullable ? 'YES' : 'NO', column_default: null });
    const instant = (name: string, fallback: string | null) => ({
      column_name: name,
      data_type: 'timestamp with time zone',
      is_nullable: fallback === null ? 'YES' : 'NO',
      column_default: fallback,
    });
    const flag = (name: string) =>
      ({ column_name: name, data_type: 'boolean', is_nullable: 'NO', column_default: 'true' });

    expect(columns).toEqual([
      text('username'),
      text('display_name', true),
      text('role'),
      text('password_salt'),
      text('password_hash'),
      flag('is_active'),
      flag('must_change_password'),
      instant('sessions_revoked_at', null),
      instant('password_changed_at', null),
      instant('last_sign_in_at', null),
      text('created_by'),
      instant('created_at', 'now()'),
      instant('updated_at', 'now()'),
    ]);
  });

  it('keys on username and has no foreign key in either direction', async () => {
    const key = await h.all<{ attname: string }>(
      `select a.attname from pg_index i
         join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
        where i.indrelid = '${TABLE}'::regclass and i.indisprimary`,
    );
    expect(key.map((row) => row.attname)).toEqual(['username']);

    // No foreign key, so CLAUDE.md rule 2's onDelete has nothing to apply to.
    const foreign = await h.one<{ n: number }>(
      `select count(*)::int as n from pg_constraint
        where contype = 'f' and (conrelid = '${TABLE}'::regclass or confrelid = '${TABLE}'::regclass)`,
    );
    expect(foreign.n).toBe(0);
  });

  it('carries the six named CHECK constraints', async () => {
    const checks = await h.all<{ conname: string }>(
      `select conname from pg_constraint
        where conrelid = '${TABLE}'::regclass and contype = 'c' order by conname`,
    );
    expect(checks.map((row) => row.conname)).toEqual([
      'admin_accounts_created_by_check',
      'admin_accounts_display_name_check',
      'admin_accounts_password_hash_check',
      'admin_accounts_password_salt_check',
      'admin_accounts_role_check',
      'admin_accounts_username_check',
    ]);
  });

  it('has RLS enabled with no policy, so only BYPASSRLS can read it', async () => {
    const rls = await h.one<{ enabled: boolean }>(
      `select relrowsecurity as enabled from pg_class where oid = '${TABLE}'::regclass`,
    );
    expect(rls.enabled).toBe(true);
    const policies = await h.one<{ n: number }>(
      `select count(*)::int as n from pg_policies where schemaname = 'public' and tablename = 'admin_accounts'`,
    );
    expect(policies.n).toBe(0);
  });

  it('has no trigger: the store writes updated_at itself, as on admin_role_assignments', async () => {
    const triggers = await h.one<{ n: number }>(
      `select count(*)::int as n from pg_trigger where tgrelid = '${TABLE}'::regclass and not tgisinternal`,
    );
    expect(triggers.n).toBe(0);
  });

  it('is described by a one-sentence table comment', async () => {
    const row = await h.one<{ comment: string | null }>(
      `select obj_description('${TABLE}'::regclass, 'pg_class') as comment`,
    );
    const comment = row.comment ?? '';
    expect(comment).toMatch(/super_admin/);
    expect(comment.endsWith('.')).toBe(true);
    expect(comment.slice(0, -1)).not.toMatch(/\.\s/);
  });

  // ───────────────────────────────── 2. the checks (as the owner, so only the checks decide)

  it.each([
    ['empty', ''],
    ['two characters', 'ab'],
    ['an upper-case letter', 'Ops'],
    ['a leading digit', '1ops'],
    ['a leading dot', '.ops'],
    ['a space', 'ops one'],
    ['an @', 'ops@desk'],
    ['a semicolon', 'ops;x'],
    ['33 characters', 'a'.repeat(33)],
    ['non-ASCII letters', 'রহিম'],
    ['a trailing newline', 'ops\n'],
  ])('refuses a username with %s', async (_label, username) => {
    expect((await attempt(null, insertOf(account(username))))?.code).toBe('23514');
  });

  it.each([
    ['three characters', 'abc'],
    ['32 characters', 'a' + 'b'.repeat(31)],
    ['dots, underscores, hyphens and digits', 'ops.desk_2-b'],
  ])('accepts a username of %s', async (_label, username) => {
    expect(await attempt(null, insertOf(account(username)))).toBeNull();
  });

  it.each(['super_admin', 'owner', '', 'READ_ONLY', 'Billing', ' support'])(
    'refuses the role %j: super_admin stays in the server environment',
    async (role) => {
      expect((await attempt(null, insertOf(account(fresh(), { role }))))?.code).toBe('23514');
    },
  );

  it.each(['billing', 'support', 'read_only'])('accepts the role %s', async (role) => {
    expect(await attempt(null, insertOf(account(fresh(), { role })))).toBeNull();
  });

  it.each([
    ['30 hex characters', 'ab'.repeat(15)],
    ['34 hex characters', 'ab'.repeat(17)],
    ['upper-case hex', 'AB'.repeat(16)],
    ['a non-hex letter', 'zz'.repeat(16)],
    ['a plain-text password', 'correct horse battery staple'],
    ['nothing', ''],
  ])('refuses a salt of %s', async (_label, salt) => {
    expect((await attempt(null, insertOf(account(fresh(), { password_salt: salt }))))?.code).toBe('23514');
  });

  it.each([
    ['63 hex characters', 'c'.repeat(63)],
    ['65 hex characters', 'c'.repeat(65)],
    ['upper-case hex', 'CD'.repeat(32)],
    ['a non-hex letter', 'gh'.repeat(32)],
    ['a plain-text password', 'hunter2'],
    ['a salt-width value', SALT],
  ])('refuses a hash of %s', async (_label, hash) => {
    expect((await attempt(null, insertOf(account(fresh(), { password_hash: hash }))))?.code).toBe('23514');
  });

  it.each(['username', 'role', 'password_salt', 'password_hash', 'created_by'])(
    'refuses a missing %s',
    async (column) => {
      const row = account(fresh());
      expect((await attempt(null, insertOf({ ...row, [column]: null })))?.code).toBe('23502');
    },
  );

  // 'অ' is one character and three UTF-8 bytes, so 80 of them are 240 bytes:
  // the limit is counted in characters (char_length), never in bytes.
  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['81 characters', 'x'.repeat(81)],
    ['81 Bengali letters', 'অ'.repeat(81)],
  ])('refuses a display name that is %s', async (_label, displayName) => {
    expect((await attempt(null, insertOf(account(fresh(), { display_name: displayName }))))?.code)
      .toBe('23514');
  });

  it.each([
    ['absent', null],
    ['80 characters', 'x'.repeat(80)],
    ['80 Bengali letters (240 bytes)', 'অ'.repeat(80)],
    ['Bengali', 'রহিম উদ্দিন'],
    ['padded with spaces', '  Ops Desk  '],
  ])('accepts a display name that is %s', async (_label, displayName) => {
    expect(await attempt(null, insertOf(account(fresh(), { display_name: displayName })))).toBeNull();
  });

  // created_by is a server-environment super_admin's name, whose rule is
  // isAdminUsername (packages/validation): 1 to 64 characters, no whitespace,
  // any case. Not this table's username pattern.
  it.each(['', 'a b', 'x'.repeat(65)])('refuses created_by %j', async (createdBy) => {
    expect((await attempt(null, insertOf(account(fresh(), { created_by: createdBy }))))?.code)
      .toBe('23514');
  });

  it.each(['Founder', 'admin@muthoy', 'x'.repeat(64)])(
    'accepts created_by %j: any server-environment name',
    async (createdBy) => {
      const username = fresh();
      expect(await attempt(null, insertOf(account(username, { created_by: createdBy })))).toBeNull();
      const row = await h.one<{ created_by: string }>(
        `select created_by from ${TABLE} where username = $1`,
        [username],
      );
      expect(row.created_by).toBe(createdBy);
    },
  );

  it('defaults a new account to active, must-change-password, and no timestamps yet', async () => {
    const username = await seed();
    const row = await h.one(
      `select is_active, must_change_password, display_name, sessions_revoked_at,
              password_changed_at, last_sign_in_at, created_at is not null as stamped,
              created_at = updated_at as same_instant
         from ${TABLE} where username = $1`,
      [username],
    );
    expect(row).toEqual({
      is_active: true,
      must_change_password: true,
      display_name: null,
      sessions_revoked_at: null,
      password_changed_at: null,
      last_sign_in_at: null,
      stamped: true,
      same_instant: true,
    });
  });

  // ───────────────────────────────── 3a. the privileges, as the catalogue states them

  it.each(['anon', 'authenticated'])('%s holds no privilege at all, table or column', async (role) => {
    expect(await heldTablePrivileges(h, role, TABLE)).toEqual([]);
    const column = await h.one<{ held: boolean }>(
      `select has_any_column_privilege('${role}', '${TABLE}', 'SELECT, INSERT, UPDATE, REFERENCES') as held`,
    );
    expect(column.held).toBe(false);
  });

  it('service_role holds SELECT and INSERT, and no other table-level privilege', async () => {
    expect(await heldTablePrivileges(h, 'service_role', TABLE)).toEqual(['SELECT', 'INSERT']);
  });

  it('service_role may UPDATE exactly the ten granted columns', async () => {
    const rows = await h.all<{ attname: string; held: boolean }>(
      `select attname, has_column_privilege('service_role', '${TABLE}', attname, 'UPDATE') as held
         from pg_attribute
        where attrelid = '${TABLE}'::regclass and attnum > 0 and not attisdropped
        order by attname`,
    );
    expect(rows.filter((row) => row.held).map((row) => row.attname)).toEqual(UPDATABLE);
    expect(rows.filter((row) => !row.held).map((row) => row.attname)).toEqual(FROZEN);
  });

  it('the stored ACLs say the same, entry by entry', async () => {
    const table = await h.all<{ grantee: string; privilege_type: string }>(
      `select x.grantee::regrole::text as grantee, x.privilege_type
         from pg_class c, aclexplode(c.relacl) x
        where c.oid = '${TABLE}'::regclass and x.grantee <> c.relowner
        order by 1, 2`,
    );
    expect(table).toEqual([
      { grantee: 'service_role', privilege_type: 'INSERT' },
      { grantee: 'service_role', privilege_type: 'SELECT' },
    ]);
    const columns = await h.all<{ grantee: string; privilege_type: string; attname: string }>(
      `select x.grantee::regrole::text as grantee, x.privilege_type, a.attname
         from pg_attribute a, aclexplode(a.attacl) x
        where a.attrelid = '${TABLE}'::regclass
        order by a.attname`,
    );
    expect(columns).toEqual(
      UPDATABLE.map((attname) => ({ grantee: 'service_role', privilege_type: 'UPDATE', attname })),
    );
  });

  // ───────────────────────────────── 3b. the privileges, as the database enforces them

  it.each(['anon', 'authenticated'])('%s is refused every read and every write', async (role) => {
    const username = await seed();
    for (const statement of [
      byUsername(`select username from ${TABLE} where username = $1`, username),
      insertOf(account(fresh())),
      byUsername(`update ${TABLE} set display_name = 'Taken over' where username = $1`, username),
      byUsername(`update ${TABLE} set role = 'billing' where username = $1`, username),
      byUsername(`delete from ${TABLE} where username = $1`, username),
      { sql: `truncate ${TABLE}`, params: [] },
    ]) {
      expect((await attempt(role, statement))?.code, statement.sql).toBe('42501');
    }
  });

  it('service_role can add an account and read it back', async () => {
    const username = fresh();
    const added = await attempt(
      'service_role',
      insertOf(account(username, { role: 'billing', display_name: 'Ops Desk' })),
    );
    expect(added).toBeNull();
    const row = await h.as('service_role', null, () => h.one(
      `select username, role, display_name, created_by from ${TABLE} where username = $1`,
      [username],
    ));
    expect(row).toEqual({ username, role: 'billing', display_name: 'Ops Desk', created_by: 'founder' });
  });

  it('service_role can change each of the ten granted columns', async () => {
    const username = await seed();
    const assignments: Record<string, string> = {
      display_name: `display_name = 'Renamed'`,
      is_active: 'is_active = false',
      last_sign_in_at: 'last_sign_in_at = now()',
      must_change_password: 'must_change_password = false',
      password_changed_at: 'password_changed_at = now()',
      password_hash: `password_hash = '${'01'.repeat(32)}'`,
      password_salt: `password_salt = '${'ef'.repeat(16)}'`,
      role: `role = 'read_only'`,
      sessions_revoked_at: 'sessions_revoked_at = now()',
      updated_at: 'updated_at = now()',
    };
    expect(Object.keys(assignments)).toEqual(UPDATABLE);
    for (const [column, assignment] of Object.entries(assignments)) {
      const refusal = await attempt(
        'service_role',
        byUsername(`update ${TABLE} set ${assignment} where username = $1`, username),
      );
      expect(refusal, column).toBeNull();
    }
    const row = await h.one(
      `select display_name, is_active, must_change_password, role,
              password_salt = $2 as salt_changed, password_hash = $3 as hash_changed,
              sessions_revoked_at is not null as revoked, last_sign_in_at is not null as signed_in
         from ${TABLE} where username = $1`,
      [username, 'ef'.repeat(16), '01'.repeat(32)],
    );
    expect(row).toEqual({
      display_name: 'Renamed',
      is_active: false,
      must_change_password: false,
      role: 'read_only',
      salt_changed: true,
      hash_changed: true,
      revoked: true,
      signed_in: true,
    });
  });

  it('service_role cannot rename an account, or rewrite who made it or when', async () => {
    const username = await seed();
    for (const assignment of [`username = 'renamed.acct'`, `created_by = 'someone'`, 'created_at = now()']) {
      const refusal = await attempt(
        'service_role',
        byUsername(`update ${TABLE} set ${assignment} where username = $1`, username),
      );
      expect(refusal?.code, assignment).toBe('42501');
    }
    // Nor through an upsert, whose conflict branch is an UPDATE of the same column.
    const upsert = await attempt('service_role', {
      sql: `${insertOf(account(username, { created_by: 'someone' })).sql}
            on conflict (username) do update set created_by = excluded.created_by`,
      params: insertOf(account(username, { created_by: 'someone' })).params,
    });
    expect(upsert?.code).toBe('42501');
    const row = await h.one<{ created_by: string }>(
      `select created_by from ${TABLE} where username = $1`,
      [username],
    );
    expect(row.created_by).toBe('founder');
  });

  it('service_role cannot delete or truncate: an account is disabled, never removed', async () => {
    const username = await seed();
    expect((await attempt('service_role', byUsername(`delete from ${TABLE} where username = $1`, username)))?.code)
      .toBe('42501');
    expect((await attempt('service_role', { sql: `truncate ${TABLE}`, params: [] }))?.code).toBe('42501');
    const still = await h.one<{ n: number }>(
      `select count(*)::int as n from ${TABLE} where username = $1`,
      [username],
    );
    expect(still.n).toBe(1);
  });

  it('service_role cannot make a super_admin or store a plain-text password by UPDATE either', async () => {
    const username = await seed();
    for (const assignment of [`role = 'super_admin'`, `password_hash = 'hunter2'`, `password_salt = 'pepper'`]) {
      const refusal = await attempt(
        'service_role',
        byUsername(`update ${TABLE} set ${assignment} where username = $1`, username),
      );
      expect(refusal?.code, assignment).toBe('23514');
    }
  });
});

describe('migration 50 on the hosted default privileges', () => {
  let h: Harness;
  const CONTROL = 'public.m50_default_privilege_control';

  beforeAll(async () => {
    h = await createBareHarness();
    // Hosted Supabase gives every new public table to the API roles and to
    // service_role by default (service_role=Dxtm included, the profile
    // migration 35's header records). Simulated here, then migration 50 alone.
    await h.exec('alter default privileges in schema public grant all on tables to anon, authenticated, service_role');
    await h.exec(`create table ${CONTROL} (id int primary key)`);
    await h.exec(migrationSql(M50));
  }, 60_000);
  afterAll(async () => { await h?.close(); });

  it('the control table proves the defaults are live, so the checks below are not vacuous', async () => {
    for (const role of ['anon', 'authenticated', 'service_role']) {
      expect(await heldTablePrivileges(h, role, CONTROL), role).toEqual(TABLE_PRIVILEGES);
    }
  });

  it('admin_accounts keeps none of them: nothing for the API roles, SELECT and INSERT for service_role', async () => {
    expect(await heldTablePrivileges(h, 'anon', TABLE)).toEqual([]);
    expect(await heldTablePrivileges(h, 'authenticated', TABLE)).toEqual([]);
    // DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN and table-level UPDATE
    // were all granted by default, and all of them are gone.
    expect(await heldTablePrivileges(h, 'service_role', TABLE)).toEqual(['SELECT', 'INSERT']);
  });

  it('a second apply fails loudly instead of skipping the table, and changes nothing', async () => {
    let code: string | null = null;
    try {
      await h.exec(migrationSql(M50));
    } catch (error) {
      code = sqlState(error);
    } finally {
      // The migration's own `begin` is left aborted by the failure.
      await h.exec('rollback');
    }
    expect(code).toBe('42P07');
    expect(await heldTablePrivileges(h, 'service_role', TABLE)).toEqual(['SELECT', 'INSERT']);
  });
});
