-- Migration 48 (founder 2026-12-01, "২ গ করো"): Staff never set a sale price
-- below the shelf, on any path.
--
-- Decision খ (2026-11-30) was enforced only on the supplier-less opening-stock
-- operation (migration 46). The device run of 2026-12-01 found a Staff member
-- adding a batch at ৳1 under a ৳2 medicine through "Add stock to existing
-- medicine" (two ordinary rows: batches + a purchase movement), and a batch
-- edit can lower a price too. The founder chose to close every path ("গ").
--
-- Every batches row, pushed alone or inside an operation, is applied through
-- sync_apply_row's chain, after the shop and plan checks, in
-- sync_apply_row_pre_b4. This migration puts a wrapper there (the outer
-- sync_apply_row is pinned by the role-credit migration's re-apply guard; this
-- link is not pinned by anything). For a non-Owner, insert or update only:
--   - a NEW batch (its id not yet stored) may not be priced below the
--     medicine's current price — exactly migration 46's definition: the highest
--     sale price among its live batches with stock, else its newest live
--     batch's price, else no floor;
--   - a STORED batch may keep or raise its sale price, never lower it.
-- The phone always sends the whole row, so an edit of something else (the
-- expiry, say) carries the price the phone last saw. The stored-batch rule
-- therefore applies only to a row NEWER than the stored one — a row the
-- unchanged last-write-wins apply would actually write. An older row changes
-- nothing there and is not refused here; a replay (same updated_at) passes, so
-- retries stay idempotent. A row with no numeric sale_price is not a price
-- change. The Owner is never limited. Archive (delete) is not a price change.
--
-- No table, column, trigger or constraint change. The renamed original keeps
-- its body; it is denied to every API role, service_role included (E4
-- no-bypass), and the new sync_apply_row_pre_b4 keeps the old ACL
-- (service_role only). Rollback class B: drop the new sync_apply_row_pre_b4,
-- rename sync_apply_row_pre_staff_price back, grant it to service_role again.
--
-- DEV first; PROD only with the founder's separate approval (CLAUDE.md 16).

-- Fail closed before any rename: the link must be the B4 body this migration
-- was written against (CRLF-normalised fingerprint), or this migration's own
-- state on a re-apply.
do $staff_price_guard$
declare
  v_original constant text := '0306ba8ad2ae77fcb4a27a330ef5b6af';
  v_renamed regprocedure := to_regprocedure('public.sync_apply_row_pre_staff_price(text,text,jsonb,uuid,uuid,text)');
  v_target regprocedure;
  v_actual record;
begin
  v_target := coalesce(v_renamed, to_regprocedure('public.sync_apply_row_pre_b4(text,text,jsonb,uuid,uuid,text)'));
  if v_target is null then
    raise exception 'staff price floor: sync_apply_row_pre_b4 is missing';
  end if;
  select md5(replace(p.prosrc, chr(13)||chr(10), chr(10))) source_md5,
    pg_get_userbyid(p.proowner) owner, p.prosecdef, p.proconfig
    into v_actual from pg_proc p where p.oid = v_target;
  if v_actual.owner <> 'postgres' or not v_actual.prosecdef
     or v_actual.proconfig is distinct from array['search_path=public']::text[] then
    raise exception 'staff price floor: owner or security settings changed';
  end if;
  if v_actual.source_md5 <> v_original then
    raise exception 'staff price floor: unknown body % (expected the B4 link)', v_actual.source_md5;
  end if;
  if v_renamed is null then
    alter function public.sync_apply_row_pre_b4(text,text,jsonb,uuid,uuid,text)
      rename to sync_apply_row_pre_staff_price;
  end if;
end
$staff_price_guard$;

create or replace function public.sync_apply_row_pre_b4(
  p_table text, p_op text, p_row jsonb,
  p_caller_shop_id uuid, p_caller_user_id uuid, p_device_id text
) returns text
language plpgsql security definer set search_path = public as $staff_price$
declare
  v_price bigint;
  v_stored_price bigint;
  v_stored_updated timestamptz;
  v_floor bigint;
begin
  -- Decision খ everywhere: a non-Owner never sets a price below the shelf.
  if p_table = 'batches' and p_op in ('insert', 'update')
     and jsonb_typeof(p_row->'sale_price') = 'number'
     and not b2_user_is_owner(p_caller_user_id) then
    v_price := (p_row->>'sale_price')::bigint;
    select b.sale_price, b.updated_at into v_stored_price, v_stored_updated from batches b
      where b.id = (p_row->>'id')::uuid and b.shop_id = p_caller_shop_id;
    if found then
      if v_price < v_stored_price
         and (p_row->>'updated_at')::timestamptz > v_stored_updated then
        raise exception 'staff cannot lower a sale price (% below %)', v_price, v_stored_price
          using errcode = 'MU024';
      end if;
    else
      v_floor := coalesce(
        (select max(b.sale_price) from batches b
          where b.shop_id = p_caller_shop_id and b.medicine_id = (p_row->>'medicine_id')::uuid
            and not b.is_deleted and b.stock > 0),
        (select b.sale_price from batches b
          where b.shop_id = p_caller_shop_id and b.medicine_id = (p_row->>'medicine_id')::uuid
            and not b.is_deleted
          order by b.created_at desc, b.id desc limit 1));
      if v_floor is not null and v_price < v_floor then
        raise exception 'staff batch sale price % is below the current price %', v_price, v_floor
          using errcode = 'MU024';
      end if;
    end if;
  end if;
  return public.sync_apply_row_pre_staff_price(
    p_table, p_op, p_row, p_caller_shop_id, p_caller_user_id, p_device_id
  );
end
$staff_price$;

revoke all on function public.sync_apply_row_pre_staff_price(text,text,jsonb,uuid,uuid,text)
  from public, anon, authenticated, service_role;
revoke all on function public.sync_apply_row_pre_b4(text,text,jsonb,uuid,uuid,text)
  from public, anon, authenticated;
grant execute on function public.sync_apply_row_pre_b4(text,text,jsonb,uuid,uuid,text)
  to service_role;
