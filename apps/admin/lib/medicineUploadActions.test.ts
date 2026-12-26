import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type PartAnswer, type UploadContext } from './medicineUploadStore';

const { cookieStore } = vi.hoisted(() => ({ cookieStore: { value: undefined as string | undefined } }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (cookieStore.value === undefined ? undefined : { value: cookieStore.value }) }),
}));

const { recentAdminAudit } = await import('./adminAudit');
const { newSessionPayload, signAdminSession } = await import('./adminSession');
const { AdminDataError, AdminForbiddenError, AdminUnauthenticatedError } = await import('./errors');
const { pharmacyTag } = await import('./medicineSheetColumns');
const { uploadMedicineSheet } = await import('./medicineUploadActions');
type Deps = NonNullable<Parameters<typeof uploadMedicineSheet>[1]>;
type Store = NonNullable<Deps['store']>;

const SECRET = 'a'.repeat(32);
const SALT = '00112233445566778899aabbccddeeff';
const ENV = {
  ADMIN_SESSION_SECRET: SECRET,
  ADMIN_ROLES: '{"founder":"super_admin","field":"support","ops":"read_only","till":"billing"}',
  ADMIN_ACCOUNTS: JSON.stringify(['founder', 'field', 'ops', 'till'].map((username) => ({ username, salt: SALT, hash: '11'.repeat(32) }))),
};
const SHOP = '7f3a19c2-1111-4222-8333-444455556666';
const HEADINGS = 'name,generic,manufacturer,type,batch_no,stock,purchase_price,sale_price';
const CLEAN = [HEADINGS, 'TEST-Napa,Paracetamol,TEST Pharma,tablet,B1,100,0.80,1.20'].join('\n');
const WITH_MISTAKES = [HEADINGS, 'TEST-Napa,Paracetamol,TEST Pharma,tablet,B1,many,0.80,free'].join('\n');

let context: UploadContext;
let calls: string[];
let added: unknown[];

/** A pharmacy that remembers what the real one would. */
const store: Store = {
  readUploadContext: async (shopId, withInventory) => {
    calls.push('context ' + shopId + ' ' + String(withInventory));
    return context;
  },
  recordCheckedSheet: async (sheet) => {
    calls.push('checked ' + sheet.uploadedBy + ' ' + sheet.lineCount);
    context = { ...context, checkedBefore: true };
  },
  addUploadPart: async (sheet) => {
    calls.push('part ' + sheet.part.part);
    added.push(sheet);
    return { status: 'added', medicinesAdded: sheet.part.medicines.length, batchesAdded: sheet.part.batches.length, alreadyThere: [] };
  },
};

const upload = (text: string, over: Partial<Deps> = {}, shopId = SHOP, promisedCheck = false) =>
  uploadMedicineSheet(async () => ({ shopId, bytes: new TextEncoder().encode(text), promisedCheck }), {
    env: ENV, readAssignment: async () => null, sinks: [recentAdminAudit], store,
    now: () => new Date('2026-12-26T06:00:00Z'), ...over,
  });
const audited = () => recentAdminAudit.entries().map((entry) => [entry.action, entry.outcome, entry.target, entry.meta]);

async function signIn(sub: string, role: 'super_admin' | 'billing' | 'support' | 'read_only') {
  cookieStore.value = await signAdminSession(newSessionPayload({ sub, role, epoch: 0, now: Date.now(), kind: 'env', pwc: 0 }), SECRET);
}

beforeEach(async () => {
  context = { shopName: 'TEST Pharmacy', refusal: null, checkedBefore: false, medicineCount: 0, medicines: [] };
  calls = [];
  added = [];
  recentAdminAudit.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await signIn('field', 'support');
});

describe('uploadMedicineSheet: who may', () => {
  it('lets a super admin and the field team in', async () => {
    await expect(upload(CLEAN)).resolves.toMatchObject({ ok: true, status: 'added' });
    await signIn('founder', 'super_admin');
    await expect(upload(CLEAN)).resolves.toMatchObject({ ok: true, status: 'added' });
  });

  it.each([['ops', 'read_only'], ['till', 'billing']] as const)(
    'turns %s away before the file is even read', async (sub, role) => {
      await signIn(sub, role);
      const read = vi.fn(async () => null);

      await expect(uploadMedicineSheet(read, { env: ENV, readAssignment: async () => null, sinks: [recentAdminAudit], store }))
        .rejects.toBeInstanceOf(AdminForbiddenError);
      expect(read).not.toHaveBeenCalled();
      expect(calls).toEqual([]);
    },
  );

  it('turns a visitor without a session away', async () => {
    cookieStore.value = undefined;

    await expect(upload(CLEAN)).rejects.toBeInstanceOf(AdminUnauthenticatedError);
  });
});

describe('uploadMedicineSheet: the first sheet of a pharmacy', () => {
  it('with mistakes is only checked: it says every mistake and adds nothing', async () => {
    const answer = await upload(WITH_MISTAKES);

    expect(answer).toMatchObject({
      ok: true,
      status: 'mistakes',
      report: {
        lineCount: 1,
        findingCount: 2,
        findings: [
          { line: 2, column: 'stock', letter: 'F', code: 'stock_unreadable', written: 'many', stored: '0' },
          { line: 2, column: 'sale_price', letter: 'H', code: 'price_unreadable', written: 'free', stored: '৳0.00' },
        ],
        noSalePrice: { count: 1, lines: [2] },
        dates: null,
      },
    });
    expect(calls).toEqual(['context ' + SHOP + ' true', 'checked field 1']);
    expect(audited()).toEqual([['shop_medicines.check', 'success', SHOP, { shopId: SHOP, rowCount: 1 }]]);
  });

  it('without a mistake goes straight in', async () => {
    const answer = await upload(CLEAN);

    expect(answer).toEqual({
      ok: true, status: 'added', medicinesAdded: 1, batchesAdded: 1, leftAlone: { count: 0, lines: [] },
      report: { lineCount: 1, findings: [], findingCount: 0, problems: [], noSalePrice: { count: 0, lines: [] }, dates: null },
      auditRecorded: true,
    });
    expect(calls).toEqual(['context ' + SHOP + ' true', 'part 1']);
    expect(audited()).toEqual([['shop_medicines.add', 'success', SHOP, { shopId: SHOP, rowCount: 1 }]]);
  });

  // The first answer can be lost on the way. The page then still says that
  // nothing goes in when there is a mistake, and nobody has seen the list yet.
  it('is only checked again while the page still promises that', async () => {
    await upload(WITH_MISTAKES);
    const answer = await upload(WITH_MISTAKES, {}, SHOP, true);

    expect(answer).toMatchObject({ ok: true, status: 'mistakes', report: { findingCount: 2 } });
    expect(added).toEqual([]);
    await expect(upload(CLEAN, {}, SHOP, true)).resolves.toMatchObject({ status: 'added' });
  });

  it('is not used up when the check could not be recorded', async () => {
    const broken: Store = { ...store, recordCheckedSheet: async () => { throw new AdminDataError('down'); } };

    await expect(upload(WITH_MISTAKES, { store: broken })).rejects.toBeInstanceOf(AdminDataError);
    expect(added).toEqual([]);
  });
});

describe('uploadMedicineSheet: from the second sheet on', () => {
  it('goes in, mistakes and all, whether it is the same file or a corrected one', async () => {
    await upload(WITH_MISTAKES);
    const answer = await upload(WITH_MISTAKES);

    expect(answer).toMatchObject({ ok: true, status: 'added', batchesAdded: 1, report: { findingCount: 2 } });
    expect(added).toEqual([{
      shopId: SHOP,
      uploadedBy: 'field',
      fileSha256: createHash('sha256').update(WITH_MISTAKES).digest('hex'),
      part: {
        part: 1,
        lineCount: 1,
        medicines: [{
          n: 1, name: 'TEST-Napa', generic: 'Paracetamol', manufacturer: 'TEST Pharma', type: 'tablet',
          unit: 'piece', threshold: null, barcode: null,
        }],
        batches: [{ line: 2, medicine: 1, batch_no: 'B1', expiry_date: null, stock: 0, purchase_price: 80, sale_price: 0 }],
      },
    }]);
  });

  it('is never held back, however long the list is', async () => {
    context = { ...context, checkedBefore: true };
    const lines = Array.from({ length: 510 }, (_, index) => `TEST-${index},g,c,tablet,B1,many,1,2`);
    const answer = await upload([HEADINGS, ...lines].join('\n'));

    expect(answer).toMatchObject({ status: 'added', batchesAdded: 510, report: { findingCount: 510 } });
    expect(calls).toEqual(['context ' + SHOP + ' true', 'part 1', 'part 2']);
  });

  it('puts the mistakes in the order of the sheet', async () => {
    context = { ...context, checkedBefore: true };
    const answer = await upload([
      HEADINGS, 'TEST-Napa,g,c,tablet,B1,5,1,2', 'TEST-Napa,g,c,tablet,B1,6,1,2', 'TEST-Seclo,g,c,tablet,B1,many,1,2',
    ].join('\n'));

    expect(answer.ok && answer.status === 'added' && answer.report.findings.map((finding) => [finding.line, finding.code]))
      .toEqual([[3, 'line_repeated'], [4, 'stock_unreadable']]);
  });
});

describe('uploadMedicineSheet: what the pharmacy already has', () => {
  it('says which lines were left alone', async () => {
    const half: Store = { ...store, addUploadPart: async () => ({ status: 'added', medicinesAdded: 0, batchesAdded: 1, alreadyThere: [2] }) };

    await expect(upload([HEADINGS, 'TEST-A,g,c,tablet,B1,5,1,2', 'TEST-B,g,c,tablet,B1,5,1,2'].join('\n'), { store: half }))
      .resolves.toMatchObject({ status: 'added', batchesAdded: 1, leftAlone: { count: 1, lines: [2] } });
  });

  const answering = (...parts: PartAnswer[]): Store => ({ ...store, addUploadPart: async (sheet) => parts[sheet.part.part - 1]! });
  const NOTHING_ADDED: PartAnswer = { status: 'added', medicinesAdded: 0, batchesAdded: 0, alreadyThere: [2] };

  it('says that the very same file is in, with its mistakes: the answer that listed them may be lost', async () => {
    context = { ...context, checkedBefore: true };
    const answer = await upload(WITH_MISTAKES, { store: answering({ status: 'already_added' }) });

    expect(answer).toMatchObject({
      ok: true, status: 'nothing_new', isRepeat: true, report: { findingCount: 2, lineCount: 1 },
    });
    expect(calls).toEqual(['context ' + SHOP + ' true']);
    expect(audited()).toEqual([['shop_medicines.add', 'success', SHOP, { shopId: SHOP, rowCount: 1, reason: 'nothing_new' }]]);
  });

  // A line without a name, or a batch number Excel has changed, is not in the pharmacy.
  it('says of another file that it held nothing new, with the mistakes that may be the reason', async () => {
    context = { ...context, checkedBefore: true };
    const twoParts = [HEADINGS, ...Array.from({ length: 501 }, (_, index) => `TEST-${index},g,c,tablet,B1,1,1,2`)].join('\n');

    await expect(upload(WITH_MISTAKES, { store: answering(NOTHING_ADDED) })).resolves.toMatchObject({
      ok: true, status: 'nothing_new', isRepeat: false, report: { findingCount: 2, lineCount: 1 },
    });
    await expect(upload(twoParts, { store: answering({ status: 'already_added' }, NOTHING_ADDED) })).resolves.toMatchObject({
      ok: true, status: 'nothing_new', isRepeat: false, report: { findingCount: 0, lineCount: 501 },
    });
  });

  // The page says after it that the next sheet goes in even with mistakes.
  it('counts it as the first sheet when the pharmacy had all of it: the next one is not held back', async () => {
    await upload(CLEAN, { store: answering(NOTHING_ADDED) });

    expect(calls).toEqual(['context ' + SHOP + ' true', 'checked field 1']);
    await expect(upload(WITH_MISTAKES)).resolves.toMatchObject({ status: 'added', report: { findingCount: 2 } });
  });
});

describe('uploadMedicineSheet: when it stops', () => {
  const TWO_PARTS = [HEADINGS, ...Array.from({ length: 501 }, (_, index) => `TEST-${index},g,c,tablet,B1,1,1,2`)].join('\n');

  it.each([
    ['the database fails', async (): Promise<never> => { throw new AdminDataError('down'); }],
    ['the plan of the pharmacy ends', async () => ({ status: 'read_only' }) as const],
  ])('part way because %s, it says what went in', async (_what, second) => {
    const breaking: Store = {
      ...store, addUploadPart: async (sheet) => (sheet.part.part === 1 ? store.addUploadPart(sheet) : second()),
    };

    await expect(upload(TWO_PARTS, { store: breaking })).resolves.toEqual({
      ok: false, code: 'interrupted', medicinesAdded: 500, batchesAdded: 500,
    });
    expect(audited()).toEqual([
      ['shop_medicines.add', 'failure', SHOP, { shopId: SHOP, rowCount: 501, reason: 'interrupted' }],
    ]);
  });

  it('goes on after a part that an earlier try had added', async () => {
    const resumed: Store = {
      ...store, addUploadPart: async (sheet) => (sheet.part.part === 1 ? { status: 'already_added' } : store.addUploadPart(sheet)),
    };

    await expect(upload(TWO_PARTS, { store: resumed })).resolves.toMatchObject({
      status: 'added', batchesAdded: 1, leftAlone: { count: 500 },
    });
  });

  it('before anything went in, it is a plain failure, and is recorded', async () => {
    const down: Store = { ...store, addUploadPart: async () => { throw new AdminDataError('down'); } };

    await expect(upload(CLEAN, { store: down })).rejects.toBeInstanceOf(AdminDataError);
    expect(audited()).toEqual([['shop_medicines.add', 'failure', SHOP, { shopId: SHOP, rowCount: 1, reason: 'failed' }]]);
  });
});

describe('uploadMedicineSheet: what it refuses at any time', () => {
  beforeEach(() => { context = { ...context, checkedBefore: true }; });

  it.each(['shop_unavailable', 'read_only', 'no_owner'] as const)('a pharmacy that is %s', async (refusal) => {
    context = { ...context, refusal };

    await expect(upload(CLEAN)).resolves.toEqual({ ok: false, code: refusal });
    expect(added).toEqual([]);
  });

  it("another pharmacy's sheet, by the tag in its headings", async () => {
    const other = pharmacyTag({ id: 'ffffffff-0000-4000-8000-000000000000', name: 'Other Pharmacy' });

    await expect(upload(CLEAN.replace(HEADINGS, HEADINGS + ',' + other))).resolves.toEqual({
      ok: false, code: 'other_pharmacy', madeFor: 'Other Pharmacy',
    });
    expect(added).toEqual([]);
  });

  it("takes this pharmacy's own sheet", async () => {
    const own = pharmacyTag({ id: SHOP, name: 'An old name' });

    await expect(upload(CLEAN.replace(HEADINGS, HEADINGS + ',' + own))).resolves.toMatchObject({ status: 'added' });
  });

  it.each([
    ['nothing', '', 'empty'],
    ['no headings it knows', 'a,b\n1,2', 'no_headings'],
  ])('a file with %s', async (_what, text, code) => {
    await expect(upload(text)).resolves.toEqual({ ok: false, code });
    expect(audited()).toEqual([['shop_medicines.add', 'failure', SHOP, { shopId: SHOP, reason: code }]]);
  });

  it('a sheet whose lines name no medicine', async () => {
    await expect(upload(HEADINGS + '\n,,TEST Pharma,,B1,5,1,2')).resolves.toEqual({ ok: false, code: 'nothing_to_add' });
  });

  it('a request that is not an upload, or not for a pharmacy', async () => {
    await expect(upload(CLEAN, {}, 'not-a-shop')).resolves.toEqual({ ok: false, code: 'bad_request' });
    await expect(uploadMedicineSheet(async () => null, { env: ENV, readAssignment: async () => null, sinks: [recentAdminAudit], store }))
      .resolves.toEqual({ ok: false, code: 'bad_request' });
    expect(calls).toEqual([]);
  });
});

describe('uploadMedicineSheet: the record of who did it', () => {
  it('names the admin, and never the file or its contents', async () => {
    await upload(CLEAN);

    expect(recentAdminAudit.entries()[0]).toMatchObject({ actor: 'field', actorVerified: true, role: 'support' });
    expect(JSON.stringify(recentAdminAudit.entries())).not.toMatch(/Napa|[0-9a-f]{64}/);
  });

  it('says so when the medicines went in and the record did not', async () => {
    const lost = { write: () => undefined, flush: async () => { throw new Error('down'); } };

    await expect(upload(CLEAN, { sinks: [lost] })).resolves.toMatchObject({
      status: 'added', auditRecorded: false,
    });
  });
});
