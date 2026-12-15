import 'server-only';

// Migration 50 (founder 2026-12-15) — the HTTP side of panel-made accounts.
// The app/api/admin/accounts/** route files are wiring only; the decisions are
// here and in lib/adminAccountActions.ts, where Vitest can execute them.
//
// TWO SHAPES, on purpose:
//   - ADD and RESET answer JSON, to the small script on /admins that shows the
//     one-time password ONCE. A form post would have to carry the password
//     through a redirect, a URL or a cookie, and it must go through none.
//     Answered with Cache-Control: no-store.
//   - The other row actions and your own password change are native form
//     posts, like the panel's other write forms: 303 back to the page with the
//     outcome in the query. Only an outcome or a rule's code is ever put there.
//
// Every request first passes the Origin check (lib/adminOrigin.ts) and a size
// bound, and both refusals are recorded. The session and the permission are
// checked by the action itself, FIRST, before it reads the payload.

import { type AdminWriteResult } from './adminAssignments';
import { recordAdminAction, type AdminAuditSink } from './adminAudit';
import { durableAuditSinks } from './adminAuditStore';
import {
  changeAdminAccountRole,
  changeOwnPassword,
  createAdminAccount,
  resetAdminAccountPassword,
  setAdminAccountTurnedOn,
  signOutAdminAccountEverywhere,
  type AccountRefusal,
  type OneTimePasswordResult,
  type PasswordChangeResult,
} from './adminAccountActions';
import { ACCOUNT_PASSWORD_PAGE, ADMIN_ACCOUNT_FORM_PREFIX, ADMIN_ACCOUNT_PATHS } from './adminAccountRules';
import { AdminPasswordChangeRequiredError, type AdminEnvironment } from './adminAuthz';
import { expiredSessionCookie } from './adminLogin';
import { clientSource, hasAllowedOrigin } from './adminOrigin';
import { outcomeFor, outcomeQuery, type AdminWriteOutcome } from './adminOutcomes';
import { AdminDataError, AdminForbiddenError, AdminUnauthenticatedError } from './errors';

/** Every request here is a handful of short fields. */
export const MAX_ACCOUNT_REQUEST_BYTES = 4_096;

export interface AdminAccountRouteActions {
  create: (payload: unknown) => Promise<OneTimePasswordResult>;
  reset: (payload: unknown) => Promise<OneTimePasswordResult>;
  setRole: (payload: unknown) => Promise<AdminWriteResult>;
  setActive: (payload: unknown) => Promise<AdminWriteResult>;
  revokeSessions: (payload: unknown) => Promise<AdminWriteResult>;
  changePassword: (payload: unknown) => Promise<PasswordChangeResult>;
}

export interface AdminAccountRouteDeps {
  env?: AdminEnvironment;
  sinks?: readonly AdminAuditSink[];
  /** Injected in tests, so a test sees exactly what each request passes. */
  actions?: Partial<AdminAccountRouteActions>;
}

function actionsFor(deps: AdminAccountRouteDeps): AdminAccountRouteActions {
  // The route's own sinks go to the action too, so one request is recorded in one place.
  const actionDeps = { env: deps.env ?? process.env, ...(deps.sinks ? { sinks: deps.sinks } : {}) };
  return {
    create: (payload) => createAdminAccount(payload, actionDeps),
    reset: (payload) => resetAdminAccountPassword(payload, actionDeps),
    setRole: (payload) => changeAdminAccountRole(payload, actionDeps),
    setActive: (payload) => setAdminAccountTurnedOn(payload, actionDeps),
    revokeSessions: (payload) => signOutAdminAccountEverywhere(payload, actionDeps),
    changePassword: (payload) => changeOwnPassword(payload, actionDeps),
    ...deps.actions,
  };
}

/** Recorded like lib/adminFormRoute.ts's refusals. Nothing has been proven yet. */
function auditRefusal(
  request: Request,
  path: string,
  reason: 'bad_origin' | 'oversized',
  sinks: readonly AdminAuditSink[] | undefined,
): void {
  recordAdminAction({
    actor: 'unknown',
    actorVerified: false,
    action: 'admin_form.' + reason,
    outcome: 'failure',
    meta: { source: clientSource(request), path: path.slice(0, 96) },
  }, sinks ?? durableAuditSinks());
}

function plain(status: number, body: string): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function json(status: number, body: Readonly<Record<string, unknown>>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

function seeOther(location: string, cookie?: string): Response {
  const headers = new Headers({ location, 'cache-control': 'no-store', 'content-length': '0' });
  if (cookie) headers.set('set-cookie', cookie);
  return new Response(null, { status: 303, headers });
}

function oversized(request: Request): boolean {
  const declared = Number(request.headers.get('content-length') ?? Number.NaN);
  return Number.isFinite(declared) && declared > MAX_ACCOUNT_REQUEST_BYTES;
}

/** The body as a plain JSON object, or null: wrong type, too long, not JSON, or not an object. */
async function readJsonObject(request: Request): Promise<unknown> {
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return null;
  const text = await request.text().catch(() => null);
  if (text === null || new TextEncoder().encode(text).length > MAX_ACCOUNT_REQUEST_BYTES) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const REFUSAL_STATUS: Readonly<Record<AccountRefusal, number>> = Object.freeze({
  bad_request: 400,
  invalid_username: 400,
  invalid_display_name: 400,
  invalid_role: 400,
  environment_name: 409,
  username_taken: 409,
  creator_name: 409,
  not_found: 404,
  failed: 500,
});

/** What a THROWN error means to the script: signed out, not allowed, or failed. */
function thrownJson(error: unknown): Response {
  if (error instanceof AdminUnauthenticatedError) return json(401, { ok: false, code: 'signed_out' });
  if (error instanceof AdminPasswordChangeRequiredError) return json(403, { ok: false, code: 'password_change_required' });
  if (error instanceof AdminForbiddenError) return json(403, { ok: false, code: 'forbidden' });
  if (!(error instanceof AdminDataError)) {
    console.error('[admin] an account request failed: ' + (error instanceof Error ? error.name : 'unknown'));
  }
  return json(500, { ok: false, code: 'failed' });
}

/** POST /api/admin/accounts/create and /reset-password: JSON in, JSON out, the password once. */
export async function handleAdminAccountJsonRequest(
  request: Request,
  which: 'create' | 'reset',
  deps: AdminAccountRouteDeps = {},
): Promise<Response> {
  const env = deps.env ?? process.env;
  const path = which === 'create' ? ADMIN_ACCOUNT_PATHS.create : ADMIN_ACCOUNT_PATHS.resetPassword;
  if (!hasAllowedOrigin(request, env)) {
    auditRefusal(request, path, 'bad_origin', deps.sinks);
    return json(403, { ok: false, code: 'bad_origin' });
  }
  if (oversized(request)) {
    auditRefusal(request, path, 'oversized', deps.sinks);
    return json(413, { ok: false, code: 'too_large' });
  }

  const payload = await readJsonObject(request);
  const actions = actionsFor(deps);
  try {
    const result = await (which === 'create' ? actions.create : actions.reset)(payload);
    if (!result.ok) return json(REFUSAL_STATUS[result.code] ?? 500, { ok: false, code: result.code });
    return json(200, {
      ok: true,
      username: result.username,
      oneTimePassword: result.oneTimePassword,
      auditRecorded: result.auditRecorded,
    });
  } catch (error: unknown) {
    return thrownJson(error);
  }
}

type Field = (name: string) => string;

interface AccountFormAction {
  run: (field: Field, actions: AdminAccountRouteActions) => Promise<AdminWriteResult>;
  /** The outcome key /admins reads. */
  outcome: string;
}

/** Keyed by the last path segment of each form path in lib/adminAccountRules.ts. */
export const ADMIN_ACCOUNT_FORM_ACTIONS: Readonly<Record<string, AccountFormAction>> = Object.freeze({
  'set-role': {
    run: (field, actions) => actions.setRole({ username: field('username'), role: field('role') }),
    outcome: 'account_role',
  },
  'set-active': {
    run: (field, actions) => actions.setActive({ username: field('username'), isActive: field('isActive') }),
    outcome: 'account_active',
  },
  'revoke-sessions': {
    run: (field, actions) => actions.revokeSessions({ username: field('username') }),
    outcome: 'account_sessions',
  },
});

async function readForm(request: Request): Promise<Field | null> {
  const form = await request.formData().catch(() => null);
  if (!form) return null;
  return (name) => {
    const value = form.get(name);
    return typeof value === 'string' ? value : '';
  };
}

/** POST /api/admin/accounts/actions/<action>: a native form, 303 back to /admins. */
export async function handleAdminAccountFormAction(
  request: Request,
  actionName: string,
  deps: AdminAccountRouteDeps = {},
): Promise<Response> {
  const env = deps.env ?? process.env;
  const path = ADMIN_ACCOUNT_FORM_PREFIX + actionName;
  if (!hasAllowedOrigin(request, env)) {
    auditRefusal(request, path, 'bad_origin', deps.sinks);
    return plain(403, 'Request origin is not allowed.\n');
  }
  const action = Object.prototype.hasOwnProperty.call(ADMIN_ACCOUNT_FORM_ACTIONS, actionName)
    ? ADMIN_ACCOUNT_FORM_ACTIONS[actionName]
    : undefined;
  if (!action) return plain(404, 'Unknown action.\n');
  if (oversized(request)) {
    auditRefusal(request, path, 'oversized', deps.sinks);
    return plain(413, 'That request is too large.\n');
  }
  const field = await readForm(request);
  if (!field) return plain(400, 'That request is not a form submission.\n');

  let outcome: AdminWriteOutcome;
  try {
    outcome = outcomeFor(await action.run(field, actionsFor(deps)));
  } catch (error: unknown) {
    if (error instanceof AdminUnauthenticatedError) return seeOther('/login');
    if (!(error instanceof AdminForbiddenError) && !(error instanceof AdminDataError)) {
      console.error('[admin] an account form failed: ' + (error instanceof Error ? error.name : 'unknown'));
    }
    outcome = 'failed';
  }
  return seeOther('/admins' + outcomeQuery(action.outcome, outcome));
}

/**
 * POST /api/admin/accounts/password: your own password, from the password page.
 * Success signs this browser out (every session has ended anyway) and asks
 * for a fresh sign-in. A refusal goes back to the page with the rule's code.
 */
export async function handlePasswordChangeRequest(
  request: Request,
  deps: AdminAccountRouteDeps = {},
): Promise<Response> {
  const env = deps.env ?? process.env;
  const path = ADMIN_ACCOUNT_PATHS.changePassword;
  if (!hasAllowedOrigin(request, env)) {
    auditRefusal(request, path, 'bad_origin', deps.sinks);
    return plain(403, 'Request origin is not allowed.\n');
  }
  if (oversized(request)) {
    auditRefusal(request, path, 'oversized', deps.sinks);
    return plain(413, 'That request is too large.\n');
  }
  const field = await readForm(request);
  if (!field) return plain(400, 'That request is not a form submission.\n');

  try {
    const result = await actionsFor(deps).changePassword({
      currentPassword: field('currentPassword'),
      newPassword: field('newPassword'),
      confirmPassword: field('confirmPassword'),
    });
    if (result.ok) {
      return seeOther(
        result.auditRecorded ? '/login?passwordChanged=1' : '/login?passwordChanged=unrecorded',
        expiredSessionCookie(),
      );
    }
    return seeOther(ACCOUNT_PASSWORD_PAGE + '?problem=' + encodeURIComponent(result.code));
  } catch (error: unknown) {
    if (error instanceof AdminUnauthenticatedError) return seeOther('/login');
    if (!(error instanceof AdminDataError)) {
      console.error('[admin] a password change failed: ' + (error instanceof Error ? error.name : 'unknown'));
    }
    return seeOther(ACCOUNT_PASSWORD_PAGE + '?problem=failed');
  }
}
