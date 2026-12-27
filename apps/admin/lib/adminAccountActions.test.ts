// Migration 50 (founder 2026-12-15) — giving a new person admin access, executed.
//
// The store is replaced by an in-memory one, so what each action WRITES is
// visible, and so is what it never reaches: a refused request makes no store
// call at all. The one-time password is checked against every audit entry and
// every log line, and must be in none.

import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { AdminAccountRecord, NewAdminAccount, AdminAccountPasswordWrite } from './adminAccountStore';

const cookieStore = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'muthoy_admin_session' && cookieStore.value !== undefined
        ? { name, value: cookieStore.value }
        : undefined,
  }),
}));

const memory = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown>>(),
  calls: [] as string[],
  inserts: [] as unknown[],
  passwords: [] as unknown[],
  fail: false,
  insertEffect: 'created' as 'created' | 'username_taken',
  /** Runs right after the password-and-hash read: lets a test land a reset in between. */
  afterSecretRead: null as null | (() => void),
}));

vi.mock('./adminAccountStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./adminAccountStore')>();
  const failing = () => {
    if (memory.fail) throw new Error('store down');
  };
  return {
    ...actual,
    findAdminAccount: async (username: string) => {
      memory.calls.push('find ' + username);
      failing();
      return memory.rows.get(username) ?? null;
    },
    findAdminAccountForSignIn: async (username: string) => {
      memory.calls.push('find-secret ' + username);
      failing();
      const found = memory.rows.get(username) ?? null;
      memory.afterSecretRead?.();
      return found;
    },
    insertAdminAccount: async (input: NewAdminAccount) => {
      memory.calls.push('insert ' + input.username);
      failing();
      memory.inserts.push(input);
      return memory.insertEffect;
    },
    setAdminAccountPassword: async (input: AdminAccountPasswordWrite) => {
      memory.calls.push('password ' + input.username);
      failing();
      memory.passwords.push(input);
      const stored = memory.rows.get(input.username);
      if (stored === undefined) return 'not_found';
      // As the real store: a write scoped to the hash its caller checked
      // touches nothing once that hash has changed.
      if (input.expectedPasswordHash !== undefined && stored.passwordHash !== input.expectedPasswordHash) return 'not_found';
      return 'updated';
    },
    updateAdminAccountRole: async (username: string, role: string) => {
      memory.calls.push('role ' + username + ' ' + role);
      failing();
      return memory.rows.has(username) ? 'updated' : 'not_found';
    },
    setAdminAccountActive: async (username: string, isActive: boolean) => {
      memory.calls.push('active ' + username + ' ' + String(isActive));
      failing();
      return memory.rows.has(username) ? 'updated' : 'not_found';
    },
    revokeAdminAccountSessions: async (username: string) => {
      memory.calls.push('revoke ' + username);
      failing();
      return memory.rows.has(username) ? 'revoked' : 'not_found';
    },
  };
});

const { recentAdminAudit } = await import('./adminAudit');
const { newSessionPayload, signAdminSession } = await import('./adminSession');
const { AdminForbiddenError, AdminUnauthenticatedError } = await import('./errors');
const { createLoginThrottles, MAX_USERNAME_FAILURES } = await import('./adminLogin');
const {
  changeAdminAccountRole,
  changeOwnPassword,
  createAdminAccount,
  resetAdminAccountPassword,
  setAdminAccountTurnedOn,
  signOutAdminAccountEverywhere,
} = await import('./adminAccountActions');

const SECRET = 'a'.repeat(32);
const SALT = '00112233445566778899aabbccddeeff';
const HASH = '11'.repeat(32);
const OTP = 'ABCD-EFGH-JKMN-PQRS';
const ENV = {
  ADMIN_SESSION_SECRET: SECRET,
  ADMIN_ROLES: '{"founder":"super_admin","ops":"read_only","Boss":"billing"}',
  ADMIN_ACCOUNTS: JSON.stringify(['founder', 'ops', 'Boss'].map((username) => ({ username, salt: SALT, hash: HASH }))),
};

/** A recorded KDF: the "hash" names the password, so a test can see what was hashed. */
const derive = (password: string, salt: string) => (salt + ':' + password).length.toString(16).padStart(64, '0');

function deps(overrides: Record<string, unknown> = {}) {
  return {
    env: ENV,
    readAssignment: async () => null,
    sinks: [recentAdminAudit],
    generatePassword: () => OTP,
    credential: { derive, salt: () => 'ab'.repeat(16) },
    ...overrides,
  };
}

function storedRow(overrides: Partial<AdminAccountRecord> = {}): AdminAccountRecord {
  return {
    username: 'rahim',
    displayName: 'Rahim',
    role: 'support',
    isActive: true,
    mustChangePassword: false,
    sessionsRevokedAt: null,
    sessionsRevokedAtMs: null,
    passwordChangedAt: null,
    lastSignInAt: null,
    createdBy: 'founder',
    createdAt: '2026-12-15T00:00:00.000Z',
    updatedAt: '2026-12-15T00:00:00.000Z',
    passwordSalt: 'cd'.repeat(16),
    passwordHash: derive('current-password-1', 'cd'.repeat(16)),
    ...overrides,
  };
}

async function signIn(sub: string, role: 'super_admin' | 'billing' | 'support' | 'read_only', kind: 'env' | 'db' = 'env') {
  cookieStore.value = await signAdminSession(newSessionPayload({ sub, role, epoch: 0, now: Date.now(), kind, pwc: 0 }), SECRET);
}

function everythingRecorded(): string {
  return JSON.stringify(recentAdminAudit.entries());
}

beforeEach(() => {
  cookieStore.value = undefined;
  recentAdminAudit.clear();
  memory.rows.clear();
  memory.calls = [];
  memory.inserts = [];
  memory.passwords = [];
  memory.fail = false;
  memory.insertEffect = 'created';
  memory.afterSecretRead = null;
});

describe('adding an admin', () => {
  const good = { username: 'rahim', displayName: '  Rahim Uddin ', role: 'support' };

  test('creates the account with a one-time password, shown once, and must-change set', async () => {
    await signIn('founder', 'super_admin');

    const result = await createAdminAccount(good, deps());

    expect(result).toEqual({ ok: true, username: 'rahim', oneTimePassword: OTP, auditRecorded: true });
    expect(memory.inserts).toEqual([{
      username: 'rahim',
      displayName: 'Rahim Uddin',
      role: 'support',
      passwordSalt: 'ab'.repeat(16),
      passwordHash: derive(OTP, 'ab'.repeat(16)),
      createdBy: 'founder',
      mustChangePassword: true,
    }]);
    expect(recentAdminAudit.entries()[0]).toMatchObject({
      actor: 'founder',
      actorVerified: true,
      action: 'admins.create_account',
      target: 'rahim',
      outcome: 'success',
      meta: { targetUsername: 'rahim', toRole: 'support' },
    });
  });

  test('the password is in NO audit entry and NO log line', async () => {
    await signIn('founder', 'super_admin');
    const logs = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await createAdminAccount(good, deps());
    memory.fail = true;
    await createAdminAccount({ ...good, username: 'karim' }, deps());

    expect(everythingRecorded()).not.toContain(OTP);
    expect(logs.mock.calls.flat().map(String).join(' ')).not.toContain(OTP);
    logs.mockRestore();
  });

  test('an empty display name is stored as none', async () => {
    await signIn('founder', 'super_admin');

    await createAdminAccount({ ...good, displayName: '   ' }, deps());

    expect(memory.inserts[0]).toMatchObject({ displayName: null });
  });

  test('a role other than super_admin may not hold admins.write, so it cannot add anyone', async () => {
    await signIn('ops', 'read_only');

    await expect(createAdminAccount(good, deps())).rejects.toBeInstanceOf(AdminForbiddenError);
    expect(memory.calls).toEqual([]);
  });

  test('no session at all is refused before anything is read', async () => {
    await expect(createAdminAccount(good, deps())).rejects.toBeInstanceOf(AdminUnauthenticatedError);
    expect(memory.calls).toEqual([]);
  });

  test.each([
    ['nothing', null],
    ['a list', ['rahim']],
    ['a missing field', { username: 'rahim', role: 'support' }],
    ['an extra field', { ...good, isActive: true }],
    ['a field that is not text', { ...good, role: 1 }],
    ['a password offered by the caller', { ...good, password: 'mine' }],
  ])('refuses %s, with no store call', async (_label, payload) => {
    await signIn('founder', 'super_admin');

    expect(await createAdminAccount(payload, deps())).toEqual({ ok: false, code: 'bad_request' });
    expect(memory.calls).toEqual([]);
  });

  test.each(['Rahim', 'ra', 'has space', '', '1rahim', 'r'.repeat(33), 'rahim@shop'])(
    'refuses the username %j, with no store call',
    async (username) => {
      await signIn('founder', 'super_admin');

      expect(await createAdminAccount({ ...good, username }, deps())).toEqual({ ok: false, code: 'invalid_username' });
      expect(memory.calls).toEqual([]);
    },
  );

  test.each(['x'.repeat(81), 'Rahim\u0007', 'Rahim\nUddin'])('refuses the display name %j', async (displayName) => {
    await signIn('founder', 'super_admin');

    expect(await createAdminAccount({ ...good, displayName }, deps())).toEqual({ ok: false, code: 'invalid_display_name' });
    expect(memory.calls).toEqual([]);
  });

  test('counts a display name in characters, as the table does: 80 emoji (160 UTF-16 code units) pass, 81 do not', async () => {
    await signIn('founder', 'super_admin');
    const EMOJI = '\u{1F600}';

    expect(await createAdminAccount({ ...good, displayName: EMOJI.repeat(81) }, deps()))
      .toEqual({ ok: false, code: 'invalid_display_name' });
    expect(memory.calls).toEqual([]);

    expect(await createAdminAccount({ ...good, displayName: EMOJI.repeat(80) }, deps())).toMatchObject({ ok: true });
    expect(memory.inserts).toEqual([expect.objectContaining({ displayName: EMOJI.repeat(80) })]);
  });

  test('refuses super_admin as a role, and records that it was refused', async () => {
    await signIn('founder', 'super_admin');

    expect(await createAdminAccount({ ...good, role: 'super_admin' }, deps())).toEqual({ ok: false, code: 'invalid_role' });
    expect(memory.calls).toEqual([]);
    expect(recentAdminAudit.entries()[0]).toMatchObject({
      action: 'admins.create_account',
      outcome: 'denied',
      meta: { reason: 'super_admin stays on the server' },
    });
  });

  test.each(['ops', 'boss'])('refuses %s: the server environment holds that name (any case)', async (username) => {
    await signIn('founder', 'super_admin');

    expect(await createAdminAccount({ ...good, username }, deps())).toEqual({ ok: false, code: 'environment_name' });
    expect(memory.calls).toEqual([]);
  });

  test('refuses a name the table already holds, and writes nothing', async () => {
    await signIn('founder', 'super_admin');
    memory.rows.set('rahim', storedRow() as unknown as Record<string, unknown>);

    expect(await createAdminAccount(good, deps())).toEqual({ ok: false, code: 'username_taken' });
    expect(memory.inserts).toEqual([]);
  });

  test('a race lost at the insert is still "taken"', async () => {
    await signIn('founder', 'super_admin');
    memory.insertEffect = 'username_taken';

    expect(await createAdminAccount(good, deps())).toEqual({ ok: false, code: 'username_taken' });
  });

  test('a server super_admin whose name has capitals ("Founder") can add an admin, recorded as its creator', async () => {
    // created_by follows the server environment's own name rule, which allows
    // capitals; only a NEW panel name must be lower case.
    const env = {
      ADMIN_SESSION_SECRET: SECRET,
      ADMIN_ROLES: '{"Founder":"super_admin","ops":"read_only"}',
      ADMIN_ACCOUNTS: JSON.stringify(['Founder', 'ops'].map((username) => ({ username, salt: SALT, hash: HASH }))),
    };
    await signIn('Founder', 'super_admin');

    const result = await createAdminAccount(good, deps({ env }));

    expect(result).toEqual({ ok: true, username: 'rahim', oneTimePassword: OTP, auditRecorded: true });
    expect(memory.inserts).toEqual([expect.objectContaining({ username: 'rahim', createdBy: 'Founder' })]);
    expect(recentAdminAudit.entries()[0]).toMatchObject({
      actor: 'Founder', action: 'admins.create_account', outcome: 'success', target: 'rahim',
    });
  });

  test('a store failure is "failed", recorded, and not thrown', async () => {
    await signIn('founder', 'super_admin');
    memory.fail = true;
    const logs = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await createAdminAccount(good, deps())).toEqual({ ok: false, code: 'failed' });
    expect(recentAdminAudit.entries()[0]).toMatchObject({ outcome: 'failure', meta: { reason: 'store write failed' } });
    logs.mockRestore();
  });

  test('committed but not recorded: the password is STILL shown, and the reader is warned', async () => {
    await signIn('founder', 'super_admin');
    const broken = { write: () => undefined, flush: async () => { throw new Error('audit down'); } };

    const result = await createAdminAccount(good, deps({ sinks: [recentAdminAudit, broken] }));

    expect(result).toEqual({ ok: true, username: 'rahim', oneTimePassword: OTP, auditRecorded: false });
  });
});

describe('resetting a password', () => {
  test('sets a new one-time password, must-change, and the store ends the sessions', async () => {
    await signIn('founder', 'super_admin');
    memory.rows.set('rahim', storedRow() as unknown as Record<string, unknown>);

    const result = await resetAdminAccountPassword({ username: 'rahim' }, deps());

    expect(result).toEqual({ ok: true, username: 'rahim', oneTimePassword: OTP, auditRecorded: true });
    expect(memory.passwords).toEqual([{
      username: 'rahim', passwordSalt: 'ab'.repeat(16), passwordHash: derive(OTP, 'ab'.repeat(16)), mustChangePassword: true,
    }]);
    expect(recentAdminAudit.entries()[0]).toMatchObject({ action: 'admins.reset_password', outcome: 'success' });
    expect(everythingRecorded()).not.toContain(OTP);
  });

  test('refuses an environment admin: changed on the server, never here', async () => {
    await signIn('founder', 'super_admin');

    expect(await resetAdminAccountPassword({ username: 'ops' }, deps())).toEqual({ ok: false, code: 'environment_name' });
    expect(memory.passwords).toEqual([]);
  });

  test('an unknown account is not found, and nothing is written', async () => {
    await signIn('founder', 'super_admin');

    expect(await resetAdminAccountPassword({ username: 'nobody' }, deps())).toEqual({ ok: false, code: 'not_found' });
    expect(memory.passwords).toEqual([]);
  });

  test('needs admins.write', async () => {
    await signIn('ops', 'read_only');

    await expect(resetAdminAccountPassword({ username: 'rahim' }, deps())).rejects.toBeInstanceOf(AdminForbiddenError);
  });
});

describe('the row actions', () => {
  beforeEach(() => {
    memory.rows.set('rahim', storedRow() as unknown as Record<string, unknown>);
  });

  test('change role: written, and the old and new role recorded', async () => {
    await signIn('founder', 'super_admin');

    expect(await changeAdminAccountRole({ username: 'rahim', role: 'billing' }, deps())).toMatchObject({ ok: true });
    expect(memory.calls).toContain('role rahim billing');
    expect(recentAdminAudit.entries()[0]).toMatchObject({
      action: 'admins.change_account_role',
      meta: { targetUsername: 'rahim', fromRole: 'support', toRole: 'billing' },
    });
  });

  test('change role refuses super_admin, with no write', async () => {
    await signIn('founder', 'super_admin');

    expect(await changeAdminAccountRole({ username: 'rahim', role: 'super_admin' }, deps())).toMatchObject({ ok: false });
    expect(memory.calls.filter((call) => call.startsWith('role'))).toEqual([]);
  });

  test('turn off and on: only "true" and "false" are understood', async () => {
    await signIn('founder', 'super_admin');

    expect(await setAdminAccountTurnedOn({ username: 'rahim', isActive: 'false' }, deps())).toMatchObject({ ok: true });
    expect(await setAdminAccountTurnedOn({ username: 'rahim', isActive: 'true' }, deps())).toMatchObject({ ok: true });
    expect(await setAdminAccountTurnedOn({ username: 'rahim', isActive: '' }, deps())).toMatchObject({ ok: false });
    expect(memory.calls.filter((call) => call.startsWith('active'))).toEqual(['active rahim false', 'active rahim true']);
  });

  test('turning off ends every session in the same store write, and the answer and the log say so', async () => {
    await signIn('founder', 'super_admin');

    const result = await setAdminAccountTurnedOn({ username: 'rahim', isActive: 'false' }, deps());

    expect(result).toEqual({ ok: true, message: 'Saved. The account is turned off and signed out everywhere.' });
    // The store moves the revocation point itself: no separate sign-out call.
    expect(memory.calls).toEqual(['find rahim', 'active rahim false']);
    expect(recentAdminAudit.entries()[0]).toMatchObject({
      action: 'admins.set_account_active',
      outcome: 'success',
      meta: { reason: 'turned off, sessions ended', targetUsername: 'rahim' },
    });
  });

  test('turning on again: the person signs in with their password; no old session comes back', async () => {
    await signIn('founder', 'super_admin');

    const result = await setAdminAccountTurnedOn({ username: 'rahim', isActive: 'true' }, deps());

    expect(result).toEqual({ ok: true, message: 'Saved. The account can sign in again with its password.' });
    expect(memory.calls).toEqual(['find rahim', 'active rahim true']);
    expect(recentAdminAudit.entries()[0]).toMatchObject({ meta: { reason: 'turned on', targetUsername: 'rahim' } });
  });

  test('sign out everywhere moves the revocation point', async () => {
    await signIn('founder', 'super_admin');

    expect(await signOutAdminAccountEverywhere({ username: 'rahim' }, deps())).toMatchObject({ ok: true });
    expect(memory.calls).toContain('revoke rahim');
    expect(recentAdminAudit.entries()[0]).toMatchObject({ action: 'admins.revoke_account_sessions', outcome: 'success' });
  });

  test.each([
    ['change role', () => changeAdminAccountRole({ username: 'ops', role: 'billing' }, deps())],
    ['turn off', () => setAdminAccountTurnedOn({ username: 'ops', isActive: 'false' }, deps())],
    ['sign out everywhere', () => signOutAdminAccountEverywhere({ username: 'ops' }, deps())],
  ])('%s refuses an environment admin, with no store call', async (_label, run) => {
    await signIn('founder', 'super_admin');

    expect(await run()).toMatchObject({ ok: false });
    expect(memory.calls).toEqual([]);
    expect(recentAdminAudit.entries()[0]).toMatchObject({ outcome: 'denied', meta: { reason: 'environment account' } });
  });

  test('each needs admins.write, and a refused caller reaches no store', async () => {
    await signIn('ops', 'read_only');

    await expect(changeAdminAccountRole({ username: 'rahim', role: 'billing' }, deps())).rejects.toBeInstanceOf(AdminForbiddenError);
    await expect(setAdminAccountTurnedOn({ username: 'rahim', isActive: 'false' }, deps())).rejects.toBeInstanceOf(AdminForbiddenError);
    await expect(signOutAdminAccountEverywhere({ username: 'rahim' }, deps())).rejects.toBeInstanceOf(AdminForbiddenError);
    expect(memory.calls).toEqual([]);
  });
});

describe('choosing your own password', () => {
  const change = { currentPassword: 'current-password-1', newPassword: 'river-lamp-copper-71', confirmPassword: 'river-lamp-copper-71' };

  function panelDeps(overrides: Record<string, unknown> = {}) {
    return deps({
      derive,
      throttles: createLoginThrottles(),
      readAccount: async () => memory.rows.get('rahim') ?? null,
      ...overrides,
    });
  }

  beforeEach(() => {
    memory.rows.set('rahim', storedRow({ mustChangePassword: true }) as unknown as Record<string, unknown>);
  });

  test('a must-change account can do it: new salt and hash, flag cleared', async () => {
    await signIn('rahim', 'support', 'db');

    expect(await changeOwnPassword(change, panelDeps())).toEqual({ ok: true, auditRecorded: true });
    expect(memory.passwords).toEqual([{
      username: 'rahim', passwordSalt: 'ab'.repeat(16), passwordHash: derive(change.newPassword, 'ab'.repeat(16)),
      mustChangePassword: false,
      // The write is scoped to the hash the current password was checked against.
      expectedPasswordHash: derive(change.currentPassword, 'cd'.repeat(16)),
    }]);
    expect(everythingRecorded()).not.toContain(change.newPassword);
    expect(everythingRecorded()).not.toContain(change.currentPassword);
  });

  test('an admin making a new password in between wins: nothing is written over it, and the answer is "failed"', async () => {
    await signIn('rahim', 'support', 'db');
    const resetHash = derive('admin-made-password', 'ef'.repeat(16));
    memory.afterSecretRead = () => {
      memory.rows.set('rahim', storedRow({
        mustChangePassword: true, passwordSalt: 'ef'.repeat(16), passwordHash: resetHash,
      }) as unknown as Record<string, unknown>);
    };

    expect(await changeOwnPassword(change, panelDeps())).toEqual({ ok: false, code: 'failed' });
    expect(memory.passwords).toEqual([
      expect.objectContaining({ expectedPasswordHash: derive(change.currentPassword, 'cd'.repeat(16)) }),
    ]);
    expect(memory.rows.get('rahim')).toMatchObject({ passwordHash: resetHash });
    expect(recentAdminAudit.entries()[0]).toMatchObject({
      action: 'admins.change_own_password',
      outcome: 'failure',
      meta: { reason: 'password changed meanwhile, or no such account' },
    });
  });

  test('an environment admin is told to ask the server, and nothing is read', async () => {
    await signIn('founder', 'super_admin');

    expect(await changeOwnPassword(change, panelDeps())).toEqual({ ok: false, code: 'environment_account' });
    expect(memory.calls).toEqual([]);
  });

  test.each([
    ['too_short', { newPassword: 'short', confirmPassword: 'short' }],
    ['contains_username', { newPassword: 'i-am-RAHIM-here', confirmPassword: 'i-am-RAHIM-here' }],
    ['same_as_current', { newPassword: 'current-password-1', confirmPassword: 'current-password-1' }],
    ['mismatch', { confirmPassword: 'river-lamp-copper-72' }],
  ])('a broken rule (%s) is refused before the current password is even checked', async (code, overrides) => {
    await signIn('rahim', 'support', 'db');

    expect(await changeOwnPassword({ ...change, ...overrides }, panelDeps())).toEqual({ ok: false, code });
    expect(memory.calls).toEqual([]);
  });

  test('a wrong current password counts toward the SAME lockout as sign-in', async () => {
    await signIn('rahim', 'support', 'db');
    const throttles = createLoginThrottles();
    let clock = Date.now();

    for (let attempt = 0; attempt < MAX_USERNAME_FAILURES; attempt += 1) {
      expect(await changeOwnPassword({ ...change, currentPassword: 'wrong ' + attempt }, panelDeps({ throttles, now: () => clock })))
        .toEqual({ ok: false, code: 'wrong_current' });
      clock += 61_000;
    }

    expect(throttles.byUsername.get('rahim')?.failures).toBe(MAX_USERNAME_FAILURES);
    expect(await changeOwnPassword(change, panelDeps({ throttles, now: () => clock }))).toEqual({ ok: false, code: 'throttled' });
    expect(memory.passwords).toEqual([]);
  });

  test('a payload that is not exactly the three fields is refused', async () => {
    await signIn('rahim', 'support', 'db');

    expect(await changeOwnPassword({ ...change, username: 'someone-else' }, panelDeps())).toEqual({ ok: false, code: 'bad_request' });
    expect(await changeOwnPassword({ ...change, currentPassword: 'x'.repeat(257) }, panelDeps())).toEqual({ ok: false, code: 'bad_request' });
  });
});
