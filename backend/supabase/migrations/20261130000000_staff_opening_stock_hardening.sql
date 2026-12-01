-- Migration 46: hardens migration 45's staff opening stock (review of
-- 2026-11-28; founder: "১. করো", and decision খ: staff may add stock to an
-- EXISTING medicine, but never below that medicine's current sale price).
--
-- Migration 45 lets a staff member holding the explicit inventory_add grant
-- send the one-row opening-stock inventory_import graph. The review found what
-- that graph could still carry; each is now refused, and the whole operation
-- writes nothing:
--   * an audit or movement id that already exists — the row would be skipped
--     by `on conflict do nothing`, leaving stock with no audit trail;
--   * a created_at/updated_at more than an hour ahead of the server — under
--     last-write-wins it would beat every later Owner edit of that medicine or
--     batch (its price, its threshold) until that time passed;
--   * a quantity over 1,000,000, a price over 100,000,000 paisa (৳10,00,000)
--     or a threshold over 1,000,000 — the same limits the app enforces
--     (apps/mobile/domain/stockLimits.ts);
--   * a row arriving already soft-deleted (deleted_at / deleted_by set);
--   * on an EXISTING medicine, a sale price below its current price (খ).
--     Price lives on the batch, so "current" is the highest sale price of the
--     medicine's live batches that still hold stock — never undercut stock on
--     the shelf — or, when all are sold out, the newest live batch's price.
--     A medicine with no batch yet has no floor. The Owner is never limited.
--
-- It also closes the W4-05 rule migration 45 missed: the renamed
-- `_pre_staff_opening` functions are reachable only through their wrappers,
-- so service_role loses EXECUTE on them. The wrappers are SECURITY DEFINER and
-- call them as their owner, which this does not touch.
--
-- Only sync_apply_operation's staff branch changes. sync_apply_b2_row (the
-- header gate) is untouched. No table, column, trigger or constraint change.
-- Rollback class B: redeploy migration 45's sync_apply_operation and grant
-- service_role EXECUTE on the two `_pre_staff_opening` functions again.
--
-- DEV first; PROD only with the founder's separate approval (CLAUDE.md 16).

create or replace function sync_apply_operation(
  p_shop_id uuid, p_operation_id uuid, p_operation_kind text,
  p_actor_id uuid, p_device_id text, p_rows jsonb
)
returns text language plpgsql security definer set search_path=public as $fn$
declare
  -- apps/mobile/domain/stockLimits.ts
  c_max_quantity constant integer := 1000000;
  c_max_price constant bigint := 100000000;
  c_max_threshold constant integer := 1000000;
  -- A phone clock may run a little fast; an hour bounds what a fast clock can
  -- win under last-write-wins.
  v_latest constant timestamptz := now() + interval '1 hour';
  v_count integer;
  v_has_medicine boolean;
  v_header jsonb;
  v_medicine jsonb;
  v_batch jsonb;
  v_movement jsonb;
  v_audit jsonb;
  v_medicine_id uuid;
  v_batch_id uuid;
  v_price_floor bigint;
  v_entry record;
  v_result text;
begin
  -- The Owner, every other kind, and a non-Owner WITHOUT inventory_add all
  -- keep the existing dispatcher, which refuses a non-Owner import (MU015).
  if p_operation_kind <> 'inventory_import'
     or b2_user_is_owner(p_actor_id)
     or not exists(
       select 1 from users u join roles r on r.id = u.role_id and r.shop_id = u.shop_id
       where u.id = p_actor_id and u.shop_id = p_shop_id
         and u.is_active and not u.is_deleted and not r.is_deleted)
     or not user_has_permission(p_actor_id, 'inventory_add') then
    return sync_apply_operation_pre_staff_opening(
      p_shop_id, p_operation_id, p_operation_kind, p_actor_id, p_device_id, p_rows);
  end if;

  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'staff opening stock rows must be an array' using errcode = 'MU024';
  end if;
  v_count := jsonb_array_length(p_rows);
  if v_count not in (4, 5) then
    raise exception 'staff opening stock is one row: 4 or 5 sync rows' using errcode = 'MU024';
  end if;
  v_has_medicine := v_count = 5;

  if exists(
    select 1 from jsonb_array_elements(p_rows) e
    where e->'payload' is null
       or jsonb_typeof(e->'payload') <> 'object'
       or coalesce(e->>'rowId', e->>'row_id') is distinct from e->'payload'->>'id'
       or e->'payload'->>'shop_id' is distinct from p_shop_id::text
       or e->>'op' is distinct from 'insert'
       or coalesce((e->'payload'->>'is_deleted')::boolean, false)
  ) then
    raise exception 'invalid or cross-shop staff opening stock row' using errcode = 'MU003';
  end if;

  if exists(
    select 1 from jsonb_array_elements(p_rows) e
    where e->'payload'->>'deleted_at' is not null
       or e->'payload'->>'deleted_by' is not null
       or coalesce((e->'payload'->>'created_at')::timestamptz > v_latest, false)
       or coalesce((e->'payload'->>'updated_at')::timestamptz > v_latest, false)
  ) then
    raise exception 'staff opening stock row is deleted or dated in the future' using errcode = 'MU024';
  end if;

  -- Exact order, no spare slot: header, [medicine], batch, movement, audit.
  if coalesce(p_rows->0->>'tableName', p_rows->0->>'table_name') <> 'inventory_imports'
     or (v_has_medicine and coalesce(p_rows->1->>'tableName', p_rows->1->>'table_name') <> 'medicines')
     or coalesce(p_rows->(v_count - 3)->>'tableName', p_rows->(v_count - 3)->>'table_name') <> 'batches'
     or coalesce(p_rows->(v_count - 2)->>'tableName', p_rows->(v_count - 2)->>'table_name') <> 'inventory_movements'
     or coalesce(p_rows->(v_count - 1)->>'tableName', p_rows->(v_count - 1)->>'table_name') <> 'audit_logs' then
    raise exception 'invalid staff opening stock graph shape' using errcode = 'MU024';
  end if;

  v_header := p_rows->0->'payload';
  if (v_header->>'id')::uuid is distinct from p_operation_id
     or v_header->>'file_fingerprint' is distinct from 'opening:' || p_operation_id::text
     or (v_header->>'row_count')::integer is distinct from 1
     or v_header->>'status' is distinct from 'committed'
     or (v_header->>'created_by')::uuid is distinct from p_actor_id
     or exists(select 1 from inventory_imports where id = p_operation_id) then
    raise exception 'invalid staff opening stock header' using errcode = 'MU024';
  end if;

  v_batch := p_rows->(v_count - 3)->'payload';
  v_batch_id := (v_batch->>'id')::uuid;
  if v_has_medicine then
    v_medicine := p_rows->1->'payload';
    v_medicine_id := (v_medicine->>'id')::uuid;
    if nullif(trim(v_medicine->>'name'), '') is null
       or nullif(trim(v_medicine->>'unit_of_measure'), '') is null
       or v_medicine->>'requires_prescription' not in ('true', 'false')
       or coalesce((v_medicine->>'threshold')::integer, -1) not between 0 and c_max_threshold
       or coalesce((v_medicine->>'low_stock_threshold_override')::integer, 0) not between 0 and c_max_threshold
       or exists(select 1 from medicines where id = v_medicine_id) then
      raise exception 'invalid new medicine in staff opening stock' using errcode = 'MU024';
    end if;
  else
    v_medicine_id := (v_batch->>'medicine_id')::uuid;
    if not exists(select 1 from medicines
        where id = v_medicine_id and shop_id = p_shop_id and not is_deleted) then
      raise exception 'staff opening stock for an unknown medicine' using errcode = 'MU003';
    end if;
    -- Decision খ: never below the price the shelf already charges.
    v_price_floor := coalesce(
      (select max(b.sale_price) from batches b
        where b.shop_id = p_shop_id and b.medicine_id = v_medicine_id
          and not b.is_deleted and b.stock > 0),
      (select b.sale_price from batches b
        where b.shop_id = p_shop_id and b.medicine_id = v_medicine_id and not b.is_deleted
        order by b.created_at desc, b.id desc limit 1));
    if v_price_floor is not null
       and coalesce((v_batch->>'sale_price')::bigint, -1) < v_price_floor then
      raise exception 'staff opening stock sale price % is below the current price %',
        v_batch->>'sale_price', v_price_floor using errcode = 'MU024';
    end if;
  end if;

  if (v_batch->>'medicine_id')::uuid is distinct from v_medicine_id
     or nullif(trim(v_batch->>'batch_no'), '') is null
     or coalesce((v_batch->>'stock')::integer, -1) <> 0
     or coalesce((v_batch->>'purchase_price')::bigint, -1) not between 0 and c_max_price
     or coalesce((v_batch->>'sale_price')::bigint, -1) not between 0 and c_max_price
     or exists(select 1 from batches where id = v_batch_id)
     or exists(select 1 from batches where shop_id = p_shop_id
          and medicine_id = v_medicine_id and batch_no = v_batch->>'batch_no') then
    raise exception 'invalid batch in staff opening stock' using errcode = 'MU024';
  end if;

  v_movement := p_rows->(v_count - 2)->'payload';
  if (v_movement->>'batch_id')::uuid is distinct from v_batch_id
     or v_movement->>'reason' is distinct from 'csv_import'
     or (v_movement->>'ref_id')::uuid is distinct from p_operation_id
     or coalesce((v_movement->>'change_qty')::integer, 0) not between 1 and c_max_quantity
     or (v_movement->>'created_by')::uuid is distinct from p_actor_id
     or exists(select 1 from inventory_movements where id = (v_movement->>'id')::uuid) then
    raise exception 'invalid stock movement in staff opening stock' using errcode = 'MU024';
  end if;

  v_audit := p_rows->(v_count - 1)->'payload';
  if (v_audit->>'actor_id')::uuid is distinct from p_actor_id
     or v_audit->>'action' is distinct from 'inventory_opening_stock_added'
     or v_audit->>'target' is distinct from p_operation_id::text
     or exists(select 1 from audit_logs where id = (v_audit->>'id')::uuid) then
    raise exception 'invalid audit row in staff opening stock' using errcode = 'MU024';
  end if;

  -- One function call is one transaction: any rejected row rolls back the
  -- header, the medicine, the batch, its stock and the audit row together.
  perform set_config('muthoy.staff_opening_stock', p_operation_id::text, true);
  for v_entry in
    select e.value from jsonb_array_elements(p_rows) with ordinality e(value, ord)
    order by e.ord
  loop
    v_result := sync_apply_row(
      coalesce(v_entry.value->>'tableName', v_entry.value->>'table_name'),
      v_entry.value->>'op', v_entry.value->'payload',
      p_shop_id, p_actor_id, p_device_id
    );
    if v_result <> 'applied' then
      raise exception 'staff opening stock row rejected: %', v_result using errcode = 'MU024';
    end if;
  end loop;
  perform set_config('muthoy.staff_opening_stock', '', true);
  return 'applied';
end
$fn$;

revoke execute on function sync_apply_operation(uuid, uuid, text, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function sync_apply_operation(uuid, uuid, text, uuid, text, jsonb)
  to service_role;

-- W4-05: a renamed function is reachable only through its wrapper.
revoke execute on function
  sync_apply_operation_pre_staff_opening(uuid, uuid, text, uuid, text, jsonb),
  sync_apply_b2_row_pre_staff_opening(text, text, jsonb, uuid, uuid, text)
  from public, anon, authenticated, service_role;
