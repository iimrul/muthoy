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
--      own, and a sale sets the batch it has to the time of that sale; or
--   c. a number was corrected on that phone too, and that came too late: the server
--      had a later change of that batch from another phone already.
-- It need not be rare. The panel's sheet (51) brings a line without a number in as
-- "NO-BATCH". Where the pharmacy has put the right number since, the next sheet without
-- numbers brings a second batch of that name, and that in many medicines at once.
--
-- THE FIX. The server writes down the other numbers of a batch: the one it had before a
-- correction, and the one of a correction that came too late, for the phone that sent it
-- has that one (batch_former_numbers). Once two batches of a medicine have, or had, the
-- same number, neither comes alone: every page with such a batch has all of them of that
-- medicine in front, as the server has them and as of now. After it the phone has these
-- under the numbers of the server, and those are all different, whichever it had before.
-- A batch that only has, or had, numbers of its own is in the way of none. Every other
-- page is the page of 54, to the letter, unless it was cut before such a batch (4).
-- Neither the app nor the Edge function has to change.
--
-- 1. Each of them comes twice: first with a mark behind its number, then as it is. So
--    all have let go of their numbers before one is taken, also when two had been the
--    wrong way round. The mark is a no-break space. No number ends with one: the app and
--    the panel take it off, and so does the server. A phone stores a page as a whole, so
--    nobody sees the first row. Nor does it stay behind in a question ("changed on two
--    phones"): that one keeps the last row that is not the same as what the phone has not
--    sent. The second never is the same, for its purchase price comes as text, and that
--    is the same amount to the phone's database.
--
-- 2. As of now, so that a phone takes them although it sold or changed one since. What
--    the server keeps, and by that which of two changes wins, is as it was, but for one
--    case (WHAT IT COSTS). A change that was made before and comes later, from a phone
--    without a connection, brings them all once more. When the server knows that a phone
--    sold or changed one by a clock that is ahead, it is as of then. After such a sale it
--    is also later by a hundredth of the time since, or a phone that has had it as of then
--    would not take what is changed in between.
--
-- 3. Archived ones, too: on a phone they still have their numbers. But of a medicine a
--    hundred at the most, those that were changed last, so that there is room for the
--    page. Its other batches stay out of it. With them, a medicine that once had a number
--    twice would bring more rows with every year, for good.
--
-- 4. A phone asks for more only after a full page. So the rows in front take the
--    place of as many others: a page is cut to what fits beside them, and filled up
--    with its first row, which a phone skips when it has it. Only when a single row
--    needs a whole page in front of it is that page longer, and then the phone goes
--    on at its next sync.
--
-- 5. Whoever may not open the list of batches is still sent no batch but those
--    their sales name (54).
--
-- 6. A phone sends a batch as a whole. One that has not heard of the correction sends
--    the old number along with a new price. While no other batch has that number the
--    batch takes it back, as before. But when another one has it, the server had to
--    refuse the price with it. Now the batch keeps the number it has, and the rest is
--    taken.
--
-- WHAT IT COSTS, for these batches and no other. As of now is also newer than a change
-- of such a batch that a phone made itself and the server refused, or has not got yet:
-- somebody signs in there, or comes back from another pharmacy, before it was sent, or it
-- is saved while a sync is under way. That phone then shows what the server has, and
-- sells at that price. A change that is sent later is not lost: the phone shows it again
-- with the sync after that one. But "keep mine", and one more change of that batch in
-- between, send what the phone shows. It asks about each such change, also where both
-- sides are the same (1). Only the app can do better: by not writing over what it has not
-- sent. And where they came as of a clock that is ahead, "keep mine" brings that time to
-- the server, which then takes no other change of that batch until it has come.
-- It costs time, too. A page that is cut is read again, mostly once or twice, and where
-- many medicines have such a number a new phone needs more pages for its first sync.
--
-- WHAT COMES WITH IT. Of such a batch a phone also takes a new price or expiry date that
-- it refuses elsewhere, for having sold the batch before it heard of that.
--
-- FROM BEFORE. A correction made before this migration is known only when the batch
-- had been sold under its old number, for the sale line says so. A phone that stopped
-- at such a number goes on by itself at its next sync. Where no sale line says it, the
-- phone goes on once the second batch gets another number, or both of two that had been
-- the wrong way round.
--
-- NOT SOLVED HERE.
--   - A number that only one phone has, for the server refused it or has not got it yet:
--     two put the other way round, an old batch given a number that came in elsewhere, or
--     a new batch, as when the same one was added on two phones. When the batch that has
--     this number on the server comes, that phone stops, as before; and that can be sooner,
--     for with one of those in front come the others. It goes on once the batch that has it
--     there gets another number. Whoever has to sign in on that phone first cannot, until
--     the one on the server does.
--   - A phone that ignored a correction, for having sold the batch since, shows the old
--     number until another batch gets it, or that batch is changed again.
--   - A phone that sold or changed such a batch by a clock that is ahead, and the server
--     does not know of it: it waits until that time has come.
--   - A medicine with more than a hundred batches that have or had such a number.
--   - A phone that has the whole list and is now used by somebody who may not open
--     it, when their sales name only the second batch. The owner signs in on it once.

begin;

-- The trigger and the reference need the batches without writers for a moment. Rather
-- give up than keep the pharmacies waiting behind a change that does not come to an end.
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
      (2, 'sync_pull_changes_b2_pre_role_credit', v_pull, '49288823edd045a6241040778c59c58d', 'b9b788bff5a8aa19f83642d792d49ce2'),
      (3, 'sync_pull_changes_b2_pre_reused_numbers', v_pull, null, '49288823edd045a6241040778c59c58d'),
      (4, 'sync_pull_changes_b2_pre_parents', v_pull, '1673e24f8e69520c0083a04dd16d2acc', '1673e24f8e69520c0083a04dd16d2acc'),
      (5, 'batch_number_corrected', '()', null, '50d041ce9ba859a963a8a2b561947b5f')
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
    or (to_regprocedure('public.batch_number_corrected()') is not null) <> v_again
    or (select t.tgenabled::text from pg_trigger t
          where t.tgrelid = 'public.batches'::regclass and t.tgname = 'batches_number_corrected')
        is distinct from (case when v_again then 'O' end) then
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
  -- The batch's, and it goes with the batch. With a reference of its own a correction
  -- would wait for whoever has locked the pharmacy, as a stock-in paid in cash has, and
  -- that one may be waiting for the batch.
  shop_id uuid not null,
  batch_no text not null,
  primary key (batch_id, batch_no)
);
create index if not exists batch_former_numbers_shop_idx
  on public.batch_former_numbers (shop_id);
comment on table public.batch_former_numbers is
  'Other numbers of a batch: those it had before, and those a phone may have it under because its correction came too late (migration 56).';

-- The server's own notes: no policy, and no right for anybody.
alter table public.batch_former_numbers enable row level security;
revoke all on table public.batch_former_numbers from public, anon, authenticated, service_role;

create or replace function public.batch_number_corrected()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  -- See 1: no number ends with the mark.
  new.batch_no := rtrim(new.batch_no, chr(160));

  if tg_op = 'INSERT' then
    -- What a phone sends is an "insert ... on conflict", and one that comes too late is
    -- dropped after this. But that phone has the batch under the number it sent. The batch
    -- is locked first, as that insert would do next: so nobody changes it in between, and
    -- two of these do not wait for each other.
    perform 1 from batches b where b.id = new.id and b.shop_id = new.shop_id for update;
    insert into batch_former_numbers (batch_id, shop_id, batch_no)
      select b.id, b.shop_id, new.batch_no from batches b
      where b.id = new.id and b.shop_id = new.shop_id
        and b.updated_at >= new.updated_at and b.batch_no <> new.batch_no
      on conflict do nothing;
    return new;
  end if;

  if new.batch_no = old.batch_no then
    return new;
  end if;

  -- See 6: one it had before. When another batch has it, this one keeps the number it has.
  if exists (select 1 from batch_former_numbers f where f.batch_id = new.id and f.batch_no = new.batch_no)
    and exists (select 1 from batches o where o.shop_id = new.shop_id and o.medicine_id = new.medicine_id
      and o.batch_no = new.batch_no and o.id <> new.id) then
    new.batch_no := old.batch_no;
    return new;
  end if;

  insert into batch_former_numbers (batch_id, shop_id, batch_no)
    values (old.id, old.shop_id, old.batch_no)
    on conflict do nothing;
  return new;
end
$fn$;

-- Only the trigger calls it.
revoke all on function public.batch_number_corrected() from public, anon, authenticated, service_role;

create or replace trigger batches_number_corrected
  before insert or update of batch_no on public.batches
  for each row execute function public.batch_number_corrected();

-- What the sale lines remember from before.
insert into public.batch_former_numbers (batch_id, shop_id, batch_no)
  select distinct b.id, b.shop_id, i.batch_no_snapshot
  from public.sale_items i join public.batches b on b.id = i.batch_id
  where i.batch_no_snapshot <> b.batch_no
  on conflict do nothing;

create or replace function public.sync_pull_changes_b2_pre_role_credit(
  p_shop_id uuid, p_app_user_id uuid, p_since_updated_at timestamptz,
  p_since_table text, p_since_id uuid, p_limit integer
)
returns table(table_name text, row_id uuid, updated_at timestamptz, row_data jsonb)
language plpgsql security definer set search_path = public as $fn$
declare
  -- Whatever a phone says, no batch gets a time beyond this: not every phone could read it.
  v_latest constant timestamptz := '9000-01-01 00:00:00+00';
  -- See 3.
  v_most constant integer := 100;
  v_now timestamptz;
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
  v_fits integer;
begin
  if not exists (select 1 from batch_former_numbers f where f.shop_id = p_shop_id) then
    return query select p.* from sync_pull_changes_b2_pre_reused_numbers(
      p_shop_id, p_app_user_id, p_since_updated_at, p_since_table, p_since_id, p_limit) p;
    return;
  end if;

  v_has_list := sync_table_readable(p_app_user_id, 'batches');
  v_all_sales := user_has_permission(p_app_user_id, 'sale_history');

  -- The page, and a shorter one as long as what goes in front does not fit beside it. It
  -- is read again: what comes early with a row (52) must be left out with that row.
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
    v_now := clock_timestamp();

    -- One statement: the numbers it goes by and the rows it sends are of the same moment.
    with here as (
      -- The batches of this page, and at which row each comes.
      select b.id, b.medicine_id, p.place
      from unnest(v_ids) with ordinality p(id, place) join batches b on b.id = p.id and b.shop_id = p_shop_id
    ), numbers as (
      -- Every number that a batch of their medicines has, or had.
      select b.medicine_id, b.id, b.batch_no
      from batches b
      where b.shop_id = p_shop_id and b.medicine_id in (select e.medicine_id from here e)
      union
      select b.medicine_id, b.id, f.batch_no
      from batch_former_numbers f join batches b on b.id = f.batch_id
      where f.shop_id = p_shop_id and b.shop_id = p_shop_id and b.medicine_id in (select e.medicine_id from here e)
    ), sharing as (
      -- The batches with a number that another one of that medicine has, or had.
      select distinct n.medicine_id, n.id
      from (select m.*, count(*) over (partition by m.medicine_id, m.batch_no) as batches from numbers m) n
      where n.batches > 1
    ), named as (
      -- The medicines with one of them in this page, and at which row the first one comes.
      select e.medicine_id, min(e.place) as first
      from here e join sharing s on s.id = e.id
      group by e.medicine_id
    ), chosen as (
      -- See 3 and 5: the ones that were changed last, should they be too many.
      select n.first, b as batch, row_number() over (
          partition by b.medicine_id order by b.server_changed_at desc, b.id) as place
      from named n join sharing s on s.medicine_id = n.medicine_id join batches b on b.id = s.id
      where v_has_list or exists (
        select 1 from sale_items i join sales x on x.id = i.sale_id
        where i.shop_id = p_shop_id and i.batch_id = b.id and (v_all_sales or x.staff_id = p_app_user_id))
    ), front as (
      -- See 1 and 2: each with the mark first, and a millisecond later as it is.
      select c.first, (c.batch).id, v_stamps[1] - interval '1 microsecond' * (2 - r.clean) as stamp,
        (to_jsonb(c.batch) - 'server_changed_at') || jsonb_build_object(
          'batch_no', (c.batch).batch_no || repeat(chr(160), 1 - r.clean),
          'purchase_price', (c.batch).purchase_price::text,
          'updated_at', t.newer + interval '1 millisecond' * (1 + r.clean)) as data
      from chosen c
      cross join lateral (
        select greatest(v_now, least((c.batch).updated_at, v_latest), (
            select max(least(m.created_at, v_latest) + (v_now - m.server_changed_at) / 100)
            from inventory_movements m where m.batch_id = (c.batch).id)) as newer
      ) t
      cross join generate_series(0, 1) r(clean)
      where c.place <= v_most
    )
    -- v_fits: how many rows from the beginning of the page fit beside what they bring. For
    -- each row in front, be it the nth, they end before the one that brings it or leave
    -- room for n.
    select array_agg(f.id), array_agg(f.stamp), array_agg(f.data), count(*), min(greatest(f.first - 1, p_limit - f.nth))
      into v_front_ids, v_front_stamps, v_front_rows, v_front, v_fits
      from (select f.*, row_number() over (order by f.first) as nth from front f) f;

    exit when v_front = 0 or p_limit is null or v_limit <= 1 or cardinality(v_ids) + v_front <= p_limit;
    v_limit := greatest(1, least(v_limit - 1, v_fits));
  end loop;

  return query
  with answer(name, id, stamp, data) as (
    select 'batches', f.* from unnest(v_front_ids, v_front_stamps, v_front_rows) f
    union all
    select p.* from unnest(v_tables, v_ids, v_stamps, v_rows) p
  )
  select a.* from answer a
  union all
  -- See 4: a page that was cut is filled up.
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
