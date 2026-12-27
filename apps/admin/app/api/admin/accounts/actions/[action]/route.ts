// Migration 50 — the panel-account row actions on /admins (change role, turn
// off or on, sign out everywhere) post here as native forms. HTTP wiring only:
// the decisions live in lib/adminAccountRoutes.ts and lib/adminAccountActions.ts.
// Not exempt from middleware.ts.

import { handleAdminAccountFormAction } from '../../../../../../lib/adminAccountRoutes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ action: string }> },
): Promise<Response> {
  const { action } = await context.params;
  return handleAdminAccountFormAction(request, action);
}
