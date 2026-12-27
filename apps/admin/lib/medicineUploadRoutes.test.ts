import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type AdminAuditEntry, type AdminAuditSink } from './adminAudit';
import { type UploadContext } from './medicineUploadStore';
import { type MedicineUploadAnswer } from './medicineUploadTypes';

const { cookieStore } = vi.hoisted(() => ({ cookieStore: { value: undefined as string | undefined } }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (cookieStore.value === undefined ? undefined : { value: cookieStore.value }) }),
}));

const { newSessionPayload, signAdminSession } = await import('./adminSession');
const { AdminPasswordChangeRequiredError } = await import('./adminAuthz');
const { AdminDataError, AdminForbiddenError, AdminUnauthenticatedError } = await import('./errors');
const { readMedicineSheet, MAX_SHEET_BYTES } = await import('./medicineSheetRead');
const { MEDICINE_TEMPLATE_PATH, MEDICINE_UPLOAD_PATH } = await import('./medicineUploadTypes');
const { handleMedicineTemplateRequest, handleMedicineUploadRequest } = await import('./medicineUploadRoutes');
type UploadDeps = NonNullable<Parameters<typeof handleMedicineUploadRequest>[1]>;
type UploadAction = NonNullable<UploadDeps['upload']>;
type TemplateDeps = NonNullable<Parameters<typeof handleMedicineTemplateRequest>[1]>;

const ORIGIN = 'https://admin.muthoy.test';
const SHOP = '7f3a19c2-1111-4222-8333-444455556666';
const SECRET = 'a'.repeat(32);
const ENV = {
  ADMIN_SESSION_SECRET: SECRET,
  ADMIN_ROLES: '{"field":"support","ops":"read_only"}',
  ADMIN_ACCOUNTS: JSON.stringify(['field', 'ops'].map((username) =>
    ({ username, salt: '00112233445566778899aabbccddeeff', hash: '11'.repeat(32) }))),
};
const NOTHING_NEW: MedicineUploadAnswer = {
  ok: true,
  status: 'nothing_new',
  isRepeat: true,
  report: { lineCount: 1, findings: [], findingCount: 0, problems: [], noSalePrice: { count: 0, lines: [] }, dates: null },
};

let recorded: AdminAuditEntry[];
const sink: AdminAuditSink = { write: (entry) => { recorded.push(entry); } };

function uploadRequest(
  fields: Record<string, string | Blob>, over: { origin?: string | null; headers?: Record<string, string> } = {},
): Request {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.set(name, value);
  const headers = new Headers(over.headers);
  if (over.origin !== null) headers.set('origin', over.origin ?? ORIGIN);
  return new Request(ORIGIN + MEDICINE_UPLOAD_PATH, { method: 'POST', headers, body });
}
const file = (text: string): File => new File([text], 'sheet.csv', { type: 'text/csv' });
const send = (request: Request, upload: UploadAction): Promise<Response> =>
  handleMedicineUploadRequest(request, { env: ENV, sinks: [sink], upload });

/** What the upload finds in the request. Looked at out here: the route would answer for a check that fails inside it. */
async function whatIsRead(request: Request): Promise<Awaited<ReturnType<Parameters<UploadAction>[0]>> | undefined> {
  let found: Awaited<ReturnType<typeof whatIsRead>>;
  await send(request, async (read) => {
    found = await read();
    return NOTHING_NEW;
  });
  return found;
}

async function signIn(sub: 'field' | 'ops', role: 'support' | 'read_only'): Promise<void> {
  cookieStore.value = await signAdminSession(newSessionPayload({ sub, role, epoch: 0, now: Date.now(), kind: 'env', pwc: 0 }), SECRET);
}

beforeEach(() => {
  cookieStore.value = undefined;
  recorded = [];
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('POST: what reaches the upload', () => {
  it('is the pharmacy and the bytes of the file, as they were sent', async () => {
    const upload = vi.fn<UploadAction>(async (read) => {
      expect(await read()).toEqual({ shopId: SHOP, bytes: new TextEncoder().encode('name\nTEST-নাপা\n'), promisedCheck: false });
      return NOTHING_NEW;
    });

    const response = await send(uploadRequest({ shopId: SHOP, file: file('name\nTEST-নাপা\n') }), upload);

    expect(upload).toHaveBeenCalledOnce();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(NOTHING_NEW);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('carries the promise the page made about a first sheet', async () => {
    expect(await whatIsRead(uploadRequest({ shopId: SHOP, file: file('name\n'), checkFirst: '1' })))
      .toMatchObject({ promisedCheck: true });
  });

  it.each([
    ['no file', { shopId: SHOP }],
    ['text where the file belongs', { shopId: SHOP, file: 'name' }],
    ['no pharmacy', { file: file('name\n') }],
  ])('is nothing when the form has %s', async (_what, fields) => {
    const upload = vi.fn<UploadAction>(async (read) => {
      expect(await read()).toBeNull();
      return { ok: false, code: 'bad_request' };
    });

    expect((await send(uploadRequest(fields), upload)).status).toBe(400);
    expect(upload).toHaveBeenCalledOnce();
  });

  it('is nothing when the body is no form at all', async () => {
    const request = new Request(ORIGIN + MEDICINE_UPLOAD_PATH, {
      method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: '{}',
    });

    expect(await whatIsRead(request)).toBeNull();
  });
});

describe('POST: what is turned away before the upload', () => {
  it.each([['no Origin', null], ['a foreign Origin', 'https://evil.test']])('%s', async (_what, origin) => {
    const upload = vi.fn<UploadAction>();
    const request = uploadRequest({ shopId: SHOP, file: file('name\n') }, { origin, headers: { 'x-forwarded-for': '203.0.113.9' } });

    const response = await send(request, upload);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ ok: false, code: 'bad_origin' });
    expect(upload).not.toHaveBeenCalled();
    expect(recorded).toMatchObject([{
      actor: 'unknown', actorVerified: false, action: 'admin_form.bad_origin', outcome: 'failure',
      meta: { source: '203.0.113.9', path: MEDICINE_UPLOAD_PATH },
    }]);
  });

  it('a request longer than the largest sheet, unread', async () => {
    const upload = vi.fn<UploadAction>();
    const request = uploadRequest({ shopId: SHOP, file: file('name\n') }, { headers: { 'content-length': String(MAX_SHEET_BYTES * 2) } });

    const response = await send(request, upload);

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ ok: false, code: 'too_large' });
    expect(request.bodyUsed).toBe(false);
    expect(upload).not.toHaveBeenCalled();
    expect(recorded).toMatchObject([{ action: 'admin_form.oversized', outcome: 'failure' }]);
  });

  it('but not a sheet of the largest size, form and all', async () => {
    const request = uploadRequest({ shopId: SHOP, file: file('x'.repeat(MAX_SHEET_BYTES)) });
    const length = (await request.clone().arrayBuffer()).byteLength;
    request.headers.set('content-length', String(length));

    expect(length).toBeGreaterThan(MAX_SHEET_BYTES);
    expect((await send(request, async () => NOTHING_NEW)).status).toBe(200);
  });
});

describe('POST: the answer', () => {
  it.each<[number, MedicineUploadAnswer]>([
    [400, { ok: false, code: 'no_headings' }],
    [400, { ok: false, code: 'nothing_to_add' }],
    [404, { ok: false, code: 'shop_unavailable' }],
    [409, { ok: false, code: 'read_only' }],
    [409, { ok: false, code: 'no_owner' }],
    [409, { ok: false, code: 'other_pharmacy', madeFor: 'Other Pharmacy' }],
    [413, { ok: false, code: 'too_large' }],
    [500, { ok: false, code: 'interrupted', medicinesAdded: 3, batchesAdded: 5 }],
  ])('has status %i for %j, and says it all in the body', async (status, answer) => {
    const response = await send(uploadRequest({ shopId: SHOP, file: file('name\n') }), async () => answer);

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(answer);
  });

  it.each([
    [401, 'signed_out', () => new AdminUnauthenticatedError('no_session')],
    [403, 'password_change_required', () => new AdminPasswordChangeRequiredError('medicines.upload', 'support')],
    [403, 'forbidden', () => new AdminForbiddenError('medicines.upload', 'read_only')],
    [500, 'failed', () => new AdminDataError('down')],
    [500, 'failed', () => new TypeError('a detail that stays on the server')],
  ])('has status %i and the code %s for a thrown error, never its words', async (status, code, error) => {
    const response = await send(uploadRequest({ shopId: SHOP, file: file('name\n') }), async () => { throw error(); });

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ ok: false, code });
  });

  it('comes from the real upload when nothing is injected: it asks for a session first', async () => {
    const request = uploadRequest({ shopId: SHOP, file: file('name\n') });

    const response = await handleMedicineUploadRequest(request, { env: ENV, sinks: [sink] });

    expect(response.status).toBe(401);
    expect(request.bodyUsed).toBe(false);
  });
});

describe('GET: the sheet to fill in', () => {
  const context: UploadContext = { shopName: 'Rahim Pharmacy', refusal: null, checkedBefore: false, medicineCount: 0, medicines: [] };
  const get = (shop: string, over: Partial<TemplateDeps> = {}): Promise<Response> =>
    handleMedicineTemplateRequest(new Request(ORIGIN + MEDICINE_TEMPLATE_PATH + '?shop=' + encodeURIComponent(shop)), {
      env: ENV, sinks: [sink], readAssignment: async () => null, readContext: async () => context,
      now: () => new Date('2026-12-31T20:00:00Z'), ...over,
    });

  it('is a CSV file that names the pharmacy and this year in Dhaka', async () => {
    await signIn('field', 'support');
    const readContext = vi.fn(async () => context);

    const response = await get(SHOP, { readContext });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="medicines-rahim-pharmacy-7f3a19c2.csv"');
    expect(response.headers.get('cache-control')).toBe('no-store');
    // The example is dated the year after: it is already 2027 in Dhaka.
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(new TextDecoder().decode(bytes)).toContain('2028-12-31');
    // Only the example line is in it, so there is nothing to read yet.
    expect(readMedicineSheet(bytes)).toEqual({ ok: false, reason: 'empty' });
    // The pharmacy's medicines are not needed for its name.
    expect(readContext).toHaveBeenCalledExactlyOnceWith(SHOP, false);
  });

  it('is for those who may upload, and for nobody without a session', async () => {
    const readContext = vi.fn(async () => context);

    expect((await get(SHOP, { readContext })).status).toBe(401);
    await signIn('ops', 'read_only');
    expect((await get(SHOP, { readContext })).status).toBe(403);
    expect(readContext).not.toHaveBeenCalled();
  });

  it.each([['an address that is no pharmacy', 'abc'], ['a pharmacy that is not there', SHOP]])('is not found for %s', async (_what, shop) => {
    await signIn('field', 'support');

    expect((await get(shop, { readContext: async () => ({ ...context, shopName: null }) })).status).toBe(404);
  });

  it('says only that it failed when the database does', async () => {
    await signIn('field', 'support');

    const response = await get(SHOP, { readContext: async () => { throw new AdminDataError('a detail'); } });

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('detail');
  });
});
