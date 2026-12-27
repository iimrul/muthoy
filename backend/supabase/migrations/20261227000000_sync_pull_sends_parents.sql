-- 52 · A page of the pull brings along the rows it points at. Founder,
-- 2026-12-27: "ফোনের সিঙ্ক সমস্যাটা DEV-এ ঠিক করো".
--
-- THE FAULT. A row's place in the pull is the time of its LAST change (44). A
-- row that others point at (a medicine, a batch, a customer, a person) may be
-- changed long after them, and then it stands behind them. A phone that already
-- has it does not mind. A phone that was closed all that time has neither, and
-- when more than one page (500 rows) lies between the two it is sent the child
-- alone. Its foreign key refuses the page, its cursor stays where it was, and
-- the next pull brings the same page: that phone never receives anything again
-- until its user signs out and in. A first sign-in could fail as well, when a
-- sale touched a batch within the two seconds the pull holds a new row back.
--
-- THE FIX. Beside its own rows a page now carries every row they point at that
-- the pull would only send LATER, and what those point at in turn. Nobody else
-- has to change: no app, no Edge function.
--
-- 1. Such an early row is extra. It comes again at its own place, where the
--    phone finds it already there (last-write-wins on an equal updated_at).
--
-- 2. Early rows come first and carry a time just before the page's first own
--    row, so the page still ends with an own row, and that is the cursor. No row
--    is skipped and none loses its place.
--
-- 3. A page keeps to p_limit. When the early rows do not fit beside a full page,
--    the page ends sooner and the next one goes on from there, so a page shorter
--    than p_limit still means "nothing more to come". Its first row always comes
--    with all it needs (a dozen rows at most), so a pull cannot stand still.
--
-- 4. The read rules are the pull's own: this shop only, the tables this caller
--    may read, and without sale_history only their own sales. The masks of
--    sync_pull_changes_b2 (20261111000000) apply to early rows too, because it
--    wraps this function.
--
-- 5. A batch is changed by every sale, so in a busy shop most batches stand near
--    the end and would travel again with every page that names them. A phone
--    that has any stock movement of a batch has the batch: then it is not sent.
--
-- The page itself is the function of 44, word for word, renamed. The links are
-- the phone's foreign keys; pgtest/sync-pull-sends-parents reads them from the
-- app's own migrations and fails when one is missing here. Only the shop's own row
-- is left out, because every phone that has pulled once has it. So a first sign-in
-- within two seconds of a change to the shop itself still fails; the next one works.

begin;

-- Fail closed: all three functions must be the ones this was written against,
-- or this migration's own on a re-apply.
do $pull_parents_guard$
declare
  v_arguments constant text := '(uuid,uuid,timestamptz,text,uuid,integer)';
  v_again constant boolean := to_regprocedure('public.sync_pull_changes_b2_pre_parents' || v_arguments) is not null;
  v_known record;
  v_actual record;
begin
  for v_known in select * from (values
      ('sync_pull_changes_b2', '812996662f612454b2ccdf57c5503efa', '812996662f612454b2ccdf57c5503efa'),
      ('sync_pull_changes_b2_pre_role_credit', '1673e24f8e69520c0083a04dd16d2acc', 'e2c6c69f3ca6714d438b1d3a381efaea'),
      ('sync_pull_changes_b2_pre_parents', null, '1673e24f8e69520c0083a04dd16d2acc')
    ) known(name, first_md5, again_md5)
    where v_again or known.first_md5 is not null
  loop
    select md5(replace(p.prosrc, chr(13) || chr(10), chr(10))) source_md5, r.rolname owner, p.prosecdef, p.proconfig
      into v_actual from pg_proc p join pg_roles r on r.oid = p.proowner
      where p.oid = to_regprocedure('public.' || v_known.name || v_arguments);
    if not found or v_actual.owner <> 'postgres' or not v_actual.prosecdef
      or v_actual.proconfig is distinct from array['search_path=public']::text[] then
      raise exception 'pull sends parents: % is missing, or its owner or security settings changed', v_known.name;
    end if;
    if v_actual.source_md5 <> (case when v_again then v_known.again_md5 else v_known.first_md5 end) then
      raise exception 'pull sends parents: % is a later or unknown version (%)', v_known.name, v_actual.source_md5;
    end if;
  end loop;

  if not v_again then
    alter function public.sync_pull_changes_b2_pre_role_credit(uuid, uuid, timestamptz, text, uuid, integer)
      rename to sync_pull_changes_b2_pre_parents;
  end if;
end
$pull_parents_guard$;

create or replace function public.sync_pull_changes_b2_pre_role_credit(
  p_shop_id uuid, p_app_user_id uuid, p_since_updated_at timestamptz,
  p_since_table text, p_since_id uuid, p_limit integer
)
returns table(table_name text, row_id uuid, updated_at timestamptz, row_data jsonb)
language plpgsql security definer set search_path = public as $fn$
declare
  v_tables text[];
  v_ids uuid[];
  v_stamps timestamptz[];
  v_rows jsonb[];
  v_readable text[];
  v_all_sales boolean;
begin
  -- The page first, in a statement of its own. What it points at is then read
  -- from a newer snapshot, never an older one that may not hold it yet.
  select array_agg(p.table_name order by p.place), array_agg(p.row_id order by p.place),
      array_agg(p.updated_at order by p.place), array_agg(p.row_data order by p.place)
    into v_tables, v_ids, v_stamps, v_rows
    from sync_pull_changes_b2_pre_parents(
      p_shop_id, p_app_user_id, p_since_updated_at, p_since_table, p_since_id, p_limit
    ) with ordinality p(table_name, row_id, updated_at, row_data, place);
  if v_ids is null then
    return;
  end if;

  v_all_sales := user_has_permission(p_app_user_id, 'sale_history');
  select array_agg(t.name) into v_readable
    from unnest(array[
      'roles','users','medicines','suppliers','customers','batches','purchases','purchase_items',
      'sales','sale_items','sale_refunds','sale_drafts','credits','payments','inventory_movements'
    ]) t(name)
    where sync_table_readable(p_app_user_id, t.name);

  return query
  with recursive link(child, field, parent) as (values
    ('users','role_id','roles'), ('permissions','role_id','roles'), ('user_permissions','user_id','users'),
    ('suppliers','archived_by','users'),
    ('batches','medicine_id','medicines'),
    ('batch_promotions','batch_id','batches'), ('batch_promotions','created_by','users'),
    ('batch_promotions','reversed_by','users'),
    ('inventory_movements','batch_id','batches'), ('inventory_movements','created_by','users'),
    ('purchases','supplier_id','suppliers'), ('purchases','voided_by','users'),
    ('purchase_items','purchase_id','purchases'), ('purchase_items','medicine_id','medicines'),
    ('purchase_returns','purchase_id','purchases'), ('purchase_returns','purchase_item_id','purchase_items'),
    ('purchase_returns','created_by','users'),
    ('sales','staff_id','users'), ('sales','customer_id','customers'),
    ('sale_items','sale_id','sales'), ('sale_items','medicine_id','medicines'), ('sale_items','batch_id','batches'),
    ('sale_attachments','sale_id','sales'),
    ('sale_refunds','sale_id','sales'), ('sale_refunds','created_by','users'),
    ('sales_returns','sale_id','sales'), ('sales_returns','sale_item_id','sale_items'),
    ('sales_returns','refund_id','sale_refunds'), ('sales_returns','created_by','users'),
    ('refund_tenders','refund_id','sale_refunds'),
    ('sale_drafts','actor_id','users'), ('sale_drafts','customer_id','customers'),
    ('sale_drafts','completed_sale_id','sales'),
    ('sale_draft_items','draft_id','sale_drafts'), ('sale_draft_items','medicine_id','medicines'),
    ('credits','customer_id','customers'), ('credits','sale_id','sales'),
    ('payments','created_by','users'),
    ('credit_payment_allocations','credit_id','credits'), ('credit_payment_allocations','payment_id','payments'),
    ('credit_payment_allocations','customer_id','customers'),
    ('credit_reconciliation_states','customer_id','customers'), ('credit_reconciliation_states','verified_by','users'),
    ('expenses','created_by','users'),
    ('cash_drawer','opened_by','users'), ('cash_drawer','closed_by','users'), ('cash_drawer','reconciled_by','users'),
    ('inventory_imports','created_by','users'),
    ('audit_logs','actor_id','users')
  ), page as (
    select p.place, p.name, p.id, p.stamp, p.data
    from unnest(v_tables, v_ids, v_stamps, v_rows) with ordinality p(name, id, stamp, data, place)
  ), needed as (
    -- Each row of the page, then what it points at, and what that points at, as
    -- far as the pull has not come to it by then: its place is after that row's.
    select p.place, 0 as depth, p.name, p.id, p.data from page p
    union all
    select n.place, n.depth + 1, up.name, up.id, up.data
    from needed n
    join page p on p.place = n.place
    join link l on l.child = n.name and l.parent = any(v_readable)
    cross join lateral (
      select 'roles'::text as name, t.id, to_jsonb(t.*) - 'server_changed_at' as data from roles t
        where l.parent = 'roles' and t.id = (n.data->>l.field)::uuid and t.shop_id = p_shop_id
          and (t.server_changed_at, 'roles', t.id) > (p.stamp, p.name, p.id)
      union all select 'users', t.id, to_jsonb(t.*) - 'server_changed_at' from users t
        where l.parent = 'users' and t.id = (n.data->>l.field)::uuid and t.shop_id = p_shop_id
          and (t.server_changed_at, 'users', t.id) > (p.stamp, p.name, p.id)
      union all select 'medicines', t.id, to_jsonb(t.*) - 'server_changed_at' from medicines t
        where l.parent = 'medicines' and t.id = (n.data->>l.field)::uuid and t.shop_id = p_shop_id
          and (t.server_changed_at, 'medicines', t.id) > (p.stamp, p.name, p.id)
      union all select 'suppliers', t.id, to_jsonb(t.*) - 'server_changed_at' from suppliers t
        where l.parent = 'suppliers' and t.id = (n.data->>l.field)::uuid and t.shop_id = p_shop_id
          and (t.server_changed_at, 'suppliers', t.id) > (p.stamp, p.name, p.id)
      union all select 'customers', t.id, to_jsonb(t.*) - 'server_changed_at' from customers t
        where l.parent = 'customers' and t.id = (n.data->>l.field)::uuid and t.shop_id = p_shop_id
          and (t.server_changed_at, 'customers', t.id) > (p.stamp, p.name, p.id)
      union all select 'batches', t.id, to_jsonb(t.*) - 'server_changed_at' from batches t
        where l.parent = 'batches' and t.id = (n.data->>l.field)::uuid and t.shop_id = p_shop_id
          and (t.server_changed_at, 'batches', t.id) > (p.stamp, p.name, p.id)
          -- See 5. All that stands before this page was sent, and a phone's cursor
          -- never goes past a movement whose batch it does not have.
          and not ('inventory_movements' = any(v_readable) and exists (
            select 1 from inventory_movements m where m.batch_id = t.id and m.shop_id = p_shop_id
              and (m.server_changed_at, 'inventory_movements', m.id) < (v_stamps[1], v_tables[1], v_ids[1])))
      union all select 'purchases', t.id, to_jsonb(t.*) - 'server_changed_at' from purchases t
        where l.parent = 'purchases' and t.id = (n.data->>l.field)::uuid and t.shop_id = p_shop_id
          and (t.server_changed_at, 'purchases', t.id) > (p.stamp, p.name, p.id)
      union all select 'purchase_items', t.id, to_jsonb(t.*) - 'server_changed_at' from purchase_items t
        where l.parent = 'purchase_items' and t.id = (n.data->>l.field)::uuid and t.shop_id = p_shop_id
          and (t.server_changed_at, 'purchase_items', t.id) > (p.stamp, p.name, p.id)
      union all select 'sales', t.id, to_jsonb(t.*) - 'server_changed_at' from sales t
        where l.parent = 'sales' and t.id = (n.data->>l.field)::uuid and t.shop_id = p_shop_id
          and (t.server_changed_at, 'sales', t.id) > (p.stamp, p.name, p.id)
          and (v_all_sales or t.staff_id = p_app_user_id)
      union all select 'sale_items', t.id, to_jsonb(t.*) - 'server_changed_at' from sale_items t
        where l.parent = 'sale_items' and t.id = (n.data->>l.field)::uuid and t.shop_id = p_shop_id
          and (t.server_changed_at, 'sale_items', t.id) > (p.stamp, p.name, p.id)
          and (v_all_sales or exists (select 1 from sales s where s.id = t.sale_id and s.staff_id = p_app_user_id))
      union all select 'sale_refunds', t.id, to_jsonb(t.*) - 'server_changed_at' from sale_refunds t
        where l.parent = 'sale_refunds' and t.id = (n.data->>l.field)::uuid and t.shop_id = p_shop_id
          and (t.server_changed_at, 'sale_refunds', t.id) > (p.stamp, p.name, p.id)
          and (v_all_sales or exists (select 1 from sales s where s.id = t.sale_id and s.staff_id = p_app_user_id))
      union all select 'sale_drafts', t.id, to_jsonb(t.*) - 'server_changed_at' from sale_drafts t
        where l.parent = 'sale_drafts' and t.id = (n.data->>l.field)::uuid and t.shop_id = p_shop_id
          and (t.server_changed_at, 'sale_drafts', t.id) > (p.stamp, p.name, p.id)
      union all select 'credits', t.id, to_jsonb(t.*) - 'server_changed_at' from credits t
        where l.parent = 'credits' and t.id = (n.data->>l.field)::uuid and t.shop_id = p_shop_id
          and (t.server_changed_at, 'credits', t.id) > (p.stamp, p.name, p.id)
      union all select 'payments', t.id, to_jsonb(t.*) - 'server_changed_at' from payments t
        where l.parent = 'payments' and t.id = (n.data->>l.field)::uuid and t.shop_id = p_shop_id
          and (t.server_changed_at, 'payments', t.id) > (p.stamp, p.name, p.id)
    ) up
  ), once as (
    -- Needed more than once: with the first row that needs it, and there before
    -- everything that points at it (its longest way from that row is counted).
    select distinct on (n.name, n.id) n.place, n.depth, n.name, n.id, n.data
    from needed n
    order by n.name, n.id, n.place, n.depth desc
  ), lined_up as (
    -- What is needed first and then the row itself, row after row. As many as
    -- the page may hold; the first row always comes, with all it needs.
    select o.name, o.id, p.place as own_place, p.stamp as own_stamp, coalesce(p.data, o.data) as data,
      p_limit is null or row_number() over (order by o.place, o.depth desc, o.name, o.id)
        <= greatest(p_limit, count(*) filter (where o.place = 1) over ()) as fits
    from once o left join page p on p.name = o.name and p.id = o.id
  ), cut as (
    -- The first own row left for the next page. An own row behind it that fits
    -- because another needs it is an early row of this page.
    select min(u.own_place) filter (where not u.fits) as place from lined_up u
  )
  select u.name, u.id,
    case when u.own_place < coalesce(c.place, u.own_place + 1) then u.own_stamp
      else v_stamps[1] - interval '1 microsecond' end,
    u.data
  from lined_up u cross join cut c
  where u.fits
  order by 3, 1, 2;
end
$fn$;

-- Only sync_pull_changes_b2 calls them, as their owner.
revoke all on function public.sync_pull_changes_b2_pre_role_credit(uuid, uuid, timestamptz, text, uuid, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.sync_pull_changes_b2_pre_parents(uuid, uuid, timestamptz, text, uuid, integer)
  from public, anon, authenticated, service_role;

commit;
