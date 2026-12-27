// Migration 50 (founder 2026-12-15) — the Node gate for panel-made accounts.
//
// A 'db' cookie names an admin_accounts row. The row is read on EVERY request
// and is the whole authority; each way it can say no is a denial that signs
// the session out and is audited. While the row says the password must
// change, the session holds nothing but the password page.

import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { AdminAccountClient, AdminAccountRecord, AdminAccountSummary } from './adminAccountStore';

const cookieStore = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'muthoy_admin_session' && cookieStore.value !== undefined
        ? { name, value: cookieStore.value }
        : undefined,
  }),
}));

const { recentAdminAudit } = await import('./adminAudit');
const { ADMIN_SESSION_COOKIE, newSessionPayload, signAdminSession, verifyAdminSession } = await import('./adminSession');
const { createLoginThrottles, handleAdminSessionRequest } = await import('./adminLogin');
const {
  findAdminAccount,
  findAdminAccountForSignIn,
  insertAdminAccount,
  recordAdminAccountSignIn,
  revokeAdminAccountSessions,
  setAdminAccountPassword,
  updateAdminAccountRole,
} = await import('./adminAccountStore');
const { AdminForbiddenError, AdminUnauthenticatedError } = await import('./errors');
const { permissionsForRole } = await import('./adminRoles');
const {
  AdminPasswordChangeRequiredError,
  currentAdminSession,
  requireAdminPermission,
  requireAnyAdminPermission,
  requireSignedInAdmin,
} = await import('./adminAuthz');

const SECRET = 'a'.repeat(32);
const ENV = {
  ADMIN_SESSION_SECRET: SECRET,
  ADMIN_ROLES: '{"founder":"super_admin"}',
};

function account(overrides: Partial<AdminAccountSummary> = {}): AdminAccountSummary {
  return {
    username: 'rahim',
    displayName: 'Rahim',
    role: 'billing',
    isActive: true,
    mustChangePassword: false,
    sessionsRevokedAt: null,
    sessionsRevokedAtMs: null,
    passwordChangedAt: null,
    lastSignInAt: null,
    createdBy: 'founder',
    createdAt: '2026-12-15T00:00:00.000Z',
    updatedAt: '2026-12-15T00:00:00.000Z',
    ...overrides,
  };
}

/**
 * A panel session. `pwc` is the password it was signed in with: 0, "still the
 * password the account was made with", matches the rows below, whose
 * password_changed_at is null.
 */
async function panelCookie(
  sub: string,
  role: 'super_admin' | 'billing' | 'support' | 'read_only',
  options: { now?: number; mustChangePassword?: boolean; pwc?: number } = {},
): Promise<string> {
  return signAdminSession(newSessionPayload({
    sub,
    role,
    epoch: 0,
    now: options.now ?? Date.now(),
    kind: 'db',
    mustChangePassword: options.mustChangePassword,
    pwc: options.pwc ?? 0,
  }), SECRET);
}

/** Injects one row and counts the reads, and fails loudly if the assignment store is touched. */
function withAccount(row: AdminAccountSummary | null) {
  const reads: string[] = [];
  return {
    reads,
    deps: {
      readAccount: async (username: string) => {
        reads.push(username);
        return row;
      },
      readAssignment: async () => {
        throw new Error('a panel account must never read admin_role_assignments');
      },
    },
  };
}

beforeEach(() => {
  cookieStore.value = undefined;
  recentAdminAudit.clear();
});

describe('a panel-account session is the ROW, read on every request', () => {
  test('the row’s role decides, not the cookie’s claim', async () => {
    cookieStore.value = await panelCookie('rahim', 'billing');
    const { deps, reads } = withAccount(account({ role: 'support' }));

    const session = await currentAdminSession(ENV, deps);

    expect(session).toEqual({
      username: 'rahim',
      role: 'support',
      claimedRole: 'billing',
      assignedRole: null,
      permissions: permissionsForRole('support'),
      kind: 'db',
      mustChangePassword: false,
    });
    expect(reads).toEqual(['rahim']);
  });

  test('every request reads the row again', async () => {
    cookieStore.value = await panelCookie('rahim', 'billing');
    const { deps, reads } = withAccount(account());

    await currentAdminSession(ENV, deps);
    await requireAdminPermission('shops.read', ENV, deps);

    expect(reads).toEqual(['rahim', 'rahim']);
  });

  test('a role change lands on the very next request', async () => {
    cookieStore.value = await panelCookie('rahim', 'billing');

    await expect(requireAdminPermission('subscriptions.write', ENV, withAccount(account()).deps))
      .resolves.toMatchObject({ role: 'billing' });
    await expect(requireAdminPermission('subscriptions.write', ENV, withAccount(account({ role: 'read_only' })).deps))
      .rejects.toBeInstanceOf(AdminForbiddenError);
  });

  test('an environment session never reads the account table', async () => {
    cookieStore.value = await signAdminSession(
      newSessionPayload({ sub: 'founder', role: 'super_admin', epoch: 0, now: Date.now() }),
      SECRET,
    );
    const reads: string[] = [];

    const session = await currentAdminSession(ENV, {
      readAssignment: async () => null,
      readAccount: async (username) => {
        reads.push(username);
        return null;
      },
    });

    expect(session).toMatchObject({ username: 'founder', kind: 'env', mustChangePassword: false });
    expect(reads).toEqual([]);
  });
});

describe('each way the row says no: denied, signed out, audited', () => {
  test.each([
    ['a missing row', null, 'account_missing', 'session.account_missing'],
    ['a turned-off row', account({ isActive: false }), 'account_disabled', 'session.account_disabled'],
    ['a row with a role no panel account can hold',
      account({ role: 'super_admin' as unknown as AdminAccountSummary['role'] }),
      'account_role_invalid', 'session.account_role_invalid'],
  ] as const)('%s', async (_label, row, reason, action) => {
    cookieStore.value = await panelCookie('rahim', 'billing');

    await expect(currentAdminSession(ENV, withAccount(row).deps)).rejects.toMatchObject({ reason });
    await expect(currentAdminSession(ENV, withAccount(row).deps)).rejects.toBeInstanceOf(AdminUnauthenticatedError);

    expect(recentAdminAudit.entries()[0]).toMatchObject({
      actor: 'rahim',
      actorVerified: true,
      action,
      outcome: 'denied',
      meta: { claimedRole: 'billing', reason },
    });
  });

  test('a session issued before the revocation point', async () => {
    const issuedAt = Date.now() - 60_000;
    cookieStore.value = await panelCookie('rahim', 'billing', { now: issuedAt });

    await expect(currentAdminSession(ENV, withAccount(account({ sessionsRevokedAtMs: issuedAt + 1_000 })).deps))
      .rejects.toMatchObject({ reason: 'sessions_revoked' });
    expect(recentAdminAudit.entries()[0]).toMatchObject({ action: 'session.sessions_revoked', outcome: 'denied' });
  });

  test('a session issued AT the revocation point', async () => {
    const issuedAt = Date.now() - 60_000;
    cookieStore.value = await panelCookie('rahim', 'billing', { now: issuedAt });

    await expect(currentAdminSession(ENV, withAccount(account({ sessionsRevokedAtMs: issuedAt })).deps))
      .rejects.toMatchObject({ reason: 'sessions_revoked' });
  });

  test('SAME SECOND: a session issued one millisecond after the point works', async () => {
    // The sign-in right after a password change lands in the same second as
    // the change. Compared by the second, it would be refused at once.
    const revokedAt = Date.now() - 60_000;
    cookieStore.value = await panelCookie('rahim', 'billing', { now: revokedAt + 1 });

    await expect(currentAdminSession(ENV, withAccount(account({ sessionsRevokedAtMs: revokedAt })).deps))
      .resolves.toMatchObject({ username: 'rahim', kind: 'db' });
  });

  test('a session signed in with a password the row no longer holds, though issued after the point', async () => {
    // S1: the password changed after this session was signed in, and the
    // revocation point does not cover the session (a sign-in that read the
    // row just before the change committed, or another host's clock).
    const changedAt = Date.now() - 120_000;
    cookieStore.value = await panelCookie('rahim', 'billing', { now: changedAt + 60_000, pwc: 0 });
    const row = account({
      passwordChangedAt: new Date(changedAt).toISOString(),
      sessionsRevokedAt: new Date(changedAt).toISOString(),
      sessionsRevokedAtMs: changedAt,
    });

    await expect(currentAdminSession(ENV, withAccount(row).deps)).rejects.toMatchObject({ reason: 'password_changed' });
    await expect(currentAdminSession(ENV, withAccount(row).deps)).rejects.toBeInstanceOf(AdminUnauthenticatedError);
    // Recorded as the sign-out everywhere that a password change is, with its own reason.
    expect(recentAdminAudit.entries()[0]).toMatchObject({
      actor: 'rahim',
      actorVerified: true,
      action: 'session.sessions_revoked',
      outcome: 'denied',
      meta: { claimedRole: 'billing', reason: 'password_changed' },
    });
  });

  test.each([
    ['the first password, while the row holds a later one', 0, '2026-12-14T09:30:00.000Z'],
    ['a later password, while the row holds the first', Date.parse('2026-12-14T09:30:00.000Z'), null],
    ['one password, while the row holds another', Date.parse('2026-12-14T09:30:00.000Z'), '2026-12-14T09:30:00.001Z'],
  ])('a session signed in with %s is refused: only the same password counts', async (_label, pwc, passwordChangedAt) => {
    cookieStore.value = await panelCookie('rahim', 'billing', { pwc });

    await expect(currentAdminSession(ENV, withAccount(account({ passwordChangedAt })).deps))
      .rejects.toMatchObject({ reason: 'password_changed' });
  });

  test.each([
    ['the password the account was made with', null],
    ['a password chosen later', '2026-12-14T09:30:00.000Z'],
  ])('a session signed in with %s keeps working while the row still holds it', async (_label, passwordChangedAt) => {
    const pwc = passwordChangedAt === null ? 0 : Date.parse(passwordChangedAt);
    cookieStore.value = await panelCookie('rahim', 'billing', { pwc });

    await expect(currentAdminSession(ENV, withAccount(account({ passwordChangedAt })).deps))
      .resolves.toMatchObject({ username: 'rahim', kind: 'db' });
  });

  test('an unreadable row DENIES, with its own reason, and never falls back', async () => {
    cookieStore.value = await panelCookie('rahim', 'billing');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(currentAdminSession(ENV, {
      readAccount: async () => {
        throw new Error('connection refused');
      },
    })).rejects.toMatchObject({ reason: 'account_store_unavailable' });

    expect(recentAdminAudit.entries()[0]).toMatchObject({
      actor: 'rahim',
      action: 'session.account_store_unavailable',
      outcome: 'denied',
    });
    errors.mockRestore();
  });

  test('a db cookie naming an ENVIRONMENT admin is refused before any read', async () => {
    cookieStore.value = await panelCookie('founder', 'billing');
    const { deps, reads } = withAccount(account({ username: 'founder' }));

    await expect(currentAdminSession(ENV, deps)).rejects.toMatchObject({ reason: 'account_conflict' });

    expect(reads).toEqual([]);
    expect(recentAdminAudit.entries()[0]).toMatchObject({ action: 'session.account_conflict', outcome: 'denied' });
  });

  test('the environment name is matched ignoring case, before any read', async () => {
    cookieStore.value = await panelCookie('founder', 'billing');
    const { deps, reads } = withAccount(account({ username: 'founder' }));
    const env = { ...ENV, ADMIN_ROLES: '{"Founder":"super_admin"}' };

    await expect(currentAdminSession(env, deps)).rejects.toMatchObject({ reason: 'account_conflict' });

    expect(reads).toEqual([]);
  });

  test('a denial refuses every permission, the ones the row names included', async () => {
    cookieStore.value = await panelCookie('rahim', 'billing');
    const { deps } = withAccount(account({ isActive: false }));

    for (const permission of ['shops.read', 'subscriptions.write'] as const) {
      await expect(requireAdminPermission(permission, ENV, deps)).rejects.toBeInstanceOf(AdminUnauthenticatedError);
    }
  });
});

describe('while the password must change', () => {
  test('the session holds NO permission at all', async () => {
    cookieStore.value = await panelCookie('rahim', 'billing', { mustChangePassword: true });

    const session = await currentAdminSession(ENV, withAccount(account({ mustChangePassword: true })).deps);

    expect(session.permissions).toEqual([]);
    expect(session.mustChangePassword).toBe(true);
  });

  test('the ROW decides, not the cookie: a cookie without the claim is still held back', async () => {
    cookieStore.value = await panelCookie('rahim', 'billing');

    await expect(requireAdminPermission('shops.read', ENV, withAccount(account({ mustChangePassword: true })).deps))
      .rejects.toBeInstanceOf(AdminPasswordChangeRequiredError);
  });

  test('every permission is refused with the must-change error, which is a forbidden error, and audited', async () => {
    cookieStore.value = await panelCookie('rahim', 'billing', { mustChangePassword: true });
    const { deps } = withAccount(account({ mustChangePassword: true }));

    const refusal = requireAdminPermission('shops.read', ENV, deps);
    await expect(refusal).rejects.toBeInstanceOf(AdminPasswordChangeRequiredError);
    await expect(refusal).rejects.toBeInstanceOf(AdminForbiddenError);
    await expect(requireAnyAdminPermission(['audit.read', 'shop_audit.read'], ENV, deps))
      .rejects.toBeInstanceOf(AdminPasswordChangeRequiredError);

    const denials = recentAdminAudit.entries().filter((entry) => entry.action === 'authz.denied');
    expect(denials).toHaveLength(2);
    expect(denials.find((entry) => entry.meta.permission === 'shops.read')).toMatchObject({
      actor: 'rahim',
      outcome: 'denied',
      meta: { reason: 'password_change_required' },
    });
  });

  test('requireSignedInAdmin still admits it, so it can reach the password page', async () => {
    cookieStore.value = await panelCookie('rahim', 'billing', { mustChangePassword: true });

    await expect(requireSignedInAdmin(ENV, withAccount(account({ mustChangePassword: true })).deps))
      .resolves.toMatchObject({ username: 'rahim', mustChangePassword: true, permissions: [] });
  });

  test('requireSignedInAdmin admits no stranger: it is the same verified session', async () => {
    await expect(requireSignedInAdmin(ENV, withAccount(account()).deps)).rejects.toBeInstanceOf(AdminUnauthenticatedError);

    cookieStore.value = await panelCookie('rahim', 'billing');
    await expect(requireSignedInAdmin(ENV, withAccount(null).deps)).rejects.toMatchObject({ reason: 'account_missing' });
  });
});

// S1 (re-review, 2026-12-15): the reviewer's reproduction, run end to end with
// the REAL store write against a table that applies it, the REAL sign-in and
// the REAL gate. A password change stamps sessions_revoked_at from the app
// clock and only then commits. A sign-in whose one read reached the row before
// that commit checks the OLD password against the OLD hash and mints a session
// issued AFTER the point, which the point alone admitted for up to 8 hours.
// Every panel session now carries the password it was signed in with (`pwc`,
// the row's password_changed_at), and the gate refuses it once the row holds
// another.

type TableRow = Record<string, unknown>;
type Where = (row: TableRow) => boolean;
interface ReadChain { eq(column: string, value: unknown): ReadChain; limit(count: number): Promise<unknown> }
interface WriteChain {
  eq(column: string, value: unknown): WriteChain;
  or(filter: string): WriteChain;
  select(columns: string): Promise<unknown>;
}

/** The only or() filter the store sends: no revocation point yet, or an earlier one. */
function earlierPoint(filter: string): Where {
  const match = /^sessions_revoked_at\.is\.null,sessions_revoked_at\.lt\."([^"]+)"$/.exec(filter);
  if (match === null) throw new Error('unexpected or() filter: ' + filter);
  const limit = Date.parse(match[1] ?? '');
  return (row) => row.sessions_revoked_at === null || Date.parse(String(row.sessions_revoked_at)) < limit;
}

/**
 * One admin_accounts row that APPLIES what the real store sends (select→eq→limit,
 * update→eq/or→select, nothing else), so a password change, a sign-in's read
 * and the gate's read all meet the same row.
 */
function accountTable(initial: TableRow) {
  let row: TableRow = { ...initial };
  const answer = (data: unknown) => Promise.resolve({ data, error: null });
  const client = {
    from(table: string) {
      expect(table).toBe('admin_accounts');
      return {
        select(): ReadChain {
          const where: Where[] = [];
          const chain: ReadChain = {
            eq: (column, value) => { where.push((candidate) => candidate[column] === value); return chain; },
            limit: () => answer(where.every((test) => test(row)) ? [{ ...row }] : []),
          };
          return chain;
        },
        update(values: TableRow): WriteChain {
          const where: Where[] = [];
          const chain: WriteChain = {
            eq: (column, value) => { where.push((candidate) => candidate[column] === value); return chain; },
            or: (filter) => { where.push(earlierPoint(filter)); return chain; },
            select: () => {
              if (!where.every((test) => test(row))) return answer([]);
              row = { ...row, ...values };
              return answer([{ username: row.username }]);
            },
          };
          return chain;
        },
      };
    },
  } as unknown as AdminAccountClient;
  return { client, row: (): TableRow => ({ ...row }) };
}

describe('a sign-in racing a password change is refused on its next request (S1)', () => {
  const ORIGIN = 'https://admin.muthoy.test';
  const OLD_PASSWORD = 'the old leaked passphrase';
  const NEW_PASSWORD = 'river-lamp-copper-71';
  const OLD_SALT = 'ab'.repeat(16);
  const OLD_HASH = 'cd'.repeat(32);
  const NEW_SALT = 'ef'.repeat(16);
  const NEW_HASH = '12'.repeat(32);
  const EARLIER_CHANGE = '2026-12-14T09:30:00.000Z';
  const SIGN_IN_ENV = {
    ...ENV,
    ADMIN_ACCOUNTS: JSON.stringify([{ username: 'founder', salt: '00112233445566778899aabbccddeeff', hash: '11'.repeat(32) }]),
  };

  /** A synthetic KDF: each password matches its own salt and hash, nothing else. */
  function derive(password: string, salt: string): string {
    if (password === OLD_PASSWORD && salt === OLD_SALT) return OLD_HASH;
    if (password === NEW_PASSWORD && salt === NEW_SALT) return NEW_HASH;
    return 'f'.repeat(64);
  }

  /** The row as PostgREST answers it, on its old password. */
  function storedRow(overrides: TableRow = {}): TableRow {
    return {
      username: 'rahim',
      display_name: null,
      role: 'billing',
      is_active: true,
      must_change_password: false,
      sessions_revoked_at: null,
      password_changed_at: null,
      last_sign_in_at: null,
      created_by: 'founder',
      created_at: '2026-12-14T00:00:00.000Z',
      updated_at: '2026-12-14T00:00:00.000Z',
      password_salt: OLD_SALT,
      password_hash: OLD_HASH,
      ...overrides,
    };
  }

  /** The real sign-in, finishing at `at` with whatever row its one read found. Answers the cookie. */
  async function signIn(password: string, read: AdminAccountRecord | null, at: number): Promise<string> {
    const response = await handleAdminSessionRequest(new Request(ORIGIN + '/api/admin/session', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '203.0.113.9' },
      body: new URLSearchParams({ username: 'rahim', password }).toString(),
    }), {
      env: SIGN_IN_ENV,
      now: () => at,
      derive,
      throttles: createLoginThrottles(),
      sinks: [],
      findAccount: async () => read,
      recordSignIn: async () => 'updated',
    });
    expect(response.headers.get('location')).toBe('/');
    return (response.headers.get('set-cookie') ?? '').split(';')[0]?.slice(ADMIN_SESSION_COOKIE.length + 1) ?? '';
  }

  /** The gate, reading the row through the real store on every request. */
  function gate(table: ReturnType<typeof accountTable>) {
    return {
      readAccount: (username: string) => findAdminAccount(username, { client: table.client }),
      readAssignment: async () => {
        throw new Error('a panel account must never read admin_role_assignments');
      },
      sinks: [recentAdminAudit],
    };
  }

  async function issuedAt(token: string): Promise<number | false> {
    const verified = await verifyAdminSession(token, { secret: SECRET, epoch: 0, now: Date.now() });
    return verified.ok && verified.payload.iat;
  }

  test.each([
    ['the password the account was made with', null],
    ['a password chosen earlier', EARLIER_CHANGE],
  ])('own change, from %s: the sign-in that read the row before the change committed', async (_label, earlier) => {
    const changedAt = Date.now() - 60_000;
    const table = accountTable(storedRow({ password_changed_at: earlier }));

    // 1. The sign-in's one read: still the old password.
    const readBeforeCommit = await findAdminAccountForSignIn('rahim', { client: table.client });
    // 2. The owner's own change commits, scoped to the hash it checked.
    expect(await setAdminAccountPassword({
      username: 'rahim', passwordSalt: NEW_SALT, passwordHash: NEW_HASH, mustChangePassword: false,
      expectedPasswordHash: OLD_HASH,
    }, { client: table.client, now: () => new Date(changedAt) })).toBe('updated');
    // 3. The sign-in finishes 5 ms later, with the old password it was given.
    cookieStore.value = await signIn(OLD_PASSWORD, readBeforeCommit, changedAt + 5);

    // Issued AFTER the revocation point: the point alone admits this session.
    expect(table.row()).toMatchObject({ password_hash: NEW_HASH, sessions_revoked_at: new Date(changedAt).toISOString() });
    expect(await issuedAt(cookieStore.value)).toBe(changedAt + 5);

    await expect(currentAdminSession(SIGN_IN_ENV, gate(table))).rejects.toMatchObject({ reason: 'password_changed' });
    expect(recentAdminAudit.entries()[0]).toMatchObject({
      actor: 'rahim',
      action: 'session.sessions_revoked',
      outcome: 'denied',
      meta: { claimedRole: 'billing', reason: 'password_changed' },
    });
  });

  test('a reset: the same race against an admin making a new one-time password', async () => {
    const changedAt = Date.now() - 60_000;
    const table = accountTable(storedRow({ password_changed_at: EARLIER_CHANGE }));

    const readBeforeCommit = await findAdminAccountForSignIn('rahim', { client: table.client });
    expect(await setAdminAccountPassword({
      username: 'rahim', passwordSalt: NEW_SALT, passwordHash: NEW_HASH, mustChangePassword: true,
    }, { client: table.client, now: () => new Date(changedAt) })).toBe('updated');
    cookieStore.value = await signIn(OLD_PASSWORD, readBeforeCommit, changedAt + 5);

    expect(await issuedAt(cookieStore.value)).toBe(changedAt + 5);
    await expect(currentAdminSession(SIGN_IN_ENV, gate(table))).rejects.toMatchObject({ reason: 'password_changed' });
  });

  test('another host stamps the change with a clock 30 s behind: the session is still refused', async () => {
    // The sign-in host's clock reads `now`; the host that changed the password
    // stamped a time 30 s earlier, inside CLOCK_SKEW_MS.
    const signInAt = Date.now() - 60_000;
    const table = accountTable(storedRow());

    const readBeforeCommit = await findAdminAccountForSignIn('rahim', { client: table.client });
    expect(await setAdminAccountPassword({
      username: 'rahim', passwordSalt: NEW_SALT, passwordHash: NEW_HASH, mustChangePassword: false,
      expectedPasswordHash: OLD_HASH,
    }, { client: table.client, now: () => new Date(signInAt - 30_000) })).toBe('updated');
    cookieStore.value = await signIn(OLD_PASSWORD, readBeforeCommit, signInAt);

    await expect(currentAdminSession(SIGN_IN_ENV, gate(table))).rejects.toMatchObject({ reason: 'password_changed' });
  });

  test('control: a sign-in that reads the row AFTER the change, with the new password, keeps its session', async () => {
    const changedAt = Date.now() - 60_000;
    const table = accountTable(storedRow());
    expect(await setAdminAccountPassword({
      username: 'rahim', passwordSalt: NEW_SALT, passwordHash: NEW_HASH, mustChangePassword: false,
      expectedPasswordHash: OLD_HASH,
    }, { client: table.client, now: () => new Date(changedAt) })).toBe('updated');

    cookieStore.value = await signIn(NEW_PASSWORD, await findAdminAccountForSignIn('rahim', { client: table.client }), changedAt + 5);

    await expect(currentAdminSession(SIGN_IN_ENV, gate(table)))
      .resolves.toMatchObject({ username: 'rahim', role: 'billing', kind: 'db', mustChangePassword: false });
  });

  test('an unchanged password keeps the session through every other write to the row', async () => {
    const signedInAt = Date.now() - 60_000;
    const table = accountTable(storedRow({ password_changed_at: EARLIER_CHANGE }));
    cookieStore.value = await signIn(OLD_PASSWORD, await findAdminAccountForSignIn('rahim', { client: table.client }), signedInAt);

    // A role change, a sign-in on another device, and a sign-out of an OLDER session elsewhere.
    const store = { client: table.client, now: () => new Date(signedInAt + 1_000) };
    expect(await updateAdminAccountRole('rahim', 'support', store)).toBe('updated');
    expect(await recordAdminAccountSignIn('rahim', store)).toBe('updated');
    expect(await revokeAdminAccountSessions('rahim', store, new Date(signedInAt - 1))).toBe('revoked');

    await expect(currentAdminSession(SIGN_IN_ENV, gate(table)))
      .resolves.toMatchObject({ username: 'rahim', role: 'support', kind: 'db' });
  });

  test('an account made again under an old name: a session from before it existed is refused', async () => {
    // The first 'rahim' signs in, still on the password it was made with (mark 0).
    const oldSessionAt = Date.now() - 120_000;
    const remadeAt = Date.now() - 60_000;
    const first = accountTable(storedRow());
    const oldSession = await signIn(OLD_PASSWORD, await findAdminAccountForSignIn('rahim', { client: first.client }), oldSessionAt);

    // That row is deleted outside the panel (the panel deletes nothing), and
    // the panel makes 'rahim' again through the real insert.
    const written: { row: TableRow | null } = { row: null };
    const inserting = {
      from(table: string) {
        expect(table).toBe('admin_accounts');
        return {
          insert(values: TableRow) {
            written.row = { ...values };
            return { select: () => Promise.resolve({ data: [{ username: values.username }], error: null }) };
          },
        };
      },
    } as unknown as AdminAccountClient;
    expect(await insertAdminAccount({
      username: 'rahim', displayName: null, role: 'billing', passwordSalt: NEW_SALT, passwordHash: NEW_HASH,
      createdBy: 'founder', mustChangePassword: false,
    }, { client: inserting, now: () => new Date(remadeAt) })).toBe('created');
    const remade = accountTable(written.row ?? {});

    // Same name, same role, same mark 0: only the new row's creation point
    // tells the two accounts apart.
    cookieStore.value = oldSession;
    await expect(currentAdminSession(SIGN_IN_ENV, gate(remade))).rejects.toMatchObject({ reason: 'sessions_revoked' });
    expect(written.row).toMatchObject({ password_changed_at: null, sessions_revoked_at: new Date(remadeAt).toISOString() });

    // Control: a sign-in on the new account is let in.
    cookieStore.value = await signIn(NEW_PASSWORD, await findAdminAccountForSignIn('rahim', { client: remade.client }), remadeAt + 5);
    await expect(currentAdminSession(SIGN_IN_ENV, gate(remade)))
      .resolves.toMatchObject({ username: 'rahim', role: 'billing', kind: 'db' });
  });
});
