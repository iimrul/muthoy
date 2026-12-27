// Migration 51 (founder 2026-12-26) — the empty sheet for one pharmacy. HTTP
// wiring only: the decisions live in lib/medicineUploadRoutes.ts. Not exempt
// from middleware.ts.

import { handleMedicineTemplateRequest } from '../../../../../../lib/medicineUploadRoutes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  return handleMedicineTemplateRequest(request);
}
