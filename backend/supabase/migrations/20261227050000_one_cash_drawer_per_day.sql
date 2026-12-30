-- 57 · One cash drawer for a day, also when two phones make one. Founder, 2026-12-30:
-- "আগে দুই ফোনের নগদ বিক্রির ভুলটা ফিক্স করো", to the finding "the first cash sale of a day
-- on two phones".
--
-- THE FAULT. A pharmacy has one cash drawer for a day, on the server and on a phone alike.
-- The phone that handles cash first on that day makes it, with an id of its own. A second
-- phone that has not heard of it makes another one, and the server refused that one, and
-- with it whatever it came with, for good: a sale, a collection, a refund, an expense, a
-- purchase, and every later one of that day from that phone. Nor could that phone store the
-- drawer of the first one beside its own. Its database refused the page, and it never
-- received anything again.
--
-- Of the same root: with everything that is done in cash a phone sends the drawer whole, as
-- it last heard of it, and the server took it whole.
--   a. The opening cash somebody had entered was 0 again after a sale on a phone that had
--      not heard of it. In the same way a day that was closed was open again, and a count
--      was gone.
--   b. A new medicine paid in cash was refused for good when the drawer had changed since
--      that phone heard of it, or had been counted.
--   c. A withdrawal and a refund want that day's drawer, and open. When the day had been
--      closed elsewhere, or the event that brought the drawer had been refused for a reason
--      of its own, they were answered "not yet": the phone sent them again and again, and
--      nothing else any more.
--
-- THE FIX. The server has one drawer for a day, and whatever a phone sends about that day
-- goes into that one. Neither the app nor the Edge function has to change.
--
-- 1. With a sale, an expense and so on the drawer has nothing to say of its own. So the
--    server puts its own in the place of the one that was sent, and stores the rest as it
--    came. The checks behind this want a drawer that is open and not counted. It is that
--    for them, and afterwards closed and counted as before: a sale or an expense that comes
--    late counts in the cash of its day, the day stays closed, and the difference shows.
--
-- 2. The opening cash, a count and the closing come as the drawer alone, and each is taken
--    by itself: the last closing, the last count, and the opening cash that was entered
--    last. A drawer did not say when that was, and by whom. Now opened_at and opened_by do,
--    which no screen shows. A phone that has heard of the opening cash there is may always
--    change it, whatever its clock says: when that is behind, the new one is put a
--    microsecond after the one before. And what the same person enters next counts as well,
--    before the phone has heard of that.
--
-- 3. A drawer that a phone made for itself is stored as a deleted one, and off its day: a
--    phone, too, has room for one a day only, deleted or not. So each gets a day of its own,
--    from the end of the year 1899 backwards. It is stored before the day's drawer, which is
--    stored again each time. So it comes before that one in every pull, and the phone has
--    room for it. It is as of the year 9000: nothing that phone still sends of it is newer.
--
-- 4. Two phones can bring the first one at the same moment. The second waits for the first.
--
-- 5. Where the server has no drawer of that day, and what comes speaks of one that it must
--    have, that one is stored first (c).
--
-- WHAT IT COSTS. For each phone that made one a deleted drawer stays, one a day. Somebody
-- who may give refunds, but may not see the drawers, makes one with each of them. What a
-- pharmacy does in cash on one day is stored one after the other. And where a phone hears
-- that its own drawer is gone while something in cash on it is still to be sent, it asks
-- ("changed on two phones"). Both answers leave everything as it is; to take the other
-- phone's it wants that sent first.
--
-- FROM BEFORE. A phone that stopped goes on by itself with the next thing done in cash on
-- it on that same day. What the server had refused stays on that phone: the app does not
-- send it a second time.
--
-- NOT SOLVED HERE. All of it needs a new app, in which every phone gives the drawer of a day
-- the same id.
--   - A phone that stopped, and on which nothing more is done in cash on that day. The same
--     from now on when the only thing done in cash that day is refused for a reason of its
--     own.
--   - Somebody signs in on a phone, or changes the pharmacy on it, before the drawer it made
--     was sent, and there is another one by then. It works once that was sent.
--   - An opening cash that is entered within two seconds after a count on the same phone is
--     taken for that count, sent once more.
--   - Of two counts, and of two closings, the later one is taken by the clocks of the phones,
--     as before.
--   - A refund of a sale on credit for a day on which the server has no drawer at all.

begin;

-- Fail closed: the functions must be the ones this was written against, or this
-- migration's own on a re-apply, and then nothing of it may be missing.
do $one_drawer_guard$
declare
  v_operation constant text := '(uuid,uuid,text,uuid,text,jsonb)';
  v_row constant text := '(text,text,jsonb,uuid,uuid,text)';
  v_again constant boolean := to_regprocedure('public.sync_apply_operation_pre_one_drawer' || v_operation) is not null;
  v_known record;
  v_actual record;
begin
  for v_known in select * from (values
      (1, 'sync_apply_operation', v_operation, '7dfcd0c8e802f51d34ee0d5a68cc14e1', '7816fd008492e430005372fd345dd211'),
      (2, 'sync_apply_operation_pre_one_drawer', v_operation, null, '7dfcd0c8e802f51d34ee0d5a68cc14e1'),
      (3, 'sync_apply_row', v_row, '2921ee0d8bc67787fdbb973ab6ab9c81', '98983e477c14cdb71a79294743bbfc5c'),
      (4, 'sync_apply_row_pre_one_drawer', v_row, null, '2921ee0d8bc67787fdbb973ab6ab9c81'),
      -- The cash formula is this one's.
      (5, 'sync_apply_operation_pre_b4', v_operation, 'd12f2ddf38e833a211d19bc5d76ca474', 'd12f2ddf38e833a211d19bc5d76ca474'),
      (6, 'cash_drawer_for', '(uuid,jsonb)', null, '7b10e3daa7dd95d3a764074bbd6eb6ff'),
      (7, 'cash_drawer_expected', '(uuid,date,bigint)', null, '0660edd058a10b4a7d222b2ee86d4e49'),
      (8, 'retire_cash_drawer', '(uuid,public.cash_drawer)', null, '63e8bf16decf78df168d6df2b0cd77bb')
    ) known(place, name, arguments, first_time, again)
    where v_again or known.first_time is not null
    order by known.place
  loop
    select md5(replace(p.prosrc, chr(13) || chr(10), chr(10))) source_md5, r.rolname owner, p.prosecdef, p.proconfig
      into v_actual from pg_proc p join pg_roles r on r.oid = p.proowner
      where p.oid = to_regprocedure('public.' || v_known.name || v_known.arguments);
    if not found or v_actual.owner <> 'postgres' or not v_actual.prosecdef
      or v_actual.proconfig is distinct from array['search_path=public']::text[] then
      raise exception 'one cash drawer: % is missing, or its owner or security settings changed', v_known.name;
    end if;
    if v_actual.source_md5 <> (case when v_again then v_known.again else v_known.first_time end) then
      raise exception 'one cash drawer: % is a later or unknown version (%)', v_known.name, v_actual.source_md5;
    end if;
  end loop;

  if not v_again then
    if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
      'sync_apply_row_pre_one_drawer', 'cash_drawer_for', 'cash_drawer_expected', 'retire_cash_drawer')) then
      raise exception 'one cash drawer: only half of this migration is there';
    end if;
    alter function public.sync_apply_operation(uuid, uuid, text, uuid, text, jsonb)
      rename to sync_apply_operation_pre_one_drawer;
    alter function public.sync_apply_row(text, text, jsonb, uuid, uuid, text)
      rename to sync_apply_row_pre_one_drawer;
  end if;
end
$one_drawer_guard$;

-- The drawer of the day that a phone speaks of, and until this is over nobody else changes
-- it. None when there is none yet, or when what was sent is not for this.
create or replace function public.cash_drawer_for(p_shop_id uuid, p_sent jsonb)
returns public.cash_drawer language plpgsql security definer set search_path = public as $fn$
declare
  v_day constant date := (p_sent->>'business_date')::date;
  v_drawer cash_drawer;
begin
  -- The pharmacy first, as with everything that is sent in one piece: a new medicine paid
  -- in cash locks it for itself alone, and only then wants the drawer.
  perform 1 from shops s where s.id = p_shop_id for key share;
  select d.* into v_drawer from cash_drawer d
    where d.shop_id = p_shop_id and d.business_date = v_day for update;
  if not found then
    -- See 4.
    perform pg_advisory_xact_lock(hashtextextended('cash_drawer ' || p_shop_id || ' ' || v_day, 0));
    select d.* into v_drawer from cash_drawer d
      where d.shop_id = p_shop_id and d.business_date = v_day for update;
  end if;

  -- An id that is in use elsewhere: what is behind this has its own answer to that.
  if v_drawer.is_deleted or exists (
    select 1 from cash_drawer d where d.id = (p_sent->>'id')::uuid and d.id <> v_drawer.id
      and (d.shop_id <> p_shop_id or not d.is_deleted)
  ) then
    return null;
  end if;
  return v_drawer;
end
$fn$;

-- The cash formula, word for word as sync_apply_operation_pre_b4 has it. The wider range of
-- days beside each day changes nothing but the time it takes: with it the index is used.
create or replace function public.cash_drawer_expected(p_shop_id uuid, p_day date, p_opening_cash bigint)
returns bigint language sql stable security definer set search_path = public as $fn$
  select (p_opening_cash
      + coalesce((select sum(cash_applied) from sales
        where shop_id=p_shop_id and cash_applied>0 and not is_deleted
          and created_at between p_day-1 and p_day+2 and (created_at at time zone 'Asia/Dhaka')::date=p_day),0)
      + coalesce((select sum(amount) from payments
        where shop_id=p_shop_id and type='customer_payment' and method='cash' and not is_deleted
          and created_at between p_day-1 and p_day+2 and (created_at at time zone 'Asia/Dhaka')::date=p_day),0)
      - coalesce((select sum(amount) from expenses
        where shop_id=p_shop_id and not is_deleted
          and created_at between p_day-1 and p_day+2 and (created_at at time zone 'Asia/Dhaka')::date=p_day),0)
      - coalesce((select sum(amount) from refund_tenders
        where shop_id=p_shop_id and (kind='cash' or (kind='collection_refund' and method='cash'))
          and not is_deleted and created_at between p_day-1 and p_day+2 and (created_at at time zone 'Asia/Dhaka')::date=p_day),0)
      - coalesce((select sum(refund_amount) from sales_returns
        where shop_id=p_shop_id and refund_id is null and refund_method='cash' and not is_deleted
          and created_at between p_day-1 and p_day+2 and (created_at at time zone 'Asia/Dhaka')::date=p_day),0)
      - coalesce((select sum(amount) from payments
        where shop_id=p_shop_id and type='supplier_payment' and method='cash' and not is_deleted
          and created_at between p_day-1 and p_day+2 and (created_at at time zone 'Asia/Dhaka')::date=p_day),0)
      - coalesce((select sum(amount) from payments
        where shop_id=p_shop_id and type='withdrawal' and method='cash' and not is_deleted
          and created_at between p_day-1 and p_day+2 and (created_at at time zone 'Asia/Dhaka')::date=p_day),0))::bigint
$fn$;

-- See 3: a phone's own drawer leaves its day.
create or replace function public.retire_cash_drawer(p_id uuid, p_drawer public.cash_drawer)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  -- Again when another one took that day in the same moment.
  while not exists (select 1 from cash_drawer d where d.id = p_id) loop
    insert into cash_drawer (id, shop_id, business_date, opened_by, updated_at, is_deleted, deleted_at)
      select p_id, p_drawer.shop_id, coalesce(min(d.business_date), date '1900-01-01') - 1, p_drawer.opened_by,
        timestamptz '9000-01-01 00:00:00+00', true, now()
      from cash_drawer d
        where d.shop_id = p_drawer.shop_id and d.business_date < date '1900-01-01' and isfinite(d.business_date)
      on conflict do nothing;
  end loop;
end
$fn$;

-- What comes by itself: the opening cash, a count, the closing. What is stored in one piece
-- comes through here too, with the server's own drawer, and that is passed on as it is.
create or replace function public.sync_apply_row(
  p_table text, p_op text, p_row jsonb, p_caller_shop_id uuid, p_caller_user_id uuid, p_device_id text
)
returns text language plpgsql security definer set search_path = public as $fn$
declare
  v_op text := p_op;
  v_row jsonb := p_row;
  v_drawer cash_drawer;
  v_sent cash_drawer;
  v_same cash_drawer;
  v_next cash_drawer;
begin
  if p_table = 'cash_drawer' and p_op in ('insert', 'update') and p_row->>'shop_id' = p_caller_shop_id::text then
    v_drawer := cash_drawer_for(p_caller_shop_id, p_row);
  end if;

  if v_drawer.id is not null then
    -- Does it say anything that the server does not know? What should be in the drawer does
    -- not count for that: the server works it out.
    v_sent := jsonb_populate_record(v_drawer, p_row);
    v_same := v_sent;
    v_same.updated_at := v_drawer.updated_at;
    v_same.closing_expected := v_drawer.closing_expected;

    if v_same is distinct from v_drawer then
      v_next := v_drawer;
      if v_sent.closed_at > coalesce(v_drawer.closed_at, '-infinity') then
        v_next.closed_at := v_sent.closed_at;
        v_next.closed_by := v_sent.closed_by;
        v_next.closing_counted := v_sent.closing_counted;
        -- What the one who closed it was shown.
        v_next.closing_expected := v_sent.closing_expected;
      end if;
      if v_sent.reconciled_at > coalesce(v_drawer.reconciled_at, '-infinity') then
        v_next.reconciled_at := v_sent.reconciled_at;
        v_next.reconciled_by := v_sent.reconciled_by;
        v_next.reconciled_counted_amount := v_sent.reconciled_counted_amount;
      -- See 2. Neither a closing nor a count that came before, sent once more.
      elsif p_op = 'update' and v_sent.closed_at is null
        and not coalesce(v_sent.updated_at between v_sent.reconciled_at and v_sent.reconciled_at + interval '2 seconds', false)
        -- Nobody has entered one yet, this phone has heard of the one there is, or it is later.
        -- Or the clock was behind with the last one, and it is the same person's.
        and (coalesce(v_drawer.opened_at <= v_drawer.created_at, true)
          or v_sent.opened_at = v_drawer.opened_at or v_sent.updated_at > v_drawer.opened_at
          or (v_drawer.opened_at <> date_trunc('milliseconds', v_drawer.opened_at)
            and v_drawer.opened_by = p_caller_user_id)) then
        v_next.opening_cash := v_sent.opening_cash;
        v_next.opened_by := p_caller_user_id;
        -- A phone's clock has whole milliseconds.
        v_next.opened_at := greatest(v_sent.updated_at,
          v_drawer.opened_at + interval '1 microsecond', v_drawer.created_at + interval '1 microsecond');
      end if;
      if v_next.closed_at is null then
        v_next.closing_expected := cash_drawer_expected(p_caller_shop_id, v_drawer.business_date, v_next.opening_cash);
      end if;
      v_next.updated_at := greatest(v_drawer.updated_at, v_sent.updated_at) + interval '1 millisecond';

      if v_sent.id <> v_drawer.id then
        perform retire_cash_drawer(v_sent.id, v_drawer);
        v_next.id := v_drawer.id;
      end if;
      v_op := 'update';
      v_row := to_jsonb(v_next) - 'server_changed_at';
    end if;
  end if;

  return sync_apply_row_pre_one_drawer(p_table, v_op, v_row, p_caller_shop_id, p_caller_user_id, p_device_id);
end
$fn$;

-- What is stored in one piece: a sale, an expense and so on, with the drawer among its rows.
create or replace function public.sync_apply_operation(
  p_shop_id uuid, p_operation_id uuid, p_operation_kind text, p_actor_id uuid, p_device_id text, p_rows jsonb
)
returns text language plpgsql security definer set search_path = public as $fn$
declare
  v_sent jsonb;
  v_inserts integer;
  v_updates integer;
  v_others integer;
  v_drawer cash_drawer;
  v_same cash_drawer;
  v_open cash_drawer;
  v_rows jsonb;
  v_result text;
begin
  -- The drawer as this phone has it. It sends an "insert" too when it has made it with this.
  if jsonb_typeof(p_rows) = 'array' then
    select (array_agg(e.payload) filter (where e.op = 'update'))[1],
        count(*) filter (where e.op = 'insert'), count(*) filter (where e.op = 'update'),
        count(distinct (e.payload->>'id', e.payload->>'business_date')) - 1
          + count(*) filter (where e.payload->>'shop_id' is distinct from p_shop_id::text)
      into v_sent, v_inserts, v_updates, v_others
      from (select r->>'op' as op, r->'payload' as payload from jsonb_array_elements(p_rows) r
        where coalesce(r->>'tableName', r->>'table_name') = 'cash_drawer') e;
    if v_inserts + v_updates = 0 and p_operation_kind = 'refund' then
      -- One of a sale on credit has none among its rows, but wants that day open.
      select jsonb_build_object('business_date', r->'payload'->'business_date') into v_sent
        from jsonb_array_elements(p_rows) r
        where coalesce(r->>'tableName', r->>'table_name') = 'sale_refunds' limit 1;
      v_updates := 1;
      v_others := 0;
    end if;
  end if;

  -- One drawer and of this pharmacy. All else gets the answer it always got.
  if v_sent is not null and v_updates = 1 and v_inserts <= 1 and v_others = 0 then
    if p_operation_kind = 'inventory_add_purchase' then
      -- As it will do itself, and nobody can lock that way who has locked the drawer.
      perform 1 from shops s where s.id = p_shop_id for update;
    end if;
    v_drawer := cash_drawer_for(p_shop_id, v_sent);

    -- See 5.
    if v_drawer.id is null and v_sent ? 'id' and (v_inserts = 0 or p_operation_kind = 'refund') and not exists (
      select 1 from cash_drawer d where d.id = (v_sent->>'id')::uuid
        or (d.shop_id = p_shop_id and d.business_date = (v_sent->>'business_date')::date)
    ) then
      perform sync_apply_row_pre_one_drawer('cash_drawer', 'insert', v_sent, p_shop_id, p_actor_id, p_device_id);
      v_drawer := cash_drawer_for(p_shop_id, v_sent);
    end if;
  end if;

  if v_drawer.id is not null then
    v_same := jsonb_populate_record(v_drawer, v_sent);
    v_open := v_drawer;
    v_open.updated_at := greatest(v_drawer.updated_at, v_same.updated_at) + interval '1 millisecond';
    v_same.updated_at := v_drawer.updated_at;
    v_same.closing_expected := v_drawer.closing_expected;
    -- The phone has it as the server has, and it is open: nothing to do. But with a new
    -- medicine the server's own figure is wanted.
    if v_inserts = 0 and v_same is not distinct from v_drawer and v_drawer.closed_at is null
      and p_operation_kind <> 'inventory_add_purchase' then
      v_drawer := null;
    end if;
  end if;

  if v_drawer.id is null then
    return sync_apply_operation_pre_one_drawer(
      p_shop_id, p_operation_id, p_operation_kind, p_actor_id, p_device_id, p_rows);
  end if;

  if v_same.id <> v_drawer.id then
    perform retire_cash_drawer(v_same.id, v_drawer);
  end if;

  -- See 1.
  v_open.closed_at := null;
  v_open.closed_by := null;
  v_open.closing_counted := null;
  v_open.reconciled_at := null;
  v_open.reconciled_by := null;
  v_open.reconciled_counted_amount := null;
  update cash_drawer d set closed_at = null, closed_by = null, closing_counted = null,
      reconciled_at = null, reconciled_by = null, reconciled_counted_amount = null
    where d.id = v_drawer.id and (v_drawer.closed_at is not null or v_drawer.reconciled_at is not null);
  if p_operation_kind = 'inventory_add_purchase' then
    -- What should be in it once this is paid.
    v_open.closing_expected := cash_drawer_expected(p_shop_id, v_drawer.business_date, v_drawer.opening_cash)
      - coalesce((select sum((r->'payload'->>'amount')::bigint) from jsonb_array_elements(p_rows) r
          where coalesce(r->>'tableName', r->>'table_name') = 'payments'), 0);
  end if;

  select jsonb_agg(case when e.is_drawer then jsonb_build_object('tableName', 'cash_drawer', 'rowId', v_drawer.id,
        'op', 'update', 'payload', to_jsonb(v_open) - 'server_changed_at') else e.value end order by e.place)
    into v_rows
    from (select r.value, r.place, coalesce(r.value->>'tableName', r.value->>'table_name') = 'cash_drawer' as is_drawer
      from jsonb_array_elements(p_rows) with ordinality r(value, place)) e
    where not (e.is_drawer and e.value->>'op' = 'insert');

  v_result := sync_apply_operation_pre_one_drawer(
    p_shop_id, p_operation_id, p_operation_kind, p_actor_id, p_device_id, v_rows);

  update cash_drawer d set closed_at = v_drawer.closed_at, closed_by = v_drawer.closed_by,
      closing_counted = v_drawer.closing_counted, reconciled_at = v_drawer.reconciled_at,
      reconciled_by = v_drawer.reconciled_by, reconciled_counted_amount = v_drawer.reconciled_counted_amount,
      closing_expected = case when v_drawer.closed_at is null
        then cash_drawer_expected(p_shop_id, v_drawer.business_date, v_drawer.opening_cash)
        else v_drawer.closing_expected end,
      updated_at = v_open.updated_at
    where d.id = v_drawer.id;
  return v_result;
end
$fn$;

-- Only the two entries are called from outside, by the Edge function.
revoke all on function public.sync_apply_row_pre_one_drawer(text, text, jsonb, uuid, uuid, text)
  from public, anon, authenticated, service_role;
revoke all on function public.sync_apply_operation_pre_one_drawer(uuid, uuid, text, uuid, text, jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.cash_drawer_for(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.cash_drawer_expected(uuid, date, bigint) from public, anon, authenticated, service_role;
revoke all on function public.retire_cash_drawer(uuid, public.cash_drawer) from public, anon, authenticated, service_role;
revoke all on function public.sync_apply_row(text, text, jsonb, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.sync_apply_row(text, text, jsonb, uuid, uuid, text) to service_role;
revoke all on function public.sync_apply_operation(uuid, uuid, text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.sync_apply_operation(uuid, uuid, text, uuid, text, jsonb) to service_role;

commit;
