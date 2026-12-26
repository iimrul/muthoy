// The browser's side of one medicine upload: one request, one outcome (founder
// 2026-12-26). It never throws. Anything that is not clearly the server's own
// answer is "unreachable", because then nobody knows whether the sheet went in,
// and the page tells the person that sending it again is safe.
//
// Pure, and part of the browser's bundle: never a server module.

import { MEDICINE_UPLOAD_PATH, type MedicineUploadAnswer, type UploadOutcome } from './medicineUploadTypes';

const STATUSES: ReadonlySet<unknown> = new Set(['mistakes', 'added', 'nothing_new']);

function isAnswer(value: unknown): value is MedicineUploadAnswer {
  if (value === null || typeof value !== 'object') return false;
  const answer = value as Readonly<Record<string, unknown>>;
  return answer.ok === true ? STATUSES.has(answer.status) : answer.ok === false && typeof answer.code === 'string';
}

/** The middleware's own refusal of an account that must choose its password first. */
const mustChoosePassword = (value: unknown): boolean =>
  value !== null && typeof value === 'object' && 'error' in value && value.error === 'password_change_required';

interface SheetToSend {
  shopId: string;
  bytes: Uint8Array<ArrayBuffer>;
  /** The page said that nothing goes in when this sheet has a mistake. */
  checkFirst: boolean;
}

export async function sendMedicineSheet(sheet: SheetToSend, fetcher: typeof fetch = fetch): Promise<UploadOutcome> {
  const body = new FormData();
  body.set('shopId', sheet.shopId);
  if (sheet.checkFirst) body.set('checkFirst', '1');
  body.set('file', new Blob([sheet.bytes], { type: 'text/csv' }), 'sheet.csv');
  try {
    const response = await fetcher(MEDICINE_UPLOAD_PATH, {
      method: 'POST', body, credentials: 'same-origin', cache: 'no-store',
    });
    if (response.status === 401) return { ok: false, code: 'signed_out' };
    const parsed: unknown = await response.json();
    if (isAnswer(parsed)) return parsed;
    return { ok: false, code: mustChoosePassword(parsed) ? 'password_change_required' : 'unreachable' };
  } catch {
    return { ok: false, code: 'unreachable' };
  }
}
