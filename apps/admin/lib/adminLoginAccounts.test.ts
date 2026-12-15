// Migration 50 (founder 2026-12-15) — signing in with a panel-made account.
//
// EVERY attempt reads admin_accounts exactly once, before the environment is
// consulted; for an environment name the read's answer and any failure of it
// are ignored. Then EXACTLY ONE KDF runs whatever the read found: an unknown
// name, a turned-off account, a wrong password, an expired one-time password
// and an unreadable table all answer the same bytes.
// SYNTHETIC ONLY: a fabricated salt and hash, an injected KDF, no network.

import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ONE_TIME_PASSWORD_LIFETIME_HOURS, resolveAccountAuthority } from './adminAccountRules';
import type { AdminAccountClient, AdminAccountRecord } from './adminAccountStore';
import { recentAdminAudit, type AdminAuditEntry } from './adminAudit';
import {
  createLoginThrottles,
  handleAdminSessionRequest,
  LOGIN_FAILURE_LOCATION,
  LOGIN_UNAVAILABLE_LOCATION,
  MAX_USERNAME_FAILURES,
  type LoginThrottles,
} from './adminLogin';
import { ADMIN_SESSION_COOKIE, CLOCK_SKEW_MS, newSessionPayload, signAdminSession, verifyAdminSession } from './adminSession';

const ENV_SALT = '00112233445566778899aabbccddeeff';
const ENV_HASH = '11'.repeat(32);
const ROW_SALT = 'ab'.repeat(16);
const ROW_HASH = 'cd'.repeat(32);
const DUMMY_SALT = '0'.repeat(32);
const PASSWORD = 'a long and private passphrase';
const SECRET = 'a'.repeat(32);
const ORIGIN = 'https://admin.muthoy.test';
const NOW = Date.UTC(2026, 11, 15, 6, 0, 0);
const BACKOFF_STEP_MS = 61_000;
const LIFETIME_MS = ONE_TIME_PASSWORD_LIFETIME_HOURS * 60 * 60 * 1_000;

const ENV = {
  ADMIN_ACCOUNTS: JSON.stringify([{ username: 'founder', salt: ENV_SALT, hash: ENV_HASH }]),
  ADMIN_ROLES: '{"founder":"super_admin"}',
  ADMIN_SESSION_SECRET: SECRET,
};

function row(overrides: Partial<AdminAccountRecord> = {}): AdminAccountRecord {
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
    passwordSalt: ROW_SALT,
    passwordHash: ROW_HASH,
    ...overrides,
  };
}

interface DeriveCall { password: string; salt: string }

let throttles: LoginThrottles;
let derives: DeriveCall[];
let lookups: string[];
let signIns: string[];

function deps(found: AdminAccountRecord | null | Error, overrides: Record<string, unknown> = {}) {
  return {
    env: ENV,
    now: () => NOW,
    derive: (password: string, salt: string) => {
      derives.push({ password, salt });
      if (password === PASSWORD && salt === ROW_SALT) return ROW_HASH;
      if (password === PASSWORD && salt === ENV_SALT) return ENV_HASH;
      return 'f'.repeat(64);
    },
    throttles,
    sinks: [recentAdminAudit],
    findAccount: async (username: string) => {
      lookups.push(username);
      if (found instanceof Error) throw found;
      return found !== null && found.username === username ? found : null;
    },
    recordSignIn: async (username: string) => {
      signIns.push(username);
      return 'updated';
    },
    ...overrides,
  };
}

function loginRequest(fields: Record<string, string>, cookie?: string): Request {
  return new Request(ORIGIN + '/api/admin/session', {
    method: 'POST',
    headers: {
      origin: ORIGIN,
      'content-type': 'application/x-www-form-urlencoded',
      'x-forwarded-for': '203.0.113.9',
      ...(cookie ? { cookie: ADMIN_SESSION_COOKIE + '=' + cookie } : {}),
    },
    body: new URLSearchParams(fields).toString(),
  });
}

function sessionToken(response: Response): string {
  return (response.headers.get('set-cookie') ?? '').split(';')[0]?.split('=').slice(1).join('=') ?? '';
}

function lastLogin(): AdminAuditEntry | undefined {
  return recentAdminAudit.entries().find((entry) => entry.action === 'login');
}

/** Everything a browser can see of an answer except the body: status and every header. */
function shape(response: Response) {
  return {
    status: response.status,
    headers: [...response.headers.entries()].sort(([left], [right]) => left.localeCompare(right)),
  };
}

function isoAt(ms: number): string {
  return new Date(ms).toISOString();
}

beforeEach(() => {
  throttles = createLoginThrottles();
  derives = [];
  lookups = [];
  signIns = [];
  recentAdminAudit.clear();
});

describe('a panel account signs in', () => {
  test('a correct password: ONE KDF against the row, a db session, the sign-in time recorded', async () => {
    const response = await handleAdminSessionRequest(loginRequest({ username: 'rahim', password: PASSWORD }), deps(row()));

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/');
    expect(derives).toEqual([{ password: PASSWORD, salt: ROW_SALT }]);
    expect(lookups).toEqual(['rahim']);
    expect(signIns).toEqual(['rahim']);

    const verified = await verifyAdminSession(sessionToken(response), { secret: SECRET, epoch: 0, now: NOW });
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.payload).toMatchObject({ sub: 'rahim', role: 'support', kind: 'db', iat: NOW });
      expect(verified.payload.mustChangePassword).toBeUndefined();
    }
    expect(lastLogin()).toMatchObject({ actor: 'rahim', role: 'support', outcome: 'success', actorVerified: false });
  });

  test('an account on its one-time password goes to the password page, and the cookie says so', async () => {
    const response = await handleAdminSessionRequest(
      loginRequest({ username: 'rahim', password: PASSWORD }),
      deps(row({ mustChangePassword: true })),
    );

    expect(response.headers.get('location')).toBe('/account/password');
    const verified = await verifyAdminSession(sessionToken(response), { secret: SECRET, epoch: 0, now: NOW });
    expect(verified.ok && verified.payload.mustChangePassword).toBe(true);
  });

  test('the sign-in time failing to save does not undo the sign-in', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const response = await handleAdminSessionRequest(loginRequest({ username: 'rahim', password: PASSWORD }), deps(row(), {
      recordSignIn: async () => {
        throw new Error('down');
      },
    }));

    expect(response.headers.get('location')).toBe('/');
    expect(sessionToken(response)).not.toBe('');
    errors.mockRestore();
  });
});

describe('every failure is the same answer, after exactly one KDF', () => {
  async function attempt(found: AdminAccountRecord | null, username: string, password: string) {
    derives = [];
    const response = await handleAdminSessionRequest(loginRequest({ username, password }), deps(found));
    return { response, derives: [...derives] };
  }

  test('unknown, turned off and wrong password: byte for byte the same response', async () => {
    const unknown = await attempt(null, 'nobody', PASSWORD);
    const disabled = await attempt(row({ isActive: false }), 'rahim', PASSWORD);
    const wrong = await attempt(row(), 'rahim', 'not the password');

    for (const result of [unknown, disabled, wrong]) {
      expect(result.response.headers.get('location')).toBe(LOGIN_FAILURE_LOCATION);
      expect(result.response.headers.get('set-cookie')).toBeNull();
      expect(result.derives).toHaveLength(1);
    }
    expect(shape(disabled.response)).toEqual(shape(unknown.response));
    expect(shape(wrong.response)).toEqual(shape(unknown.response));
    expect(await unknown.response.text()).toBe(await disabled.response.text());
  });

  test('the unknown name pays the KDF against the DUMMY, and the known one against its row', async () => {
    expect((await attempt(null, 'nobody', PASSWORD)).derives).toEqual([{ password: PASSWORD, salt: DUMMY_SALT }]);
    expect((await attempt(row({ isActive: false }), 'rahim', PASSWORD)).derives)
      .toEqual([{ password: PASSWORD, salt: ROW_SALT }]);
  });

  test('a turned-off account is refused even with the right password, and the reason is only in the log', async () => {
    await attempt(row({ isActive: false }), 'rahim', PASSWORD);

    expect(lastLogin()).toMatchObject({ actor: 'rahim', outcome: 'failure', meta: { reason: 'account_disabled' } });
    expect(signIns).toEqual([]);
  });

  test('the reasons recorded for unknown and wrong password', async () => {
    await attempt(null, 'nobody', PASSWORD);
    expect(lastLogin()).toMatchObject({ actor: 'unknown', meta: { reason: 'unknown_username' } });

    await attempt(row(), 'rahim', 'not the password');
    expect(lastLogin()).toMatchObject({ actor: 'rahim', meta: { reason: 'bad_password' } });
  });

  test('a name no row could have is still one lookup and one KDF', async () => {
    const result = await attempt(null, 'Not A Panel Name!', PASSWORD);

    expect(lookups).toEqual(['Not A Panel Name!']);
    expect(result.derives).toHaveLength(1);
  });

  test('an ENVIRONMENT name is read from the table too, exactly once, and what the read found is ignored', async () => {
    // A row that happens to share the name, with a hash the password matches:
    // the environment account still decides, against its own salt.
    const shadow = row({ username: 'founder', role: 'read_only' });

    const response = await handleAdminSessionRequest(loginRequest({ username: 'founder', password: PASSWORD }), deps(shadow));

    expect(lookups).toEqual(['founder']);
    expect(derives).toEqual([{ password: PASSWORD, salt: ENV_SALT }]);
    expect(response.headers.get('location')).toBe('/');
    const verified = await verifyAdminSession(sessionToken(response), { secret: SECRET, epoch: 0, now: NOW });
    expect(verified.ok && verified.payload).toMatchObject({ sub: 'founder', role: 'super_admin', kind: 'env' });
    expect(signIns).toEqual([]);
  });

  test('a wrong password for an environment name: one lookup, one KDF, the same answer as an unknown name', async () => {
    const unknown = await attempt(null, 'nobody', PASSWORD);
    lookups = [];
    const environment = await attempt(null, 'founder', 'not the password');

    expect(lookups).toEqual(['founder']);
    expect(environment.derives).toEqual([{ password: 'not the password', salt: ENV_SALT }]);
    expect(shape(environment.response)).toEqual(shape(unknown.response));
    expect(environment.response.headers.get('set-cookie')).toBeNull();
  });
});

describe('the per-username lockout counts panel names as known', () => {
  test('ten wrong passwords lock the account, and the right one is then refused too', async () => {
    let clock = NOW;
    const found = row();
    for (let failure = 0; failure < MAX_USERNAME_FAILURES; failure += 1) {
      await handleAdminSessionRequest(
        loginRequest({ username: 'rahim', password: 'wrong ' + failure }),
        deps(found, { now: () => clock, throttles }),
      );
      clock += BACKOFF_STEP_MS;
    }

    derives = [];
    const response = await handleAdminSessionRequest(
      loginRequest({ username: 'rahim', password: PASSWORD }),
      deps(found, { now: () => clock, throttles }),
    );

    expect(response.headers.get('location')).toBe(LOGIN_FAILURE_LOCATION);
    expect(derives).toHaveLength(1);
    expect(lastLogin()).toMatchObject({ meta: { reason: 'throttled' } });
    expect(throttles.byUsername.get('rahim')?.failures).toBe(MAX_USERNAME_FAILURES + 1);
  });

  test('an unknown name never grows the throttle map', async () => {
    await handleAdminSessionRequest(loginRequest({ username: 'nobody', password: 'x' }), deps(null));

    expect(throttles.byUsername.size).toBe(0);
  });

  test('a successful sign-in clears the count', async () => {
    await handleAdminSessionRequest(loginRequest({ username: 'rahim', password: 'wrong' }), deps(row()));
    expect(throttles.byUsername.has('rahim')).toBe(true);

    await handleAdminSessionRequest(
      loginRequest({ username: 'rahim', password: PASSWORD }),
      deps(row(), { now: () => NOW + BACKOFF_STEP_MS }),
    );
    expect(throttles.byUsername.has('rahim')).toBe(false);
  });
});

describe('when the account table cannot be read', () => {
  test('sign-in is refused with the SAME answer as a wrong password, still after one KDF, with no detail', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const response = await handleAdminSessionRequest(
      loginRequest({ username: 'rahim', password: PASSWORD }),
      deps(new Error('connection to postgresql://user:hunter2@db failed')),
    );

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(LOGIN_FAILURE_LOCATION);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await response.text()).toBe('');
    expect(derives).toEqual([{ password: PASSWORD, salt: DUMMY_SALT }]);
    expect(lookups).toEqual(['rahim']);
    expect(lastLogin()).toMatchObject({ actor: 'unknown', outcome: 'failure', meta: { reason: 'account_store_unavailable' } });
    const logged = errors.mock.calls.flat().map(String).join(' ');
    expect(logged).not.toContain('hunter2');
    expect(logged).not.toContain(PASSWORD);
    errors.mockRestore();
  });

  test('an environment name with a wrong password and any other name answer byte for byte the same, after one read each', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const down = new Error('down');
    const results: { username: string; response: Response; body: string; lookups: string[]; derives: number }[] = [];
    for (const [username, password] of [['founder', 'not the password'], ['rahim', PASSWORD], ['nobody', 'x']] as const) {
      lookups = [];
      derives = [];
      const response = await handleAdminSessionRequest(loginRequest({ username, password }), deps(down));
      results.push({ username, response, body: await response.text(), lookups: [...lookups], derives: derives.length });
    }

    for (const result of results) {
      expect(result.response.status).toBe(303);
      expect(result.response.headers.get('location')).toBe(LOGIN_FAILURE_LOCATION);
      expect(result.response.headers.get('set-cookie')).toBeNull();
      expect(result.body).toBe('');
      expect(result.lookups).toEqual([result.username]);
      expect(result.derives).toBe(1);
    }
    const environment = shape(results[0]?.response ?? new Response());
    for (const other of results.slice(1)) {
      expect(shape(other.response)).toEqual(environment);
    }
    errors.mockRestore();
  });

  test('an ENVIRONMENT admin with the right password still signs in: the table is asked once and its failure ignored', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const response = await handleAdminSessionRequest(
      loginRequest({ username: 'founder', password: PASSWORD }),
      deps(new Error('down')),
    );

    expect(response.headers.get('location')).toBe('/');
    expect(lookups).toEqual(['founder']);
    expect(derives).toEqual([{ password: PASSWORD, salt: ENV_SALT }]);
    const verified = await verifyAdminSession(sessionToken(response), { secret: SECRET, epoch: 0, now: NOW });
    expect(verified.ok && verified.payload.kind).toBe('env');
    expect(lastLogin()).toMatchObject({ actor: 'founder', outcome: 'success' });
    errors.mockRestore();
  });
});

describe(`a one-time password works for ${ONE_TIME_PASSWORD_LIFETIME_HOURS} hours`, () => {
  async function signIn(found: AdminAccountRecord) {
    return handleAdminSessionRequest(loginRequest({ username: 'rahim', password: PASSWORD }), deps(found));
  }

  test('the lifetime is 72 hours', () => {
    expect(ONE_TIME_PASSWORD_LIFETIME_HOURS).toBe(72);
  });

  test('made exactly the lifetime ago: still accepted, and it goes to the password page', async () => {
    const response = await signIn(row({ mustChangePassword: true, createdAt: isoAt(NOW - LIFETIME_MS) }));

    expect(response.headers.get('location')).toBe('/account/password');
    expect(sessionToken(response)).not.toBe('');
  });

  test('one millisecond older: refused with the same answer as an unknown name, after one KDF against the row', async () => {
    const unknown = await handleAdminSessionRequest(loginRequest({ username: 'nobody', password: PASSWORD }), deps(null));
    derives = [];

    const response = await signIn(row({ mustChangePassword: true, createdAt: isoAt(NOW - LIFETIME_MS - 1) }));

    expect(response.headers.get('location')).toBe(LOGIN_FAILURE_LOCATION);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(shape(response)).toEqual(shape(unknown));
    expect(derives).toEqual([{ password: PASSWORD, salt: ROW_SALT }]);
    expect(lastLogin()).toMatchObject({ actor: 'rahim', outcome: 'failure', meta: { reason: 'one_time_password_expired' } });
    expect(signIns).toEqual([]);
  });

  test('a new password made later starts the clock again (password_changed_at wins over created_at)', async () => {
    const response = await signIn(row({
      mustChangePassword: true,
      createdAt: isoAt(NOW - 30 * 24 * 60 * 60 * 1_000),
      passwordChangedAt: isoAt(NOW - LIFETIME_MS),
    }));
    expect(response.headers.get('location')).toBe('/account/password');

    const stale = await signIn(row({
      mustChangePassword: true,
      createdAt: isoAt(NOW - 60_000),
      passwordChangedAt: isoAt(NOW - LIFETIME_MS - 1),
    }));
    expect(stale.headers.get('location')).toBe(LOGIN_FAILURE_LOCATION);
  });

  test('a password the person chose never expires', async () => {
    const response = await signIn(row({
      mustChangePassword: false,
      createdAt: isoAt(NOW - 365 * 24 * 60 * 60 * 1_000),
      passwordChangedAt: isoAt(NOW - 300 * 24 * 60 * 60 * 1_000),
    }));

    expect(response.headers.get('location')).toBe('/');
  });
});

describe('the sign-in right after a password change (the same-second edge)', () => {
  test('in the SAME millisecond as the change, the session is issued one millisecond after it, and admitted', async () => {
    // A password change stamps both columns with the same time.
    const found = row({ sessionsRevokedAtMs: NOW, sessionsRevokedAt: isoAt(NOW), passwordChangedAt: isoAt(NOW) });

    const response = await handleAdminSessionRequest(loginRequest({ username: 'rahim', password: PASSWORD }), deps(found));

    expect(response.headers.get('location')).toBe('/');
    const verified = await verifyAdminSession(sessionToken(response), { secret: SECRET, epoch: 0, now: NOW });
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.payload.iat).toBe(NOW + 1);
      expect(verified.payload.pwc).toBe(NOW);
      expect(resolveAccountAuthority({
        account: found, sessionIssuedAtMs: verified.payload.iat, sessionPasswordMark: verified.payload.pwc,
      })).toMatchObject({ ok: true });
    }
  });

  test('later in the same second, now is used as it is', async () => {
    const found = row({ sessionsRevokedAtMs: NOW - 400 });

    const response = await handleAdminSessionRequest(loginRequest({ username: 'rahim', password: PASSWORD }), deps(found));

    const verified = await verifyAdminSession(sessionToken(response), { secret: SECRET, epoch: 0, now: NOW });
    expect(verified.ok && verified.payload.iat).toBe(NOW);
  });

  test('a revocation point beyond the clock skew refuses rather than minting a cookie that cannot work', async () => {
    const response = await handleAdminSessionRequest(
      loginRequest({ username: 'rahim', password: PASSWORD }),
      deps(row({ sessionsRevokedAtMs: NOW + CLOCK_SKEW_MS + 1 })),
    );

    expect(response.headers.get('location')).toBe(LOGIN_UNAVAILABLE_LOCATION);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});

// S1 (re-review 2026-12-15): a sign-in that read the row BEFORE a password
// change committed mints a session issued after the change's revocation point.
// What ends it is the password mark it carries, taken from the very row whose
// hash the password was checked against.
describe('the session carries the password it was signed in with (S1)', () => {
  const CHANGED_AT = '2026-12-14T09:30:00.123Z';

  async function signedInPayload(found: AdminAccountRecord) {
    const response = await handleAdminSessionRequest(loginRequest({ username: 'rahim', password: PASSWORD }), deps(found));
    expect(response.headers.get('location')).toBe('/');
    const verified = await verifyAdminSession(sessionToken(response), { secret: SECRET, epoch: 0, now: NOW });
    if (!verified.ok) throw new Error('the sign-in minted no working session: ' + verified.reason);
    return verified.payload;
  }

  test('a password never changed since the account was made: the mark is 0', async () => {
    expect(await signedInPayload(row())).toMatchObject({ kind: 'db', pwc: 0 });
  });

  test.each([
    ['in UTC', CHANGED_AT],
    ['with an offset, as the database answers', '2026-12-14T09:30:00.123+00:00'],
  ])('a changed password (%s): the mark is the row\'s password_changed_at, to the millisecond', async (_label, passwordChangedAt) => {
    expect((await signedInPayload(row({ passwordChangedAt }))).pwc).toBe(Date.parse(CHANGED_AT));
  });

  test('the gate admits that session against the row it came from, and refuses it once a newer password is in the row', async () => {
    const signedInWith = row({ passwordChangedAt: CHANGED_AT });
    const payload = await signedInPayload(signedInWith);
    expect(resolveAccountAuthority({
      account: signedInWith, sessionIssuedAtMs: payload.iat, sessionPasswordMark: payload.pwc,
    })).toMatchObject({ ok: true });

    // The change committed 1 s BEFORE this session's issued-at: the point alone admits it.
    const changed = row({
      passwordChangedAt: isoAt(NOW - 1_000), sessionsRevokedAt: isoAt(NOW - 1_000), sessionsRevokedAtMs: NOW - 1_000,
    });
    expect(payload.iat).toBeGreaterThan(NOW - 1_000);
    expect(resolveAccountAuthority({
      account: changed, sessionIssuedAtMs: payload.iat, sessionPasswordMark: payload.pwc,
    })).toEqual({ ok: false, reason: 'password_changed' });
  });

  test('an environment sign-in carries no mark', async () => {
    const response = await handleAdminSessionRequest(loginRequest({ username: 'founder', password: PASSWORD }), deps(null));

    const verified = await verifyAdminSession(sessionToken(response), { secret: SECRET, epoch: 0, now: NOW });
    expect(verified.ok && verified.payload.kind).toBe('env');
    expect(verified.ok && Object.hasOwn(verified.payload, 'pwc')).toBe(false);
  });

  test.each(['1970-01-01T00:00:00.000Z', '1969-12-31T23:59:59.999Z'])(
    'a row whose password time (%s) cannot be a mark gets no session, and the answer is a plain failure',
    async (passwordChangedAt) => {
      const response = await handleAdminSessionRequest(
        loginRequest({ username: 'rahim', password: PASSWORD }),
        deps(row({ passwordChangedAt })),
      );

      expect(response.headers.get('location')).toBe(LOGIN_FAILURE_LOCATION);
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(derives).toEqual([{ password: PASSWORD, salt: ROW_SALT }]);
      expect(signIns).toEqual([]);
      expect(lastLogin()).toMatchObject({ actor: 'rahim', outcome: 'failure', meta: { reason: 'password_time_unusable' } });
    },
  );
});

describe('nothing records or logs the password', () => {
  test('across success, every failure and the unreadable table', async () => {
    const logs = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const infos = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const written: string[] = [];
    const sink = { write: (entry: AdminAuditEntry) => written.push(JSON.stringify(entry)) };

    for (const found of [row(), row({ isActive: false }), null, new Error('down')] as const) {
      await handleAdminSessionRequest(loginRequest({ username: 'rahim', password: PASSWORD }), deps(found, { sinks: [sink] }));
    }

    const everything = [...written, ...logs.mock.calls.flat().map(String), ...infos.mock.calls.flat().map(String)].join('\n');
    expect(written.length).toBeGreaterThanOrEqual(4);
    expect(everything).not.toContain(PASSWORD);
    expect(everything).not.toContain(ROW_SALT);
    expect(everything).not.toContain(ROW_HASH);
    logs.mockRestore();
    infos.mockRestore();
  });
});

describe('signing out of a panel account', () => {
  function revocationClient() {
    const writes: Record<string, unknown>[] = [];
    const filters: string[] = [];
    const client = {
      from: (table: string) => {
        expect(table).toBe('admin_accounts');
        return {
          update: (values: Record<string, unknown>) => {
            writes.push(values);
            const query = {
              eq: (column: string, value: unknown) => {
                filters.push('eq ' + column + ' ' + String(value));
                return query;
              },
              or: (filter: string) => {
                filters.push('or ' + filter);
                return query;
              },
              select: async () => ({ data: [{ username: 'rahim' }], error: null }),
            };
            return query;
          },
        };
      },
    } as unknown as AdminAccountClient;
    return { client, writes, filters };
  }

  test('ends this session and older ones in the row, at this cookie’s issued-at', async () => {
    const issuedAt = NOW - 5 * 60_000;
    const token = await signAdminSession(
      newSessionPayload({ sub: 'rahim', role: 'support', epoch: 0, now: issuedAt, kind: 'db', pwc: 0 }),
      SECRET,
    );
    const { client, writes, filters } = revocationClient();

    const response = await handleAdminSessionRequest(
      loginRequest({ intent: 'logout' }, token),
      deps(row(), { accountStore: { client, now: () => new Date(NOW) } }),
    );

    expect(response.headers.get('location')).toBe('/login?signedOut=1');
    expect(response.headers.get('set-cookie')).toMatch(/Max-Age=0/);
    expect(writes).toHaveLength(1);
    // The point is the cookie's issued-at; the row's updated_at is the store's
    // own clock, never the cookie's time.
    expect(writes[0]).toEqual({ sessions_revoked_at: isoAt(issuedAt), updated_at: isoAt(NOW) });
    // Forward only: the row is touched only if its point is earlier than this one.
    expect(filters).toEqual([
      'eq username rahim',
      'or sessions_revoked_at.is.null,sessions_revoked_at.lt."' + isoAt(issuedAt) + '"',
    ]);
    expect(recentAdminAudit.entries().find((entry) => entry.action === 'logout'))
      .toMatchObject({ actor: 'rahim', actorVerified: true, outcome: 'success' });
  });

  test('a revocation that cannot be confirmed says so, and still clears the cookie', async () => {
    const token = await signAdminSession(
      newSessionPayload({ sub: 'rahim', role: 'support', epoch: 0, now: NOW - 1_000, kind: 'db', pwc: 0 }),
      SECRET,
    );
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failing = {
      from: () => ({
        update: () => {
          const query = { eq: () => query, or: () => query, select: async () => ({ data: null, error: { code: 'XX000' } }) };
          return query;
        },
      }),
    } as unknown as AdminAccountClient;

    const response = await handleAdminSessionRequest(
      loginRequest({ intent: 'logout' }, token),
      deps(row(), { accountStore: { client: failing } }),
    );

    expect(response.headers.get('location')).toBe('/login?signOutUnconfirmed=1');
    expect(response.headers.get('set-cookie')).toMatch(/Max-Age=0/);
    errors.mockRestore();
  });
});
