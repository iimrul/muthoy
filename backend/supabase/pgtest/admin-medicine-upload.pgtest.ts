import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyRow,
  createBareHarness,
  createHarness,
  migrationFiles,
  migrationSql,
  OWNER_A,
  OWNER_B,
  seedShops,
  SHOP_A,
  SHOP_B,
  type Harness,
} from './harness';

// Migration 51 — medicines added to a pharmacy from the admin panel (founder
// 2026-12-26), measured on a real Postgres.
//
// What has to hold, and why:
//
//   * an upload looks, row for row, like the owner's own CSV import, so every
//     phone that already understands an import understands this one: a new
//     batch opens at zero and its stock arrives as one csv_import movement;
//   * nothing the pharmacy already has is changed: no price, no stock, no name;
//   * sending the same part twice adds nothing the second time;
//   * a refusal is an answer, not a half-written shop;
//   * parents are stamped before children, so a phone that is already signed
//     in never meets a stock line before its batch;
//   * only service_role can call it, and only the function can link a record to
//     an import.

const M51 = '20261226000000_admin_medicine_upload.sql';
const TABLE = 'public.admin_medicine_uploads';
const CONTEXT_SIGNATURE = 'public.admin_medicine_upload_context(uuid,boolean)';
const UPLOAD_SIGNATURE = 'public.admin_upload_medicines(uuid,text,text,integer,integer,jsonb,jsonb)';
const INTERNAL_SIGNATURES = [
  'public.admin_medicine_upload_refusal(uuid)',
  'public.admin_medicine_key(text,text,text,text)',
];
const TABLE_PRIVILEGES = [
  'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN',
];
/** What the panel itself may write when it only checked a sheet. */
const INSERTABLE = ['file_sha256', 'line_count', 'shop_id', 'uploaded_by'];

interface SheetMedicine {
  n: number;
  name: string;
  generic: string | null;
  manufacturer: string | null;
  type: string | null;
  unit: string;
  threshold: number | null;
  barcode: string | null;
}

interface SheetBatch {
  line: number;
  medicine: number | null;
  medicine_id: string | null;
  batch_no: string;
  expiry_date: string | null;
  stock: number;
  purchase_price: number;
  sale_price: number;
}

interface UploadResult {
  status: string;
  import_id?: string;
  medicines_added?: number;
  batches_added?: number;
  already_there?: number[];
}

interface UploadCall {
  shop: string;
  by: string | null;
  sha: string | null;
  part: number | null;
  lines: number | null;
  medicines: unknown;
  batches: unknown;
}

const medicine = (n: number, name: string, more: Partial<SheetMedicine> = {}): SheetMedicine => ({
  n, name, generic: 'TEST-Generic', manufacturer: 'TEST-Company', type: 'tablet', unit: 'piece',
  threshold: null, barcode: null, ...more,
});

const batch = (line: number, medicineNumber: number | null, more: Partial<SheetBatch> = {}): SheetBatch => ({
  line, medicine: medicineNumber, medicine_id: null, batch_no: `TEST-B${line}`, expiry_date: '2028-06-30',
  stock: 10, purchase_price: 150, sale_price: 200, ...more,
});

function sqlState(error: unknown): string | null {
  return error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : null;
}

/** The SQLSTATE a statement fails with, or null when it runs. */
async function refusalCode(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    return sqlState(error) ?? 'no-code';
  }
}

async function heldTablePrivileges(h: Harness, role: string, table: string): Promise<string[]> {
  const rows = await h.all<{ privilege: string; held: boolean }>(
    `select p.privilege, has_table_privilege('${role}', '${table}', p.privilege) as held
       from unnest(array['${TABLE_PRIVILEGES.join("','")}']) with ordinality as p(privilege, n)
      order by p.n`,
  );
  return rows.filter((row) => row.held).map((row) => row.privilege);
}

async function insertableColumns(h: Harness, role: string): Promise<string[]> {
  const rows = await h.all<{ attname: string }>(
    `select attname from pg_attribute
      where attrelid = '${TABLE}'::regclass and attnum > 0 and not attisdropped
        and has_column_privilege('${role}', '${TABLE}', attname, 'INSERT')
      order by attname`,
  );
  return rows.map((row) => row.attname);
}

async function canExecute(h: Harness, role: string, signature: string): Promise<boolean> {
  return (await h.one<{ ok: boolean }>(
    `select has_function_privilege($1, $2, 'execute') as ok`,
    [role, signature],
  )).ok;
}

describe('migration 51: medicines added from the admin panel', () => {
  let h: Harness;
  let serial = 0;

  /** A file fingerprint no other test in this file uses. */
  function freshSha(): string {
    serial += 1;
    return serial.toString(16).padStart(64, '0');
  }

  function call(over: Partial<UploadCall> = {}): UploadCall {
    const sha = freshSha();
    return {
      shop: SHOP_A,
      by: 'team.dhaka',
      sha,
      part: 1,
      lines: 1,
      medicines: [medicine(1, `TEST-Med ${serial}`)],
      batches: [batch(2, 1)],
      ...over,
    };
  }

  function uploadAs(role: string, input: UploadCall): Promise<UploadResult> {
    return h.as(role, null, async () => (await h.one<{ result: UploadResult }>(
      `select admin_upload_medicines($1::uuid,$2,$3,$4::integer,$5::integer,$6::jsonb,$7::jsonb) as result`,
      [
        input.shop, input.by, input.sha, input.part, input.lines,
        input.medicines === null ? null : JSON.stringify(input.medicines),
        input.batches === null ? null : JSON.stringify(input.batches),
      ],
    )).result);
  }

  const upload = (input: UploadCall) => uploadAs('service_role', input);

  const context = (shopId: string, withInventory = false) =>
    h.as('service_role', null, async () => (await h.one<{ result: Record<string, unknown> }>(
      'select admin_medicine_upload_context($1::uuid,$2) as result',
      [shopId, withInventory],
    )).result);

  /** Everything the upload could write to, counted for one shop. */
  const counts = (shopId: string) => h.one<Record<string, number>>(
    `select
       (select count(*)::int from medicines where shop_id=$1::uuid) as medicines,
       (select count(*)::int from batches where shop_id=$1::uuid) as batches,
       (select count(*)::int from inventory_movements where shop_id=$1::uuid) as movements,
       (select count(*)::int from inventory_imports where shop_id=$1::uuid) as imports,
       (select count(*)::int from audit_logs where shop_id=$1::uuid) as audits,
       (select count(*)::int from admin_medicine_uploads where shop_id=$1::uuid) as uploads`,
    [shopId],
  );

  const medicineNamed = (name: string, shopId = SHOP_A) => h.all<{ id: string }>(
    'select id::text as id from medicines where shop_id=$1::uuid and name=$2 order by created_at, id',
    [shopId, name],
  );

  /** A medicine and batch the pharmacy entered itself, with stock 7. */
  async function ownStock(name: string, more: { type?: string | null; batchNo?: string } = {}) {
    const medicineId = randomUUID();
    const batchId = randomUUID();
    await h.one(
      `insert into medicines(id,shop_id,name,generic,manufacturer,type,created_at,updated_at)
       values($1::uuid,$2::uuid,$3,'TEST-Generic','TEST-Company',$4,'2026-12-01T00:00:00Z','2026-12-01T00:00:00Z')
       returning id`,
      [medicineId, SHOP_A, name, more.type === undefined ? 'tablet' : more.type],
    );
    await h.one(
      `insert into batches(id,shop_id,medicine_id,batch_no,expiry_date,purchase_price,sale_price,created_at,updated_at)
       values($1::uuid,$2::uuid,$3::uuid,$4,'2027-01-31',900,1100,'2026-12-01T00:00:00Z','2026-12-01T00:00:00Z')
       returning id`,
      [batchId, SHOP_A, medicineId, more.batchNo ?? 'OWN-1'],
    );
    await h.one(
      `insert into inventory_movements(id,shop_id,batch_id,change_qty,reason,created_by)
       values($1::uuid,$2::uuid,$3::uuid,7,'adjustment',$4::uuid) returning id`,
      [randomUUID(), SHOP_A, batchId, OWNER_A],
    );
    return { medicineId, batchId };
  }

  beforeAll(async () => {
    h = await createHarness();
    await seedShops(h);
  }, 180_000);
  afterAll(async () => { await h?.close(); });

  it('is a migration on disk, so createHarness applied it', () => {
    expect(migrationFiles()).toContain(M51);
  });

  // ───────────────────────────────── 1. the record table

  it('has exactly the declared columns, types, nullability and defaults', async () => {
    const columns = await h.all(
      `select column_name, data_type, is_nullable, column_default
         from information_schema.columns
        where table_schema='public' and table_name='admin_medicine_uploads'
        order by ordinal_position`,
    );
    const column = (name: string, type: string, nullable = 'NO', fallback: string | null = null) =>
      ({ column_name: name, data_type: type, is_nullable: nullable, column_default: fallback });
    expect(columns).toEqual([
      column('id', 'uuid', 'NO', 'gen_random_uuid()'),
      column('shop_id', 'uuid'),
      column('uploaded_by', 'text'),
      column('file_sha256', 'text'),
      column('line_count', 'integer'),
      column('import_id', 'uuid', 'YES'),
      column('created_at', 'timestamp with time zone', 'NO', 'now()'),
    ]);
  });

  it('states an onDelete for both foreign keys, and leaves with its shop or import', async () => {
    const keys = await h.all<{ conname: string; def: string }>(
      `select conname, pg_get_constraintdef(oid) as def from pg_constraint
        where conrelid='${TABLE}'::regclass and contype='f' order by conname`,
    );
    expect(keys).toEqual([
      {
        conname: 'admin_medicine_uploads_import_id_fkey',
        def: 'FOREIGN KEY (import_id) REFERENCES inventory_imports(id) ON DELETE CASCADE',
      },
      {
        conname: 'admin_medicine_uploads_shop_id_fkey',
        def: 'FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE',
      },
    ]);
  });

  it('has RLS on with no policy, no trigger, and a comment', async () => {
    expect(await h.one(
      `select c.relrowsecurity as rls,
              (select count(*)::int from pg_policies where schemaname='public' and tablename='admin_medicine_uploads') as policies,
              (select count(*)::int from pg_trigger where tgrelid=c.oid and not tgisinternal) as triggers,
              obj_description(c.oid,'pg_class') is not null as described
         from pg_class c where c.oid='${TABLE}'::regclass`,
    )).toEqual({ rls: true, policies: 0, triggers: 0, described: true });
  });

  it.each([
    ['a file fingerprint that is not 64 hex characters', { file_sha256: 'abc' }],
    ['an upper-case fingerprint', { file_sha256: 'AB'.repeat(32) }],
    ['an empty admin name', { uploaded_by: '' }],
    ['an admin name with a space', { uploaded_by: 'team dhaka' }],
    ['a sheet of no lines', { line_count: 0 }],
    ['more lines than one sheet may hold', { line_count: 5001 }],
  ])('refuses a record with %s', async (_label, over) => {
    const row = { shop_id: SHOP_A, uploaded_by: 'team.dhaka', file_sha256: freshSha(), line_count: 3, ...over };
    expect(await refusalCode(() => h.one(
      `insert into ${TABLE}(shop_id,uploaded_by,file_sha256,line_count) values($1::uuid,$2,$3,$4) returning id`,
      [row.shop_id, row.uploaded_by, row.file_sha256, row.line_count],
    ))).toBe('23514');
  });

  // ───────────────────────────────── 2. who may do what

  it.each(['anon', 'authenticated'])('%s reaches neither the records nor any function', async (role) => {
    expect(await heldTablePrivileges(h, role, TABLE)).toEqual([]);
    expect(await insertableColumns(h, role)).toEqual([]);
    for (const signature of [CONTEXT_SIGNATURE, UPLOAD_SIGNATURE, ...INTERNAL_SIGNATURES]) {
      expect(await canExecute(h, role, signature), signature).toBe(false);
    }
    expect(await refusalCode(() => uploadAs(role, call()))).toBe('42501');
  });

  it('service_role may call the two functions the panel uses, and not the internal ones', async () => {
    expect(await canExecute(h, 'service_role', CONTEXT_SIGNATURE)).toBe(true);
    expect(await canExecute(h, 'service_role', UPLOAD_SIGNATURE)).toBe(true);
    for (const signature of INTERNAL_SIGNATURES) {
      expect(await canExecute(h, 'service_role', signature), signature).toBe(false);
    }
  });

  it('service_role reads the records and adds a "checked only" one, and can never claim an import', async () => {
    expect(await heldTablePrivileges(h, 'service_role', TABLE)).toEqual(['SELECT']);
    expect(await insertableColumns(h, 'service_role')).toEqual(INSERTABLE);

    const sha = freshSha();
    await h.as('service_role', null, () => h.all(
      `insert into ${TABLE}(shop_id,uploaded_by,file_sha256,line_count) values($1::uuid,'team.dhaka',$2,12)`,
      [SHOP_B, sha],
    ));
    expect(await h.as('service_role', null, () => h.one(
      `select line_count, import_id from ${TABLE} where file_sha256=$1`, [sha],
    ))).toEqual({ line_count: 12, import_id: null });

    for (const statement of [
      `insert into ${TABLE}(shop_id,uploaded_by,file_sha256,line_count,import_id)
         values('${SHOP_B}','team.dhaka','${freshSha()}',1,gen_random_uuid())`,
      `update ${TABLE} set uploaded_by='someone' where file_sha256='${sha}'`,
      `delete from ${TABLE} where file_sha256='${sha}'`,
      `truncate ${TABLE}`,
    ]) {
      expect(await refusalCode(() => h.as('service_role', null, () => h.all(statement))), statement).toBe('42501');
    }
  });

  it('gives service_role no direct write on the stock tables: the function is the only door', async () => {
    for (const table of ['medicines', 'batches', 'inventory_movements']) {
      expect(await heldTablePrivileges(h, 'service_role', `public.${table}`), table).toEqual([]);
    }
  });

  // ───────────────────────────────── 3. what the panel reads first

  it('describes a pharmacy: its name, whether a sheet was checked before, and its medicines', async () => {
    const fresh = await context(SHOP_A);
    expect(fresh).toMatchObject({ shop_name: 'Shop A', refusal: null, checked_before: false });
    expect(fresh.medicines).toBeNull();
    // Shop B holds the record the privilege test above added.
    expect(await context(SHOP_B)).toMatchObject({ shop_name: 'Shop B', checked_before: true, medicine_count: 0 });
  });

  it('lists the live medicines, oldest first, only when asked', async () => {
    const first = await ownStock('TEST-Listed 1');
    const second = await ownStock('TEST-Listed 2', { type: null });
    const gone = await ownStock('TEST-Listed gone');
    await h.all('update medicines set is_deleted=true where id=$1::uuid', [gone.medicineId]);
    await h.all(`update medicines set created_at='2026-11-01T00:00:00Z' where id=$1::uuid`, [second.medicineId]);

    const listed = await context(SHOP_A, true);
    const rows = (listed.medicines as unknown[][]).filter((row) => String(row[1]).startsWith('TEST-Listed'));
    expect(rows).toEqual([
      [second.medicineId, 'TEST-Listed 2', 'TEST-Generic', 'TEST-Company', null],
      [first.medicineId, 'TEST-Listed 1', 'TEST-Generic', 'TEST-Company', 'tablet'],
    ]);
    expect(listed.medicine_count).toBe((listed.medicines as unknown[]).length);
  });

  it('lists every medicine of a large pharmacy, past the 1000 rows an ordinary read stops at', async () => {
    await h.all(
      `insert into medicines(id,shop_id,name) select gen_random_uuid(),$1::uuid,'TEST-Many '||n
         from generate_series(1,1500) n`,
      [SHOP_B],
    );
    const listed = await context(SHOP_B, true);
    expect((listed.medicines as unknown[]).length).toBe(1500);
    expect(listed.medicine_count).toBe(1500);
    await h.all(`delete from medicines where shop_id=$1::uuid and name like 'TEST-Many %'`, [SHOP_B]);
  });

  // ───────────────────────────────── 4. an upload

  it('adds the medicine, its batch and its stock exactly as the app\'s own CSV import would', async () => {
    const before = await counts(SHOP_A);
    const result = await upload(call({
      lines: 2,
      medicines: [
        medicine(1, 'TEST-Napa 500', { unit: 'tablet', threshold: 25, barcode: '0123456789012' }),
        medicine(2, 'TEST-Syrup', { generic: null, manufacturer: null, type: null }),
      ],
      batches: [
        batch(2, 1, { batch_no: 'NB-1', expiry_date: '2027-12-31', stock: 120, purchase_price: 80, sale_price: 120 }),
        batch(3, 2, { batch_no: 'NO-BATCH', expiry_date: null, stock: 0, purchase_price: 0, sale_price: 5050 }),
      ],
    }));

    expect(result).toEqual({
      status: 'added', import_id: expect.any(String), medicines_added: 2, batches_added: 2, already_there: [],
    });
    expect(await counts(SHOP_A)).toEqual({
      medicines: before.medicines! + 2,
      batches: before.batches! + 2,
      // No stock, no stock line: exactly one movement for the two batches.
      movements: before.movements! + 1,
      imports: before.imports! + 1,
      audits: before.audits! + 1,
      uploads: before.uploads! + 1,
    });

    const stored = await h.all(
      `select m.name, m.generic, m.manufacturer, m.type, m.unit_of_measure, m.threshold,
              m.low_stock_threshold_override as override, m.barcode, m.is_deleted,
              b.batch_no, b.expiry_date::text as expiry, b.stock, b.purchase_price::int as buy, b.sale_price::int as sell,
              b.is_discounted, b.original_price, b.oversold_at
         from medicines m join batches b on b.medicine_id=m.id
        where m.shop_id=$1::uuid and m.name in ('TEST-Napa 500','TEST-Syrup') order by m.name`,
      [SHOP_A],
    );
    expect(stored).toEqual([
      {
        name: 'TEST-Napa 500', generic: 'TEST-Generic', manufacturer: 'TEST-Company', type: 'tablet',
        unit_of_measure: 'tablet', threshold: 25, override: 25, barcode: '0123456789012', is_deleted: false,
        batch_no: 'NB-1', expiry: '2027-12-31', stock: 120, buy: 80, sell: 120,
        is_discounted: false, original_price: null, oversold_at: null,
      },
      {
        name: 'TEST-Syrup', generic: null, manufacturer: null, type: null,
        // No level in the sheet: 10, and the shop's own default stays in charge.
        unit_of_measure: 'piece', threshold: 10, override: null, barcode: null, is_deleted: false,
        batch_no: 'NO-BATCH', expiry: null, stock: 0, buy: 0, sell: 5050,
        is_discounted: false, original_price: null, oversold_at: null,
      },
    ]);
  });

  it('files the stock under the pharmacy\'s owner, with one header, one log line and one record', async () => {
    const input = call({ sha: 'c'.repeat(64), part: 3, lines: 4, by: 'team.dhaka' });
    const result = await upload(input);

    expect(await h.one(
      `select mv.change_qty, mv.reason, mv.created_by::text as created_by, mv.ref_id::text as ref_id
         from inventory_movements mv where mv.ref_id=$1::uuid`,
      [result.import_id],
    )).toEqual({ change_qty: 10, reason: 'csv_import', created_by: OWNER_A, ref_id: result.import_id });
    expect(await h.one(
      `select file_fingerprint, row_count, status, created_by::text as created_by, is_deleted
         from inventory_imports where id=$1::uuid`,
      [result.import_id],
    )).toEqual({
      file_fingerprint: `admin:${'c'.repeat(64)}:3`, row_count: 4, status: 'committed',
      created_by: OWNER_A, is_deleted: false,
    });
    const log = await h.one<{ action: string; actor: string; meta: string }>(
      `select action, actor_id::text as actor, meta from audit_logs where target=$1`,
      [result.import_id],
    );
    expect(log).toMatchObject({ action: 'inventory_team_upload', actor: OWNER_A });
    expect(JSON.parse(log.meta)).toEqual({ source: 'admin_panel', lines: 4, medicinesAdded: 1, batchesAdded: 1 });
    // The shop's own log reaches the owner's phone, so it must not name a panel account.
    expect(log.meta).not.toContain('team.dhaka');
    expect(await h.one(
      `select shop_id::text as shop, uploaded_by, file_sha256, line_count from ${TABLE} where import_id=$1::uuid`,
      [result.import_id],
    )).toEqual({ shop: SHOP_A, uploaded_by: 'team.dhaka', file_sha256: 'c'.repeat(64), line_count: 4 });
  });

  it('files under the oldest live owner when the pharmacy has more than one', async () => {
    const second = randomUUID();
    const role = await h.one<{ id: string }>(
      `select id::text as id from roles where shop_id=$1::uuid and name='owner'`, [SHOP_A],
    );
    await h.one(
      `insert into users(id,shop_id,name,phone,pin_hash,pin_set_at,role_id,is_active,created_at,updated_at)
       values($1::uuid,$2::uuid,'TEST older owner','+8801700000077','x',now(),$3::uuid,false,'2026-01-01T00:00:00Z',now())
       returning id`,
      [second, SHOP_A, role.id],
    );
    const filedUnder = async (result: UploadResult) => (await h.one<{ by: string }>(
      'select created_by::text as by from inventory_imports where id=$1::uuid', [result.import_id],
    )).by;

    // Older, but switched off: not a live owner.
    expect(await filedUnder(await upload(call()))).toBe(OWNER_A);
    await h.all('update users set is_active=true where id=$1::uuid', [second]);
    expect(await filedUnder(await upload(call()))).toBe(second);
    await h.all('update users set is_active=false where id=$1::uuid', [second]);
  });

  it('adds nothing the second time the same part arrives', async () => {
    const input = call({ medicines: [medicine(1, 'TEST-Twice')] });
    const first = await upload(input);
    const after = await counts(SHOP_A);

    expect(await upload(input)).toEqual({ status: 'already_added', import_id: first.import_id });
    expect(await counts(SHOP_A)).toEqual(after);
  });

  it('gives another pharmacy its own copy of the same file', async () => {
    const input = call({ medicines: [medicine(1, 'TEST-Both shops')] });
    await upload(input);
    const other = await upload({ ...input, shop: SHOP_B });

    expect(other).toMatchObject({ status: 'added', medicines_added: 1 });
    expect(await medicineNamed('TEST-Both shops', SHOP_A)).toHaveLength(1);
    expect(await medicineNamed('TEST-Both shops', SHOP_B)).toHaveLength(1);
    expect((await h.one<{ by: string }>(
      'select created_by::text as by from inventory_imports where id=$1::uuid', [other.import_id],
    )).by).toBe(OWNER_B);
  });

  it('a later part joins the medicine an earlier part made, whatever the letter case', async () => {
    const sha = freshSha();
    await upload(call({ sha, part: 1, medicines: [medicine(1, 'TEST-Across Parts')], batches: [batch(2, 1)] }));
    const second = await upload(call({
      sha, part: 2,
      medicines: [medicine(9, 'test-across parts', { generic: 'TEST-GENERIC', manufacturer: 'test-company' })],
      batches: [batch(502, 9)],
    }));

    expect(second).toMatchObject({ status: 'added', medicines_added: 0, batches_added: 1 });
    const [only, ...more] = await medicineNamed('TEST-Across Parts');
    expect(more).toEqual([]);
    expect(await medicineNamed('test-across parts')).toEqual([]);
    expect((await h.one<{ n: number }>(
      'select count(*)::int as n from batches where medicine_id=$1::uuid', [only!.id],
    )).n).toBe(2);
  });

  it('joins the oldest when the pharmacy holds the same medicine twice, and never an archived one', async () => {
    const older = await ownStock('TEST-Double');
    const newer = await ownStock('TEST-Double');
    const archived = await ownStock('TEST-Double');
    await h.all(`update medicines set created_at='2026-10-01T00:00:00Z' where id=$1::uuid`, [older.medicineId]);
    await h.all(
      `update medicines set created_at='2026-09-01T00:00:00Z', is_deleted=true where id=$1::uuid`,
      [archived.medicineId],
    );

    const result = await upload(call({ medicines: [medicine(1, 'TEST-Double')], batches: [batch(2, 1, { batch_no: 'DBL-1' })] }));
    expect(result).toMatchObject({ medicines_added: 0, batches_added: 1 });
    expect(await h.one(`select medicine_id::text as id from batches where batch_no='DBL-1'`)).toEqual({ id: older.medicineId });
    expect(newer.medicineId).not.toBe(older.medicineId);
  });

  it('keeps two forms of one name apart', async () => {
    const result = await upload(call({
      lines: 2,
      medicines: [medicine(1, 'TEST-Forms', { type: 'tablet' }), medicine(2, 'TEST-Forms', { type: 'syrup' })],
      batches: [batch(2, 1), batch(3, 2)],
    }));
    expect(result).toMatchObject({ medicines_added: 2, batches_added: 2 });
  });

  it('adds a batch to a medicine the pharmacy already has, and changes nothing that was there', async () => {
    const own = await ownStock('TEST-Own');
    const read = () => h.one(
      `select m.name, m.updated_at as medicine_edited, b.stock, b.sale_price::int as sell, b.updated_at as batch_edited
         from medicines m join batches b on b.id=$2::uuid where m.id=$1::uuid`,
      [own.medicineId, own.batchId],
    );
    const before = await read();

    const result = await upload(call({
      medicines: [],
      batches: [batch(2, null, { medicine_id: own.medicineId, batch_no: 'NEW-1', stock: 30, sale_price: 1500 })],
    }));
    expect(result).toMatchObject({ status: 'added', medicines_added: 0, batches_added: 1 });
    expect(await read()).toEqual(before);
    expect(await h.one(
      `select stock, sale_price::int as sell from batches where medicine_id=$1::uuid and batch_no='NEW-1'`,
      [own.medicineId],
    )).toEqual({ stock: 30, sell: 1500 });
  });

  it('leaves out a batch the pharmacy already has, names its line, and never adds its stock again', async () => {
    const own = await ownStock('TEST-Held', { batchNo: 'HELD-1' });
    const archived = await ownStock('TEST-Held archived', { batchNo: 'HELD-2' });
    await h.all('update batches set is_deleted=true where id=$1::uuid', [archived.batchId]);

    const result = await upload(call({
      lines: 3,
      medicines: [medicine(1, 'TEST-Held')],
      batches: [
        // The same batch number in another letter case is the same batch.
        batch(7, 1, { batch_no: 'held-1', stock: 500, sale_price: 1 }),
        batch(8, null, { medicine_id: archived.medicineId, batch_no: 'HELD-2', stock: 500 }),
        batch(9, 1, { batch_no: 'HELD-3', stock: 4 }),
      ],
    }));

    expect(result).toMatchObject({ status: 'added', medicines_added: 0, batches_added: 1, already_there: [7, 8] });
    expect(await h.one('select stock, sale_price::int as sell, is_deleted from batches where id=$1::uuid', [own.batchId]))
      .toEqual({ stock: 7, sell: 1100, is_deleted: false });
    expect(await h.one('select stock, is_deleted from batches where id=$1::uuid', [archived.batchId]))
      .toEqual({ stock: 7, is_deleted: true });
  });

  it('writes no empty header when every line was already there', async () => {
    const own = await ownStock('TEST-All held', { batchNo: 'ALL-1' });
    const before = await counts(SHOP_A);
    const result = await upload(call({
      medicines: [], batches: [batch(2, null, { medicine_id: own.medicineId, batch_no: 'ALL-1' })],
    }));
    expect(result).toEqual({
      status: 'added', import_id: null, medicines_added: 0, batches_added: 0, already_there: [2],
    });
    expect(await counts(SHOP_A)).toEqual(before);
  });

  it('keeps stock equal to the sum of its movements for every batch in the shop', async () => {
    expect(await h.all(
      `select b.id from batches b
         left join (select batch_id, sum(change_qty)::int as total from inventory_movements group by 1) s on s.batch_id=b.id
        where b.stock<>coalesce(s.total,0)`,
    )).toEqual([]);
  });

  // ───────────────────────────────── 5. a refusal is an answer

  it.each([
    ['a pharmacy that does not exist', null, 'shop_unavailable'],
    ['a removed pharmacy', `update shops set is_deleted=true where id='${SHOP_B}'`, 'shop_unavailable'],
    ['an archived pharmacy', `update shops set archived_at=now() where id='${SHOP_B}'`, 'shop_unavailable'],
    ['a pharmacy its plan made read-only', `update shops set commercial_status='read_only' where id='${SHOP_B}'`, 'read_only'],
    ['a pharmacy with no live owner', `update users set is_active=false where id='${OWNER_B}'`, 'no_owner'],
  ])('refuses %s, in both functions, and writes nothing', async (_label, change, refusal) => {
    const shop = change === null ? '00000000-0000-4000-8000-00000000dead' : SHOP_B;
    const before = await counts(shop);
    await h.exec('begin');
    try {
      if (change !== null) await h.exec(change);
      expect(await context(shop)).toMatchObject({ refusal });
      expect(await upload(call({ shop }))).toEqual({ status: refusal });
      expect(await counts(shop)).toEqual(before);
    } finally {
      await h.exec('rollback');
    }
  });

  it('accepts the same pharmacy again once the reason is gone', async () => {
    expect(await context(SHOP_B)).toMatchObject({ refusal: null });
  });

  // ───────────────────────────────── 6. arguments that make no sense

  const wrongBatch = (over: Record<string, unknown>) => ({ batches: [{ ...batch(2, 1), ...over }] });
  const wrongMedicine = (over: Record<string, unknown>) => ({ medicines: [{ ...medicine(1, 'TEST-Wrong'), ...over }] });

  it.each<[string, Partial<UploadCall>]>([
    ['no admin name', { by: null }],
    ['an admin name with a space', { by: 'team dhaka' }],
    ['no fingerprint', { sha: null }],
    ['a malformed fingerprint', { sha: 'xyz' }],
    ['part zero', { part: 0 }],
    ['no line count', { lines: null }],
    ['a line count of zero', { lines: 0 }],
    ['medicines that are no list', { medicines: { n: 1 } }],
    ['no medicines argument', { medicines: null }],
    ['batches that are no list', { batches: 'x' }],
    ['no batches at all', { batches: [] }],
    ['more batches than one part may hold', { batches: Array.from({ length: 501 }, (_, i) => batch(i + 2, 1)) }],
    ['a medicine without a name', wrongMedicine({ name: '  ' })],
    ['a medicine without a number', wrongMedicine({ n: null })],
    ['two medicines with one number', { medicines: [medicine(1, 'TEST-Wrong a'), medicine(1, 'TEST-Wrong b')] }],
    ['a name longer than 200 characters', wrongMedicine({ name: 'x'.repeat(201) })],
    ['a dosage form the app does not know', wrongMedicine({ type: 'magic' })],
    ['a medicine without a unit', wrongMedicine({ unit: '' })],
    ['a negative alert level', wrongMedicine({ threshold: -1 })],
    ['a batch without a line number', wrongBatch({ line: null })],
    ['a batch without a number', wrongBatch({ batch_no: ' ' })],
    ['a batch of no medicine', wrongBatch({ medicine: null })],
    ['a batch of two medicines', wrongBatch({ medicine_id: '00000000-0000-4000-8000-000000000001' })],
    ['a batch of a medicine that is not in the list', wrongBatch({ medicine: 5 })],
    ['negative stock', wrongBatch({ stock: -1 })],
    ['stock above the app\'s limit', wrongBatch({ stock: 1_000_001 })],
    ['a missing sale price', wrongBatch({ sale_price: null })],
    ['a negative purchase price', wrongBatch({ purchase_price: -1 })],
    ['a price above the app\'s limit', wrongBatch({ sale_price: 100_000_001 })],
  ])('refuses %s and writes nothing', async (_label, over) => {
    const before = await counts(SHOP_A);
    expect(await refusalCode(() => upload(call(over)))).toBe('22023');
    expect(await counts(SHOP_A)).toEqual(before);
  });

  it('refuses to add a batch to another pharmacy\'s medicine, or to an archived one', async () => {
    const foreign = randomUUID();
    await h.one(`insert into medicines(id,shop_id,name) values($1::uuid,$2::uuid,'TEST-Foreign') returning id`, [foreign, SHOP_B]);
    const gone = await ownStock('TEST-Gone');
    await h.all('update medicines set is_deleted=true where id=$1::uuid', [gone.medicineId]);
    const before = await counts(SHOP_A);
    for (const medicineId of [foreign, gone.medicineId, '00000000-0000-4000-8000-00000000beef']) {
      const input = call({ medicines: [], batches: [batch(2, null, { medicine_id: medicineId })] });
      expect(await refusalCode(() => upload(input)), medicineId).toBe('P0002');
    }
    expect(await counts(SHOP_A)).toEqual(before);
  });

  // ───────────────────────────────── 7. the phone's side

  it('reaches a signed-in phone parents first: medicines, then batches, then stock', async () => {
    const lines = Array.from({ length: 40 }, (_, index) => index + 2);
    const start = await h.one<{ at: string }>('select clock_timestamp()::text as at');
    await upload(call({
      lines: lines.length,
      medicines: lines.map((line) => medicine(line, `TEST-Pull ${line}`)),
      batches: lines.map((line) => batch(line, line, { batch_no: `PULL-${line}` })),
    }));

    // <= and not <: this Postgres reads its clock in whole milliseconds.
    expect(await h.one(
      `select (select max(server_changed_at) from medicines where shop_id=$1::uuid and name like 'TEST-Pull %')
                <= min(b.server_changed_at) as medicines_first,
              max(b.server_changed_at) <= min(mv.server_changed_at) as stock_last
         from batches b join inventory_movements mv on mv.batch_id=b.id
        where b.shop_id=$1::uuid and b.batch_no like 'PULL-%'`,
      [SHOP_A],
    )).toEqual({ medicines_first: true, stock_last: true });

    const pulled = await h.as('service_role', null, () => h.all<{ table_name: string; n: number }>(
      `select table_name, count(*)::int as n
         from sync_pull_changes_b2($1::uuid,$2::uuid,null,null,null,5000)
        where updated_at>=$3::timestamptz group by 1 order by 1`,
      [SHOP_A, OWNER_A, start.at],
    ));
    expect(pulled).toEqual([
      { table_name: 'audit_logs', n: 1 },
      { table_name: 'batches', n: 40 },
      { table_name: 'inventory_imports', n: 1 },
      { table_name: 'inventory_movements', n: 40 },
      { table_name: 'medicines', n: 40 },
    ]);
  });

  it('stamps everything it added at its very end, however long the part took', async () => {
    // The pull holds back rows younger than two seconds, because a row stamped
    // in a transaction that has not committed yet is invisible to it. A part
    // that stamped its first medicine three seconds before it committed would
    // let a phone's cursor pass that medicine for good. So the stock lines are
    // made slow here, and every stamp must still sit after the slow work.
    await h.exec('begin');
    try {
      await h.exec(`
        create function m51_slow_stock() returns trigger language plpgsql as $slow$
          begin perform pg_sleep(0.05); return new; end $slow$;
        create trigger m51_slow_stock after insert on inventory_movements
          for each row execute function m51_slow_stock();`);
      const lines = Array.from({ length: 12 }, (_, index) => index + 2);
      const started = await h.one<{ at: string }>('select clock_timestamp()::text as at');
      await upload(call({
        lines: lines.length,
        medicines: lines.map((line) => medicine(line, `TEST-Slow ${line}`)),
        // One batch without stock: it has no stock line to re-stamp it.
        batches: lines.map((line) => batch(line, line, { batch_no: `SLOW-${line}`, stock: line === 2 ? 0 : 5 })),
      }));
      const spread = await h.one<{ waited: number; spread: number }>(
        `with stamped as (
           select server_changed_at as at from medicines where shop_id=$1::uuid and name like 'TEST-Slow %'
           union all select server_changed_at from batches where shop_id=$1::uuid and batch_no like 'SLOW-%'
           union all select mv.server_changed_at from inventory_movements mv
             join batches b on b.id=mv.batch_id where b.shop_id=$1::uuid and b.batch_no like 'SLOW-%'
         )
         select extract(epoch from min(at)-$2::timestamptz)::float8 as waited,
                extract(epoch from max(at)-min(at))::float8 as spread from stamped`,
        [SHOP_A, started.at],
      );
      expect(spread.waited).toBeGreaterThan(0.5);
      expect(spread.spread).toBeLessThan(0.2);
    } finally {
      await h.exec('rollback');
    }
  });

  it('leaves rows the shop can work on: the owner corrects the price and the stock from the app', async () => {
    await upload(call({
      medicines: [medicine(1, 'TEST-Workable')], batches: [batch(2, 1, { batch_no: 'WORK-1', stock: 9, sale_price: 0 })],
    }));
    const { row } = await h.one<{ row: Record<string, unknown> }>(
      `select to_jsonb(b.*)-'server_changed_at' as row from batches b where batch_no='WORK-1'`,
    );
    const later = new Date(Date.now() + 1000).toISOString();
    expect(await applyRow(h, {
      table: 'batches', op: 'update', shopId: SHOP_A, callerUserId: OWNER_A,
      row: { ...row, sale_price: 350, expiry_date: '2029-01-31', updated_at: later },
    })).toMatchObject({ ok: true });
    expect(await applyRow(h, {
      table: 'inventory_movements', shopId: SHOP_A, callerUserId: OWNER_A,
      row: {
        id: randomUUID(), shop_id: SHOP_A, batch_id: row.id, change_qty: -3, reason: 'adjustment',
        ref_id: null, created_by: OWNER_A, created_at: later, updated_at: later, is_deleted: false,
      },
    })).toMatchObject({ ok: true });
    expect(await h.one(
      `select stock, sale_price::int as sell, expiry_date::text as expiry from batches where batch_no='WORK-1'`,
    )).toEqual({ stock: 6, sell: 350, expiry: '2029-01-31' });
  });

  // The way back in the migration's header and in ROLLBACK.md.
  it('can be found again as a whole, without its movements and after the pharmacy edited a row', async () => {
    const { import_id: importId } = await upload(call({
      lines: 2,
      medicines: [medicine(1, 'TEST-Found 1'), medicine(2, 'TEST-Found 2')],
      batches: [batch(2, 1, { batch_no: 'FOUND-1', stock: 0 }), batch(3, 2, { batch_no: 'FOUND-2' })],
    }));
    await upload(call());
    const { row } = await h.one<{ row: Record<string, unknown> }>(
      `select to_jsonb(b.*)-'server_changed_at' as row from batches b where batch_no='FOUND-1'`,
    );
    expect(await applyRow(h, {
      table: 'batches', op: 'update', shopId: SHOP_A, callerUserId: OWNER_A,
      row: {
        ...row, sale_price: 350, created_at: new Date(String(row.created_at)).toISOString(),
        updated_at: new Date(Date.now() + 1000).toISOString(),
      },
    })).toMatchObject({ ok: true });

    const found = await h.all<{ what: string }>(
      `with upload as (
         select shop_id, date_trunc('milliseconds', created_at) as at from inventory_imports
          where id=$1::uuid and file_fingerprint like 'admin:%'
       )
       select m.name as what from upload u join medicines m
           on m.shop_id=u.shop_id and date_trunc('milliseconds', m.created_at)=u.at
       union all
       select b.batch_no from upload u join batches b
           on b.shop_id=u.shop_id and date_trunc('milliseconds', b.created_at)=u.at
       order by 1`,
      [importId],
    );
    expect(found.map(({ what }) => what)).toEqual(['FOUND-1', 'FOUND-2', 'TEST-Found 1', 'TEST-Found 2']);
  });
});

describe('migration 51 on the hosted default privileges', () => {
  let h: Harness;
  const CONTROL = 'public.m51_default_privilege_control';

  beforeAll(async () => {
    h = await createBareHarness();
    // Hosted Supabase gives every new public table to the API roles and to
    // service_role by default, and PostgreSQL gives every new function to
    // PUBLIC. Simulated here with stand-ins for the two tables the record
    // points at; the function bodies are measured on the real chain above.
    await h.exec('alter default privileges in schema public grant all on tables to anon, authenticated, service_role');
    await h.exec(`create table ${CONTROL} (id int primary key);
      create function public.m51_default_execute_control() returns int language sql as 'select 1';
      create table public.shops (id uuid primary key);
      create table public.inventory_imports (id uuid primary key);
      set check_function_bodies = off;`);
    await h.exec(migrationSql(M51));
  }, 60_000);
  afterAll(async () => { await h?.close(); });

  it('the controls prove the defaults are live, so the checks below are not vacuous', async () => {
    for (const role of ['anon', 'authenticated', 'service_role']) {
      expect(await heldTablePrivileges(h, role, CONTROL), role).toEqual(TABLE_PRIVILEGES);
      expect(await canExecute(h, role, 'public.m51_default_execute_control()'), role).toBe(true);
    }
  });

  it('keeps none of them beyond what the panel needs', async () => {
    for (const role of ['anon', 'authenticated']) {
      expect(await heldTablePrivileges(h, role, TABLE), role).toEqual([]);
      for (const signature of [CONTEXT_SIGNATURE, UPLOAD_SIGNATURE, ...INTERNAL_SIGNATURES]) {
        expect(await canExecute(h, role, signature), `${role} ${signature}`).toBe(false);
      }
    }
    expect(await heldTablePrivileges(h, 'service_role', TABLE)).toEqual(['SELECT']);
    expect(await insertableColumns(h, 'service_role')).toEqual(INSERTABLE);
    for (const signature of INTERNAL_SIGNATURES) {
      expect(await canExecute(h, 'service_role', signature), signature).toBe(false);
    }
  });

  it('a second apply fails loudly instead of skipping the table, and changes nothing', async () => {
    let code: string | null = null;
    try {
      await h.exec(migrationSql(M51));
    } catch (error) {
      code = sqlState(error);
    } finally {
      // The migration's own `begin` is left aborted by the failure.
      await h.exec('rollback');
    }
    expect(code).toBe('42P07');
    expect(await heldTablePrivileges(h, 'service_role', TABLE)).toEqual(['SELECT']);
  });
});
