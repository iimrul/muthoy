-- Migration 47 (founder 2026-12-01, "১ অনুমোদন"): a held sale that is resumed
-- and completed reaches the server.
--
-- A draft_complete operation carries the sale AND the draft update whose
-- completed_sale_id points at that sale. The B2 dispatcher applies an
-- operation's rows parent-first, and ranked sale_drafts (35) ahead of sales
-- (40), so the draft row met a sale that did not exist yet: MU003 "cross-shop
-- sale draft reference", the whole operation rolled back, and every resumed
-- held sale stayed on the phone (device run 2026-12-01, INV-…032).
--
-- Rank sale_drafts 42: after sales, the parent it was missing, and still before
-- sale_draft_items (45), its only child. Its other parents (users, customers 10)
-- stay earlier. Nothing else in the function changes, and the patch refuses to
-- run on any body other than the one the chain leaves (md5 below, the same on
-- DEV and PROD).
do $held_sale_order$
declare
  v_function regprocedure := to_regprocedure('public.sync_apply_operation_pre_b3_withdrawal(uuid,uuid,text,uuid,text,jsonb)');
  v_source text;
  v_definition text;
  v_owner text;
  v_definer boolean;
  v_config text[];
  v_old text := 'when ''sale_drafts'' then 35';
  v_new text := 'when ''sale_drafts'' then 42';
  v_after text;
begin
  select replace(p.prosrc, chr(13)||chr(10), chr(10)), pg_get_functiondef(p.oid),
    r.rolname, p.prosecdef, p.proconfig
    into v_source, v_definition, v_owner, v_definer, v_config
    from pg_proc p join pg_roles r on r.oid = p.proowner where p.oid = v_function;
  if not found or md5(v_source) <> '40f892c385ee1beb1f00610dd9c48f44'
     or v_owner <> 'postgres' or not v_definer
     or v_config is distinct from array['search_path=public']::text[] then
    raise exception 'held sale order: unexpected original function';
  end if;
  if (length(v_source) - length(replace(v_source, v_old, ''))) / length(v_old) <> 1
     or position(v_new in v_source) > 0 then
    raise exception 'held sale order: expected exactly one sale_drafts rank';
  end if;
  if v_definition not like 'CREATE OR REPLACE FUNCTION public.sync_apply_operation_pre_b3_withdrawal(%' then
    raise exception 'held sale order: unexpected replacement signature';
  end if;
  -- CREATE OR REPLACE keeps the function's OID, owner and ACL.
  execute replace(replace(v_definition, chr(13)||chr(10), chr(10)), v_old, v_new);
  select replace(p.prosrc, chr(13)||chr(10), chr(10)) into v_after
    from pg_proc p where p.oid = v_function;
  if md5(v_after) <> md5(replace(v_source, v_old, v_new)) then
    raise exception 'held sale order: the patch did not land exactly';
  end if;
end
$held_sale_order$;
