-- Migration 49 (founder 2026-12-01, "অনুমোদন: DEV, তারপর PROD"): a stock
-- movement no longer moves its batch's updated_at.
--
-- Found while testing migration 48. apply_inventory_movement (2026-08-18) set
-- batches.updated_at = greatest(updated_at, now()) on every movement, so other
-- phones' pull cursors would pass the batch and fetch its new stock. Since
-- migration 44 the pull pages by server_changed_at, which its trigger stamps on
-- every insert and update of a batch, this one included; and phones never take
-- stock or oversold_at from the wire (they derive both from their own movement
-- ledger, db/sync-helpers.ts preservedLocalFields). The bump therefore no
-- longer carries anything, and it did harm: updated_at is the last-write-wins
-- clock for a batch's metadata (price, expiry, batch number). A phone edit made
-- BEFORE a sale of that batch reached the server was older than the bumped
-- server row and was skipped as stale — "applied", changed nothing, silently.
-- The editing phone, pulling the bumped row, also overwrote its own unpushed
-- edit locally.
--
-- Now the movement changes stock (and oversold_at, as before) and nothing
-- else; updated_at stays the time of the last metadata write. Rows bumped
-- before this migration keep their value; a later edit with a later clock
-- wins as usual. No table, column, trigger or ACL change: only the trigger
-- function's body loses the bump. Rollback class B: redeploy the 2026-08-18
-- body (20260818000000_inventory_movement_ledger.sql).
--
-- DEV first; PROD with the founder's approval of this step (CLAUDE.md 16).

-- Fail closed: the function must still be the 2026-08-18 body (CRLF-normalised
-- fingerprint), with the bump, or this migration's own body on a re-apply.
do $movement_time_guard$
declare
  v_original constant text := '50213651efacb02d9a38c20a535e3115';
  v_this constant text := 'aeb10ede69897d958152b9b95569510b';
  v_actual record;
begin
  select md5(replace(p.prosrc, chr(13)||chr(10), chr(10))) source_md5,
    pg_get_userbyid(p.proowner) owner, p.prosecdef, p.proconfig
    into v_actual from pg_proc p
   where p.oid = to_regprocedure('public.apply_inventory_movement()');
  if not found then
    raise exception 'movement time: apply_inventory_movement() is missing';
  end if;
  if v_actual.owner <> 'postgres' or v_actual.prosecdef
     or v_actual.proconfig is distinct from array['search_path=public']::text[] then
    raise exception 'movement time: owner or security settings changed';
  end if;
  if v_actual.source_md5 not in (v_original, v_this) then
    raise exception 'movement time: unknown body % (expected the 2026-08-18 ledger trigger)', v_actual.source_md5;
  end if;
end
$movement_time_guard$;

create or replace function public.apply_inventory_movement()
returns trigger language plpgsql set search_path = public as $fn$
begin
  perform set_config('muthoy.ledger_apply', 'on', true);
  update batches
     set stock = stock + new.change_qty,
         -- Deliberately allowed to go negative. Offline sales on two phones
         -- can together outrun real stock; those sales physically happened and
         -- the customers left with the medicine. Refusing the movement to keep
         -- the number tidy would be the actual data loss. Mark it instead, so
         -- reconciliation can surface a recount, and let reads clamp what they
         -- DISPLAY at zero.
         oversold_at = case
           when stock + new.change_qty < 0 and oversold_at is null then now()
           else oversold_at
         end
         -- No updated_at here (migration 49): it is the batch metadata's
         -- last-write-wins clock. Other phones still learn the new quantity:
         -- the server_changed_at trigger stamps this update (migration 44).
   where id = new.batch_id;

  if not found then
    perform set_config('muthoy.ledger_apply', 'off', true);
    raise exception 'inventory movement % references unknown batch %', new.id, new.batch_id
      using errcode = 'MU005';
  end if;

  perform set_config('muthoy.ledger_apply', 'off', true);
  return new;
end
$fn$;
