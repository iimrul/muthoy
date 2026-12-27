import { describe, expect, it, vi } from 'vitest';
import { sendMedicineSheet } from './medicineUploadRequest';
import { MEDICINE_UPLOAD_PATH, type MedicineUploadAnswer } from './medicineUploadTypes';

const SHEET = {
  shopId: '7f3a19c2-1111-4222-8333-444455556666', bytes: new TextEncoder().encode('name\nTEST-নাপা\n'), checkFirst: true,
};
const NOTHING_TO_ADD: MedicineUploadAnswer = { ok: false, code: 'nothing_to_add' };
const NO_MISTAKE: MedicineUploadAnswer = {
  ok: true,
  status: 'nothing_new',
  isRepeat: true,
  report: { lineCount: 1, findings: [], findingCount: 0, problems: [], noSalePrice: { count: 0, lines: [] }, dates: null },
};
const answered = (status: number, body: string): typeof fetch => async () => new Response(body, { status });
const send = (fetcher: typeof fetch) => sendMedicineSheet(SHEET, fetcher);

describe('sendMedicineSheet: what is sent', () => {
  it('is the pharmacy and the very bytes that were read, as a form', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json(NOTHING_TO_ADD));

    await sendMedicineSheet(SHEET, fetcher);

    const [path, init] = fetcher.mock.calls[0] ?? [];
    expect(path).toBe(MEDICINE_UPLOAD_PATH);
    expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', cache: 'no-store' });
    const form = init?.body as FormData;
    expect(form.get('shopId')).toBe(SHEET.shopId);
    expect(new Uint8Array(await (form.get('file') as File).arrayBuffer())).toEqual(SHEET.bytes);
  });

  it('says whether the page promised to check the sheet first', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json(NOTHING_TO_ADD));

    await sendMedicineSheet(SHEET, fetcher);
    await sendMedicineSheet({ ...SHEET, checkFirst: false }, fetcher);

    expect(fetcher.mock.calls.map(([, init]) => (init?.body as FormData).get('checkFirst'))).toEqual(['1', null]);
  });
});

describe('sendMedicineSheet: what comes back', () => {
  it.each<[number, MedicineUploadAnswer]>([
    [200, NO_MISTAKE],
    [409, { ok: false, code: 'other_pharmacy', madeFor: 'Karim Pharmacy' }],
    [500, { ok: false, code: 'interrupted', medicinesAdded: 1, batchesAdded: 2 }],
  ])('is the answer itself, whatever the status: %i %j', async (status, answer) => {
    await expect(send(answered(status, JSON.stringify(answer)))).resolves.toEqual(answer);
  });

  it('knows the two answers the panel gives before the upload is reached', async () => {
    await expect(send(answered(401, 'Unauthorized'))).resolves.toEqual({ ok: false, code: 'signed_out' });
    await expect(send(answered(403, '{"error":"password_change_required"}')))
      .resolves.toEqual({ ok: false, code: 'password_change_required' });
  });

  it.each([
    ['no connection', async () => { throw new TypeError('Failed to fetch'); }],
    ['the page of a gateway that gave up waiting', answered(504, '<html>Gateway Timeout</html>')],
    ['an answer cut short', answered(200, '{"ok":true,"sta')],
    ['something else in the place of an answer', answered(200, '{"ok":true}')],
    ['nothing', answered(200, 'null')],
  ])('is "no answer" for %s: the sheet may or may not have gone in', async (_what, fetcher) => {
    await expect(send(fetcher as typeof fetch)).resolves.toEqual({ ok: false, code: 'unreachable' });
  });
});
