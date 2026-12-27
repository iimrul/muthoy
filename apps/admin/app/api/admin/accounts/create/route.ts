// Migration 50 — "Add an admin". HTTP wiring only: the decisions live in
// lib/adminAccountRoutes.ts and lib/adminAccountActions.ts, where Vitest can
// execute them. JSON, answered with no-store: the one-time password is in the
// answer and nowhere else. Not exempt from middleware.ts.

import { handleAdminAccountJsonRequest } from '../../../../../lib/adminAccountRoutes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handleAdminAccountJsonRequest(request, 'create');
}
