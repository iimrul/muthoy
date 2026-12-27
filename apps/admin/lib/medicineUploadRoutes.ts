import 'server-only';

// The two addresses behind "Add medicines from a sheet" (migration 51, founder
// 2026-12-26). The route files under app/api/admin/shops/medicines/ are wiring
// only: what is decided is decided here, and in lib/medicineUploadActions.ts,
// where Vitest can execute it.
//
//   POST …/medicines            a sheet for one pharmacy, answered in JSON
//   GET  …/medicines/template   an empty sheet made for one pharmacy
//
// THE BODY IS READ LAST. A foreign Origin and a request longer than the largest
// sheet are refused on their headers; the action then checks the session and
// the permission, and only after that asks for the file.

import { dhakaBusinessDate } from '@muthoy/utils';
import { type AdminAuditSink } from './adminAudit';
import { requireAdminPermission, type AdminAuthzDeps, type AdminEnvironment } from './adminAuthz';
import { CSV_CONTENT_TYPE, contentDisposition } from './adminCsv';
import { auditRefusal, declaresMoreThan, jsonAnswer, thrownAnswer } from './adminJsonRoute';
import { hasAllowedOrigin } from './adminOrigin';
import { isUuid } from './adminViews';
import { AdminForbiddenError, AdminUnauthenticatedError } from './errors';
import { MAX_SHEET_BYTES } from './medicineSheetRead';
import { medicineSheetTemplate } from './medicineSheetTemplate';
import { uploadMedicineSheet, type SheetUpload } from './medicineUploadActions';
import { readUploadContext } from './medicineUploadStore';
import { MEDICINE_UPLOAD_PATH, type MedicineUploadAnswer } from './medicineUploadTypes';

/** The largest sheet, and what a form adds around it. */
const MAX_UPLOAD_REQUEST_BYTES = MAX_SHEET_BYTES + 16 * 1024;

export interface MedicineUploadRouteDeps {
  env?: AdminEnvironment;
  sinks?: readonly AdminAuditSink[];
  /** Injected in tests; the page always reaches the real one. */
  upload?: (readUpload: () => Promise<SheetUpload | null>) => Promise<MedicineUploadAnswer>;
}

type RefusalCode = Extract<MedicineUploadAnswer, { ok: false }>['code'];

/** Any other refusal is about the file: 400. */
const REFUSAL_STATUS: Readonly<Partial<Record<RefusalCode, number>>> = Object.freeze({
  shop_unavailable: 404,
  read_only: 409,
  no_owner: 409,
  other_pharmacy: 409,
  too_large: 413,
  interrupted: 500,
  failed: 500,
});

/** The pharmacy and the file of the form, or null when the request holds no such form. */
async function readUploadForm(request: Request): Promise<SheetUpload | null> {
  const form = await request.formData().catch(() => null);
  if (form === null) return null;
  const shopId = form.get('shopId');
  const file = form.get('file');
  if (typeof shopId !== 'string' || !file || typeof file === 'string') return null;
  return { shopId, bytes: new Uint8Array(await file.arrayBuffer()), promisedCheck: form.get('checkFirst') === '1' };
}

/** POST /api/admin/shops/medicines */
export async function handleMedicineUploadRequest(
  request: Request, deps: MedicineUploadRouteDeps = {},
): Promise<Response> {
  const env = deps.env ?? process.env;
  if (!hasAllowedOrigin(request, env)) {
    auditRefusal(request, MEDICINE_UPLOAD_PATH, 'bad_origin', deps.sinks);
    return jsonAnswer(403, { ok: false, code: 'bad_origin' });
  }
  if (declaresMoreThan(request, MAX_UPLOAD_REQUEST_BYTES)) {
    auditRefusal(request, MEDICINE_UPLOAD_PATH, 'oversized', deps.sinks);
    return jsonAnswer(413, { ok: false, code: 'too_large' });
  }
  const upload = deps.upload
    ?? ((readUpload) => uploadMedicineSheet(readUpload, { env, ...(deps.sinks ? { sinks: deps.sinks } : {}) }));
  try {
    const answer = await upload(() => readUploadForm(request));
    return jsonAnswer(answer.ok ? 200 : REFUSAL_STATUS[answer.code] ?? 400, answer);
  } catch (error: unknown) {
    return thrownAnswer(error, 'a medicine upload');
  }
}

export interface MedicineTemplateRouteDeps extends AdminAuthzDeps {
  env?: AdminEnvironment;
  now?: () => Date;
  readContext?: typeof readUploadContext;
}

/** Fixed sentences: this answer is a page of its own, and no error's words belong on it. */
function plain(status: number, body: string): Response {
  return new Response(body + '\n', {
    status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/** GET /api/admin/shops/medicines/template?shop=<id> */
export async function handleMedicineTemplateRequest(
  request: Request, deps: MedicineTemplateRouteDeps = {},
): Promise<Response> {
  try {
    await requireAdminPermission('medicines.upload', deps.env ?? process.env, {
      readAssignment: deps.readAssignment, readAccount: deps.readAccount, sinks: deps.sinks,
    });
    const shopId = new URL(request.url).searchParams.get('shop');
    const shopName = isUuid(shopId) ? (await (deps.readContext ?? readUploadContext)(shopId, false)).shopName : null;
    if (!isUuid(shopId) || shopName === null) return plain(404, 'There is no such pharmacy.');
    const { filename, csv } = medicineSheetTemplate(
      { id: shopId, name: shopName }, dhakaBusinessDate((deps.now ?? (() => new Date()))()),
    );
    return new Response(csv, {
      headers: {
        'content-type': CSV_CONTENT_TYPE,
        'content-disposition': contentDisposition(filename),
        'cache-control': 'no-store',
      },
    });
  } catch (error: unknown) {
    if (error instanceof AdminUnauthenticatedError) return plain(401, 'Sign in to download the sheet.');
    if (error instanceof AdminForbiddenError) return plain(403, 'Your admin role may not add medicines to a pharmacy.');
    console.error('[admin] the medicine sheet could not be made: ' + (error instanceof Error ? error.name : 'unknown'));
    return plain(500, 'The sheet could not be made. Try again.');
  }
}
