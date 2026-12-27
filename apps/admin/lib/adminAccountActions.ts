import 'server-only';

// Migration 50 (founder 2026-12-15) — giving a new person admin access, and
// everything a super admin can then do to that account. Also the one thing
// every panel account can do for itself: choose its own password.
//
// THE ORDER IS THE CONTRACT, as in lib/adminIdentityActions.ts:
//   1. requireAdminPermission('admins.write') FIRST (only super_admin holds
//      it), or requireSignedInAdmin for your own password;
//   2. the payload is parsed strictly: exactly the expected fields, each a
//      string, the target username through the shared admin-username schema
//      and then the stricter shape the table holds, BEFORE any store call;
//   3. the refusals: a name the server environment holds (an environment admin
//      is changed on the server, never here), super_admin as a role, a name
//      already taken;
//   4. the store write (lib/adminAccountStore.ts), then ONE awaited audit
//      record: who, what, which account, and the old and new role.
//
// THE PASSWORD IS NEVER RECORDED. A one-time password is generated on the
// server (lib/adminOneTimePassword.ts), hashed with a fresh salt, returned to
// the request that asked for it so it can be shown ONCE, and forgotten. It is
// not audited, not logged, not put in a URL, a cookie or a redirect, and not
// stored in plain text. A chosen password is treated the same way. Errors are
// logged by NAME only, so nothing an error might quote reaches the log.

import { adminSessionRevocationSchema, isAdminUsername } from '@muthoy/validation';
import { type AdminAuditSink } from './adminAudit';
import { recordAdminActionDurably, type AdminAuditDurability } from './adminAuditStore';
import { resultForDurability, type AdminWriteResult } from './adminAssignments';
import { isPanelAccountRole } from './adminAccountRules';
import {
  findAdminAccount,
  findAdminAccountForSignIn,
  insertAdminAccount,
  isAdminAccountUsername,
  revokeAdminAccountSessions,
  setAdminAccountActive,
  setAdminAccountPassword,
  updateAdminAccountRole,
  type AdminAccountStoreDeps,
} from './adminAccountStore';
import {
  requireAdminPermission,
  requireSignedInAdmin,
  type AdminAuthzDeps,
  type AdminEnvironment,
  type AdminSessionContext,
} from './adminAuthz';
import { loadAdminIdentity } from './adminIdentity';
import {
  derivePasswordHash,
  recordUsernameFailure,
  sharedLoginThrottles,
  usernameAttemptAllowed,
  type LoginThrottles,
} from './adminLogin';
import { generateOneTimePassword, newPasswordCredential, type CredentialDeps } from './adminOneTimePassword';
import { checkNewPassword, type PasswordProblem } from './adminPasswordRules';
import { constantTimeEquals } from './basicAuth';

/** The shared admin-username schema FIRST, then the shape the table can hold. */
function targetUsername(raw: unknown): string | null {
  const parsed = adminSessionRevocationSchema.safeParse({ username: raw });
  if (!parsed.success) return null;
  return isAdminAccountUsername(parsed.data.username) ? parsed.data.username : null;
}

/** A plain object carrying EXACTLY these keys, each a string, or null. */
function exactFields<Key extends string>(payload: unknown, keys: readonly Key[]): Record<Key, string> | null {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const present = Object.keys(payload);
  if (present.length !== keys.length || !keys.every((key) => Object.hasOwn(payload, key))) return null;
  const fields = {} as Record<Key, string>;
  for (const key of keys) {
    const value = (payload as Record<string, unknown>)[key];
    if (typeof value !== 'string') return null;
    fields[key] = value;
  }
  return fields;
}

const DISPLAY_NAME_MAX = 80;
/** Bounds the KDF's work on a submitted current password, as sign-in does. */
const MAX_SUBMITTED_PASSWORD = 256;

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

/** Trimmed, 1 to 80 characters and no control character; empty means none (null); undefined is invalid. */
function displayNameFrom(raw: string): string | null | undefined {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (Array.from(trimmed).length > DISPLAY_NAME_MAX || hasControlCharacter(trimmed)) return undefined;
  return trimmed;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown';
}

/**
 * Every name the server environment holds, lower-cased: the role list and the
 * account list. An environment admin is never a panel account, whatever the
 * case of the letters. Throws when the environment cannot be read.
 */
function environmentNames(env: AdminEnvironment): ReadonlySet<string> {
  const identity = loadAdminIdentity(env);
  return new Set([...identity.accounts.keys(), ...identity.roles.keys()].map((name) => name.toLowerCase()));
}

export interface AdminAccountActionDeps extends AdminAuthzDeps {
  env?: AdminEnvironment;
  store?: AdminAccountStoreDeps;
  credential?: CredentialDeps;
  generatePassword?: () => string;
  /** Your own password change shares sign-in's per-username lockout. */
  throttles?: LoginThrottles;
  now?: () => number;
  derive?: (password: string, saltHex: string) => string;
}

function authzDeps(deps: AdminAccountActionDeps): AdminAuthzDeps {
  return { readAssignment: deps.readAssignment, readAccount: deps.readAccount, sinks: deps.sinks };
}

interface AuditInput {
  session: AdminSessionContext;
  action: string;
  target: string;
  outcome: 'success' | 'failure' | 'denied';
  reason?: string;
  targetUsername?: string;
  fromRole?: string;
  toRole?: string;
}

/** ONE awaited record. Its keys are lib/adminAudit.ts's allowlist; no password can reach it. */
async function audit(input: AuditInput, sinks: readonly AdminAuditSink[] | undefined): Promise<AdminAuditDurability> {
  const entry = {
    actor: input.session.username,
    actorVerified: true,
    role: input.session.role,
    action: input.action,
    target: input.target,
    outcome: input.outcome,
    meta: {
      ...(input.reason === undefined ? {} : { reason: input.reason }),
      ...(input.targetUsername === undefined ? {} : { targetUsername: input.targetUsername }),
      ...(input.fromRole === undefined ? {} : { fromRole: input.fromRole }),
      ...(input.toRole === undefined ? {} : { toRole: input.toRole }),
    },
  };
  const result = sinks ? await recordAdminActionDurably(entry, sinks) : await recordAdminActionDurably(entry);
  return result.durability;
}

// ─────────────────────────────────────────────── adding and resetting

/** Why an add or a reset did not happen. The add form says each one plainly. */
export type AccountRefusal =
  | 'bad_request'
  | 'invalid_username'
  | 'invalid_display_name'
  | 'invalid_role'
  | 'environment_name'
  | 'username_taken'
  | 'creator_name'
  | 'not_found'
  | 'failed';

/**
 * `auditRecorded: false` is the committed-but-unrecorded case: the account and
 * its password exist, so the password is STILL shown (without it the account
 * is unusable), and the reader is told not to try again.
 */
export type OneTimePasswordResult =
  | { ok: true; username: string; oneTimePassword: string; auditRecorded: boolean }
  | { ok: false; code: AccountRefusal };

async function refused(
  session: AdminSessionContext,
  action: string,
  code: AccountRefusal,
  target: string,
  outcome: 'failure' | 'denied',
  reason: string,
  sinks: readonly AdminAuditSink[] | undefined,
): Promise<OneTimePasswordResult> {
  await audit({ session, action, target, outcome, reason, ...(target === 'invalid' ? {} : { targetUsername: target }) }, sinks);
  return { ok: false, code };
}

/** "Add an admin": a panel account with a one-time password, shown once. */
export async function createAdminAccount(
  payload: unknown,
  deps: AdminAccountActionDeps = {},
): Promise<OneTimePasswordResult> {
  const env = deps.env ?? process.env;
  const session = await requireAdminPermission('admins.write', env, authzDeps(deps));
  const action = 'admins.create_account';
  const refuse = (code: AccountRefusal, target: string, outcome: 'failure' | 'denied', reason: string) =>
    refused(session, action, code, target, outcome, reason, deps.sinks);

  const fields = exactFields(payload, ['username', 'displayName', 'role'] as const);
  if (fields === null) return refuse('bad_request', 'invalid', 'failure', 'invalid payload');
  const username = targetUsername(fields.username);
  if (username === null) return refuse('invalid_username', 'invalid', 'failure', 'invalid username');
  const displayName = displayNameFrom(fields.displayName);
  if (displayName === undefined) return refuse('invalid_display_name', username, 'failure', 'invalid display name');
  const role = fields.role;
  if (!isPanelAccountRole(role)) {
    return refuse('invalid_role', username, 'denied', role === 'super_admin' ? 'super_admin stays on the server' : 'invalid role');
  }

  let environment: ReadonlySet<string>;
  try {
    environment = environmentNames(env);
  } catch (error: unknown) {
    console.error('[admin] the environment admin list could not be read: ' + errorName(error));
    return refuse('failed', username, 'failure', 'environment unreadable');
  }
  if (environment.has(username)) return refuse('environment_name', username, 'denied', 'environment name');
  // The table records who made each account: a server-environment name, so
  // the environment's own rule (isAdminUsername, any case, e.g. 'Founder'),
  // the same rule the store and the database check apply to created_by.
  if (!isAdminUsername(session.username)) return refuse('creator_name', username, 'denied', 'creator name');

  try {
    if ((await findAdminAccount(username, deps.store)) !== null) {
      return refuse('username_taken', username, 'failure', 'username taken');
    }
    const oneTimePassword = (deps.generatePassword ?? generateOneTimePassword)();
    const credential = newPasswordCredential(oneTimePassword, deps.credential);
    const effect = await insertAdminAccount({
      username,
      displayName,
      role,
      ...credential,
      createdBy: session.username,
      mustChangePassword: true,
    }, deps.store);
    if (effect === 'username_taken') return refuse('username_taken', username, 'failure', 'username taken');

    const durability = await audit({
      session, action, target: username, outcome: 'success', reason: 'created', targetUsername: username, toRole: role,
    }, deps.sinks);
    return { ok: true, username, oneTimePassword, auditRecorded: durability !== 'failed' };
  } catch (error: unknown) {
    console.error('[admin] a panel account could not be created: ' + errorName(error));
    return refuse('failed', username, 'failure', 'store write failed');
  }
}

/**
 * "Reset password": a new one-time password, shown once. The store also moves
 * the revocation point to now, so every session the account held ends.
 */
export async function resetAdminAccountPassword(
  payload: unknown,
  deps: AdminAccountActionDeps = {},
): Promise<OneTimePasswordResult> {
  const env = deps.env ?? process.env;
  const session = await requireAdminPermission('admins.write', env, authzDeps(deps));
  const action = 'admins.reset_password';
  const refuse = (code: AccountRefusal, target: string, outcome: 'failure' | 'denied', reason: string) =>
    refused(session, action, code, target, outcome, reason, deps.sinks);

  const fields = exactFields(payload, ['username'] as const);
  if (fields === null) return refuse('bad_request', 'invalid', 'failure', 'invalid payload');
  const username = targetUsername(fields.username);
  if (username === null) return refuse('invalid_username', 'invalid', 'failure', 'invalid username');

  try {
    if (environmentNames(env).has(username)) return refuse('environment_name', username, 'denied', 'environment name');
    if ((await findAdminAccount(username, deps.store)) === null) {
      return refuse('not_found', username, 'failure', 'no such account');
    }
    const oneTimePassword = (deps.generatePassword ?? generateOneTimePassword)();
    const credential = newPasswordCredential(oneTimePassword, deps.credential);
    const effect = await setAdminAccountPassword({ username, ...credential, mustChangePassword: true }, deps.store);
    if (effect === 'not_found') return refuse('not_found', username, 'failure', 'no such account');

    const durability = await audit({
      session, action, target: username, outcome: 'success', reason: 'sessions ended', targetUsername: username,
    }, deps.sinks);
    return { ok: true, username, oneTimePassword, auditRecorded: durability !== 'failed' };
  } catch (error: unknown) {
    console.error('[admin] a panel account password could not be reset: ' + errorName(error));
    return refuse('failed', username, 'failure', 'store write failed');
  }
}

// ─────────────────────────────────────────────── the row actions (native forms)

interface RowAction {
  session: AdminSessionContext;
  username: string;
}

/** The common start of every row action: permission, then the target, then the refusals. */
async function rowAction(
  action: string,
  payload: unknown,
  keys: readonly string[],
  deps: AdminAccountActionDeps,
): Promise<{ ok: true; value: RowAction; fields: Record<string, string> } | { ok: false; result: AdminWriteResult }> {
  const env = deps.env ?? process.env;
  const session = await requireAdminPermission('admins.write', env, authzDeps(deps));
  const fields = exactFields(payload, keys);
  const username = fields === null ? null : targetUsername(fields.username);
  if (fields === null || username === null) {
    await audit({ session, action, target: 'invalid', outcome: 'failure', reason: 'invalid payload' }, deps.sinks);
    return { ok: false, result: { ok: false, message: 'That is not a valid request.' } };
  }
  let environment: ReadonlySet<string>;
  try {
    environment = environmentNames(env);
  } catch (error: unknown) {
    console.error('[admin] the environment admin list could not be read: ' + errorName(error));
    await audit({ session, action, target: username, outcome: 'failure', reason: 'environment unreadable' }, deps.sinks);
    return { ok: false, result: { ok: false, message: 'That change could not be saved.' } };
  }
  if (environment.has(username) || username === session.username) {
    await audit({
      session, action, target: username, outcome: 'denied', reason: 'environment account', targetUsername: username,
    }, deps.sinks);
    return { ok: false, result: { ok: false, message: 'An admin set on the server is changed on the server.' } };
  }
  return { ok: true, value: { session, username }, fields };
}

async function storeFailure(
  action: string,
  value: RowAction,
  error: unknown,
  deps: AdminAccountActionDeps,
): Promise<AdminWriteResult> {
  console.error('[admin] ' + action + ' failed: ' + errorName(error));
  await audit({
    session: value.session, action, target: value.username, outcome: 'failure', reason: 'store write failed',
    targetUsername: value.username,
  }, deps.sinks);
  return { ok: false, message: 'That change could not be saved.' };
}

async function notFound(action: string, value: RowAction, deps: AdminAccountActionDeps): Promise<AdminWriteResult> {
  await audit({
    session: value.session, action, target: value.username, outcome: 'failure', reason: 'no such account',
    targetUsername: value.username,
  }, deps.sinks);
  return { ok: false, message: 'There is no such panel account.' };
}

/** Changes a panel account's role. It applies on that account's next request. */
export async function changeAdminAccountRole(
  payload: unknown,
  deps: AdminAccountActionDeps = {},
): Promise<AdminWriteResult> {
  const action = 'admins.change_account_role';
  const start = await rowAction(action, payload, ['username', 'role'], deps);
  if (!start.ok) return start.result;
  const { value } = start;
  const role = start.fields.role ?? '';
  if (!isPanelAccountRole(role)) {
    await audit({
      session: value.session, action, target: value.username, outcome: 'denied',
      reason: role === 'super_admin' ? 'super_admin stays on the server' : 'invalid role', targetUsername: value.username,
    }, deps.sinks);
    return { ok: false, message: 'A panel account can be Billing, Support or Read only.' };
  }
  try {
    const existing = await findAdminAccount(value.username, deps.store);
    if (existing === null) return notFound(action, value, deps);
    const effect = await updateAdminAccountRole(value.username, role, deps.store);
    if (effect === 'not_found') return notFound(action, value, deps);
    const durability = await audit({
      session: value.session, action, target: value.username, outcome: 'success', reason: 'role changed',
      targetUsername: value.username, fromRole: existing.role, toRole: role,
    }, deps.sinks);
    return resultForDurability(durability, 'Saved. The new role applies on that account’s next page.');
  } catch (error: unknown) {
    return storeFailure(action, value, error, deps);
  }
}

/**
 * Turns a panel account off or on again.
 *
 * OFF: it cannot sign in, and every session it held ends at once; the store
 * moves its revocation point forward in the same write, so no separate
 * sign-out call is needed. ON: it may sign in again with its password; the
 * revocation point is never moved back, so no old session comes back.
 */
export async function setAdminAccountTurnedOn(
  payload: unknown,
  deps: AdminAccountActionDeps = {},
): Promise<AdminWriteResult> {
  const action = 'admins.set_account_active';
  const start = await rowAction(action, payload, ['username', 'isActive'], deps);
  if (!start.ok) return start.result;
  const { value } = start;
  const raw = start.fields.isActive;
  // 'true' or 'false' only: an absent or other value must never quietly mean "off".
  if (raw !== 'true' && raw !== 'false') {
    await audit({
      session: value.session, action, target: value.username, outcome: 'failure', reason: 'invalid payload',
    }, deps.sinks);
    return { ok: false, message: 'That is not a valid request.' };
  }
  const isActive = raw === 'true';
  try {
    const existing = await findAdminAccount(value.username, deps.store);
    if (existing === null) return notFound(action, value, deps);
    const effect = await setAdminAccountActive(value.username, isActive, deps.store);
    if (effect === 'not_found') return notFound(action, value, deps);
    const durability = await audit({
      session: value.session, action, target: value.username, outcome: 'success',
      reason: isActive ? 'turned on' : 'turned off, sessions ended', targetUsername: value.username,
      fromRole: existing.role, toRole: existing.role,
    }, deps.sinks);
    return resultForDurability(durability, isActive
      ? 'Saved. The account can sign in again with its password.'
      : 'Saved. The account is turned off and signed out everywhere.');
  } catch (error: unknown) {
    return storeFailure(action, value, error, deps);
  }
}

/** Signs a panel account out everywhere: every session issued until now is refused. */
export async function signOutAdminAccountEverywhere(
  payload: unknown,
  deps: AdminAccountActionDeps = {},
): Promise<AdminWriteResult> {
  const action = 'admins.revoke_account_sessions';
  const start = await rowAction(action, payload, ['username'], deps);
  if (!start.ok) return start.result;
  const { value } = start;
  try {
    const effect = await revokeAdminAccountSessions(value.username, deps.store);
    if (effect === 'not_found') return notFound(action, value, deps);
    const durability = await audit({
      session: value.session, action, target: value.username, outcome: 'success', reason: effect,
      targetUsername: value.username,
    }, deps.sinks);
    return resultForDurability(durability, 'Saved. Every session that account held is refused from now on.');
  } catch (error: unknown) {
    return storeFailure(action, value, error, deps);
  }
}

// ─────────────────────────────────────────────── your own password

export type PasswordChangeRefusal =
  | 'environment_account'
  | 'bad_request'
  | 'wrong_current'
  | 'throttled'
  | 'failed'
  | PasswordProblem;

export type PasswordChangeResult =
  | { ok: true; auditRecorded: boolean }
  | { ok: false; code: PasswordChangeRefusal };

/**
 * A panel account chooses its own password: the current one, then the new one
 * twice. A wrong current password counts against sign-in's own per-username
 * lockout. On success the account gets a new salt and hash, the must-change
 * flag is cleared, the change time is stamped and every session ends,
 * this one included: the caller signs the browser out. If an admin made a new
 * password after the current one was checked, nothing is written and the
 * answer is 'failed'.
 */
export async function changeOwnPassword(
  payload: unknown,
  deps: AdminAccountActionDeps = {},
): Promise<PasswordChangeResult> {
  const env = deps.env ?? process.env;
  const session = await requireSignedInAdmin(env, authzDeps(deps));
  const action = 'admins.change_own_password';
  const fail = async (code: PasswordChangeRefusal, outcome: 'failure' | 'denied', reason: string): Promise<PasswordChangeResult> => {
    await audit({ session, action, target: session.username, outcome, reason }, deps.sinks);
    return { ok: false, code };
  };

  if (session.kind !== 'db') return fail('environment_account', 'denied', 'environment account');
  const fields = exactFields(payload, ['currentPassword', 'newPassword', 'confirmPassword'] as const);
  const username = targetUsername(session.username);
  if (fields === null || username === null
    || [fields.currentPassword, fields.newPassword, fields.confirmPassword].some((value) => value.length > MAX_SUBMITTED_PASSWORD)) {
    return fail('bad_request', 'failure', 'invalid payload');
  }

  const problem = checkNewPassword({ username, ...fields });
  if (problem !== null) return fail(problem, 'failure', 'password rule: ' + problem);

  const throttles = deps.throttles ?? sharedLoginThrottles();
  const now = (deps.now ?? Date.now)();
  if (!usernameAttemptAllowed(throttles, username, now)) return fail('throttled', 'failure', 'throttled');

  try {
    const record = await findAdminAccountForSignIn(username, deps.store);
    if (record === null) return fail('failed', 'failure', 'no such account');
    const derived = (deps.derive ?? derivePasswordHash)(fields.currentPassword, record.passwordSalt);
    if (!constantTimeEquals(derived, record.passwordHash)) {
      recordUsernameFailure(throttles, username, now);
      return fail('wrong_current', 'failure', 'wrong current password');
    }
    throttles.byUsername.delete(username);

    const credential = newPasswordCredential(fields.newPassword, deps.credential);
    // Scoped to the hash the current password was just checked against: a
    // reset that lands in between wins, and this write then touches nothing.
    const effect = await setAdminAccountPassword({
      username, ...credential, mustChangePassword: false, expectedPasswordHash: record.passwordHash,
    }, deps.store);
    if (effect === 'not_found') return fail('failed', 'failure', 'password changed meanwhile, or no such account');

    const durability = await audit({
      session, action, target: username, outcome: 'success', reason: 'sessions ended',
    }, deps.sinks);
    return { ok: true, auditRecorded: durability !== 'failed' };
  } catch (error: unknown) {
    console.error('[admin] a panel account password could not be changed: ' + errorName(error));
    return fail('failed', 'failure', 'store write failed');
  }
}
