// Migration 50 (founder 2026-12-15) — the panel-account rules both runtimes use.

import { describe, expect, test } from 'vitest';
import {
  ACCOUNT_PASSWORD_PAGE,
  ADMIN_ACCOUNT_PATHS,
  ONE_TIME_PASSWORD_LIFETIME_HOURS,
  PANEL_ACCOUNT_ROLES,
  accountSessionIssuedAt,
  isAccountFormPath,
  isEnvironmentName,
  isOneTimePasswordExpired,
  isPanelAccountRole,
  isPasswordChangePath,
  panelSessionClaimAllowed,
  passwordChangeMark,
  resolveAccountAuthority,
  type AccountAuthorityRow,
  type OneTimePasswordState,
} from './adminAccountRules';
import { ADMIN_ACCOUNT_ROLES } from './adminAccountStore';
import { CLOCK_SKEW_MS } from './adminSession';

const T = Date.UTC(2026, 11, 15, 10, 0, 0, 700);
/** The password mark of a row whose password_changed_at is null: every row below unless told otherwise. */
const FIRST_PASSWORD = 0;

function row(overrides: Partial<AccountAuthorityRow> = {}): AccountAuthorityRow {
  return {
    role: 'billing', isActive: true, mustChangePassword: false, sessionsRevokedAtMs: null, passwordChangedAt: null,
    ...overrides,
  };
}

describe('the panel roles', () => {
  test('equal the store list, which the middleware cannot import', () => {
    expect([...PANEL_ACCOUNT_ROLES]).toEqual([...ADMIN_ACCOUNT_ROLES]);
  });

  test('never include super_admin', () => {
    expect(isPanelAccountRole('super_admin')).toBe(false);
    expect(isPanelAccountRole('read_only')).toBe(true);
    expect(isPanelAccountRole(undefined)).toBe(false);
  });
});

describe('resolveAccountAuthority', () => {
  test('an active row grants its own role', () => {
    expect(resolveAccountAuthority({ account: row({ role: 'support' }), sessionIssuedAtMs: T, sessionPasswordMark: FIRST_PASSWORD }))
      .toEqual({ ok: true, role: 'support', mustChangePassword: false });
  });

  test('a missing row denies', () => {
    expect(resolveAccountAuthority({ account: null, sessionIssuedAtMs: T, sessionPasswordMark: FIRST_PASSWORD }))
      .toEqual({ ok: false, reason: 'account_missing' });
  });

  test('a turned-off row denies', () => {
    expect(resolveAccountAuthority({ account: row({ isActive: false }), sessionIssuedAtMs: T, sessionPasswordMark: FIRST_PASSWORD }))
      .toEqual({ ok: false, reason: 'account_disabled' });
  });

  test.each(['super_admin', 'owner', ''])('a row whose role is %j denies', (role) => {
    expect(resolveAccountAuthority({ account: row({ role }), sessionIssuedAtMs: T, sessionPasswordMark: FIRST_PASSWORD }))
      .toEqual({ ok: false, reason: 'account_role_invalid' });
  });

  test('a session issued before the revocation point is refused', () => {
    expect(resolveAccountAuthority({
      account: row({ sessionsRevokedAtMs: T }), sessionIssuedAtMs: T - 1, sessionPasswordMark: FIRST_PASSWORD,
    })).toEqual({ ok: false, reason: 'sessions_revoked' });
  });

  test('a session issued AT the revocation point is refused', () => {
    expect(resolveAccountAuthority({
      account: row({ sessionsRevokedAtMs: T }), sessionIssuedAtMs: T, sessionPasswordMark: FIRST_PASSWORD,
    })).toEqual({ ok: false, reason: 'sessions_revoked' });
  });

  test('SAME SECOND: one millisecond after the point is allowed', () => {
    // The password change happened at 10:00:00.700. A sign-in at 10:00:00.701
    // falls in the same second; compared by the second it would be refused.
    expect(resolveAccountAuthority({
      account: row({ sessionsRevokedAtMs: T }), sessionIssuedAtMs: T + 1, sessionPasswordMark: FIRST_PASSWORD,
    })).toMatchObject({ ok: true });
  });

  test('SAME SECOND: earlier in that second is still refused', () => {
    // Issued at 10:00:00.200, revoked at 10:00:00.700: same second, earlier.
    expect(resolveAccountAuthority({
      account: row({ sessionsRevokedAtMs: T }), sessionIssuedAtMs: T - 500, sessionPasswordMark: FIRST_PASSWORD,
    })).toEqual({ ok: false, reason: 'sessions_revoked' });
  });

  test('a non-number issued-at is refused, not admitted', () => {
    expect(resolveAccountAuthority({
      account: row({ sessionsRevokedAtMs: T }), sessionIssuedAtMs: Number.NaN, sessionPasswordMark: FIRST_PASSWORD,
    })).toEqual({ ok: false, reason: 'sessions_revoked' });
  });

  test('the must-change flag is carried, so the gate can empty the permissions', () => {
    expect(resolveAccountAuthority({
      account: row({ mustChangePassword: true }), sessionIssuedAtMs: T, sessionPasswordMark: FIRST_PASSWORD,
    })).toEqual({ ok: true, role: 'billing', mustChangePassword: true });
  });

  test('a turned-off row denies even a session issued after its revocation point', () => {
    expect(resolveAccountAuthority({
      account: row({ isActive: false, sessionsRevokedAtMs: T - 10_000 }),
      sessionIssuedAtMs: T,
      sessionPasswordMark: FIRST_PASSWORD,
    })).toEqual({ ok: false, reason: 'account_disabled' });
  });
});

// S1 (re-review 2026-12-15). A password change stamps the revocation point
// from the app clock BEFORE its UPDATE commits, so a sign-in that read the row
// with the old password just before the commit is issued AFTER the point. The
// point cannot refuse it; the password it was signed in with can.
describe('a session is bound to the password it was signed in with', () => {
  const CHANGED = '2026-12-15T10:00:00.700Z';
  const CHANGED_MS = Date.parse(CHANGED);

  test('the mark: 0 while password_changed_at is null, its milliseconds once set', () => {
    expect(passwordChangeMark(null)).toBe(0);
    expect(passwordChangeMark(CHANGED)).toBe(CHANGED_MS);
    // As PostgREST answers a timestamptz: the same instant, the same mark.
    expect(passwordChangeMark('2026-12-15T10:00:00.7+00:00')).toBe(CHANGED_MS);
  });

  test.each([
    ['text that is not a time', 'not a time'],
    ['an empty text', ''],
    ['the first instant of 1970, which would read as "never changed"', '1970-01-01T00:00:00.000Z'],
    ['a time before 1970', '1969-12-31T23:59:59.999Z'],
  ])('no mark (null) for %s', (_label, value) => {
    expect(passwordChangeMark(value)).toBeNull();
  });

  test('THE RACE: issued after the point, but signed in with the password from before the change', () => {
    const account = row({ sessionsRevokedAtMs: CHANGED_MS, passwordChangedAt: CHANGED });

    expect(resolveAccountAuthority({ account, sessionIssuedAtMs: CHANGED_MS + 5, sessionPasswordMark: FIRST_PASSWORD }))
      .toEqual({ ok: false, reason: 'password_changed' });
    // The sign-in that follows the change, with the new password, is admitted.
    expect(resolveAccountAuthority({ account, sessionIssuedAtMs: CHANGED_MS + 5, sessionPasswordMark: CHANGED_MS }))
      .toEqual({ ok: true, role: 'billing', mustChangePassword: false });
  });

  test.each([
    ['the first password, while the row holds a later one', FIRST_PASSWORD, CHANGED],
    ['a later password, while the row holds the first', CHANGED_MS, null],
    ['one millisecond off', CHANGED_MS - 1, CHANGED],
    ['a later change than the row holds', CHANGED_MS + 1, CHANGED],
  ])('refuses a session signed in with %s', (_label, sessionPasswordMark, passwordChangedAt) => {
    expect(resolveAccountAuthority({ account: row({ passwordChangedAt }), sessionIssuedAtMs: T, sessionPasswordMark }))
      .toEqual({ ok: false, reason: 'password_changed' });
  });

  test.each([
    ['no mark at all', undefined],
    ['a mark that is not a number', Number.NaN],
  ])('refuses a session with %s, whatever the row says (fail closed)', (_label, sessionPasswordMark) => {
    for (const passwordChangedAt of [null, CHANGED]) {
      expect(resolveAccountAuthority({ account: row({ passwordChangedAt }), sessionIssuedAtMs: T, sessionPasswordMark }))
        .toEqual({ ok: false, reason: 'password_changed' });
    }
  });

  test('refuses every session when the row\'s time cannot be a mark (fail closed)', () => {
    for (const passwordChangedAt of ['not a time', '1970-01-01T00:00:00.000Z']) {
      expect(resolveAccountAuthority({ account: row({ passwordChangedAt }), sessionIssuedAtMs: T, sessionPasswordMark: 0 }))
        .toEqual({ ok: false, reason: 'password_changed' });
    }
    // A row object that lacks the field altogether is refused the same way.
    const partial = Object.fromEntries(Object.entries(row()).filter(([key]) => key !== 'passwordChangedAt'));
    expect(resolveAccountAuthority({
      account: partial as unknown as AccountAuthorityRow, sessionIssuedAtMs: T, sessionPasswordMark: 0,
    })).toEqual({ ok: false, reason: 'password_changed' });
  });

  test('an unchanged password keeps the session: the same mark, either kind', () => {
    expect(resolveAccountAuthority({ account: row(), sessionIssuedAtMs: T, sessionPasswordMark: FIRST_PASSWORD }))
      .toMatchObject({ ok: true });
    expect(resolveAccountAuthority({
      account: row({ passwordChangedAt: CHANGED, sessionsRevokedAtMs: CHANGED_MS - 60_000 }),
      sessionIssuedAtMs: T,
      sessionPasswordMark: CHANGED_MS,
    })).toMatchObject({ ok: true });
  });

  test('the other refusals come first: missing, turned off, role, then the revocation point', () => {
    const stale = { sessionIssuedAtMs: T, sessionPasswordMark: FIRST_PASSWORD };

    expect(resolveAccountAuthority({ account: null, ...stale })).toEqual({ ok: false, reason: 'account_missing' });
    expect(resolveAccountAuthority({ account: row({ isActive: false, passwordChangedAt: CHANGED }), ...stale }))
      .toEqual({ ok: false, reason: 'account_disabled' });
    expect(resolveAccountAuthority({ account: row({ role: 'owner', passwordChangedAt: CHANGED }), ...stale }))
      .toEqual({ ok: false, reason: 'account_role_invalid' });
    // An old session that a change ended in the ordinary way still reads as revoked.
    expect(resolveAccountAuthority({
      account: row({ sessionsRevokedAtMs: T, passwordChangedAt: CHANGED }), sessionIssuedAtMs: T - 1, sessionPasswordMark: 0,
    })).toEqual({ ok: false, reason: 'sessions_revoked' });
  });
});

describe('accountSessionIssuedAt', () => {
  test('with no revocation point, now', () => {
    expect(accountSessionIssuedAt(T, null)).toBe(T);
  });

  test('with a point already behind us, now', () => {
    expect(accountSessionIssuedAt(T, T - 1)).toBe(T);
  });

  test('a sign-in in the SAME millisecond as the change is issued one millisecond after it', () => {
    const issuedAt = accountSessionIssuedAt(T, T);

    expect(issuedAt).toBe(T + 1);
    expect(resolveAccountAuthority({
      account: row({ sessionsRevokedAtMs: T }), sessionIssuedAtMs: issuedAt ?? 0, sessionPasswordMark: FIRST_PASSWORD,
    })).toMatchObject({ ok: true });
  });

  test('a point slightly ahead (another host’s clock) is stepped past', () => {
    expect(accountSessionIssuedAt(T, T + 5_000)).toBe(T + 5_001);
  });

  test('a point further ahead than the clock skew refuses to mint', () => {
    expect(accountSessionIssuedAt(T, T + CLOCK_SKEW_MS)).toBeNull();
    expect(accountSessionIssuedAt(T, T + CLOCK_SKEW_MS - 1)).toBe(T + CLOCK_SKEW_MS);
  });
});

describe('the paths', () => {
  test('a must-change session may reach the page and its form, compared whole', () => {
    expect(isPasswordChangePath(ACCOUNT_PASSWORD_PAGE)).toBe(true);
    expect(isPasswordChangePath(ADMIN_ACCOUNT_PATHS.changePassword)).toBe(true);
    for (const near of ['/account/password/', '/account/passwordx', '/account', '/api/admin/accounts/password/x',
      ADMIN_ACCOUNT_PATHS.create, ADMIN_ACCOUNT_PATHS.resetPassword]) {
      expect(isPasswordChangePath(near), near).toBe(false);
    }
  });

  test('the native-form paths are the row actions and the password form, not the JSON ones', () => {
    for (const path of [ADMIN_ACCOUNT_PATHS.setRole, ADMIN_ACCOUNT_PATHS.setActive,
      ADMIN_ACCOUNT_PATHS.revokeSessions, ADMIN_ACCOUNT_PATHS.changePassword]) {
      expect(isAccountFormPath(path), path).toBe(true);
    }
    expect(isAccountFormPath(ADMIN_ACCOUNT_PATHS.create)).toBe(false);
    expect(isAccountFormPath(ADMIN_ACCOUNT_PATHS.resetPassword)).toBe(false);
  });

  test('a db claim is refused for an environment name or a non-panel role', () => {
    const environment = new Set(['founder']);

    expect(panelSessionClaimAllowed('rahim', 'billing', environment)).toBe(true);
    expect(panelSessionClaimAllowed('founder', 'billing', environment)).toBe(false);
    expect(panelSessionClaimAllowed('rahim', 'super_admin', environment)).toBe(false);
  });

  test('an environment name is matched ignoring case, as "Add an admin" matches it', () => {
    const environment = new Map([['Founder', 'super_admin']]);

    expect(isEnvironmentName('founder', environment.keys())).toBe(true);
    expect(isEnvironmentName('FOUNDER', ['founder'])).toBe(true);
    expect(isEnvironmentName('founders', ['Founder'])).toBe(false);
    expect(isEnvironmentName('founder', [])).toBe(false);
    expect(panelSessionClaimAllowed('founder', 'billing', environment.keys())).toBe(false);
    expect(panelSessionClaimAllowed('rahim', 'billing', environment.keys())).toBe(true);
  });
});

describe('a one-time password expires', () => {
  const HOUR_MS = 60 * 60 * 1_000;
  const LIFETIME_MS = ONE_TIME_PASSWORD_LIFETIME_HOURS * HOUR_MS;
  const iso = (ms: number) => new Date(ms).toISOString();

  function state(overrides: Partial<OneTimePasswordState> = {}): OneTimePasswordState {
    return { mustChangePassword: true, passwordChangedAt: null, createdAt: iso(T - HOUR_MS), ...overrides };
  }

  test('after 72 hours (the founder may change this number)', () => {
    expect(ONE_TIME_PASSWORD_LIFETIME_HOURS).toBe(72);
  });

  test('exactly the lifetime is still inside; one millisecond more is outside', () => {
    expect(isOneTimePasswordExpired(state({ createdAt: iso(T - LIFETIME_MS) }), T)).toBe(false);
    expect(isOneTimePasswordExpired(state({ createdAt: iso(T - LIFETIME_MS - 1) }), T)).toBe(true);
    expect(isOneTimePasswordExpired(state(), T)).toBe(false);
  });

  test('a new password made later counts from its own time, not from when the account was added', () => {
    const addedLongAgo = iso(T - 30 * 24 * HOUR_MS);

    expect(isOneTimePasswordExpired(state({ createdAt: addedLongAgo, passwordChangedAt: iso(T - LIFETIME_MS) }), T)).toBe(false);
    expect(isOneTimePasswordExpired(state({ createdAt: iso(T), passwordChangedAt: iso(T - LIFETIME_MS - 1) }), T)).toBe(true);
  });

  test('a password the person chose never expires here', () => {
    expect(isOneTimePasswordExpired(state({ mustChangePassword: false, createdAt: iso(T - 365 * 24 * HOUR_MS) }), T)).toBe(false);
  });

  test('a time that cannot be read counts as expired (fail closed)', () => {
    expect(isOneTimePasswordExpired(state({ createdAt: 'not a time' }), T)).toBe(true);
    expect(isOneTimePasswordExpired(state({ passwordChangedAt: '' }), T)).toBe(true);
    expect(isOneTimePasswordExpired(state(), Number.NaN)).toBe(true);
  });
});
