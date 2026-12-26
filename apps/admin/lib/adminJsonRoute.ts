import 'server-only';

// What the panel's script-called routes share (lib/adminAccountRoutes.ts and
// lib/medicineUploadRoutes.ts): how a request is turned away before anything is
// known about who sent it, and what an answer looks like.
//
// NEVER AN ERROR'S WORDS. A thrown error becomes one of four codes; the page
// has a sentence for each, and the detail stays in the server log.

import { recordAdminAction, type AdminAuditSink } from './adminAudit';
import { durableAuditSinks } from './adminAuditStore';
import { AdminPasswordChangeRequiredError } from './adminAuthz';
import { clientSource } from './adminOrigin';
import { AdminDataError, AdminForbiddenError, AdminUnauthenticatedError } from './errors';

/** Recorded like lib/adminFormRoute.ts's refusals. Nothing has been proven yet. */
export function auditRefusal(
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

/**
 * True when the request says its body is longer than `limit` bytes. One that
 * says nothing is bounded by the platform's own limit only; a browser always
 * says it, and no body here is read before the session and permission hold.
 */
export function declaresMoreThan(request: Request, limit: number): boolean {
  const declared = Number(request.headers.get('content-length') ?? Number.NaN);
  return Number.isFinite(declared) && declared > limit;
}

export function jsonAnswer(status: number, body: object): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

/** What a THROWN error means to the script: signed out, not allowed, or failed. */
export function thrownAnswer(error: unknown, what: string): Response {
  if (error instanceof AdminUnauthenticatedError) return jsonAnswer(401, { ok: false, code: 'signed_out' });
  if (error instanceof AdminPasswordChangeRequiredError) return jsonAnswer(403, { ok: false, code: 'password_change_required' });
  if (error instanceof AdminForbiddenError) return jsonAnswer(403, { ok: false, code: 'forbidden' });
  if (!(error instanceof AdminDataError)) {
    console.error('[admin] ' + what + ' failed: ' + (error instanceof Error ? error.name : 'unknown'));
  }
  return jsonAnswer(500, { ok: false, code: 'failed' });
}
