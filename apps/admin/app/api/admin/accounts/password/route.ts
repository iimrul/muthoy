// Migration 50 — a signed-in admin's own password, posted by the native form
// on /account/password. HTTP wiring only: the decisions live in
// lib/adminAccountRoutes.ts and lib/adminAccountActions.ts. Not exempt from
// middleware.ts; it is one of the two paths a must-change session may reach.

import { handlePasswordChangeRequest } from '../../../../../lib/adminAccountRoutes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handlePasswordChangeRequest(request);
}
