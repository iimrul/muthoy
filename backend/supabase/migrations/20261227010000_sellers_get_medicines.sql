-- 53 · Whoever sells gets the medicines and the batches. Founder, 2026-12-27:
-- "#47 মার্জ করো, বসাও, ঠিক করো", to the plan "whoever sells gets the medicine data
-- on their phone, and the stock page stays hidden as before".
--
-- THE FAULT. An owner can switch "View Stock" off for someone who sells. That
-- person was then no longer sent medicines and batches, but still everything that
-- names them: their own sale lines, the stock movements, promotions and held
-- sales. A phone cannot store a row without the one it names. So on a new phone
-- they could not sign in at all, and a phone in use received nothing more from the
-- first medicine on that it did not know yet.
--
-- THE FIX. Selling is a reason to read both tables, as the rule already said for
-- batch_promotions. Suppliers and purchases stay closed without "View Stock", and
-- changing a medicine or a batch still takes inventory_write. A batch carries its
-- purchase price: a seller's phone now holds it, as every phone with the switch on
-- does.
--
-- No app build and no sync deploy is needed for that. A phone in use sees at its next
-- sync that it may read two more tables, and fetches the shop afresh by itself.
--
-- WHAT THE SELLER SEES. The app's stock page asks for the switch itself, not for the
-- data, and stays hidden. Its low-stock and expiry banners did not ask; they do from
-- the first app build with this change on (apps/mobile/native/notifications.ts).
--
-- The rule stands in two places that must say the same (pgtest/h7-security holds
-- them together): the function the pull asks, and the policies for a direct read.
-- Both change here. Of the function only the two arms and their comment are new.
--
-- STILL OPEN. Someone who does not sell but is sent sales (sale_history, or sales
-- of their own from before) has the same fault with the medicines, batches and
-- customers those sales name. That needs the founder's word: DECISIONS.md, 2026-12-27.

begin;

-- The policies need both tables to themselves for a moment. Rather give up than
-- keep the shops waiting behind a long read.
set local lock_timeout = '5s';

-- Fail closed: the rule and both policies must be the ones this was written
-- against, or this migration's own on a re-apply; all of one kind, not half of each.
do $seller_reads_guard$
declare
  v_known record;
  v_again boolean;
begin
  for v_known in
    with found as (
      select p.proname::text as name, md5(replace(p.prosrc, chr(13) || chr(10), chr(10))) as version,
        r.rolname = 'postgres' and p.prosecdef and p.proconfig is not distinct from array['search_path=public']::text[] as as_made
      from pg_proc p join pg_roles r on r.oid = p.proowner
      where p.oid in (to_regprocedure('public.sync_table_readable(uuid,text)'),
        to_regprocedure('public.sync_table_readable_pre_role_credit(uuid,text)'))
      union all
      select c.relname, replace(pg_get_expr(o.polqual, o.polrelid), 'public.', ''),
        o.polcmd = 'r' and not o.polpermissive and o.polroles = '{0}'::oid[] and c.relrowsecurity
      from pg_policy o join pg_class c on c.oid = o.polrelid
      where o.polname = 'muthoy_read' and o.polrelid in (to_regclass('public.medicines'), to_regclass('public.batches'))
    )
    select known.*, found.version, found.as_made from (values
      (1, 'sync_table_readable_pre_role_credit', '0f4e1050a7ee7eae989d510998d72302', '423a6f10a762561ad37bd894419267c8'),
      (2, 'sync_table_readable', 'dc0103dd2929e4e71651e5062cf2c73e', 'dc0103dd2929e4e71651e5062cf2c73e'),
      (3, 'medicines',
        '(auth_has_permission(''inventory_view''::text) OR auth_has_permission(''inventory_write''::text))',
        '(auth_has_permission(''inventory_view''::text) OR auth_has_permission(''inventory_write''::text) OR auth_has_permission(''sales''::text))'),
      (4, 'batches',
        '(auth_has_permission(''inventory_view''::text) OR auth_has_permission(''inventory_write''::text))',
        '(auth_has_permission(''inventory_view''::text) OR auth_has_permission(''inventory_write''::text) OR auth_has_permission(''sales''::text))')
    ) known(place, name, first_time, again) left join found using (name)
    order by known.place
  loop
    if v_known.as_made is not true then
      raise exception 'sellers get medicines: % is missing, or its owner or security settings changed', v_known.name;
    end if;
    -- The rule comes first and says which of the two it is; the others must agree.
    v_again := coalesce(v_again, v_known.version = v_known.again);
    if v_known.version is distinct from (case when v_again then v_known.again else v_known.first_time end) then
      raise exception 'sellers get medicines: % is a later or unknown version (%)', v_known.name, v_known.version;
    end if;
  end loop;
end
$seller_reads_guard$;

create or replace function public.sync_table_readable_pre_role_credit(p_app_user_id uuid, p_table text)
returns boolean language sql stable security definer set search_path = public as $fn$
  select case p_table
    -- Shop identity, the role/permission model, and the roster. RLS reads these
    -- through auth_is_live_user(); the caller gate in the pull is the same test.
    -- users carries pin_hash by design: PIN login on an enrolled device matches
    -- offline against every live user's hash. Encryption at rest for that is
    -- H-3/SQLCipher, not a read predicate.
    when 'shops' then true
    when 'subscriptions' then true
    when 'roles' then true
    when 'permissions' then true
    when 'users' then true
    when 'user_permissions' then true
    when 'shop_b2_settings' then true

    -- Selling requires both: every sale line, stock movement, promotion and held
    -- sale names one, and a phone cannot store such a row without it.
    when 'medicines' then user_has_permission(p_app_user_id,'inventory_view')
                        or user_has_permission(p_app_user_id,'inventory_write')
                        or user_has_permission(p_app_user_id,'sales')
    when 'batches' then user_has_permission(p_app_user_id,'inventory_view')
                      or user_has_permission(p_app_user_id,'inventory_write')
                      or user_has_permission(p_app_user_id,'sales')
    -- Promotions set the price a cashier charges, so selling requires reading
    -- them even without an inventory grant.
    when 'batch_promotions' then user_has_permission(p_app_user_id,'inventory_view')
                               or user_has_permission(p_app_user_id,'inventory_write')
                               or user_has_permission(p_app_user_id,'sales')
    when 'inventory_movements' then user_has_permission(p_app_user_id,'inventory_view')
                                  or user_has_permission(p_app_user_id,'sales')

    when 'customers' then user_has_permission(p_app_user_id,'sales')
                        or user_has_permission(p_app_user_id,'credit_management')

    -- Row-filtered in the union: sale_history, or the caller's own receipts.
    when 'sales' then true
    when 'sale_items' then true
    when 'sale_attachments' then true
    when 'sale_refunds' then true
    when 'sales_returns' then true
    when 'refund_tenders' then true

    when 'sale_drafts' then user_has_permission(p_app_user_id,'sales')
    when 'sale_draft_items' then user_has_permission(p_app_user_id,'sales')

    when 'suppliers' then user_has_permission(p_app_user_id,'inventory_view')
                        or user_has_permission(p_app_user_id,'inventory_write')
    when 'purchases' then user_has_permission(p_app_user_id,'inventory_view')
                        or user_has_permission(p_app_user_id,'inventory_write')
    when 'purchase_items' then user_has_permission(p_app_user_id,'inventory_view')
                             or user_has_permission(p_app_user_id,'inventory_write')
    when 'purchase_returns' then user_has_permission(p_app_user_id,'inventory_view')
                               or user_has_permission(p_app_user_id,'inventory_write')

    when 'credits' then user_has_permission(p_app_user_id,'sales')
                      or user_has_permission(p_app_user_id,'credit_management')
    -- The allocation ledger is a credit-desk artefact; a refund needs it to
    -- rebuild collection_refund tenders, hence sale_return.
    when 'credit_payment_allocations' then user_has_permission(p_app_user_id,'credit_view')
                                         or user_has_permission(p_app_user_id,'credit_management')
                                         or user_has_permission(p_app_user_id,'sale_return')
    -- A credit sale writes a reconciliation row inside its own atomic graph, so
    -- plain 'sales' has to be able to see it.
    when 'credit_reconciliation_states' then user_has_permission(p_app_user_id,'sales')
                                           or user_has_permission(p_app_user_id,'credit_view')
                                           or user_has_permission(p_app_user_id,'credit_management')
                                           or user_has_permission(p_app_user_id,'sale_return')

    when 'expenses' then user_has_permission(p_app_user_id,'cash_management')
    when 'payments' then user_has_permission(p_app_user_id,'cash_management')
                       or user_has_permission(p_app_user_id,'credit_management')
                       or user_has_permission(p_app_user_id,'inventory_write')
    when 'cash_drawer' then user_has_permission(p_app_user_id,'sales')
                          or user_has_permission(p_app_user_id,'cash_management')

    when 'inventory_imports' then b2_user_is_owner(p_app_user_id)
    when 'audit_logs' then b2_user_is_owner(p_app_user_id)
    -- Unknown table: refuse. A table added later is invisible until somebody
    -- names its rule here, which is the safe direction to forget in.
    else false
  end
$fn$;

-- Only sync_table_readable calls it, as its owner.
revoke all on function public.sync_table_readable_pre_role_credit(uuid, text)
  from public, anon, authenticated, service_role;

alter policy muthoy_read on public.medicines using (
  auth_has_permission('inventory_view') or auth_has_permission('inventory_write') or auth_has_permission('sales')
);
alter policy muthoy_read on public.batches using (
  auth_has_permission('inventory_view') or auth_has_permission('inventory_write') or auth_has_permission('sales')
);

commit;
