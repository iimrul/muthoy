import 'server-only';

// W4-06 — the one authorization choke point.
//
// Every page and every server action calls requirePermission as its FIRST
// statement. Enforcement is server-side in all cases: a Server Component that
// throws renders the 403 notice, and a Server Action that throws never reaches
// a query. No permission is checked in the browser, and no page's visibility is
// the gate.
//
// ADMIN_ROLES is authoritative. currentAdminSession re-resolves the role from
// the environment on every call, so a demotion lands on the next request and
// the cookie's signed role claim grants nothing — it is only compared, and a
// mismatch is audited.
//
// Revision 3 said a mismatch should resolve to "the lower-privilege of the
// two". That was wrong: billing holds subscriptions.write and support does not,
// support holds support.write and billing does not, so the roles are not
// totally ordered and any ranking preserves authority the other role never had.
// If a future requirement really needs both consulted, the correct operation is
// the INTERSECTION of their permission sets, never a rank comparison.
//
// BATCH 3 §4.3 — that requirement arrived, and the intersection is what shipped.
// `admin_role_assignments` is now read on every request and can do exactly
// three things, none of which can WIDEN authority:
//   - narrow it, to the intersection of the environment role and the row's;
//   - deny outright, when the row is disabled;
//   - deny this cookie, when it was minted at or before the row's
//     `sessions_revoked_at` — the per-user revocation the W4-06 comment in
//     lib/adminSession.ts said needed a table.
// The decision itself is pure and lives in lib/adminAssignments.ts; the row is
// read through lib/adminIdentityStore.ts. An unreadable store DENIES.
//
// MIGRATION 50 (founder 2026-12-15) — panel-made accounts. A cookie of kind
// 'db' names an `admin_accounts` row, which is read on EVERY request through
// lib/adminAccountStore.ts and is the whole authority: the row's role, through
// permissionsForRole. Missing, turned off, a role a panel account cannot hold,
// a session issued at or before the row's revocation point, or one signed in
// with a password the row no longer holds (its `pwc` mark, S1: the sign-in
// that raced a password change): each DENIES, signed out and audited. An
// unreadable row DENIES. A name the environment knows is never a panel account. While the row says the password must change,
// the session holds NO permission at all: it can choose a new password and
// sign out, nothing else. Environment ('env') sessions take exactly the path
// they always did, assignment narrowing included.

import { cookies } from 'next/headers';
import { AdminForbiddenError, AdminUnauthenticatedError } from './errors';
import { type AdminAuditInput, type AdminAuditSink } from './adminAudit';
import { recordAdminActionDurably } from './adminAuditStore';
import { isEnvironmentName, resolveAccountAuthority, type AccountDenialReason } from './adminAccountRules';
import { findAdminAccount, type AdminAccountSummary } from './adminAccountStore';
import {
  parseAdminRoles,
  permissionsForRole,
  type AdminPermission,
  type AdminRole,
} from './adminRoles';
import {
  resolveEffectiveAuthority,
  type AdminRoleAssignment,
} from './adminAssignments';
import { readRoleAssignment } from './adminIdentityStore';
import {
  ADMIN_SESSION_COOKIE,
  type AdminSessionKind,
  type AdminSessionPayload,
  type SessionEnvironment,
  readSessionEpoch,
  readSessionSecret,
  verifyAdminSession,
} from './adminSession';

/** Any env-shaped bag: process.env in production, a literal in tests. */
export type AdminEnvironment = SessionEnvironment;

export interface AdminSessionContext {
  username: string;
  /** Resolved from ADMIN_ROLES at this request, not from the cookie. */
  role: AdminRole;
  /** What the cookie claimed, kept only so a mismatch can be audited. */
  claimedRole: AdminRole;
  /**
   * Batch 3 §4.3. The narrowing row's role, or null when no row exists. It is
   * NOT the authority — `permissions` is — and Page 8 shows it so the
   * difference between the two roles is visible rather than inferred.
   */
  assignedRole: AdminRole | null;
  /**
   * What this request may actually do: the INTERSECTION of the environment
   * role's permissions and the assignment row's, or the environment role's
   * alone when no row exists. Every gate reads this and nothing else.
   */
  permissions: readonly AdminPermission[];
  /** Migration 50: 'env' for an ADMIN_ROLES account, 'db' for a panel-made one. */
  kind: AdminSessionKind;
  /**
   * A 'db' account given a one-time password and not yet past choosing its
   * own. Its `permissions` are then EMPTY. Always false for 'env'.
   */
  mustChangePassword: boolean;
}

/**
 * The store reads this module performs, injectable because every other case
 * in adminAuthz.test.ts runs with no database at all.
 */
export interface AdminAuthzDeps {
  readAssignment?: (username: string) => Promise<AdminRoleAssignment | null>;
  /** A 'db' session's account row, read on every request. Never a salt or hash. */
  readAccount?: (username: string) => Promise<AdminAccountSummary | null>;
  /** Injected in tests; production uses lib/adminAuditStore.ts's defaults. */
  sinks?: readonly AdminAuditSink[];
}

/**
 * The refusal of a session that must still choose its own password. It IS a
 * forbidden error, so every existing handler of one still refuses; a route
 * that knows it can say what to do instead.
 */
export class AdminPasswordChangeRequiredError extends AdminForbiddenError {
  constructor(permission: string, role: string | null) {
    super(permission, role);
    this.name = 'AdminPasswordChangeRequiredError';
  }
}

/**
 * One audit action per denial reason. A session from before a password change
 * is a session the change ended, so it is recorded as one ("signed out
 * everywhere"); its meta.reason, 'password_changed', still tells the two apart.
 */
const ACCOUNT_DENIAL_ACTIONS: Readonly<Record<AccountDenialReason, string>> = Object.freeze({
  account_missing: 'session.account_missing',
  account_disabled: 'session.account_disabled',
  account_role_invalid: 'session.account_role_invalid',
  sessions_revoked: 'session.sessions_revoked',
  password_changed: 'session.sessions_revoked',
});

/**
 * The session for the current request, or a throw. The middleware has already
 * verified the cookie; this verifies it AGAIN rather than trusting a forwarded
 * header, because a header is only as trustworthy as every path that can set
 * one.
 */
/**
 * Batch 3 §8.9. One durable, AWAITED record, with the sinks a test injected.
 *
 * It returns void rather than the durability, because every caller here is on
 * a DENIAL path: the request is being refused either way, and there is no
 * third result shape to report an audit failure through. The failure is on
 * stderr, which is the record of account.
 */
async function audit(deps: AdminAuthzDeps, input: AdminAuditInput): Promise<void> {
  if (deps.sinks) {
    await recordAdminActionDurably(input, deps.sinks);
    return;
  }
  await recordAdminActionDurably(input);
}

export async function currentAdminSession(
  env: AdminEnvironment = process.env,
  deps: AdminAuthzDeps = {},
): Promise<AdminSessionContext> {
  const secret = readSessionSecret(env);
  const epoch = readSessionEpoch(env);
  const roles = parseAdminRoles(env.ADMIN_ROLES);

  const store = await cookies();
  const verified = await verifyAdminSession(store.get(ADMIN_SESSION_COOKIE)?.value, {
    secret,
    epoch,
    now: Date.now(),
  });
  if (!verified.ok) {
    throw new AdminUnauthenticatedError(verified.reason);
  }

  return verified.payload.kind === 'db'
    ? accountSession(verified.payload, roles, deps)
    : environmentSession(verified.payload, roles, deps);
}

/**
 * A panel-made account (migration 50): the ROW decides, read on every request.
 *
 * Fail closed throughout, as the assignment read below does: an unreadable
 * row denies with its own audited reason rather than admitting anyone.
 */
async function accountSession(
  payload: AdminSessionPayload,
  roles: ReadonlyMap<string, AdminRole>,
  deps: AdminAuthzDeps,
): Promise<AdminSessionContext> {
  const username = payload.sub;

  // The middleware already refuses this; the Node gate does not rely on it.
  // A name the environment knows, in any case, is that environment admin,
  // never a row.
  if (isEnvironmentName(username, roles.keys())) {
    await audit(deps, {
      actor: username,
      actorVerified: true,
      role: null,
      action: 'session.account_conflict',
      outcome: 'denied',
      meta: { claimedRole: payload.role, reason: 'environment_name' },
    });
    throw new AdminUnauthenticatedError('account_conflict');
  }

  let account: AdminAccountSummary | null;
  try {
    account = await (deps.readAccount ?? findAdminAccount)(username);
  } catch (error: unknown) {
    console.error('[admin] admin account unreadable:', error);
    await audit(deps, {
      actor: username,
      actorVerified: true,
      role: null,
      action: 'session.account_store_unavailable',
      outcome: 'denied',
      meta: { claimedRole: payload.role, reason: 'account store unreadable' },
    });
    throw new AdminUnauthenticatedError('account_store_unavailable');
  }

  const authority = resolveAccountAuthority({
    account,
    sessionIssuedAtMs: payload.iat,
    sessionPasswordMark: payload.pwc,
  });
  if (!authority.ok) {
    await audit(deps, {
      actor: username,
      actorVerified: true,
      role: account?.role ?? null,
      action: ACCOUNT_DENIAL_ACTIONS[authority.reason],
      outcome: 'denied',
      meta: { claimedRole: payload.role, reason: authority.reason },
    });
    throw new AdminUnauthenticatedError(authority.reason);
  }

  // No role-mismatch record here: a role change is a panel action, audited
  // when it was made, and the row's role is the only one that counts.
  return {
    username,
    role: authority.role,
    claimedRole: payload.role,
    assignedRole: null,
    permissions: authority.mustChangePassword ? [] : permissionsForRole(authority.role),
    kind: 'db',
    mustChangePassword: authority.mustChangePassword,
  };
}

/** An ADMIN_ROLES account: exactly the path every session took before migration 50. */
async function environmentSession(
  payload: AdminSessionPayload,
  roles: ReadonlyMap<string, AdminRole>,
  deps: AdminAuthzDeps,
): Promise<AdminSessionContext> {
  const environmentRole = roles.get(payload.sub) ?? null;

  // Batch 3 §4.3 failure posture. FAIL CLOSED: if the narrowing store cannot
  // be read, the request is denied with its own audited reason. The cost is
  // stated rather than hidden — a database outage takes the panel down instead
  // of silently widening authority back to ADMIN_ROLES alone, which is the
  // right trade for a revocation check and the wrong one for availability.
  let assignment: AdminRoleAssignment | null;
  try {
    const read = deps.readAssignment ?? readRoleAssignment;
    assignment = await read(payload.sub);
  } catch (error: unknown) {
    console.error('[admin] admin role assignment unreadable:', error);
    await audit(deps, {
      actor: payload.sub,
      actorVerified: true,
      role: environmentRole,
      action: 'session.role_store_unavailable',
      outcome: 'denied',
      meta: { claimedRole: payload.role, reason: 'role store unreadable' },
    });
    throw new AdminUnauthenticatedError('role_store_unavailable');
  }

  const authority = resolveEffectiveAuthority({
    environmentRole,
    assignment,
    sessionIssuedAtMs: payload.iat,
  });

  if (!authority.ok) {
    // One record per reason, each distinguishable in the log: removed from the
    // environment allowlist, disabled by a row, or revoked per user.
    const action = authority.reason === 'no_environment_role'
      ? 'session.role_revoked'
      : authority.reason === 'assignment_disabled'
        ? 'session.account_disabled'
        : 'session.sessions_revoked';
    await audit(deps, {
      actor: payload.sub,
      actorVerified: true,
      role: environmentRole,
      action,
      outcome: 'denied',
      meta: { claimedRole: payload.role, reason: authority.reason },
    });
    // 'no_role' is kept verbatim for the first case: it is what W4-06 recorded
    // and what the middleware's own removal path already means.
    throw new AdminUnauthenticatedError(
      authority.reason === 'no_environment_role' ? 'no_role' : authority.reason,
    );
  }

  if (authority.role !== payload.role) {
    await audit(deps, {
      actor: payload.sub,
      actorVerified: true,
      role: authority.role,
      action: 'session.role_mismatch',
      outcome: 'success',
      meta: { claimedRole: payload.role, effectiveRole: authority.role },
    });
  }

  return {
    username: payload.sub,
    role: authority.role,
    claimedRole: payload.role,
    assignedRole: authority.assignedRole,
    permissions: authority.permissions,
    kind: 'env',
    mustChangePassword: false,
  };
}

/**
 * Throws AdminForbiddenError. Never returns false, and NO LONGER AUDITS.
 *
 * It tests the session's EFFECTIVE permission set, not `hasPermission(role)`.
 * Asking the role would read straight past the §4.3 intersection and hand a
 * narrowed account its environment role's full authority.
 *
 * Batch 3 §8.9c moved the denial record OUT of here. This function is
 * synchronous and it throws, so control never returns to the caller that could
 * await the record — making the audit `await`-able required it to live on the
 * async path. It is recorded exactly once, by requireAdminPermission below.
 */
export function requirePermission(
  session: Pick<AdminSessionContext, 'username' | 'role' | 'permissions'>,
  permission: AdminPermission,
): void {
  if ((session.permissions as readonly string[]).includes(permission)) return;
  throw new AdminForbiddenError(permission, session.role);
}

/**
 * A panel account that must still choose its own password holds no permission
 * (its set is empty), and is refused with its own error and its own recorded
 * reason, so the record says why rather than which permission was missing.
 */
async function refuseWhilePasswordMustChange(
  session: AdminSessionContext,
  permission: string,
  deps: AdminAuthzDeps,
): Promise<void> {
  if (!session.mustChangePassword) return;
  await audit(deps, {
    actor: session.username,
    actorVerified: true,
    role: session.role,
    action: 'authz.denied',
    outcome: 'denied',
    meta: { permission, reason: 'password_change_required' },
  });
  throw new AdminPasswordChangeRequiredError(permission, session.role);
}

/**
 * Any signed-in admin, whatever they hold, a must-change panel account
 * included. It GRANTS NOTHING: only the password page and its form use it,
 * because choosing your own password and signing out are the two things every
 * session may do. Everything else goes through requireAdminPermission.
 */
export async function requireSignedInAdmin(
  env: AdminEnvironment = process.env,
  deps: AdminAuthzDeps = {},
): Promise<AdminSessionContext> {
  return currentAdminSession(env, deps);
}

/**
 * The page/action entry point: authenticate, then authorize, then return who.
 *
 * Batch 3 §8.9c: the denial is PERSISTED BEFORE the caller sees the throw. A
 * denial that is recorded after the rejection propagates is a denial the
 * request can outrun.
 */
export async function requireAdminPermission(
  permission: AdminPermission,
  env: AdminEnvironment = process.env,
  deps: AdminAuthzDeps = {},
): Promise<AdminSessionContext> {
  const session = await currentAdminSession(env, deps);
  await refuseWhilePasswordMustChange(session, permission, deps);
  try {
    requirePermission(session, permission);
  } catch (error: unknown) {
    if (error instanceof AdminForbiddenError) {
      await audit(deps, {
        actor: session.username,
        actorVerified: true,
        role: session.role,
        action: 'authz.denied',
        outcome: 'denied',
        meta: { permission },
      });
    }
    throw error;
  }
  return session;
}

/**
 * A session holding AT LEAST ONE of these permissions.
 *
 * ROUND 13 FINDING 7. `/audit` demanded `audit.read` before anything else, and
 * `support` does not hold it — it holds `shop_audit.read`, the narrower
 * permission for ONE pharmacy's log. So the role that the §4.2 matrix grants
 * the per-shop view could never reach it: a real signed Support session asking
 * for `/audit?shop=<uuid>` got "your admin role does not have access to this
 * page" and issued zero reads. The permission existed, was granted, was
 * enforced — and was unreachable.
 *
 * This admits the session and lets the PAGE gate each section on its own
 * permission, which is what the matrix actually describes. It is not a
 * widening: a caller holding neither is still refused, and the denial is still
 * audited with the permissions that were required.
 */
export async function requireAnyAdminPermission(
  permissions: readonly AdminPermission[],
  env: AdminEnvironment = process.env,
  deps: AdminAuthzDeps = {},
): Promise<AdminSessionContext> {
  const session = await currentAdminSession(env, deps);
  await refuseWhilePasswordMustChange(session, permissions.join(' or '), deps);
  if (permissions.some((permission) => session.permissions.includes(permission))) {
    return session;
  }

  await audit(deps, {
    actor: session.username,
    actorVerified: true,
    role: session.role,
    action: 'authz.denied',
    outcome: 'denied',
    // The whole set, so the record says what would have been sufficient.
    meta: { permission: permissions.join(' or ') },
  });
  throw new AdminForbiddenError(permissions.join(' or '), session.role);
}
