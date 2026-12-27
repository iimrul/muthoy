// Migration 50 (founder 2026-12-15) — the rules about panel-made admin accounts
// that BOTH runtimes need: the Edge middleware and the Node permission gate.
//
// EDGE-SAFE ON PURPOSE. lib/adminAccountStore.ts owns the `admin_accounts`
// table and is server-only, so the middleware may never import it. What the
// middleware needs is here instead: the role list it checks a 'db' cookie's
// claim against, the fixed paths, and nothing that reads a row, a salt or a
// hash. The pure decision the Node gate applies to a row it has already read
// lives here too, so it is testable with no database and no cookie.

import { CLOCK_SKEW_MS } from './adminSession';
import type { AdminRole } from './adminRoles';

/**
 * The roles a panel-made account may hold. super_admin stays on the server.
 * Equal to ADMIN_ACCOUNT_ROLES in lib/adminAccountStore.ts; a test pins the two,
 * because the middleware cannot import that server-only module to share it.
 */
export const PANEL_ACCOUNT_ROLES = ['billing', 'support', 'read_only'] as const satisfies readonly AdminRole[];
export type PanelAccountRole = (typeof PANEL_ACCOUNT_ROLES)[number];

export function isPanelAccountRole(value: unknown): value is PanelAccountRole {
  return typeof value === 'string' && (PANEL_ACCOUNT_ROLES as readonly string[]).includes(value);
}

/** Every signed-in admin can open it; a must-change session can open nothing else. */
export const ACCOUNT_PASSWORD_PAGE = '/account/password';

const ACCOUNTS_API = '/api/admin/accounts/';

/** The native-form row actions on /admins, one path segment each. */
export const ADMIN_ACCOUNT_FORM_PREFIX = ACCOUNTS_API + 'actions/';

export const ADMIN_ACCOUNT_PATHS = Object.freeze({
  /** JSON, called by the add-admin form: answers the one-time password once. */
  create: ACCOUNTS_API + 'create',
  /** JSON, called by the reset button: answers the one-time password once. */
  resetPassword: ACCOUNTS_API + 'reset-password',
  /** Native form on the password page: the signed-in account's own password. */
  changePassword: ACCOUNTS_API + 'password',
  setRole: ADMIN_ACCOUNT_FORM_PREFIX + 'set-role',
  setActive: ADMIN_ACCOUNT_FORM_PREFIX + 'set-active',
  revokeSessions: ADMIN_ACCOUNT_FORM_PREFIX + 'revoke-sessions',
} as const);

/**
 * A native browser form post. A refused session there must land on the sign-in
 * page like any navigation, not on a bare 401 body, exactly as the panel's
 * other write forms do.
 */
export function isAccountFormPath(path: string): boolean {
  return path === ADMIN_ACCOUNT_PATHS.changePassword || path.startsWith(ADMIN_ACCOUNT_FORM_PREFIX);
}

/**
 * What a session that must still choose its own password may reach: the page
 * and the form it posts. Signing out is the public session route, so it is
 * always reachable as well. Compared WHOLE, never as a prefix.
 */
export function isPasswordChangePath(path: string): boolean {
  return path === ACCOUNT_PASSWORD_PAGE || path === ADMIN_ACCOUNT_PATHS.changePassword;
}

/**
 * Whether the environment knows this name, IGNORING CASE: "Add an admin"
 * refuses 'founder' when the server lists 'Founder', and ADMIN_ROLES itself
 * refuses two names that differ only in case. The session checks compare the
 * same way, so an environment admin added later under a name that case-folds
 * to an existing panel account shuts that account out instead of sitting
 * beside it.
 */
export function isEnvironmentName(name: string, environmentNames: Iterable<string>): boolean {
  const folded = name.toLowerCase();
  for (const known of environmentNames) {
    if (known.toLowerCase() === folded) return true;
  }
  return false;
}

/**
 * The Edge check of a 'db' cookie, before any page. Refused when the name is
 * one the environment knows (an environment admin is never a panel account,
 * whatever a cookie says) or when the signed role claim is not a panel role.
 * The Node gate then reads the row itself; this only keeps a malformed claim
 * from reaching it.
 */
export function panelSessionClaimAllowed(
  sub: string,
  role: string,
  environmentNames: Iterable<string>,
): boolean {
  return !isEnvironmentName(sub, environmentNames) && isPanelAccountRole(role);
}

export type AccountDenialReason =
  | 'account_missing'
  | 'account_disabled'
  | 'account_role_invalid'
  | 'sessions_revoked'
  | 'password_changed';

/** The few row fields the decision reads. Never a salt or a hash. */
export interface AccountAuthorityRow {
  role: string;
  isActive: boolean;
  mustChangePassword: boolean;
  sessionsRevokedAtMs: number | null;
  passwordChangedAt: string | null;
}

export type AccountAuthority =
  | { ok: true; role: PanelAccountRole; mustChangePassword: boolean }
  | { ok: false; reason: AccountDenialReason };

/**
 * Which password a panel-account session belongs to: the account row's
 * password_changed_at in epoch milliseconds, or 0 while it is null (the
 * password the account was made with, before any reset or own change). Every
 * password write stamps that column (setAdminAccountPassword in
 * lib/adminAccountStore.ts), so a new password always means a new mark.
 *
 * Sign-in writes the mark of the row it checked the password against into the
 * signed cookie (`pwc` in lib/adminSession.ts). Null when the column holds a
 * time that does not parse, or one at or before 1970: such a row can neither
 * issue a session nor keep one. Fail closed.
 */
export function passwordChangeMark(passwordChangedAt: string | null): number | null {
  if (passwordChangedAt === null) return 0;
  const ms = Date.parse(passwordChangedAt);
  return Number.isSafeInteger(ms) && ms > 0 ? ms : null;
}

/**
 * One panel account at one request. Pure: the caller read the row.
 *
 * The revocation point is compared in MILLISECONDS, never rounded to a second:
 * a session issued at or before it is refused, one issued even a millisecond
 * after it is not. A password change moves the point to "now", and the
 * sign-in that follows mints its session strictly after it
 * (accountSessionIssuedAt below), so it is never refused for landing in the
 * same second as the change.
 *
 * The point alone cannot end a sign-in that was already under way with the
 * OLD password: it read the row before the change committed, so it mints a
 * session issued after the point, which the comparison above then admits for
 * the session's whole life (S1). So a session is also bound to the password it
 * was signed in with: `sessionPasswordMark` (the cookie's `pwc`) must equal
 * the row's passwordChangeMark, or the answer is 'password_changed'. That is an
 * equality, so no clock, skew or commit order can widen it; a missing mark
 * never matches.
 */
export function resolveAccountAuthority(input: {
  account: AccountAuthorityRow | null;
  sessionIssuedAtMs: number;
  sessionPasswordMark: number | undefined;
}): AccountAuthority {
  const { account, sessionIssuedAtMs, sessionPasswordMark } = input;
  if (account === null) return { ok: false, reason: 'account_missing' };
  if (account.isActive !== true) return { ok: false, reason: 'account_disabled' };
  if (!isPanelAccountRole(account.role)) return { ok: false, reason: 'account_role_invalid' };
  // `!(a > b)` rather than `a <= b`, so a non-number on either side refuses.
  if (account.sessionsRevokedAtMs !== null && !(sessionIssuedAtMs > account.sessionsRevokedAtMs)) {
    return { ok: false, reason: 'sessions_revoked' };
  }
  const rowMark = passwordChangeMark(account.passwordChangedAt);
  if (rowMark === null || sessionPasswordMark !== rowMark) {
    return { ok: false, reason: 'password_changed' };
  }
  return { ok: true, role: account.role, mustChangePassword: account.mustChangePassword === true };
}

/**
 * How long a one-time password works, counted from when it was made: the
 * account's creation, or the "Make a new password" that replaced it. After
 * that, sign-in refuses it (with the same answer as a wrong password) and
 * /admins says to make a new one. The founder may change this number.
 */
export const ONE_TIME_PASSWORD_LIFETIME_HOURS = 72;
const ONE_TIME_PASSWORD_LIFETIME_MS = ONE_TIME_PASSWORD_LIFETIME_HOURS * 60 * 60 * 1_000;

/** The few row fields the expiry reads. Never a salt or a hash. */
export interface OneTimePasswordState {
  mustChangePassword: boolean;
  passwordChangedAt: string | null;
  createdAt: string;
}

/**
 * True when the account is still on a one-time password made longer ago than
 * the lifetime. Exactly the lifetime is still inside it. A reset stamps
 * password_changed_at, so that time wins over created_at. A time that does
 * not parse counts as expired: fail closed. An account that chose its own
 * password never expires here.
 */
export function isOneTimePasswordExpired(account: OneTimePasswordState, nowMs: number): boolean {
  if (account.mustChangePassword !== true) return false;
  const madeAtMs = Date.parse(account.passwordChangedAt ?? account.createdAt);
  // `!(a <= b)` rather than `a > b`, so a non-number on either side expires.
  return !(nowMs - madeAtMs <= ONE_TIME_PASSWORD_LIFETIME_MS);
}

/**
 * The issued-at for a NEW panel-account session: now, or one millisecond past
 * the account's revocation point when that point is not yet behind us.
 *
 * Null when the point is further ahead than the allowed clock skew. A session
 * issued that far in the future would fail verification as malformed, so
 * sign-in refuses rather than minting a cookie that cannot work.
 */
export function accountSessionIssuedAt(now: number, sessionsRevokedAtMs: number | null): number | null {
  if (sessionsRevokedAtMs === null || sessionsRevokedAtMs < now) return now;
  const issuedAt = sessionsRevokedAtMs + 1;
  return issuedAt - now <= CLOCK_SKEW_MS ? issuedAt : null;
}
