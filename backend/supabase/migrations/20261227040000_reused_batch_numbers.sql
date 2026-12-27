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
-- THE FIX. The server writes down which numbers a batch had before
-- (batch_former_numbers). A page with a batch whose number was another batch's
-- now starts with that other batch, twice: first under a number that nobody can
-- have ("B1 #" and its id), then under its own. A phone stores a page as a whole,
-- so nobody ever sees the first. Neither the app nor the Edge function changes.
--
-- 1. The number that other batch has now may have been a third one's, and so on;
--    those let go of theirs as well. Two numbers the wrong way round are a circle.
--
-- 2. A batch whose number was ever corrected, or was another's before, goes out
--    with the time it is sent, so that no phone has a later one for it. When it was
--    sold on a phone whose clock is ahead, that time is just after the sale, and a
--    little later with every correction. Only the row that is sent says so. What
--    the server keeps, and by that which of two edits wins, does not change.
--
-- 3. A page keeps to p_limit as in 52: the extra rows take the place of as many
--    others. Only a page that would need p_limit of them (over 160 batches that
--    let go) is longer, and then the phone goes on at its next sync.
--
-- 4. Whoever may not open the list of batches is still sent no batch but those
--    their sales name (54). Theirs comes under the number that nobody can have; what
--    the app shows for a sale is the number written down with that sale.
--
-- 5. The page of 54 itself is not touched, and a pharmacy where no number was ever
--    corrected gets it as it is.
--
-- FROM BEFORE. A correction made before this migration is known only when the batch
-- was sold under its old number, for the sale line says so. A phone that stopped at
-- such a number goes on by itself at its next sync.
--
-- NOT SOLVED HERE. Two phones that each add a batch under the same new number while
-- they are offline: there no batch ever gave the number up. And a phone whose clock
-- is ahead, with a sale of such a batch that the server refused, waits until the
-- time of that sale has come; then it goes on by itself.

begin;

-- The trigger needs the batches to itself for a moment. Rather give up than keep
-- the shops waiting behind a long read.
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
      (2, 'sync_pull_changes_b2_pre_role_credit', v_pull, '49288823edd045a6241040778c59c58d', 'cb428ab3fccf57a93fb2ad782da0f38a'),
      (3, 'sync_pull_changes_b2_pre_reused_numbers', v_pull, null, '49288823edd045a6241040778c59c58d'),
      (4, 'sync_pull_changes_b2_pre_parents', v_pull, '1673e24f8e69520c0083a04dd16d2acc', '1673e24f8e69520c0083a04dd16d2acc'),
      (5, 'batch_number_given_up', '()', null, '987110299335572f7f03f0ca7415d98f')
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
    or (select t.tgenabled::text from pg_trigger t
          where t.tgrelid = 'public.batches'::regclass and t.tgname = 'batches_number_given_up')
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
  shop_id uuid not null references public.shops(id) on delete cascade,
  medicine_id uuid not null references public.medicines(id) on delete cascade,
  batch_no text not null,
  times integer not null default 1,
  primary key (batch_id, medicine_id, batch_no)
);
create index if not exists batch_former_numbers_number_idx
  on public.batch_former_numbers (shop_id, medicine_id, batch_no);
comment on table public.batch_former_numbers is
  'The numbers a batch had before, among the batches of a medicine, and how often it gave them up. Only the pull reads it (migration 56).';

-- The server's own notes: no policy, and no right for anybody.
alter table public.batch_former_numbers enable row level security;
revoke all on table public.batch_former_numbers from public, anon, authenticated, service_role;

create or replace function public.batch_number_given_up()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  insert into batch_former_numbers as f (batch_id, shop_id, medicine_id, batch_no)
    values (old.id, old.shop_id, old.medicine_id, old.batch_no)
    on conflict (batch_id, medicine_id, batch_no) do update set times = f.times + 1;
  return null;
end
$fn$;

-- Only the trigger calls it.
revoke all on function public.batch_number_given_up() from public, anon, authenticated, service_role;

create or replace trigger batches_number_given_up
  after update on public.batches
  for each row when ((old.medicine_id, old.batch_no) is distinct from (new.medicine_id, new.batch_no))
  execute function public.batch_number_given_up();

-- What the sale lines remember from before.
insert into public.batch_former_numbers (batch_id, shop_id, medicine_id, batch_no)
  select distinct b.id, b.shop_id, i.medicine_id, i.batch_no_snapshot
  from public.sale_items i join public.batches b on b.id = i.batch_id
  where i.batch_no_snapshot is not null
    and (i.medicine_id, i.batch_no_snapshot) is distinct from (b.medicine_id, b.batch_no)
  on conflict do nothing;

create or replace function public.sync_pull_changes_b2_pre_role_credit(
  p_shop_id uuid, p_app_user_id uuid, p_since_updated_at timestamptz,
  p_since_table text, p_since_id uuid, p_limit integer
)
returns table(table_name text, row_id uuid, updated_at timestamptz, row_data jsonb)
language plpgsql security definer set search_path = public as $fn$
declare
  v_now constant timestamptz := clock_timestamp();
  v_has_list constant boolean := sync_table_readable(p_app_user_id, 'batches');
  v_limit integer := p_limit;
  v_tables text[];
  v_ids uuid[];
  v_stamps timestamptz[];
  v_rows jsonb[];
  v_let_go uuid[];
  v_medicines uuid[];
  v_extra integer;
begin
  if not exists (select 1 from batch_former_numbers f where f.shop_id = p_shop_id) then
    return query select p.* from sync_pull_changes_b2_pre_reused_numbers(
      p_shop_id, p_app_user_id, p_since_updated_at, p_since_table, p_since_id, p_limit) p;
    return;
  end if;

  -- The page, and once more if the batches that let go do not fit beside it.
  for v_round in 1..2 loop
    select array_agg(p.table_name order by p.place), array_agg(p.row_id order by p.place),
        array_agg(p.updated_at order by p.place), array_agg(p.row_data order by p.place)
      into v_tables, v_ids, v_stamps, v_rows
      from sync_pull_changes_b2_pre_reused_numbers(
        p_shop_id, p_app_user_id, p_since_updated_at, p_since_table, p_since_id, v_limit
      ) with ordinality p(table_name, row_id, updated_at, row_data, place);
    if v_ids is null then
      return;
    end if;
    exit when v_round = 2 or not v_has_list;

    with recursive sent(id, lets_go) as (
      select p.id, false from unnest(v_tables, v_ids) p(name, id) where p.name = 'batches'
      union
      -- Whoever had the number of a batch that is sent, and is then sent itself.
      select f.batch_id, true
      from sent s
      join batches b on b.id = s.id
      join batch_former_numbers f on f.shop_id = b.shop_id and f.medicine_id = b.medicine_id
        and f.batch_no = b.batch_no and f.batch_id <> b.id
    )
    select array_agg(distinct b.id), array_agg(distinct b.medicine_id), 2 * count(distinct b.id) + count(distinct b.medicine_id)
      into v_let_go, v_medicines, v_extra
      from sent s join batches b on b.id = s.id
      where s.lets_go;
    exit when v_let_go is null or p_limit is null or cardinality(v_ids) + v_extra <= p_limit;
    v_limit := greatest(p_limit - v_extra, 1);
  end loop;

  return query
  with numbered as (
    -- Of the batches that are sent, those whose number was corrected or was
    -- another's: all as they are at this moment, when no two have the same.
    select b.id, t.was_anothers,
      (to_jsonb(b.*) - 'server_changed_at') || jsonb_build_object(
        'updated_at', t.at + interval '1 millisecond', 'batch_no', b.batch_no || ' #' || b.id) as nobodys_number,
      (to_jsonb(b.*) - 'server_changed_at') || jsonb_build_object(
        'updated_at', t.at + interval '2 milliseconds') as its_number
    from batches b
    cross join lateral (
      select exists (
          select 1 from batch_former_numbers f where f.shop_id = b.shop_id and f.medicine_id = b.medicine_id
            and f.batch_no = b.batch_no and f.batch_id <> b.id
        ) as was_anothers,
        -- Now, or later still where a phone's clock is ahead, and with every correction
        -- later than both rows sent after the one before. A phone reads milliseconds.
        date_trunc('milliseconds', greatest(v_now, b.updated_at, (
          select max(greatest(m.created_at, m.updated_at)) from inventory_movements m where m.batch_id = b.id
        ))) + interval '2 milliseconds' * coalesce((
          select sum(f.times) from batch_former_numbers f where f.batch_id = b.id
        ), 0) as at
    ) t
    where b.shop_id = p_shop_id
      and (b.id = any(v_let_go) or b.id in (select p.id from unnest(v_tables, v_ids) p(name, id) where p.name = 'batches'))
      and (t.was_anothers or exists (select 1 from batch_former_numbers f where f.batch_id = b.id))
  )
  select p.name, p.id, p.stamp,
    case when n.id is null then p.data when n.was_anothers and not v_has_list then n.nobodys_number else n.its_number end
  from unnest(v_tables, v_ids, v_stamps, v_rows) p(name, id, stamp, data)
  left join numbered n on p.name = 'batches' and n.id = p.id
  -- Before all these: every batch that lets go, and only then their own numbers.
  union all
  select 'batches', n.id, v_stamps[1] - interval '2 microseconds', n.nobodys_number from numbered n where n.id = any(v_let_go)
  union all
  select 'batches', n.id, v_stamps[1] - interval '1 microsecond', n.its_number from numbered n where n.id = any(v_let_go)
  union all
  select 'medicines', m.id, v_stamps[1] - interval '2 microseconds', to_jsonb(m.*) - 'server_changed_at'
  from medicines m where m.id = any(v_medicines)
  order by 3, 1, 2;
end
$fn$;

-- Only sync_pull_changes_b2 calls the one, as its owner, and that one the other.
revoke all on function public.sync_pull_changes_b2_pre_role_credit(uuid, uuid, timestamptz, text, uuid, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.sync_pull_changes_b2_pre_reused_numbers(uuid, uuid, timestamptz, text, uuid, integer)
  from public, anon, authenticated, service_role;

commit;
