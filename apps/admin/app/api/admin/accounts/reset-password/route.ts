// Migration 50 — "Reset password" on a panel account. HTTP wiring only: the
// decisions live in lib/adminAccountRoutes.ts and lib/adminAccountActions.ts.
// JSON, answered with no-store: the new one-time password is in the answer and
// nowhere else. Not exempt from middleware.ts.

import { handleAdminAccountJsonRequest } from '../../../../../lib/adminAccountRoutes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handleAdminAccountJsonRequest(request, 'reset');
}
