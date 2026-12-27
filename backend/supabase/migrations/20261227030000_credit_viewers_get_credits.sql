-- 55 · Whoever may view the credit book gets it. Founder, 2026-12-27:
-- "৳0 আর ব্যাচ নম্বরের ভুল DEV-এ ঠিক করো", to the finding "with only View Credit on, the
-- credit book shows every customer at ৳0 though money is owed; it can be put right on
-- the server, without a new app".
--
-- THE FAULT. "View Credit" opens the app's credit page, and the page adds up the
-- credits on the phone. The server sent customers and credits only to who sells or
-- collects dues. Somebody with "View Credit" and neither of those two was shown the
-- customers of the sales they may see (migration 54), each at ৳0, and nobody else.
--
-- THE FIX. "View Credit" is a reason to read both tables. Adding or changing a
-- customer or a credit still takes one of the other two: only reading changes.
--
-- WHAT COMES WITH IT. "View Credit" already opened credit_reconciliation_states and
-- credit_payment_allocations, but a phone cannot store those without the customers
-- and credits they name, so they were held back (20261111000000). They now come too,
-- the second one still only where payments are open as well. Payments themselves stay
-- closed: what the shop pays its suppliers is in there. So a viewer sees what each
-- customer took on credit, has paid back and still owes, but not the single payments,
-- and from which sale a debt is only where they may see that sale. A seller with
-- "View Credit" has had the book just like that all along.
--
-- A viewer's phone now holds each customer's phone number, address and notes, as
-- every phone with one of the other two switches on does.
--
-- No app build and no sync deploy is needed. A phone in use sees at its next sync
-- that it may read more tables, and fetches the shop afresh by itself.
--
-- The rule stands in two places that must say the same (pgtest/h7-security holds
-- them together): the function the pull asks, and the policies for a direct read.
-- Both change here. Of the function only the two arms and their comments are new.

begin;

-- The policies need both tables to themselves for a moment. Rather give up than
-- keep the shops waiting behind a long read.
set local lock_timeout = '5s';

-- Fail closed: the rule and both policies must be the ones this was written
-- against, or this migration's own on a re-apply; all of one kind, not half of each.
do $credit_viewer_guard$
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
      where o.polname = 'muthoy_read' and o.polrelid in (to_regclass('public.customers'), to_regclass('public.credits'))
    )
    select known.*, found.version, found.as_made from (values
      (1, 'sync_table_readable_pre_role_credit', '423a6f10a762561ad37bd894419267c8', 'd62eec5cfd7470da8e75ee4c377ab563'),
      (2, 'sync_table_readable', 'dc0103dd2929e4e71651e5062cf2c73e', 'dc0103dd2929e4e71651e5062cf2c73e'),
      (3, 'customers',
        '(auth_has_permission(''sales''::text) OR auth_has_permission(''credit_management''::text))',
        '(auth_has_permission(''sales''::text) OR auth_has_permission(''credit_management''::text) OR auth_has_permission(''credit_view''::text))'),
      (4, 'credits',
        '(auth_has_permission(''sales''::text) OR auth_has_permission(''credit_management''::text))',
        '(auth_has_permission(''sales''::text) OR auth_has_permission(''credit_management''::text) OR auth_has_permission(''credit_view''::text))')
    ) known(place, name, first_time, again) left join found using (name)
    order by known.place
  loop
    if v_known.as_made is not true then
      raise exception 'credit viewers get credits: % is missing, or its owner or security settings changed', v_known.name;
    end if;
    -- The rule comes first and says which of the two it is; the others must agree.
    v_again := coalesce(v_again, v_known.version = v_known.again);
    if v_known.version is distinct from (case when v_again then v_known.again else v_known.first_time end) then
      raise exception 'credit viewers get credits: % is a later or unknown version (%)', v_known.name, v_known.version;
    end if;
  end loop;
end
$credit_viewer_guard$;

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

    -- The credit book is these and the credits below: the app's credit page opens
    -- with credit_view and adds up what is on the phone.
    when 'customers' then user_has_permission(p_app_user_id,'sales')
                        or user_has_permission(p_app_user_id,'credit_management')
                        or user_has_permission(p_app_user_id,'credit_view')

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
                      or user_has_permission(p_app_user_id,'credit_view')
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

alter policy muthoy_read on public.customers using (
  auth_has_permission('sales') or auth_has_permission('credit_management') or auth_has_permission('credit_view')
);
alter policy muthoy_read on public.credits using (
  auth_has_permission('sales') or auth_has_permission('credit_management') or auth_has_permission('credit_view')
);

commit;
