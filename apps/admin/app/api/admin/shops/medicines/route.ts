// Migration 51 (founder 2026-12-26) — "Add medicines from a sheet". HTTP wiring
// only: the decisions live in lib/medicineUploadRoutes.ts and
// lib/medicineUploadActions.ts, where Vitest can execute them. Not exempt from
// middleware.ts.

import { handleMedicineUploadRequest } from '../../../../../lib/medicineUploadRoutes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** Seconds. The largest sheet goes in as ten parts, one after the other. */
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  return handleMedicineUploadRequest(request);
}
