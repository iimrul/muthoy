import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { AdminDataError } = await import('./errors');
const { addUploadPart, readUploadContext, recordCheckedSheet } = await import('./medicineUploadStore');
type StoreClient = NonNullable<Parameters<typeof readUploadContext>[2]>;

const SHOP = '7f3a19c2-1111-4222-8333-444455556666';
const HASH = 'ab'.repeat(32);
const CONTEXT = {
  shop_name: 'TEST Pharmacy',
  refusal: null,
  checked_before: false,
  medicine_count: 1,
  medicines: [['id-1', 'TEST-Napa', 'Paracetamol', null, 'tablet']],
};
const PART = {
  part: 2,
  lineCount: 1,
  medicines: [{ n: 1, name: 'TEST-Napa', generic: null, manufacturer: null, type: null, unit: 'piece', threshold: null, barcode: null }],
  batches: [{ line: 502, medicine: 1, batch_no: 'B1', expiry_date: null, stock: 5, purchase_price: 80, sale_price: 120 }],
};

/** Answers every call with `answer` and keeps what it was asked. */
function fakeClient(answer: { data: unknown; error: unknown }) {
  const calls: unknown[] = [];
  const client = {
    rpc: async (name: string, args: unknown) => {
      calls.push({ rpc: name, args });
      return answer;
    },
    from: (table: string) => ({
      insert: async (row: unknown) => {
        calls.push({ insert: table, row });
        return answer;
      },
    }),
  };
  return { client: client as unknown as StoreClient, calls };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('readUploadContext', () => {
  it('gives the pharmacy, whether a sheet was checked before, and its medicines', async () => {
    const { client, calls } = fakeClient({ data: CONTEXT, error: null });

    await expect(readUploadContext(SHOP, true, client)).resolves.toEqual({
      shopName: 'TEST Pharmacy',
      refusal: null,
      checkedBefore: false,
      medicineCount: 1,
      medicines: [{ id: 'id-1', name: 'TEST-Napa', generic: 'Paracetamol', manufacturer: null, type: 'tablet' }],
    });
    expect(calls).toEqual([{ rpc: 'admin_medicine_upload_context', args: { p_shop_id: SHOP, p_with_inventory: true } }]);
  });

  it('reads no medicines when it asked for none', async () => {
    const { client } = fakeClient({ data: { ...CONTEXT, medicines: null, refusal: 'no_owner' }, error: null });

    await expect(readUploadContext(SHOP, false, client)).resolves.toMatchObject({ medicines: [], refusal: 'no_owner' });
  });

  it.each([
    ['no answer', null],
    ['an unknown refusal', { ...CONTEXT, refusal: 'closed' }],
    ['no word on earlier sheets', { ...CONTEXT, checked_before: undefined }],
    ['no medicine count', { ...CONTEXT, medicine_count: '1' }],
    ['a medicine without a name', { ...CONTEXT, medicines: [['id-1', null, null, null, null]] }],
    ['medicines left out although asked for', { ...CONTEXT, medicines: null }],
  ])('refuses to guess from %s', async (_what, data) => {
    const { client } = fakeClient({ data, error: null });

    await expect(readUploadContext(SHOP, true, client)).rejects.toBeInstanceOf(AdminDataError);
  });

  it('logs the code of a database error and nothing it quotes', async () => {
    const { client } = fakeClient({ data: null, error: { code: '42501', message: 'secret row text' } });

    await expect(readUploadContext(SHOP, true, client)).rejects.toBeInstanceOf(AdminDataError);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).toContain('42501');
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('secret');
  });
});

describe('recordCheckedSheet', () => {
  it('writes who checked which file, and never claims an import', async () => {
    const { client, calls } = fakeClient({ data: null, error: null });

    await recordCheckedSheet({ shopId: SHOP, uploadedBy: 'rahim', fileSha256: HASH, lineCount: 7 }, client);

    expect(calls).toEqual([{
      insert: 'admin_medicine_uploads',
      row: { shop_id: SHOP, uploaded_by: 'rahim', file_sha256: HASH, line_count: 7 },
    }]);
  });

  it('fails out loud: without the record the next upload would only be checked again', async () => {
    const { client } = fakeClient({ data: null, error: { code: '23514' } });

    await expect(recordCheckedSheet({ shopId: SHOP, uploadedBy: 'rahim', fileSha256: HASH, lineCount: 7 }, client))
      .rejects.toBeInstanceOf(AdminDataError);
  });
});

describe('addUploadPart', () => {
  const send = (client: StoreClient) => addUploadPart({ shopId: SHOP, uploadedBy: 'rahim', fileSha256: HASH, part: PART }, client);

  it('sends one part to the one function that may write a pharmacy', async () => {
    const { client, calls } = fakeClient({
      data: { status: 'added', import_id: 'i', medicines_added: 1, batches_added: 1, already_there: [503] }, error: null,
    });

    await expect(send(client)).resolves.toEqual({
      status: 'added', medicinesAdded: 1, batchesAdded: 1, alreadyThere: [503],
    });
    expect(calls).toEqual([{
      rpc: 'admin_upload_medicines',
      args: {
        p_shop_id: SHOP, p_uploaded_by: 'rahim', p_file_sha256: HASH, p_part: 2, p_line_count: 1,
        p_medicines: PART.medicines, p_batches: PART.batches,
      },
    }]);
  });

  it.each(['already_added', 'shop_unavailable', 'read_only', 'no_owner'])('passes on "%s"', async (status) => {
    const { client } = fakeClient({ data: { status, import_id: 'i' }, error: null });

    await expect(send(client)).resolves.toEqual({ status });
  });

  it.each([
    ['no answer', { data: null, error: null }],
    ['an unknown status', { data: { status: 'done' }, error: null }],
    ['counts that are not counts', { data: { status: 'added', medicines_added: null, batches_added: 1, already_there: [] }, error: null }],
    ['lines that are not lines', { data: { status: 'added', medicines_added: 0, batches_added: 1, already_there: ['2'] }, error: null }],
    ['a database error', { data: null, error: { code: '57014' } }],
  ])('never reports %s as done', async (_what, answer) => {
    await expect(send(fakeClient(answer).client)).rejects.toBeInstanceOf(AdminDataError);
  });
});
