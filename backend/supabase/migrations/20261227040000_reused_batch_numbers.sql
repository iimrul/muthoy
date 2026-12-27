-- 56 · A batch number that was corrected can be used for another batch. Founder,
-- 2026-12-27: "৳0 আর ব্যাচ নম্বরের ভুল DEV-এ ঠিক করো", to the finding "when the number of
-- a batch is corrected and its old number is then given to another batch of that
-- medicine, the sync of another phone can stop, the owner's too".
--
-- THE FAULT. Two batches of one medicine cannot have the same number, on the
-- server and on a phone alike. A phone that still has the first batch under its
-- old number cannot store the second one. Its database refuses the page, its
-- cursor stays where it was, and the next pull brings the same page: that phone
-- never receives anything again, and to an owner signing in again is no help. It
-- still has the old number because
--   a. the second batch comes first. A batch stands in the pull where it was
--      changed last, and the first one was sold after the correction, or the
--      second one came early, with its sale (52); or
--   b. it refused the correction. A phone takes only a row that is newer than its
--      own, and a sale sets the batch it has to the time of that sale.
--
-- THE FIX. The server writes down which numbers a batch had before, and when
-- another batch of that medicine got one of them (batch_former_numbers). The page
-- stays the page of 54, to the letter. But the page in which the pull passes that
-- moment has the batch that gave the number up in front: as it is now, and newer
-- than any sale or change of it the server knows of. So a phone lets go of the
-- number before the other batch comes. Neither the app nor the Edge function has
-- to change.
--
-- 1. The number that one has now may have been a third one's, and so on: those go
--    in front as well. Two numbers the wrong way round are a circle, in which
--    nobody can go first. So a batch in front whose number another one in front
--    gave up comes twice: first with a few spaces behind its number, then, when all
--    have let go, as it is. A phone stores a page as a whole, so nobody sees the
--    first. Only a phone that had made the same correction itself, and was refused,
--    asks about it: "B1" here, "B1" there. If its owner takes the other one's, the
--    spaces stay on that phone. The server takes them off when that batch comes from
--    there.
--
-- 2. Newer means: than its last sale or change, by the clock of the phone that made
--    it, and by two milliseconds for each number it gave up. Not more, and not the
--    time of sending: a phone would then refuse a change that was made before that
--    and comes later, from a phone without a connection. What the server keeps, and
--    by that which of two changes wins, is as it was.
--
-- 3. Once is enough, and it must not come back with every sale of the two. A phone
--    whose owner corrected the batch once more and used that number again, when the
--    server refused both, would have to take the old number back, and stop.
--
-- 4. The other batch can come before the pull is at that moment, early with a sale
--    (52). Then the first one is in front of that page. And the pull must have come
--    to the medicine: without it a new phone cannot store a batch. So a change of the
--    medicine brings the first one once more.
--
-- 5. A phone asks for more only after a full page. So the rows in front take the
--    place of as many others, and a page that was cut for them is filled up with
--    its first row, which a phone skips when it has it. Only when a single row
--    needs a whole page in front of it is that page longer, and then the phone goes
--    on at its next sync.
--
-- 6. Whoever may not open the list of batches is still sent no batch but those
--    their sales name (54). The first one is in front of every page that has the
--    other, for of its correction they hear in no other way.
--
-- 7. A phone sends a batch as a whole. One that has not heard of the correction sends
--    the old number along with a new price. While no other batch has that number the
--    batch takes it back, as before. But when another one has it, the server had to
--    refuse the price with it, and that phone, with a change nobody else knew of,
--    stopped at the other batch. Now the batch keeps the number it has, and the rest is
--    taken, as of a millisecond later, for a phone takes only what is newer than its
--    own. Whoever sends an old number still has it, so that the batch then comes in
--    front once more.
--
-- FROM BEFORE. A correction made before this migration is known only when the batch
-- had been sold under its old number, for the sale line says so. A phone that stopped
-- at such a number goes on by itself at its next sync.
--
-- NOT SOLVED HERE.
--   - A number only one phone knows of. The server refused what that phone sent,
--     because the right to it was gone, or another batch had the number first, as
--     when a new batch is added on two phones, or on one where the spaces of 1 stayed;
--     or it had a later change from another phone already. Such a phone can still stop.
--     New is that it also can when the first batch was sold elsewhere and then comes in
--     front: with that moment, after a change of the medicine, or at signing in.
--   - A phone that sold or changed the first batch, and the server does not know of it.
--       Not sent yet: a sync sends before it asks, so the next one is fine. But signing
--       in and changing the shop ask first. They fail until that phone had a sync, or
--       until that batch is sold or changed once more.
--       Sold between the sending and the answer: when the other batch was not in that
--       answer, the phone waits until somebody signs in on it, or changes that batch
--       there.
--       Refused, as when the right to it was gone: the phone waits until that batch is
--       sold or changed once more, and, when more than a page of other rows came between
--       the two, until somebody then signs in on it. With two numbers the wrong way
--       round such a phone could go on before, with both batches under their old numbers.
--   - A price changed on a phone before the first batch was sold elsewhere, when the
--     server refused it, or somebody signs in before it was sent. With that batch in
--     front the phone goes back to the price of the server, and stays there until the
--     batch is changed once more, even when its own price has arrived.
--   - A phone that has the whole list and is now used by somebody who may not open
--     it, when their sales name only the second batch. The owner signs in on it once.
--   - A correction that is in nobody's way still does not reach a phone that sold
--     the batch before it heard of it. That is so for every change of a batch.

begin;

-- The trigger and the two references need the batches and the shops without writers
-- for a moment. Rather give up than keep the pharmacies waiting behind a long read.
set local lock_timeout = '5s';

-- Fail closed: the functions must be the ones this was written against, or this
-- migration's own on a re-apply, and then nothing of it may be missing.
do $reused_numbers_guard$
declare
  v_pull constant text := '(uuid,uuid,timestamptz,text,uuid,integer)';
  v_again constant boolean := to_regprocedure('public.sync_pull_changes_b2_pre_reused_numbers' || v_pull) is not null;
  v_known record;
  v_actual record;
begin
  for v_known in select * from (values
      (1, 'sync_pull_changes_b2', v_pull, '812996662f612454b2ccdf57c5503efa', '812996662f612454b2ccdf57c5503efa'),
      (2, 'sync_pull_changes_b2_pre_role_credit', v_pull, '49288823edd045a6241040778c59c58d', '0c74440c9b94bf6a5ca402a7404887ee'),
      (3, 'sync_pull_changes_b2_pre_reused_numbers', v_pull, null, '49288823edd045a6241040778c59c58d'),
      (4, 'sync_pull_changes_b2_pre_parents', v_pull, '1673e24f8e69520c0083a04dd16d2acc', '1673e24f8e69520c0083a04dd16d2acc'),
      (5, 'batch_number_given_up', '()', null, 'e0f9fcdcd3eb0163578a5380ec0da6c9'),
      (6, 'batch_number_kept', '()', null, 'd2f1731a4c85e2bf041ae4e281817b7d')
    ) known(place, name, arguments, first_time, again)
    where v_again or known.first_time is not null
    order by known.place
  loop
    select md5(replace(p.prosrc, chr(13) || chr(10), chr(10))) source_md5, r.rolname owner, p.prosecdef, p.proconfig
      into v_actual from pg_proc p join pg_roles r on r.oid = p.proowner
      where p.oid = to_regprocedure('public.' || v_known.name || v_known.arguments);
    if not found or v_actual.owner <> 'postgres' or not v_actual.prosecdef
      or v_actual.proconfig is distinct from array['search_path=public']::text[] then
      raise exception 'reused batch numbers: % is missing, or its owner or security settings changed', v_known.name;
    end if;
    if v_actual.source_md5 <> (case when v_again then v_known.again else v_known.first_time end) then
      raise exception 'reused batch numbers: % is a later or unknown version (%)', v_known.name, v_actual.source_md5;
    end if;
  end loop;

  if (to_regclass('public.batch_former_numbers') is not null) <> v_again
    or (to_regprocedure('public.batch_number_given_up()') is not null) <> v_again
    or (to_regprocedure('public.batch_number_kept()') is not null) <> v_again
    or (select string_agg(t.tgname || ' ' || t.tgenabled::text, ', ' order by t.tgname) from pg_trigger t
          where t.tgrelid = 'public.batches'::regclass and t.tgname in ('batches_number_given_up', 'batches_number_kept'))
        is distinct from (case when v_again then 'batches_number_given_up O, batches_number_kept O' end) then
    raise exception 'reused batch numbers: only half of this migration is there';
  end if;

  if not v_again then
    alter function public.sync_pull_changes_b2_pre_role_credit(uuid, uuid, timestamptz, text, uuid, integer)
      rename to sync_pull_changes_b2_pre_reused_numbers;
  end if;
end
$reused_numbers_guard$;

create table if not exists public.batch_former_numbers (
  batch_id uuid not null references public.batches(id) on delete cascade,
  shop_id uuid not null references public.shops(id) on delete cascade,
  batch_no text not null,
  used_again_at timestamptz,
  primary key (batch_id, batch_no)
);
create index if not exists batch_former_numbers_number_idx
  on public.batch_former_numbers (shop_id, batch_no);
comment on table public.batch_former_numbers is
  'The numbers a batch had before, and since when the phones have to hear of it: another batch of that medicine got one, or a phone sent it again (migration 56).';

-- The server's own notes: no policy, and no right for anybody.
alter table public.batch_former_numbers enable row level security;
revoke all on table public.batch_former_numbers from public, anon, authenticated, service_role;

create or replace function public.batch_number_given_up()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  if tg_op = 'UPDATE' then
    -- With a space less behind it, it is the same number.
    if rtrim(new.batch_no) = rtrim(old.batch_no) then
      return null;
    end if;
    insert into batch_former_numbers (batch_id, shop_id, batch_no)
      values (old.id, old.shop_id, old.batch_no) on conflict do nothing;
  end if;
  update batch_former_numbers f set used_again_at = new.server_changed_at
    from batches b
    where f.shop_id = new.shop_id and f.batch_no = new.batch_no and f.batch_id <> new.id
      and b.id = f.batch_id and b.medicine_id = new.medicine_id;
  return null;
end
$fn$;

create or replace function public.batch_number_kept()
returns trigger language plpgsql security definer set search_path = public as $fn$
declare
  v_number text := new.batch_no;
begin
  if rtrim(new.batch_no) = rtrim(old.batch_no) then
    -- The same number. The spaces of a row that came first go. See 1.
    if length(new.batch_no) > length(old.batch_no) then
      v_number := old.batch_no;
    end if;
  else
    -- One it gave up, and another batch has it. See 7.
    update batch_former_numbers f set used_again_at = clock_timestamp()
      from batches o
      where f.batch_id = new.id and f.batch_no = rtrim(new.batch_no)
        and o.shop_id = new.shop_id and o.medicine_id = new.medicine_id and o.batch_no = f.batch_no;
    if found then
      v_number := old.batch_no;
    elsif exists (select 1 from batch_former_numbers f where f.batch_id = new.id and f.batch_no = rtrim(new.batch_no)) then
      v_number := rtrim(new.batch_no);
    end if;
  end if;
  if v_number <> new.batch_no then
    new.batch_no := v_number;
    -- A moment later than that phone's own change: so it hears of it, and asks nobody.
    new.updated_at := new.updated_at + interval '1 millisecond';
  end if;
  return new;
end
$fn$;

-- Only the triggers call them.
revoke all on function public.batch_number_given_up() from public, anon, authenticated, service_role;
revoke all on function public.batch_number_kept() from public, anon, authenticated, service_role;

create or replace trigger batches_number_given_up
  after insert or update of batch_no on public.batches
  for each row execute function public.batch_number_given_up();
create or replace trigger batches_number_kept
  before update of batch_no on public.batches
  for each row execute function public.batch_number_kept();

-- What the sale lines remember from before.
insert into public.batch_former_numbers (batch_id, shop_id, batch_no)
  select distinct b.id, b.shop_id, i.batch_no_snapshot
  from public.sale_items i join public.batches b on b.id = i.batch_id
  where i.batch_no_snapshot <> b.batch_no
  on conflict do nothing;
update public.batch_former_numbers set used_again_at = o.server_changed_at
  from public.batches b join public.batches o
    on o.shop_id = b.shop_id and o.medicine_id = b.medicine_id and o.id <> b.id
  where b.id = batch_id and o.batch_no = batch_former_numbers.batch_no and used_again_at is null;

create or replace function public.sync_pull_changes_b2_pre_role_credit(
  p_shop_id uuid, p_app_user_id uuid, p_since_updated_at timestamptz,
  p_since_table text, p_since_id uuid, p_limit integer
)
returns table(table_name text, row_id uuid, updated_at timestamptz, row_data jsonb)
language plpgsql security definer set search_path = public as $fn$
declare
  -- Whatever a phone says, no batch gets a time beyond this: not every phone could read it.
  v_latest constant timestamptz := '9000-01-01 00:00:00+00';
  v_since constant timestamptz := coalesce(p_since_updated_at, '-infinity');
  v_until timestamptz;
  v_has_list boolean;
  v_all_sales boolean;
  v_limit integer := p_limit;
  v_tables text[];
  v_ids uuid[];
  v_stamps timestamptz[];
  v_rows jsonb[];
  v_front_ids uuid[];
  v_front_stamps timestamptz[];
  v_front_rows jsonb[];
  v_front integer;
begin
  if not exists (select 1 from batch_former_numbers f where f.shop_id = p_shop_id and f.used_again_at is not null) then
    return query select p.* from sync_pull_changes_b2_pre_reused_numbers(
      p_shop_id, p_app_user_id, p_since_updated_at, p_since_table, p_since_id, p_limit) p;
    return;
  end if;

  v_has_list := sync_table_readable(p_app_user_id, 'batches');
  v_all_sales := user_has_permission(p_app_user_id, 'sale_history');

  -- The page, and a shorter one as long as what goes in front does not fit beside it.
  loop
    select array_agg(p.table_name order by p.place), array_agg(p.row_id order by p.place),
        array_agg(p.updated_at order by p.place), array_agg(p.row_data order by p.place)
      into v_tables, v_ids, v_stamps, v_rows
      from sync_pull_changes_b2_pre_reused_numbers(
        p_shop_id, p_app_user_id, p_since_updated_at, p_since_table, p_since_id, v_limit
      ) with ordinality p(table_name, row_id, updated_at, row_data, place);
    if v_ids is null then
      return;
    end if;
    v_until := v_stamps[cardinality(v_ids)];

    -- One statement: the numbers it goes by and the rows it sends are of the same moment.
    with recursive former as (
      -- Who gave up which number, and when the pull is there. Who has the list has heard of the others. See 3.
      select f.batch_no as gave_up, t.moment, b.id, b.medicine_id, b.batch_no
      from batch_former_numbers f
      join batches b on b.id = f.batch_id
      join medicines m on m.id = b.medicine_id
      cross join lateral (select greatest(f.used_again_at, m.server_changed_at) as moment) t
      where f.shop_id = p_shop_id and b.shop_id = p_shop_id and (t.moment > v_since or not v_has_list)
    ), lets_go(id, medicine_id, batch_no, for_batch) as (
      -- Which batch has such a number now, when the page passes that moment or has that batch. See 4.
      select o.id, o.medicine_id, o.batch_no, null::uuid
      from former w
      join batches o on o.shop_id = p_shop_id and o.medicine_id = w.medicine_id and o.batch_no = w.gave_up
      where o.id = any (v_ids) or (v_has_list and w.moment <= v_until)
      union
      -- Who lets go for it, and who for that one, and so on. See 1. Without the list only what their sales name. See 6.
      select w.id, w.medicine_id, w.batch_no, g.id
      from lets_go g join former w on w.medicine_id = g.medicine_id and w.gave_up = g.batch_no and w.id <> g.id
      where v_has_list or exists (
        select 1 from sale_items i join sales x on x.id = i.sale_id
        where i.shop_id = p_shop_id and i.batch_id = w.id and (v_all_sales or x.staff_id = p_app_user_id))
    ), front as (
      select b.id, v.stamp, (to_jsonb(b.*) - 'server_changed_at')
          || jsonb_build_object('batch_no', v.batch_no, 'updated_at', v.updated_at) as data
      from batches b
      cross join lateral (
        select exists (select 1 from lets_go g where g.for_batch = b.id) as waits,
          -- See 2.
          greatest(least(b.updated_at, v_latest), (
            select max(least(m.created_at, v_latest)) from inventory_movements m where m.batch_id = b.id
          )) + interval '2 milliseconds' * (select count(*) from batch_former_numbers f where f.batch_id = b.id) as newer
      ) t
      cross join lateral (
        select v_stamps[1] - interval '2 microseconds' as stamp, b.batch_no || repeat(' ', 1 + floor(random() * 5)::integer) as batch_no,
          t.newer - interval '1 millisecond' as updated_at
        where t.waits
        union all
        select v_stamps[1] - interval '1 microsecond' * (case when t.waits then 1 else 2 end), b.batch_no, t.newer
      ) v
      where b.id in (select g.id from lets_go g where g.for_batch is not null)
    )
    select array_agg(f.id), array_agg(f.stamp), array_agg(f.data), count(*)
      into v_front_ids, v_front_stamps, v_front_rows, v_front from front f;

    exit when v_front = 0 or p_limit is null or v_limit <= 1 or cardinality(v_ids) + v_front <= p_limit;
    v_limit := greatest(1, least(v_limit - 1, case when v_front < p_limit then p_limit - v_front else v_limit / 2 end));
  end loop;

  return query
  with answer(name, id, stamp, data) as (
    select 'batches', f.* from unnest(v_front_ids, v_front_stamps, v_front_rows) f
    union all
    select p.* from unnest(v_tables, v_ids, v_stamps, v_rows) p
  )
  select a.* from answer a
  union all
  -- See 5: a page that was cut is filled up.
  select f.* from (select a.* from answer a order by a.stamp, a.name, a.id limit 1) f
  cross join generate_series(1, case when v_limit < p_limit then p_limit - cardinality(v_ids) - v_front end)
  order by 3, 1, 2;
end
$fn$;

-- Only sync_pull_changes_b2 calls the one, as its owner, and that one the other.
revoke all on function public.sync_pull_changes_b2_pre_role_credit(uuid, uuid, timestamptz, text, uuid, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.sync_pull_changes_b2_pre_reused_numbers(uuid, uuid, timestamptz, text, uuid, integer)
  from public, anon, authenticated, service_role;

commit;
