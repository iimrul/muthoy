// Migration 50 (founder 2026-12-15) — the HTTP side of panel-made accounts,
// executed. The first part injects fake actions, so it pins only what the
// routes decide: the Origin check, the size bound, which fields reach which
// action, the status and headers of every answer, and where the browser lands.
// The last part runs the REAL actions behind the routes (the store is in
// memory) and spies on every audit sink and every console line: the one-time
// password and the chosen password appear in the response or nowhere.

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AdminWriteResult } from './adminAssignments';
import type { AdminAuditEntry, AdminAuditSink } from './adminAudit';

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
  writes: [] as string[],
}));
vi.mock('./adminAccountStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./adminAccountStore')>();
  return {
    ...actual,
    findAdminAccount: async (username: string) => memory.rows.get(username) ?? null,
    findAdminAccountForSignIn: async (username: string) => memory.rows.get(username) ?? null,
    insertAdminAccount: async (input: { username: string }) => {
      memory.writes.push('insert ' + input.username);
      return 'created';
    },
    setAdminAccountPassword: async (input: { username: string }) => {
      memory.writes.push('password ' + input.username);
      return 'updated';
    },
  };
});

const { newSessionPayload, signAdminSession } = await import('./adminSession');
const { AdminPasswordChangeRequiredError } = await import('./adminAuthz');
const { AdminDataError, AdminForbiddenError, AdminUnauthenticatedError } = await import('./errors');
const { createLoginThrottles } = await import('./adminLogin');
const { ADMIN_ACCOUNT_PATHS } = await import('./adminAccountRules');
const { changeOwnPassword, createAdminAccount, resetAdminAccountPassword } = await import('./adminAccountActions');
const {
  ADMIN_ACCOUNT_FORM_ACTIONS,
  MAX_ACCOUNT_REQUEST_BYTES,
  handleAdminAccountFormAction,
  handleAdminAccountJsonRequest,
  handlePasswordChangeRequest,
} = await import('./adminAccountRoutes');

const ORIGIN = 'https://admin.muthoy.test';
const ENV = {};
const OTP = 'ABCD-EFGH-JKMN-PQRS';
const DONE: AdminWriteResult = { ok: true, message: 'ok' };

function sink(): { entries: AdminAuditEntry[]; sink: AdminAuditSink } {
  const entries: AdminAuditEntry[] = [];
  return { entries, sink: { write: (entry) => entries.push(entry) } };
}

function jsonPost(
  path: string,
  body: string,
  options: { origin?: string | null; headers?: Record<string, string> } = {},
): Request {
  const headers = new Headers({ 'content-type': 'application/json', ...options.headers });
  if (options.origin !== null) headers.set('origin', options.origin ?? ORIGIN);
  return new Request(ORIGIN + path, { method: 'POST', headers, body });
}

function formPost(
  path: string,
  fields: Record<string, string>,
  options: { origin?: string | null; headers?: Record<string, string> } = {},
): Request {
  const headers = new Headers({ 'content-type': 'application/x-www-form-urlencoded', ...options.headers });
  if (options.origin !== null) headers.set('origin', options.origin ?? ORIGIN);
  return new Request(ORIGIN + path, { method: 'POST', headers, body: new URLSearchParams(fields).toString() });
}

function fakeActions() {
  return {
    create: vi.fn(async () => ({ ok: true as const, username: 'rahim', oneTimePassword: OTP, auditRecorded: true })),
    reset: vi.fn(async () => ({ ok: true as const, username: 'rahim', oneTimePassword: OTP, auditRecorded: true })),
    setRole: vi.fn(async () => DONE),
    setActive: vi.fn(async () => DONE),
    revokeSessions: vi.fn(async () => DONE),
    changePassword: vi.fn(async () => ({ ok: true as const, auditRecorded: true })),
  };
}

beforeEach(() => {
  cookieStore.value = undefined;
  memory.rows.clear();
  memory.writes = [];
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('add and reset: JSON in, JSON out', () => {
  test.each([
    ['no Origin', null],
    ['a foreign Origin', 'https://evil.test'],
  ])('%s is refused with 403, recorded, and the action never runs', async (_label, origin) => {
    const actions = fakeActions();
    const audit = sink();

    const response = await handleAdminAccountJsonRequest(
      jsonPost(ADMIN_ACCOUNT_PATHS.create, '{}', { origin, headers: { 'x-forwarded-for': '203.0.113.9' } }),
      'create',
      { env: ENV, actions, sinks: [audit.sink] },
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ ok: false, code: 'bad_origin' });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(actions.create).not.toHaveBeenCalled();
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({
      actor: 'unknown',
      actorVerified: false,
      action: 'admin_form.bad_origin',
      outcome: 'failure',
      meta: { source: '203.0.113.9', path: ADMIN_ACCOUNT_PATHS.create },
    });
  });

  test('ADMIN_ORIGIN pins the origin: the request host alone is no longer enough', async () => {
    const actions = fakeActions();
    const env = { ADMIN_ORIGIN: 'https://admin.muthoy.app' };

    const refused = await handleAdminAccountJsonRequest(jsonPost(ADMIN_ACCOUNT_PATHS.create, '{}'), 'create', { env, actions, sinks: [] });
    const accepted = await handleAdminAccountJsonRequest(
      jsonPost(ADMIN_ACCOUNT_PATHS.create, '{}', { origin: 'https://admin.muthoy.app' }),
      'create',
      { env, actions, sinks: [] },
    );

    expect(refused.status).toBe(403);
    expect(accepted.status).toBe(200);
  });

  test('a declared body over the bound is refused with 413 before it is read', async () => {
    const actions = fakeActions();
    const audit = sink();

    const response = await handleAdminAccountJsonRequest(
      jsonPost(ADMIN_ACCOUNT_PATHS.resetPassword, '{}', { headers: { 'content-length': String(MAX_ACCOUNT_REQUEST_BYTES + 1) } }),
      'reset',
      { env: ENV, actions, sinks: [audit.sink] },
    );

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ ok: false, code: 'too_large' });
    expect(actions.reset).not.toHaveBeenCalled();
    expect(audit.entries[0]).toMatchObject({ action: 'admin_form.oversized', meta: { path: ADMIN_ACCOUNT_PATHS.resetPassword } });
  });

  test.each([
    ['not JSON', 'username=rahim', {}],
    ['a list', '["rahim"]', {}],
    ['a bare string', '"rahim"', {}],
    ['null', 'null', {}],
    ['a body over the bound', JSON.stringify({ username: 'r'.repeat(MAX_ACCOUNT_REQUEST_BYTES) }), {}],
    ['the wrong content type', '{"username":"rahim"}', { 'content-type': 'text/plain' }],
  ])('%s reaches the action as nothing at all', async (_label, body, headers) => {
    const actions = fakeActions();

    await handleAdminAccountJsonRequest(jsonPost(ADMIN_ACCOUNT_PATHS.create, body, { headers }), 'create', { env: ENV, actions, sinks: [] });

    expect(actions.create).toHaveBeenCalledWith(null);
  });

  test('a JSON object reaches the action as it was sent, and the route picks create or reset', async () => {
    const actions = fakeActions();
    const fields = { username: 'rahim', displayName: 'Rahim', role: 'support' };

    await handleAdminAccountJsonRequest(jsonPost(ADMIN_ACCOUNT_PATHS.create, JSON.stringify(fields)), 'create', { env: ENV, actions, sinks: [] });
    await handleAdminAccountJsonRequest(jsonPost(ADMIN_ACCOUNT_PATHS.resetPassword, '{"username":"rahim"}'), 'reset', { env: ENV, actions, sinks: [] });

    expect(actions.create).toHaveBeenCalledWith(fields);
    expect(actions.reset).toHaveBeenCalledWith({ username: 'rahim' });
  });

  test('success answers the one-time password once, uncached, and nothing else', async () => {
    const response = await handleAdminAccountJsonRequest(
      jsonPost(ADMIN_ACCOUNT_PATHS.create, '{}'),
      'create',
      { env: ENV, actions: fakeActions(), sinks: [] },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('location')).toBeNull();
    expect(await response.json()).toEqual({ ok: true, username: 'rahim', oneTimePassword: OTP, auditRecorded: true });
  });

  test.each([
    ['bad_request', 400],
    ['invalid_username', 400],
    ['invalid_display_name', 400],
    ['invalid_role', 400],
    ['environment_name', 409],
    ['username_taken', 409],
    ['creator_name', 409],
    ['not_found', 404],
    ['failed', 500],
  ] as const)('the refusal %s answers %i with its code and no password', async (code, status) => {
    const actions = { ...fakeActions(), create: vi.fn(async () => ({ ok: false as const, code })) };

    const response = await handleAdminAccountJsonRequest(jsonPost(ADMIN_ACCOUNT_PATHS.create, '{}'), 'create', { env: ENV, actions, sinks: [] });

    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ ok: false, code });
  });

  test.each([
    ['signed out', new AdminUnauthenticatedError('no_session'), 401, 'signed_out'],
    ['must choose a password first', new AdminPasswordChangeRequiredError('admins.write', 'support'), 403, 'password_change_required'],
    ['not allowed', new AdminForbiddenError('admins.write', 'read_only'), 403, 'forbidden'],
    ['a store failure', new AdminDataError('store down'), 500, 'failed'],
    ['anything else', new TypeError('secret detail ABCD-EFGH'), 500, 'failed'],
  ])('a thrown %s answers %i %s', async (_label, error, status, code) => {
    const logs = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const actions = { ...fakeActions(), reset: vi.fn(async () => { throw error; }) };

    const response = await handleAdminAccountJsonRequest(jsonPost(ADMIN_ACCOUNT_PATHS.resetPassword, '{}'), 'reset', { env: ENV, actions, sinks: [] });

    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ ok: false, code });
    // Only the error's NAME is ever logged, never its message.
    expect(logs.mock.calls.flat().map(String).join(' ')).not.toContain('secret detail');
  });
});

describe('the row actions: native forms, 303 back to /admins', () => {
  test('there are exactly three, and each has its own outcome key', () => {
    expect(Object.keys(ADMIN_ACCOUNT_FORM_ACTIONS).sort()).toEqual(['revoke-sessions', 'set-active', 'set-role']);
    expect(ADMIN_ACCOUNT_FORM_ACTIONS['set-role']?.outcome).toBe('account_role');
    expect(ADMIN_ACCOUNT_FORM_ACTIONS['set-active']?.outcome).toBe('account_active');
    expect(ADMIN_ACCOUNT_FORM_ACTIONS['revoke-sessions']?.outcome).toBe('account_sessions');
  });

  test.each([
    ['set-role', { username: 'rahim', role: 'billing', extra: 'x' }, 'setRole', { username: 'rahim', role: 'billing' }],
    ['set-active', { username: 'rahim', isActive: 'false' }, 'setActive', { username: 'rahim', isActive: 'false' }],
    ['revoke-sessions', { username: 'rahim', role: 'billing' }, 'revokeSessions', { username: 'rahim' }],
    ['set-role', {}, 'setRole', { username: '', role: '' }],
  ] as const)('%s passes only its own fields', async (name, fields, actionKey, expected) => {
    const actions = fakeActions();

    const response = await handleAdminAccountFormAction(formPost(ADMIN_ACCOUNT_PATHS.setRole.replace('set-role', name), fields), name, { env: ENV, actions, sinks: [] });

    expect(actions[actionKey]).toHaveBeenCalledWith(expected);
    expect(response.status).toBe(303);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  test.each([
    ['done', DONE, '/admins?done=account_role'],
    ['failed', { ok: false, message: 'no' } as AdminWriteResult, '/admins?failed=account_role'],
    ['applied, not recorded', { ok: false, committed: true, code: 'audit_write_failed', message: 'x' } as AdminWriteResult, '/admins?applied_unrecorded=account_role'],
  ])('%s lands on %s', async (_label, result, location) => {
    const actions = { ...fakeActions(), setRole: vi.fn(async () => result) };

    const response = await handleAdminAccountFormAction(formPost(ADMIN_ACCOUNT_PATHS.setRole, { username: 'rahim', role: 'billing' }), 'set-role', { env: ENV, actions, sinks: [] });

    expect(response.headers.get('location')).toBe(location);
  });

  test('a foreign Origin is refused with 403, recorded, and no action runs', async () => {
    const actions = fakeActions();
    const audit = sink();

    const response = await handleAdminAccountFormAction(
      formPost(ADMIN_ACCOUNT_PATHS.setActive, { username: 'rahim', isActive: 'false' }, { origin: 'https://evil.test' }),
      'set-active',
      { env: ENV, actions, sinks: [audit.sink] },
    );

    expect(response.status).toBe(403);
    expect(actions.setActive).not.toHaveBeenCalled();
    expect(audit.entries[0]).toMatchObject({ action: 'admin_form.bad_origin', meta: { path: ADMIN_ACCOUNT_PATHS.setActive } });
  });

  test.each(['delete', 'create', '__proto__', 'constructor', 'toString', ''])('the unknown action %j is 404', async (name) => {
    const actions = fakeActions();

    const response = await handleAdminAccountFormAction(formPost(ADMIN_ACCOUNT_PATHS.setRole, {}), name, { env: ENV, actions, sinks: [] });

    expect(response.status).toBe(404);
    expect(Object.values(actions).every((action) => action.mock.calls.length === 0)).toBe(true);
  });

  test('a declared body over the bound is 413, and recorded', async () => {
    const audit = sink();

    const response = await handleAdminAccountFormAction(
      formPost(ADMIN_ACCOUNT_PATHS.revokeSessions, { username: 'rahim' }, { headers: { 'content-length': String(MAX_ACCOUNT_REQUEST_BYTES + 1) } }),
      'revoke-sessions',
      { env: ENV, actions: fakeActions(), sinks: [audit.sink] },
    );

    expect(response.status).toBe(413);
    expect(audit.entries[0]).toMatchObject({ action: 'admin_form.oversized' });
  });

  test('a body that is not a form is 400', async () => {
    const response = await handleAdminAccountFormAction(
      jsonPost(ADMIN_ACCOUNT_PATHS.setRole, '{"username":"rahim"}'),
      'set-role',
      { env: ENV, actions: fakeActions(), sinks: [] },
    );

    expect(response.status).toBe(400);
  });

  test('signed out goes to /login; not allowed and failures land on "failed"', async () => {
    const logs = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const run = (error: Error) => handleAdminAccountFormAction(
      formPost(ADMIN_ACCOUNT_PATHS.setRole, { username: 'rahim', role: 'billing' }),
      'set-role',
      { env: ENV, actions: { ...fakeActions(), setRole: vi.fn(async () => { throw error; }) }, sinks: [] },
    );

    expect((await run(new AdminUnauthenticatedError('no_session'))).headers.get('location')).toBe('/login');
    expect((await run(new AdminForbiddenError('admins.write', 'read_only'))).headers.get('location')).toBe('/admins?failed=account_role');
    expect((await run(new AdminDataError('x'))).headers.get('location')).toBe('/admins?failed=account_role');
    expect(logs).not.toHaveBeenCalled();
    expect((await run(new TypeError('detail'))).headers.get('location')).toBe('/admins?failed=account_role');
    expect(logs.mock.calls.flat().map(String).join(' ')).not.toContain('detail');
  });
});

describe('choosing your own password: a native form', () => {
  const fields = { currentPassword: 'current-password-1', newPassword: 'river-lamp-copper-71', confirmPassword: 'river-lamp-copper-71' };

  test('passes exactly the three fields', async () => {
    const actions = fakeActions();

    await handlePasswordChangeRequest(formPost(ADMIN_ACCOUNT_PATHS.changePassword, { ...fields, username: 'someone' }), { env: ENV, actions, sinks: [] });

    expect(actions.changePassword).toHaveBeenCalledWith(fields);
  });

  test('success signs this browser out and asks for a fresh sign-in', async () => {
    const response = await handlePasswordChangeRequest(formPost(ADMIN_ACCOUNT_PATHS.changePassword, fields), { env: ENV, actions: fakeActions(), sinks: [] });

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/login?passwordChanged=1');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^muthoy_admin_session=;/);
    expect(cookie).toContain('Max-Age=0');
    expect(cookie).toContain('HttpOnly');
  });

  test('success that could not be recorded says so on the sign-in page', async () => {
    const actions = { ...fakeActions(), changePassword: vi.fn(async () => ({ ok: true as const, auditRecorded: false })) };

    const response = await handlePasswordChangeRequest(formPost(ADMIN_ACCOUNT_PATHS.changePassword, fields), { env: ENV, actions, sinks: [] });

    expect(response.headers.get('location')).toBe('/login?passwordChanged=unrecorded');
  });

  test('a refusal goes back to the page with the rule, never a password, and keeps the session', async () => {
    const actions = { ...fakeActions(), changePassword: vi.fn(async () => ({ ok: false as const, code: 'wrong_current' as const })) };

    const response = await handlePasswordChangeRequest(formPost(ADMIN_ACCOUNT_PATHS.changePassword, fields), { env: ENV, actions, sinks: [] });

    expect(response.headers.get('location')).toBe('/account/password?problem=wrong_current');
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  test('a foreign Origin is 403 and recorded; oversized is 413; not a form is 400', async () => {
    const actions = fakeActions();
    const audit = sink();

    const foreign = await handlePasswordChangeRequest(formPost(ADMIN_ACCOUNT_PATHS.changePassword, fields, { origin: 'https://evil.test' }), { env: ENV, actions, sinks: [audit.sink] });
    const large = await handlePasswordChangeRequest(
      formPost(ADMIN_ACCOUNT_PATHS.changePassword, fields, { headers: { 'content-length': String(MAX_ACCOUNT_REQUEST_BYTES + 1) } }),
      { env: ENV, actions, sinks: [audit.sink] },
    );
    const notForm = await handlePasswordChangeRequest(jsonPost(ADMIN_ACCOUNT_PATHS.changePassword, JSON.stringify(fields)), { env: ENV, actions, sinks: [] });

    expect([foreign.status, large.status, notForm.status]).toEqual([403, 413, 400]);
    expect(actions.changePassword).not.toHaveBeenCalled();
    expect(audit.entries.map((entry) => entry.action)).toEqual(['admin_form.bad_origin', 'admin_form.oversized']);
  });

  test('signed out goes to /login; any other throw is "failed"', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const run = (error: Error) => handlePasswordChangeRequest(
      formPost(ADMIN_ACCOUNT_PATHS.changePassword, fields),
      { env: ENV, actions: { ...fakeActions(), changePassword: vi.fn(async () => { throw error; }) }, sinks: [] },
    );

    expect((await run(new AdminUnauthenticatedError('no_session'))).headers.get('location')).toBe('/login');
    expect((await run(new TypeError('x'))).headers.get('location')).toBe('/account/password?problem=failed');
  });
});

describe('through the real actions: the passwords reach the response or nowhere', () => {
  const SECRET = 'b'.repeat(32);
  const SALT = '00112233445566778899aabbccddeeff';
  const REAL_ENV = {
    ADMIN_SESSION_SECRET: SECRET,
    ADMIN_ROLES: '{"founder":"super_admin","ops":"read_only"}',
    ADMIN_ACCOUNTS: JSON.stringify(['founder', 'ops'].map((username) => ({ username, salt: SALT, hash: '22'.repeat(32) }))),
  };
  const derive = (password: string, salt: string) => (salt + password).length.toString(16).padStart(64, '0');

  async function signIn(sub: string, role: 'super_admin' | 'support' | 'read_only', kind: 'env' | 'db' = 'env', mustChangePassword = false) {
    cookieStore.value = await signAdminSession(
      newSessionPayload({ sub, role, epoch: 0, now: Date.now(), kind, mustChangePassword, pwc: 0 }),
      SECRET,
    );
  }

  function realActions(audit: AdminAuditSink) {
    const deps = {
      env: REAL_ENV,
      sinks: [audit],
      readAssignment: async () => null,
      readAccount: async (username: string) => (memory.rows.get(username) ?? null) as never,
      credential: { derive },
      derive,
      throttles: createLoginThrottles(),
    };
    return {
      create: (payload: unknown) => createAdminAccount(payload, deps),
      reset: (payload: unknown) => resetAdminAccountPassword(payload, deps),
      changePassword: (payload: unknown) => changeOwnPassword(payload, deps),
    };
  }

  function panelRow(overrides: Record<string, unknown> = {}) {
    return {
      username: 'rahim', displayName: 'Rahim', role: 'support', isActive: true, mustChangePassword: true,
      sessionsRevokedAt: null, sessionsRevokedAtMs: null, passwordChangedAt: null, lastSignInAt: null,
      createdBy: 'founder', createdAt: '2026-12-15T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z',
      passwordSalt: 'cd'.repeat(16), passwordHash: derive('current-password-1', 'cd'.repeat(16)),
      ...overrides,
    };
  }

  test('super_admin adds an admin: a real one-time password, in the answer only', async () => {
    await signIn('founder', 'super_admin');
    const audit = sink();
    const logs = vi.spyOn(console, 'error');
    const warns = vi.spyOn(console, 'warn');
    const infos = vi.spyOn(console, 'info');
    const plainLogs = vi.spyOn(console, 'log');

    const response = await handleAdminAccountJsonRequest(
      jsonPost(ADMIN_ACCOUNT_PATHS.create, JSON.stringify({ username: 'rahim', displayName: 'Rahim', role: 'support' })),
      'create',
      { env: REAL_ENV, actions: realActions(audit.sink), sinks: [audit.sink] },
    );
    const body = await response.json() as { ok: boolean; oneTimePassword: string };

    expect(response.status).toBe(200);
    expect(body.oneTimePassword).toMatch(/^[A-HJKMNP-Z2-9]{4}(-[A-HJKMNP-Z2-9]{4}){3}$/);
    expect(memory.writes).toEqual(['insert rahim']);
    const everything = JSON.stringify(audit.entries)
      + [logs, warns, infos, plainLogs].map((spy) => JSON.stringify(spy.mock.calls)).join('');
    expect(everything).not.toContain(body.oneTimePassword);
    expect(everything).not.toContain(body.oneTimePassword.replaceAll('-', ''));
  });

  test('a read_only admin is answered 403 "forbidden", and nothing is written', async () => {
    await signIn('ops', 'read_only');
    const audit = sink();

    const response = await handleAdminAccountJsonRequest(
      jsonPost(ADMIN_ACCOUNT_PATHS.create, JSON.stringify({ username: 'rahim', displayName: 'Rahim', role: 'support' })),
      'create',
      { env: REAL_ENV, actions: realActions(audit.sink), sinks: [audit.sink] },
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ ok: false, code: 'forbidden' });
    expect(memory.writes).toEqual([]);
    expect(audit.entries[0]).toMatchObject({ action: 'authz.denied', outcome: 'denied', meta: { permission: 'admins.write' } });
  });

  test('no session is answered 401 "signed_out"', async () => {
    const response = await handleAdminAccountJsonRequest(
      jsonPost(ADMIN_ACCOUNT_PATHS.resetPassword, '{"username":"rahim"}'),
      'reset',
      { env: REAL_ENV, actions: realActions(sink().sink), sinks: [] },
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ ok: false, code: 'signed_out' });
  });

  test('an account that must choose its own password first is answered 403 "password_change_required"', async () => {
    memory.rows.set('rahim', panelRow());
    await signIn('rahim', 'support', 'db', true);

    const response = await handleAdminAccountJsonRequest(
      jsonPost(ADMIN_ACCOUNT_PATHS.resetPassword, '{"username":"karim"}'),
      'reset',
      { env: REAL_ENV, actions: realActions(sink().sink), sinks: [] },
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ ok: false, code: 'password_change_required' });
    expect(memory.writes).toEqual([]);
  });

  test('choosing a password: done, signed out, and neither password recorded anywhere', async () => {
    memory.rows.set('rahim', panelRow());
    await signIn('rahim', 'support', 'db', true);
    const audit = sink();
    const logs = vi.spyOn(console, 'error');
    const fields = { currentPassword: 'current-password-1', newPassword: 'river-lamp-copper-71', confirmPassword: 'river-lamp-copper-71' };

    const response = await handlePasswordChangeRequest(
      formPost(ADMIN_ACCOUNT_PATHS.changePassword, fields),
      { env: REAL_ENV, actions: realActions(audit.sink), sinks: [audit.sink] },
    );

    expect(response.headers.get('location')).toBe('/login?passwordChanged=1');
    expect(memory.writes).toEqual(['password rahim']);
    expect(audit.entries.map((entry) => entry.action)).toEqual(['admins.change_own_password']);
    const everything = JSON.stringify(audit.entries) + JSON.stringify(logs.mock.calls) + (response.headers.get('location') ?? '');
    expect(everything).not.toContain(fields.newPassword);
    expect(everything).not.toContain(fields.currentPassword);
  });
});
