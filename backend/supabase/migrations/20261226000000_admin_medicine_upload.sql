-- Migration 51 (founder 2026-12-26, "দোকানদারের কোন বোতাম চাপতে হবে না। এডমিন
-- চাইলেই করে দিতে পারবে এবং সব ঔষোধ ইনভেন্টরিতে যুক্ত হয়ে যাবে।"): the team adds a
-- pharmacy's medicines from the admin panel.
--
-- The marketing team visits a pharmacy, writes its medicines and stock into a
-- sheet, and the panel puts them into that pharmacy's inventory. The owner
-- presses nothing. This is the FIRST path by which the panel writes a shop's own
-- rows; docs/plans/admin-support-runbook.md said none existed, by design. The
-- founder reversed that for this one job, so the door is kept narrow:
--
--   - service_role still holds no privilege on medicines, batches or
--     inventory_movements. admin_upload_medicines is the only door, and it only
--     ever ADDS: it never changes or removes a medicine, a price or a stock the
--     pharmacy already has.
--   - Row for row it is the owner's own CSV import (apps/mobile
--     db/inventoryImport.ts): a batch opens at zero and its stock arrives as one
--     csv_import movement, so stock stays the sum of its movements, and every
--     phone in use already understands the rows.
--   - It is all or nothing for one part (at most 500 lines), and the same part
--     sent twice adds nothing: the header's (shop, fingerprint) key is the lock.
--   - It refuses, as an answer and before any write, a pharmacy that is gone,
--     that its plan made read-only (the rule phones get as MU035), or that has
--     no live owner.
--
-- WHOSE NAME. inventory_movements, inventory_imports and audit_logs each need a
-- person of the shop, so the rows are filed under the pharmacy's oldest live
-- owner. They do not claim that owner did it: the shop's own log line says
-- inventory_team_upload from admin_panel, and names no panel account because it
-- syncs to the shop's phones. The admin who did it is in
-- admin_medicine_uploads, and in admin_audit_log, which the panel writes.
--
-- WHY A RECORD TABLE. The founder's rule is that the FIRST sheet of a pharmacy
-- is only checked when it holds mistakes, and from the second on nothing stops
-- it. A row with no import_id is a sheet that was checked and not added; a row
-- with one is a part that was added. Only this function can write import_id:
-- the panel's insert is granted on the other four columns.
--
-- ORDER. The pull pages by server_changed_at and holds back rows younger than two
-- seconds (migration 44), because a row stamped inside a transaction that has
-- not committed yet is invisible to it. A part can take longer than that, so
-- the last thing it does is to stamp what it added again: medicines, then
-- batches, then movements. A phone that is already signed in therefore misses
-- nothing, and meets a medicine, then its batch, then its stock.
--
-- Rollback class B: one table and four functions; no existing table, function,
-- trigger, policy or row changes. Way back: drop the four functions, then
-- public.admin_medicine_uploads. Medicines already added stay, as ordinary
-- inventory. What one upload added are the pharmacy's medicines and batches whose
-- created_at is, to the millisecond, that of its inventory_imports row with a
-- file_fingerprint beginning 'admin:'. Not by its movements, because a batch
-- without stock has none; and to the millisecond, because a phone that edits a
-- row may send its created_at back without the rest.
--
-- DEV first; PROD with the founder's approval of this step (CLAUDE.md 16).

begin;

-- The two foreign keys lock shops and inventory_imports for a moment. When a
-- long write holds one of them, give up instead of queueing every phone behind.
set local lock_timeout = '5s';

create table public.admin_medicine_uploads (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null
    constraint admin_medicine_uploads_shop_id_fkey
      references public.shops (id) on delete cascade,
  -- The acting admin's sign-in name, by the panel's own rule for one (see
  -- admin_accounts.created_by, migration 50). No foreign key: a super_admin
  -- lives in the server environment and has no row to point at.
  uploaded_by text not null
    constraint admin_medicine_uploads_uploaded_by_check
      check (uploaded_by ~ '^\S{1,64}$'),
  file_sha256 text not null
    constraint admin_medicine_uploads_file_sha256_check
      check (file_sha256 ~ '^[0-9a-f]{64}$'),
  line_count integer not null
    constraint admin_medicine_uploads_line_count_check
      check (line_count between 1 and 5000),
  import_id uuid null
    constraint admin_medicine_uploads_import_id_key unique
    constraint admin_medicine_uploads_import_id_fkey
      references public.inventory_imports (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index admin_medicine_uploads_shop_idx on public.admin_medicine_uploads (shop_id);

alter table public.admin_medicine_uploads enable row level security;

revoke all on table public.admin_medicine_uploads from public, anon, authenticated, service_role;
grant select on table public.admin_medicine_uploads to service_role;
grant insert (shop_id, uploaded_by, file_sha256, line_count)
  on table public.admin_medicine_uploads to service_role;

comment on table public.admin_medicine_uploads is
  'Every medicine sheet the team sent to a pharmacy from the admin panel, by whom and when: import_id is null for a sheet that was only checked, and names the inventory import for a part that was added.';

-- One product, however it is typed: name, generic, company and form. No SET
-- search_path, on purpose: it only calls built-ins, which nothing in public can
-- shadow, and without it the planner reads it inline over a whole inventory.
create function public.admin_medicine_key(
  p_name text, p_generic text, p_manufacturer text, p_type text
) returns text language sql immutable as $fn$
  select lower(btrim(coalesce(p_name, ''))) || chr(31) || lower(btrim(coalesce(p_generic, ''))) || chr(31)
    || lower(btrim(coalesce(p_manufacturer, ''))) || chr(31) || coalesce(p_type, '')
$fn$;

-- Why this pharmacy cannot take an upload now, or null when it can.
create function public.admin_medicine_upload_refusal(p_shop_id uuid)
returns text language sql stable security definer set search_path = public, pg_temp as $fn$
  select case
    when s.id is null or s.is_deleted or s.archived_at is not null then 'shop_unavailable'
    -- The rule every phone write passes (sync_apply_row, MU035).
    when s.commercial_status = 'read_only' or not b4_shop_write_permitted(s.id) then 'read_only'
    when not exists (
      select 1 from users u where u.shop_id = s.id and b2_user_is_owner(u.id)
    ) then 'no_owner'
  end
  from (select p_shop_id as id) wanted left join shops s on s.id = wanted.id
$fn$;

-- What the panel needs before it reads a sheet. One jsonb value, because a
-- plain read of medicines stops at PostgREST's row limit (and service_role may
-- not read that table directly).
create function public.admin_medicine_upload_context(
  p_shop_id uuid, p_with_inventory boolean default false
) returns jsonb language sql stable security definer set search_path = public, pg_temp as $fn$
  select jsonb_build_object(
    'shop_name', (select s.name from shops s where s.id = p_shop_id),
    'refusal', admin_medicine_upload_refusal(p_shop_id),
    'checked_before', exists (select 1 from admin_medicine_uploads a where a.shop_id = p_shop_id),
    'medicine_count', (
      select count(*) from medicines m where m.shop_id = p_shop_id and not m.is_deleted
    ),
    'medicines', case when p_with_inventory then (
      select coalesce(jsonb_agg(
               jsonb_build_array(m.id, m.name, m.generic, m.manufacturer, m.type)
               order by m.created_at, m.id
             ), '[]'::jsonb)
        from medicines m where m.shop_id = p_shop_id and not m.is_deleted
    ) end
  )
$fn$;

-- Adds one part of a sheet. p_medicines defines, by number, the medicines this
-- part needs that the pharmacy did not have; each row of p_batches names either
-- one of those numbers or a medicine the pharmacy has. The numbers below
-- (200 characters, 1,000,000 units, 100,000,000 paisa) are the app's own limits
-- (apps/mobile domain/stockLimits.ts).
create function public.admin_upload_medicines(
  p_shop_id uuid,
  p_uploaded_by text,
  p_file_sha256 text,
  p_part integer,
  p_line_count integer,
  p_medicines jsonb,
  p_batches jsonb
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_now constant timestamptz := now();
  v_fingerprint text;
  v_refusal text;
  v_owner uuid;
  v_import uuid;
  v_numbers integer[];
  v_rows jsonb;
  v_medicines_added uuid[];
  v_batches_added uuid[];
  v_already_there jsonb;
begin
  if p_uploaded_by is null or p_uploaded_by !~ '^\S{1,64}$' then
    raise exception 'medicine upload: the admin is required' using errcode = '22023';
  end if;
  if p_file_sha256 is null or p_file_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'medicine upload: the file fingerprint must be 64 hex characters' using errcode = '22023';
  end if;
  if p_part is null or p_part < 1 or p_line_count is null or p_line_count not between 1 and 1000 then
    raise exception 'medicine upload: the part and its line count are required' using errcode = '22023';
  end if;
  if p_medicines is null or jsonb_typeof(p_medicines) <> 'array'
     or p_batches is null or jsonb_typeof(p_batches) <> 'array' then
    raise exception 'medicine upload: medicines and batches must be lists' using errcode = '22023';
  end if;
  if jsonb_array_length(p_medicines) > 500 or jsonb_array_length(p_batches) not between 1 and 500 then
    raise exception 'medicine upload: one part holds 1 to 500 batches' using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct m.n) filter (where m.n is not null), '{}') into v_numbers
    from jsonb_to_recordset(p_medicines) as m(n integer);
  if cardinality(v_numbers) <> jsonb_array_length(p_medicines) or exists (
    select 1
      from jsonb_to_recordset(p_medicines) as m(
        name text, generic text, manufacturer text, type text, unit text, threshold integer, barcode text)
     where char_length(btrim(coalesce(m.name, ''))) not between 1 and 200
        or char_length(btrim(coalesce(m.unit, ''))) not between 1 and 200
        or char_length(m.generic) > 200 or char_length(m.manufacturer) > 200 or char_length(m.barcode) > 200
        or m.type not in ('tablet', 'capsule', 'syrup', 'suspension', 'injection',
                          'insulin', 'powder', 'drops', 'cream', 'inhaler')
        or m.threshold not between 0 and 1000000
  ) then
    raise exception 'medicine upload: a medicine is incomplete or out of range' using errcode = '22023';
  end if;
  if exists (
    select 1
      from jsonb_to_recordset(p_batches) as b(
        line integer, medicine integer, medicine_id uuid, batch_no text,
        stock integer, purchase_price bigint, sale_price bigint)
     where b.line is null or b.line < 1
        or (b.medicine is null) = (b.medicine_id is null)
        -- The null test is needed: `null <> all ('{}')` is true.
        or (b.medicine is not null and b.medicine <> all (v_numbers))
        or char_length(btrim(coalesce(b.batch_no, ''))) not between 1 and 200
        or coalesce(b.stock, -1) not between 0 and 1000000
        or coalesce(b.purchase_price, -1) not between 0 and 100000000
        or coalesce(b.sale_price, -1) not between 0 and 100000000
  ) then
    raise exception 'medicine upload: a batch is incomplete or out of range' using errcode = '22023';
  end if;

  -- One upload at a time for one pharmacy. NO KEY UPDATE lets its phones go on
  -- inserting meanwhile: their foreign keys to this row need only KEY SHARE.
  perform 1 from shops s where s.id = p_shop_id for no key update;
  v_refusal := admin_medicine_upload_refusal(p_shop_id);
  if v_refusal is not null then
    return jsonb_build_object('status', v_refusal);
  end if;

  v_fingerprint := format('admin:%s:%s', p_file_sha256, p_part);
  select i.id into v_import from inventory_imports i
   where i.shop_id = p_shop_id and i.file_fingerprint = v_fingerprint;
  if found then
    return jsonb_build_object('status', 'already_added', 'import_id', v_import);
  end if;
  v_import := gen_random_uuid();
  select u.id into v_owner from users u
   where u.shop_id = p_shop_id and b2_user_is_owner(u.id)
   order by u.created_at, u.id limit 1;

  -- The medicines the pharmacy does not have. One it already has under exactly
  -- this name, generic, company and form is joined, not made twice: an earlier
  -- part of the same sheet made it, or a phone did a moment ago.
  with added as (
    insert into medicines (
      id, shop_id, name, generic, manufacturer, type, unit_of_measure,
      threshold, low_stock_threshold_override, barcode, created_at, updated_at
    )
    select gen_random_uuid(), p_shop_id, btrim(wanted.name), nullif(btrim(wanted.generic), ''),
           nullif(btrim(wanted.manufacturer), ''), wanted.type, btrim(wanted.unit),
           -- As the app's own import: 10 when the sheet gives no level, and then
           -- no override, so the shop's default level stays in charge.
           coalesce(wanted.threshold, 10), wanted.threshold, nullif(btrim(wanted.barcode), ''), v_now, v_now
      from (
        select distinct on (admin_medicine_key(m.name, m.generic, m.manufacturer, m.type))
               m.*, admin_medicine_key(m.name, m.generic, m.manufacturer, m.type) as key
          from jsonb_to_recordset(p_medicines) as m(
            n integer, name text, generic text, manufacturer text, type text,
            unit text, threshold integer, barcode text)
         order by admin_medicine_key(m.name, m.generic, m.manufacturer, m.type), m.n
      ) wanted
     where not exists (
       select 1 from medicines live
        where live.shop_id = p_shop_id and not live.is_deleted
          and admin_medicine_key(live.name, live.generic, live.manufacturer, live.type) = wanted.key
     )
    returning id
  )
  select coalesce(array_agg(added.id), '{}') into v_medicines_added from added;

  -- Every batch with the medicine it belongs to (the oldest, if the pharmacy
  -- holds the same one twice) and the id it will have if it is added.
  select jsonb_agg(jsonb_build_object(
           'id', gen_random_uuid(), 'line', b.line, 'medicine_id', coalesce(b.medicine_id, named.id),
           'batch_no', btrim(b.batch_no), 'expiry_date', b.expiry_date, 'stock', b.stock,
           'purchase_price', b.purchase_price, 'sale_price', b.sale_price
         ) order by b.line)
    into v_rows
    from jsonb_to_recordset(p_batches) as b(
      line integer, medicine integer, medicine_id uuid, batch_no text, expiry_date date,
      stock integer, purchase_price bigint, sale_price bigint)
    left join (
      select distinct on (m.n) m.n, live.id
        from jsonb_to_recordset(p_medicines) as m(
          n integer, name text, generic text, manufacturer text, type text)
        join medicines live
          on live.shop_id = p_shop_id and not live.is_deleted
         and admin_medicine_key(live.name, live.generic, live.manufacturer, live.type)
           = admin_medicine_key(m.name, m.generic, m.manufacturer, m.type)
       order by m.n, live.created_at, live.id
    ) named on named.n = b.medicine;
  if exists (
    select 1 from jsonb_to_recordset(v_rows) as r(medicine_id uuid)
     where not exists (
       select 1 from medicines live
        where live.id = r.medicine_id and live.shop_id = p_shop_id and not live.is_deleted
     )
  ) then
    raise exception 'medicine upload: a named medicine is not in this pharmacy' using errcode = 'P0002';
  end if;

  -- A batch number the medicine already has, archived ones included, is left
  -- exactly as it is: its stock was counted when it was first added.
  with added as (
    insert into batches (
      id, shop_id, medicine_id, batch_no, expiry_date, stock, purchase_price, sale_price, created_at, updated_at
    )
    select r.id, p_shop_id, r.medicine_id, r.batch_no, r.expiry_date, 0,
           r.purchase_price, r.sale_price, v_now, v_now
      from jsonb_to_recordset(v_rows) as r(
        id uuid, line integer, medicine_id uuid, batch_no text, expiry_date date,
        purchase_price bigint, sale_price bigint)
     where not exists (
       select 1 from batches held
        where held.shop_id = p_shop_id and held.medicine_id = r.medicine_id
          and lower(btrim(held.batch_no)) = lower(r.batch_no)
     )
     order by r.line
    on conflict (shop_id, medicine_id, batch_no) do nothing
    returning id
  )
  select coalesce(array_agg(added.id), '{}') into v_batches_added from added;

  select coalesce(jsonb_agg(r.line order by r.line), '[]'::jsonb) into v_already_there
    from jsonb_to_recordset(v_rows) as r(id uuid, line integer)
   where r.id <> all (v_batches_added);
  if cardinality(v_batches_added) = 0 then
    return jsonb_build_object('status', 'added', 'import_id', null,
      'medicines_added', 0, 'batches_added', 0, 'already_there', v_already_there);
  end if;

  insert into inventory_movements (
    id, shop_id, batch_id, change_qty, reason, ref_id, created_by, created_at, updated_at
  )
  select gen_random_uuid(), p_shop_id, r.id, r.stock, 'csv_import', v_import, v_owner, v_now, v_now
    from jsonb_to_recordset(v_rows) as r(id uuid, line integer, stock integer)
   where r.stock > 0 and r.id = any (v_batches_added)
   order by r.line;

  -- These change nothing but the stamp, parents first: see ORDER in the header.
  update medicines set updated_at = updated_at where id = any (v_medicines_added);
  update batches set updated_at = updated_at where id = any (v_batches_added);
  update inventory_movements set updated_at = updated_at where batch_id = any (v_batches_added);

  insert into inventory_imports (
    id, shop_id, file_fingerprint, row_count, status, created_by, created_at, updated_at
  ) values (v_import, p_shop_id, v_fingerprint, p_line_count, 'committed', v_owner, v_now, v_now);
  insert into audit_logs (id, shop_id, actor_id, action, target, meta, created_at, updated_at)
  values (
    gen_random_uuid(), p_shop_id, v_owner, 'inventory_team_upload', v_import::text,
    jsonb_build_object('source', 'admin_panel', 'lines', p_line_count,
      'medicinesAdded', cardinality(v_medicines_added),
      'batchesAdded', cardinality(v_batches_added))::text,
    v_now, v_now
  );
  insert into admin_medicine_uploads (shop_id, uploaded_by, file_sha256, line_count, import_id)
  values (p_shop_id, p_uploaded_by, p_file_sha256, p_line_count, v_import);

  return jsonb_build_object('status', 'added', 'import_id', v_import,
    'medicines_added', cardinality(v_medicines_added), 'batches_added', cardinality(v_batches_added),
    'already_there', v_already_there);
end
$fn$;

revoke execute on function public.admin_medicine_key(text, text, text, text)
  from public, anon, authenticated, service_role;
revoke execute on function public.admin_medicine_upload_refusal(uuid)
  from public, anon, authenticated, service_role;
revoke execute on function public.admin_medicine_upload_context(uuid, boolean)
  from public, anon, authenticated;
revoke execute on function public.admin_upload_medicines(uuid, text, text, integer, integer, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.admin_medicine_upload_context(uuid, boolean) to service_role;
grant execute on function public.admin_upload_medicines(uuid, text, text, integer, integer, jsonb, jsonb)
  to service_role;

commit;
