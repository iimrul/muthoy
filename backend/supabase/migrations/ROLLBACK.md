# Rollback and recovery — per migration

H-11 C1 and C4. Companion to [README.md](README.md), which owns migration ORDER
and rollout STATUS. This file owns one question only: **when a migration turns
out to be wrong, what is the way back?**

It is deliberately not a set of `down.sql` files. A plausible-looking reverse
script for a step that cannot actually be reversed is worse than none — it
invites someone to run it at the moment they are least able to check it.

Nothing here has been rehearsed. The rehearsal is C5, against the finished
Wave-2 state. Treat this as the plan it is until that rehearsal signs it off.

> **Corrected 2026-09-20.** The first version of this table classified
> migrations by grepping for DML anywhere in the file, which counted `UPDATE`
> and `INSERT` statements living inside `CREATE OR REPLACE FUNCTION` bodies.
> Those are runtime code the migration *ships*, not data the migration
> *writes*. Seven migrations were marked forward-only on that mistake, and the
> headline count was wrong by the same seven. The classification is now
> produced by [`scripts/classify-migrations.mjs`](../../../scripts/classify-migrations.mjs),
> which strips function and trigger bodies first, and
> `apps/mobile/tests/migration-rollback-classification.test.ts` fails if this
> document stops matching it.

<!-- rollback-classification:start -->
**A: 9 · B: 37 · C: 11 — of 57.**

PostgreSQL classifications: `20260813000000_initial_schema` (C) · `20260817000000_admin_read_grants` (A) · `20260817000100_sync_roles_read_grant` (A) · `20260818000000_inventory_movement_ledger` (B) · `20260818000100_sync_batches_stock_server_derived` (B) · `20260819000000_staff_device_login` (C) · `20260821000000_phase_b1_navigation_roles` (B) · `20260821010000_phase_b2_sales_inventory_sync` (C) · `20260822000000_owner_dashboard_credit_period` (A) · `20260822010000_b3_group1_shop_settings` (B) · `20260823000000_b3_group2_payment_note` (A) · `20260823010000_b3_group2_cash_reconcile` (A) · `20260823020000_b3_group2_sync_completion` (B) · `20260823030000_b3_group3_expense_category_taxonomy` (C) · `20260823040000_b3_groups456_schema_additions` (B) · `20260823050000_b3_groups456_sync_completion` (B) · `20260824000000_b3_group7_purchase_return_sync` (B) · `20260825000000_inventory_add_purchase_sync` (B) · `20260827000000_b3_group8_report_indexes` (C) · `20260827010000_b3_group9_sale_tax_snapshot` (B) · `20260831000000_b4_commercial_platform` (C) · `20260905000000_b4_canonical_onboarding` (B) · `20260907000000_h7_security_hardening` (B) · `20260907010000_h7_revoke_api_role_truncate` (A) · `20260907020000_h7_fix_pass_b` (C) · `20260909000000_h7_actor_binding_staff_reactivation` (B) · `20260923000000_a23_device_registry` (B) · `20260926000000_a23_persistent_enrollment_holds` (B) · `20261001000000_h5_auth_sms_dispatch` (B) · `20261004000000_h5_sms_dispatch_claim_owner` (C) · `20261005000000_h5_revoke_auth_user_sessions` (B) · `20261008000000_h9_enrollment_hold_constraint_normalization` (B) · `20261008000100_h9_sync_staging_cleanup_schedule` (A) · `20261015000000_h9_api_role_table_privileges` (A) · `20261023000000_e4_batch3_admin_platform` (C) · `20261030000000_e4b_publication_snapshots` (B) · `20261031000000_e11_entitlement_verification` (B) · `20261111000000_role_switch_credit_link_contract` (B) · `20261115172840_staff_sale_credit_reconciliation` (B) · `20261116020000_staff_reconciliation_server_clock` (B) · `20261121000000_admin_plan_grants` (B) · `20261122000000_admin_grant_cycle` (C) · `20261123000000_owner_session_shop_and_pin` (B) · `20261126000000_sync_pull_server_clock` (B) · `20261127000000_staff_opening_stock` (B) · `20261130000000_staff_opening_stock_hardening` (B) · `20261201000000_held_sale_completion_order` (B) · `20261201010000_staff_price_floor_everywhere` (B) · `20261201020000_movement_keeps_batch_edit_time` (B) · `20261215000000_admin_accounts` (A) · `20261226000000_admin_medicine_upload` (B) · `20261227000000_sync_pull_sends_parents` (B) · `20261227010000_sellers_get_medicines` (B) · `20261227020000_sales_bring_what_they_name` (B) · `20261227030000_credit_viewers_get_credits` (B) · `20261227040000_reused_batch_numbers` (C) · `20261227050000_one_cash_drawer_per_day` (B)

SQLite migration-time data writes: `0001` · `0002` · `0006` · `0007` · `0009` · `0010` · `0011` · `0012` · `0018` · `0024` · `0029` · `0033` · `0034`

SQLite table drops: `0006` · `0011` · `0012` · `0033`
<!-- rollback-classification:end -->

---

## 1. The decision table (C4)

| Failure class | Symptom | Action | Who decides |
|---|---|---|---|
| **Deploy failure** | The migration aborted; the ledger shows it unapplied | Fix forward. Nothing ran, so nothing needs undoing | Engineer |
| **Additive step, wrong shape** | A new column/index/grant is wrong, nothing written through it yet | Reverse the single object (class A) | Engineer |
| **Function/policy regression** | A dispatcher or RLS policy refuses valid work | Re-deploy the previous definition from git (class B) | Engineer |
| **Backfill wrote wrong values** | A class C step produced wrong rows | **Restore from backup.** Never "correct" a backfill with a second backfill unless the prechecks proved the exact affected set | Founder |
| **Money or stock discrepancy** | `ledger_invariant.sql` fails, or a shop's cash/stock disagrees | **Stop. Restore from backup.** No forward fix touches money without the founder | Founder |
| **Device database unusable** | The SQLCipher migration failed, or SQLite is corrupt | No rollback exists on the device. Re-hydrate from the server (§3) | Engineer, then founder if any row is lost |
| **Cross-shop leakage** | A shop can read another shop's rows | Cut access first (stop the function deploy), then restore | Founder |

Two rules sit above the table:

1. **A backfill is never rolled back by another backfill** unless the precheck
   identified the exact rows. The expense-taxonomy and business-date steps both
   rewrite existing rows in place; a "corrective" second pass over a set nobody
   measured makes the loss permanent.
2. **Anything touching money or stock is the founder's call**, per CLAUDE.md's
   review workflow. Engineering proposes; it does not decide.

---

## 2. PostgreSQL — per migration

- **A — Reversible.** Purely additive objects. `ADD COLUMN` → `DROP COLUMN`,
  `CREATE INDEX` → `DROP INDEX`, `GRANT` → `REVOKE`. Safe only while nothing
  has written through the new object.
- **B — Redeployable.** Ships a function, policy, trigger or constraint whose
  previous definition is in git. Reverting is a deploy, not a data operation.
  **A class B migration is not harmless** — reverting H-7's hardening re-opens
  the cross-shop hole. It means the reverse exists, not that it is wise.
- **C — Forward-only.** The migration wrote or destroyed DATA. Recovery is
  restore-from-backup ([../checks/restore_drill.md](../checks/restore_drill.md)).
  An `ADD COLUMN` whose DEFAULT is volatile (`gen_random_uuid()`,
  `clock_timestamp()`, …) counts: PostgreSQL computes it for every existing row
  and writes it there, and no `DROP COLUMN` gives those values back. A constant
  or stable default writes no row and stays class A.

**A: 9 · B: 37 · C: 11 — of 57.**

The "why" column is the migration's own migration-time statement counts, with
function and trigger bodies excluded.

| Migration | Class | Migration-time statements |
|---|---|---|
| `20260813000000_initial_schema` | **C** | 4 function, 4 policy, 22 table, 43 index, 5 GRANT, 5 REVOKE — **declared override**: creates the whole schema, so the only reverse is dropping it |
| `20260817000000_admin_read_grants` | A | 2 GRANT |
| `20260817000100_sync_roles_read_grant` | A | 1 GRANT |
| `20260818000000_inventory_movement_ledger` | B | 4 DROP TRIGGER, 4 function, 4 trigger, 1 ADD COLUMN, 4 REVOKE |
| `20260818000100_sync_batches_stock_server_derived` | B | 1 function, 1 GRANT, 1 REVOKE |
| `20260819000000_staff_device_login` | **C** | 4 UPDATE, 1 DROP TABLE, 4 DROP FUNCTION, 1 DROP POLICY, 2 DROP TRIGGER, 13 function, 1 policy, 2 trigger, 3 table, 5 index, 1 ADD COLUMN, 20 GRANT, 13 REVOKE |
| `20260821000000_phase_b1_navigation_roles` | B | 2 function, 2 ADD COLUMN, 1 GRANT, 1 REVOKE |
| `20260821010000_phase_b2_sales_inventory_sync` | **C** | 2 UPDATE, 2 INSERT, 12 DROP POLICY, 12 function, 9 policy, 1 trigger, 13 table, 9 index, 20 ADD COLUMN, 8 GRANT, 17 REVOKE |
| `20260822000000_owner_dashboard_credit_period` | A | 1 ADD COLUMN |
| `20260822010000_b3_group1_shop_settings` | B | 1 function, 3 ADD COLUMN, 1 GRANT, 1 REVOKE |
| `20260823000000_b3_group2_payment_note` | A | 1 ADD COLUMN |
| `20260823010000_b3_group2_cash_reconcile` | A | 3 ADD COLUMN |
| `20260823020000_b3_group2_sync_completion` | B | 2 DROP CONSTRAINT, 2 function, 2 GRANT, 4 REVOKE |
| `20260823030000_b3_group3_expense_category_taxonomy` | **C** | 4 UPDATE, 4 DROP CONSTRAINT, 3 function, 1 GRANT, 5 REVOKE |
| `20260823040000_b3_groups456_schema_additions` | B | 2 DROP CONSTRAINT, 10 ADD COLUMN |
| `20260823050000_b3_groups456_sync_completion` | B | 4 DROP CONSTRAINT, 2 function, 2 GRANT, 4 REVOKE |
| `20260824000000_b3_group7_purchase_return_sync` | B | 2 DROP CONSTRAINT, 1 function, 1 GRANT, 3 REVOKE |
| `20260825000000_inventory_add_purchase_sync` | B | 3 DROP CONSTRAINT, 1 function, 1 GRANT, 2 REVOKE |
| `20260827000000_b3_group8_report_indexes` | **C** | 1 UPDATE, 3 index |
| `20260827010000_b3_group9_sale_tax_snapshot` | B | 2 function, 1 trigger, 3 ADD COLUMN, 1 GRANT, 1 REVOKE |
| `20260831000000_b4_commercial_platform` | **C** | 4 INSERT, 23 function, 5 trigger, 7 table, 10 index, 6 ADD COLUMN, 22 GRANT, 16 REVOKE |
| `20260905000000_b4_canonical_onboarding` | B | 2 function, 2 GRANT, 2 REVOKE |
| `20260907000000_h7_security_hardening` | B | 1 DROP FUNCTION, 18 DROP POLICY, 10 function, 12 policy, 8 GRANT, 8 REVOKE |
| `20260907010000_h7_revoke_api_role_truncate` | A | 1 REVOKE |
| `20260907020000_h7_fix_pass_b` | **C** | 1 INSERT, 1 DROP TRIGGER, 2 function, 1 trigger, 1 table, 1 GRANT, 4 REVOKE |
| `20260909000000_h7_actor_binding_staff_reactivation` | B | 1 function, 1 table, 1 GRANT, 2 REVOKE |
| `20260923000000_a23_device_registry` | B | 20 function, 1 trigger, 5 table, 7 index, 1 ADD COLUMN, 1 GRANT, 6 REVOKE |
| `20260926000000_a23_persistent_enrollment_holds` | B | 2 function, 1 GRANT, 2 REVOKE — persistent hold constraint + one-shot approval state machine |
| `20261001000000_h5_auth_sms_dispatch` | B | 2 function, 1 table, 3 index, 2 GRANT, 3 REVOKE — the SMS dispatch ledger: a new table with no grants, read and written only through its two service-role functions. Reverting is a redeploy; dropping the table loses only send history |
| `20261004000000_h5_sms_dispatch_claim_owner` | **C** | 1 volatile DEFAULT, 2 DROP FUNCTION, 2 function, 1 ADD COLUMN, 2 GRANT, 2 REVOKE — every dispatch claim names its owner, and both ledger functions are recreated with an owner parameter. The new column's `gen_random_uuid()` default writes a fresh owner into every existing row before it is dropped, so this migration writes data: forward-only. Those owners are held by no invocation, but the way back is still the data backup or a new forward migration, never a hand-written reverse. Applied with DEV's Phone provider paused — never the Send SMS hook — and the matching `auth-send-sms` deployed straight after (README.md, H-5 rollout) |
| `20261005000000_h5_revoke_auth_user_sessions` | B | 1 function, 1 GRANT, 1 REVOKE — one SECURITY DEFINER function, service_role only, that deletes ONE auth user's sessions (their refresh tokens and AMR claims cascade) for the two sync paths holding no JWT of that user: the auth-account rebind and `signOutAppUser`. The migration writes no data; reverting is `drop function`, and only together with the `sync` build that calls it — without it the rebind fails closed and `signOutAppUser` reports a failure |
| `20261008000000_h9_enrollment_hold_constraint_normalization` | B | 3 DROP CONSTRAINT — all inside one guarded DO block, which runs at migration time and which the classifier reads (its `$h9_normalize$` tag carries a digit, so the body-stripping pattern leaves it visible). Two of the three are the migration's own temporary NOT VALID probes; the third is the unnamed `device_enrollment_holds_check1`, dropped only after its stored parse tree proves it is the same rule as `device_enrollment_holds_consumption_check` (fresh bootstrap only; absent on DEV). Every other shape aborts the whole migration. It writes no data. Way back: none needed — the dropped constraint was an exact duplicate, so recreating it would change no behaviour |
| `20261008000100_h9_sync_staging_cleanup_schedule` | A | Nothing the classifier counts — scheduling goes through `cron.schedule`, which is not a counted statement — so A, where the master plan (§8.4) expected B. Without pg_cron it only raises a notice. With pg_cron it verifies, or creates through `cron.schedule`, the single `muthoy-b2-sync-staging-cleanup` job the B2 migration already schedules, and aborts on any mismatch instead of overwriting. It writes no application data. Way back, under approval: `select cron.unschedule('muthoy-b2-sync-staging-cleanup');` — staging graphs the job has already deleted are not recreated |
| `20261015000000_h9_api_role_table_privileges` | A | 7 GRANT, 5 REVOKE — textual classifier counts; no GRANT statement executes. One atomic guarded DO block normalizes held API table/sequence rights and postgres public defaults only. R4 adds exact 48-item platform-profile pre/post checks, all-creator global/schema default rules, CREATE and six-attribute guards over conservative Reach, and snapshots of every non-system schema, memberships and role attributes. Exact 25 column grants, service_role, function ACLs, RLS and shop data stay unchanged. Forward-only by choice: inverse grants reopen F12. See [R4 controls and verification](../../../docs/plans/h9-f12-r4.md). |
| `20261023000000_e4_batch3_admin_platform` | **C** | 3 function, 5 table, 5 index, 13 GRANT, 12 REVOKE — the first file added to this chain since H-9 sealed it at 34, and the reason the chain now has a SUCCESSOR acceptance check (`../checks/e4_postmigration_checks.sql`) rather than an edited one. Writes no data, so the mechanical rule calls it B. **Declared override to C**: the way back would mean dropping `admin_audit_log`, and an audit log you roll back by deleting is not evidence. Per-component reversal, for the record and not as a procedure: the two SELECT re-grants reverse by restoring the prior privileges (`sale_refunds` had select+insert+update+delete for service_role from `20260821010000`, `audit_logs` the hosted default); the five new tables reverse by `drop table`, which is what the override refuses; and W4-05's two wrappers reverse by redeploying the previous definitions from git and renaming `_pre_w405` back — a deploy, not a data operation. Applied to no hosted project by this batch: see [the E4 runbook](../../../docs/plans/e4-migration-and-rollback.md) |
| `20261030000000_e4b_publication_snapshots` | B | 2 function, 2 trigger, 1 table, 1 index, 2 DROP TRIGGER, 2 GRANT, 2 REVOKE — the E4-B successor, and the first migration whose class was a DESIGN CONSTRAINT rather than an outcome. It would have been C had the published figures been their own append-only evidence store, and a second class-C migration is a second thing whose only recovery is the restore H-11 C5 has never rehearsed. So the publication EVIDENCE is written to `admin_audit_log` (already C) inside the same transaction, and `financial_publications` is the SERVING copy: `drop table` loses what the panel reads, not the record of what was published, and a later republish at a different value would contradict the audit log. Reverses by `drop table public.financial_publications` and `drop function public.publish_financial_snapshot(...)`, in that order. **The reversal does NOT make a published period publishable again:** the RPC reads `admin_audit_log` and refuses a period that was published before but whose serving row is absent, because a second value for one period is the difference the table exists to prevent. **That guard is exactly as strong as audit retention** — truncating `admin_audit_log` reopens it, which takes a privileged session (migration 35 grants `service_role` only INSERT and SELECT, so the panel cannot), and retention is an operator decision taken outside the application. Applied to no hosted project by this batch. |
| `20261031000000_e11_entitlement_verification` | B | 8 function, 1 REVOKE — E11. `b4_refresh_entitlement_snapshot` stamped `verified_at`, the device's 30-day offline verification ceiling, having checked nothing; `b4_reconcile_plan_limits` then APPLIED the same unchecked snapshot to shop and staff limits. This replaces both with verify-then-act, and adds **`b4_entitlement_claim_backed`** as the single copy of the evidence rule that both consult — the guard sits at the shared boundary because gating callers is whack-a-mole: reconciliation has five callers and a shop RENAME (`multiShop.ts:158`) was enough to widen a Pro account to Ultra limits through a call that had already been refused. The rule consults **no clock**: a server cannot know the device's, and a clock-dependent gate handed premium to a device three weeks behind. Neither function writes an entitlement value, on purpose — a derivation engine that rewrote `tier`/`status`/`paid_through` could DOWNGRADE a paying customer, so the fix only ever refuses to extend unearned trust, and reconciliation NARROWS an unbacked claim to free, which undoes an expansion that slipped past admission rather than preserving it -- the behaviour an earlier revision of this migration got backwards. Reverses by re-applying all seven predecessors — `20260831000000`:261-273 (`b4_user_has_premium`), :350-384 (`b4_staff_row_within_limit`), :562-616 (`b4_reconcile_plan_limits`), :620-630 (`b4_refresh_entitlement_snapshot`), :870-878 (`b4_effective_tier`), and `20260907000000`:140-174 (`b4_user_within_current_staff_limit`) and :177-203 (`b4_shop_write_permitted`) — and dropping `b4_entitlement_claim_backed`. **This migration consolidates the status/date tier rule from SIX copies onto one definition**, so a revert restores all five; `e11-entitlement-verification.pgtest.ts` executes the refresh half of that reversal for real, in its own harness, so the refusals are not free. **Reverting re-opens both the unconditional stamp and the unconditional apply.** The EXECUTE grant to `service_role` is deliberately left in place: billing-status needs this call, and the capability was never the defect. Applied to no hosted project by this batch. |
| `20261111000000_role_switch_credit_link_contract` | B | 3 function, 1 GRANT, 6 REVOKE — Preserve the predecessor definitions and wrapper order; restore only through a separately reviewed forward migration. No business rows are rewritten. |
| `20261115172840_staff_sale_credit_reconciliation` | B | Guarded replacement of the original B2 dispatcher; no migration-time business writes. Restore its saved predecessor definition only after verifying the current patched fingerprint. Reverting restores the Staff credit-sale denial; preserve and repair affected outbox groups rather than recreating sales. |
| `20261116020000_staff_reconciliation_server_clock` | B | Guarded replacement of the same dispatcher body 39 produced; bounds the Staff-supplied reconciliation updated_at by now() and makes no migration-time business writes. Re-apply 39's body only after verifying the current patched fingerprint. Rows already stamped with server time stay valid either way. |
| `20261121000000_admin_plan_grants` | B | 1 function, 1 table, 1 index, 1 DROP CONSTRAINT, 2 GRANT, 2 REVOKE — founder-approved admin Pro/Ultra grant. Roll back by redeploying: drop `admin_grant_plan` and restore the single-provider check. Grants already made stay valid in their subscription rows and in `admin_plan_grants`; they are approved paid-up periods, not data to undo. |
| `20261122000000_admin_grant_cycle` | C | 1 function, 1 DROP CONSTRAINT, 1 UPDATE, 4 GRANT (three of them the `'grant'` cycle literal), 1 REVOKE — an admin grant carries billing_cycle `grant`, not a fabricated monthly/annual. Forward-only: the UPDATE rewrites existing grant rows (provider `admin_grant`, no provider reference) whose old cycle was never true. Roll forward; to undo, redeploy migration 41's `admin_grant_plan` and widen nothing — `grant` rows stay valid under the widened check. |
| `20261123000000_owner_session_shop_and_pin` | B | 2 functions, 2 GRANT, 2 REVOKE — the token hook names the session's bound shop (auth_session_devices) before app_metadata, and `owner_set_pin_all_shops` writes one owner PIN hash to every owner actor of a principal. Nothing is written by the migration itself. Redeploy: restore `custom_access_token_hook` from `20260907000000_h7_security_hardening`, and drop `owner_set_pin_all_shops` once the sync function no longer calls it. |
| `20261126000000_sync_pull_server_clock` | B | 2 functions, 32 triggers, 1 REVOKE, and a `server_changed_at` column on the 32 pulled tables (a CONSTANT default, so no row is rewritten and no trigger fires) — the pull orders and pages by the server's arrival stamp instead of the device's `updated_at`, waits 2 s for in-flight commits, and distrusts a cursor whose named row was stamped before it. Existing rows carry the migration's time, so every device re-pulls everything once, parents first. Redeploy: first take back `20261227000000_sync_pull_sends_parents` (its row below), because since then that name is its wrapper; then restore `sync_pull_changes_b2_pre_role_credit` from `20260907000000_h7_security_hardening` (body md5 `3f45500b…`); the column and triggers are then inert and may stay, or be dropped with `drop trigger sync_server_changed_at` on each table and `alter table … drop column server_changed_at`. |
| `20261127000000_staff_opening_stock` | B | 2 functions (wrappers), no table/column/trigger change — a staff member with the explicit `inventory_add` grant may send the one-row opening-stock `inventory_import` graph (header, optional new medicine, batch, one bound `csv_import` movement, one audit row; no purchase, payment or drawer). `sync_apply_b2_row` admits that header only while the operation has armed `muthoy.staff_opening_stock` with its id. Redeploy: drop both wrappers and rename `sync_apply_operation_pre_staff_opening` and `sync_apply_b2_row_pre_staff_opening` back. |
| `20261130000000_staff_opening_stock_hardening` | B | 1 function (`sync_apply_operation`, staff branch only) + ACL, no table/column/trigger change — hardens migration 45: refuses a reused audit/movement id, a created_at/updated_at over an hour ahead, quantity/price/threshold over the app limits, a soft-deleted row, and (founder decision খ) a sale price below an existing medicine's current price; revokes service_role EXECUTE on the two `_pre_staff_opening` functions (W4-05). Redeploy: migration 45's `sync_apply_operation` and grant service_role EXECUTE on both `_pre_staff_opening` functions. |
| `20261201000000_held_sale_completion_order` | B | 1 function (`sync_apply_operation_pre_b3_withdrawal`): one parent-first rank, `sale_drafts` 35 → 42, so a resumed held sale's draft row is applied after the sale it names (device run 2026-12-01); no table/column/trigger/ACL change. Redeploy: the same text patch reversed (42 → 35). |
| `20261201010000_staff_price_floor_everywhere` | B | 1 wrapper function on the batches row path: `sync_apply_row_pre_b4` is renamed `sync_apply_row_pre_staff_price` (body unchanged, denied to every API role incl. service_role) and a new `sync_apply_row_pre_b4` (service_role only, as before) refuses a non-Owner batch row that is new and below the medicine's current price (migration 46's definition) or newer and lowers the stored sale price (founder decision খ on every path, 2026-12-01); fail-closed fingerprint guard; no table/column/trigger change. Redeploy: drop the new `sync_apply_row_pre_b4`, rename `sync_apply_row_pre_staff_price` back, grant it to service_role. |
| `20261201020000_movement_keeps_batch_edit_time` | B | 1 function (`apply_inventory_movement()`, the ledger trigger; fail-closed fingerprint guard) — a stock movement no longer sets its batch's `updated_at`, so a phone's batch edit made before a sale reached the server is not skipped by last-write-wins; the pull still re-sends the batch through `server_changed_at` (migration 44); no table/column/trigger/ACL change. Redeploy: the 2026-08-18 body (`20260818000000_inventory_movement_ledger`). |
| `20261215000000_admin_accounts` | A | 1 table, 2 GRANT, 1 REVOKE — admin sign-in accounts made in the panel (founder 2026-12-15): role billing, support or read_only only (super_admin stays in the server environment), a salt and derived hash in place of a password, RLS on with no policy, and migration 35's privilege pattern (service_role SELECT, INSERT and a column-level UPDATE that leaves out `username`, `created_by` and `created_at`; no DELETE, so an account is disabled, never removed). No function, trigger, policy or data write. Way back: `drop table public.admin_accounts`; once accounts exist that removes their sign-ins (they fail closed; the server-environment admins are untouched), while the audit trail of who made them stays in `admin_audit_log` (class C). |
| `20261226000000_admin_medicine_upload` | B | 4 function, 1 table, 1 index, 4 GRANT, 5 REVOKE — the team adds a pharmacy's medicines from the admin panel (founder 2026-12-26). `admin_upload_medicines` is the only door and only ever adds: medicines, batches opening at zero, and one `csv_import` movement each, under one `inventory_imports` header per part; `admin_medicine_uploads` records who sent which sheet. service_role still holds no privilege on medicines, batches or inventory_movements. No existing table, function, trigger, policy or row changes, and nothing is written when it is applied. Way back: drop `admin_upload_medicines`, `admin_medicine_upload_context`, `admin_medicine_upload_refusal` and `admin_medicine_key`, then `public.admin_medicine_uploads`. Medicines already added stay as ordinary inventory. What one upload added are the pharmacy's medicines and batches whose `created_at` is, to the millisecond, that of its `inventory_imports` row with a `file_fingerprint` beginning `admin:` (a batch without stock has no movement to find it by, and a phone that edits a row may send its `created_at` back without microseconds). |
| `20261227000000_sync_pull_sends_parents` | B | 1 function, 1 function renamed, 2 REVOKE — a page of the pull also carries the rows it points at that the pull would only send later, so a phone that was closed for long no longer sticks on a missing parent (founder 2026-12-27). `sync_pull_changes_b2_pre_role_credit` is now that wrapper; the page of `20261126000000_sync_pull_server_clock` keeps its body (md5 `1673e24f…`) under the name `sync_pull_changes_b2_pre_parents`. No table, column, trigger, grant or row changes. Redeploy: first take back `20261227040000_reused_batch_numbers` (its row below); then, in one transaction, `drop function public.sync_pull_changes_b2_pre_role_credit(uuid,uuid,timestamptz,text,uuid,integer)` and rename `sync_pull_changes_b2_pre_parents` back to that name. Phones need nothing: a cursor saved under either one is good for the other. |
| `20261227010000_sellers_get_medicines` | B | 1 function, 2 ALTER POLICY, 1 REVOKE — whoever sells (`sales`) may read `medicines` and `batches` without `inventory_view`, so their phone can store the sale lines, stock movements, promotions and held sales it was sent all along (founder 2026-12-27). Two arms of `sync_table_readable_pre_role_credit`, and the `muthoy_read` policy of the two tables; no table, column, trigger, grant or row changes. Redeploy: first take back `20261227040000_reused_batch_numbers`, `20261227030000_credit_viewers_get_credits` and `20261227020000_sales_bring_what_they_name` (their rows below), in that order: the second changed the same rule, and with the third such a seller can still sign in but gets only the medicines that a row sent to them names; then, in one transaction, the `create or replace function sync_table_readable` of `20260907000000_h7_security_hardening` under the name `public.sync_table_readable_pre_role_credit` (body md5 `0f4e1050…`), and `alter policy muthoy_read` on both tables back to `using (auth_has_permission('inventory_view') or auth_has_permission('inventory_write'))`. After that a seller without "View Stock" cannot sign in on a new phone again; a phone in use keeps what it has and receives nothing more from the first medicine on that it does not know. |
| `20261227020000_sales_bring_what_they_name` | B | 1 function, 1 REVOKE — a page of the pull also carries the medicines, batches and customers that the page's sales name, to a person those three lists are closed to, so that somebody who sees sales but does not sell, or sold before, can sign in on a new phone (founder 2026-12-27). Only the body of `sync_pull_changes_b2_pre_role_credit` changes; no table, column, trigger, policy, grant or row, and nothing about who may read which list. Redeploy: first take back `20261227040000_reused_batch_numbers` (its row below); then the `create or replace function public.sync_pull_changes_b2_pre_role_credit` of `20261227000000_sync_pull_sends_parents` (body md5 `e2c6c69f…`), as the owner `postgres`. After that somebody who is sent a sale that names something of a list closed to them cannot sign in on a new phone again; a phone in use keeps what it has and receives nothing more from the first such sale on that names something it does not know. The way back of `20261227000000_sync_pull_sends_parents` drops this function, so it takes this one back as well. |
| `20261227030000_credit_viewers_get_credits` | B | 1 function, 2 ALTER POLICY, 1 REVOKE — whoever may view the credit book (`credit_view`) may read `customers` and `credits` without selling or collecting dues, so that the book on their phone no longer shows every customer at ৳0 (founder 2026-12-27). Two arms of `sync_table_readable_pre_role_credit`, and the `muthoy_read` policy of the two tables; no table, column, trigger, grant or row changes, and nobody may add or change anything more. Redeploy, in one transaction: the `create or replace function public.sync_table_readable_pre_role_credit` of `20261227010000_sellers_get_medicines` (body md5 `423a6f10…`), as the owner `postgres`, and `alter policy muthoy_read` on both tables back to `using (auth_has_permission('sales') or auth_has_permission('credit_management'))`. After that the phone of somebody who only views the book gives up both tables at its next sync, and the book shows ৳0 again. |
| `20261227040000_reused_batch_numbers` | **C** | 1 INSERT, 2 function, 1 function renamed, 1 CREATE OR REPLACE TRIGGER, 1 table, 1 index, 4 REVOKE — the number of a batch can be corrected and its old number used for another batch of that medicine without stopping the sync of another phone (founder 2026-12-27). A trigger on `batches` writes down in `batch_former_numbers` the other numbers of a batch: the one it had before a correction, and the one of a correction that came too late. Once two batches of a medicine have, or had, the same number, every page of the pull with such a batch starts with all of them of that medicine, as the server has them and as of now, or as of the clock of a phone that sold or changed one and is ahead (a hundred of a medicine at the most; to whoever may not open the list of batches only those their sales name); each comes twice, first with a no-break space behind its number, so that a phone lets go of all their numbers before it takes one. Every other page stays as it was, unless it was cut before such a batch; also where a number was only corrected. The same trigger keeps the number a batch has when a phone that has not heard of the correction sends the old one along with another change and another batch has that number by now; the change itself is taken. `sync_pull_changes_b2_pre_role_credit` is now that wrapper; the page of `20261227020000_sales_bring_what_they_name` keeps its body (md5 `49288823…`) under the name `sync_pull_changes_b2_pre_reused_numbers`. C by the mechanical rule, for the INSERT that fills the new table once from the sale lines. No row that was there before is written, so the way back is complete without a backup. Way back, in one transaction: `set local lock_timeout = '5s'`, because dropping the trigger needs `batches` to itself for a moment and the pharmacies must not wait for that; `drop function public.sync_pull_changes_b2_pre_role_credit(uuid,uuid,timestamptz,text,uuid,integer)`; rename `sync_pull_changes_b2_pre_reused_numbers` back to that name; then drop the trigger `batches_number_corrected` on `public.batches`, the function `public.batch_number_corrected()` and the table `public.batch_former_numbers`. After that a phone can stop again at such a number, a change it sends with an old number is refused again, and what the table had written down is gone: applied once more, it knows only the corrections that a sale line shows. Phones keep what they were sent. A batch that came in front has the time of that moment there, or a later one when a phone had sold or changed it by a clock that is ahead: such a phone takes what is changed after that time, but not a change that another phone had made before it and sends only after the way back. |
| `20261227050000_one_cash_drawer_per_day` | B | 5 function, 2 function renamed, 2 GRANT, 7 REVOKE — a pharmacy has one cash drawer for a day, and what a phone did in cash before it had heard of that one, or of what was said about it, is stored in it as well (founder 2026-12-30). `sync_apply_operation` puts the server's drawer in the place of the one that came with a sale, an expense and so on; `sync_apply_row` takes the opening cash, a count and the closing each by itself, the last one of each. The two they stand in front of keep their bodies (md5 `7dfcd0c8…` and `2921ee0d…`) under the names `sync_apply_operation_pre_one_drawer` and `sync_apply_row_pre_one_drawer`, closed to every API role. No table, column, trigger or policy changes, and no row when it is applied. Redeploy, in one transaction: drop `public.sync_apply_operation(uuid,uuid,text,uuid,text,jsonb)` and `public.sync_apply_row(text,text,jsonb,uuid,uuid,text)`, rename the two `_pre_one_drawer` back to these names and `grant execute` on both to `service_role`; then drop `public.retire_cash_drawer(uuid,public.cash_drawer)`, `public.cash_drawer_expected(uuid,date,bigint)` and `public.cash_drawer_for(uuid,jsonb)`. After that the first cash of a day on a second phone is refused for good again, and that phone receives nothing more. The drawers that phones had made for themselves stay as deleted ones on days before 1900: they do no harm, and a phone that was sent one needs it. The way back of `20261127000000_staff_opening_stock` and of `20261130000000_staff_opening_stock_hardening` names `sync_apply_operation`: take this one back first. |

> **Open finding — H-9 Batch A, 2026-10-14 (not acted on here).** The
> classifier strips every dollar-quoted body whose tag is letters or
> underscores only, and that includes `DO` blocks, which run at migration
> time. (The two H-9 migrations use digit-bearing tags, so their `DO` bodies
> stay visible; that is why migration 32 counts as B.) Measured by exposing
> every `DO` body in memory: exactly one existing classification changes —
> `20260818000000_inventory_movement_ledger`, whose top-level `BACKFILL` `DO`
> block writes synthetic movement rows for any pre-ledger batch, would be
> **C**, not B. The "backfills nothing" note in the table below predates that
> check. Correcting the classifier changes this signed-off H-11 tool and its
> test, so it awaits the founder's approval as separate work. Until then,
> plan any recovery past 0818 as forward-only — in practice it already is,
> behind the class C `20260819000000` and `20260821010000`.

### What changed from the first audit

Seven migrations were wrongly marked forward-only because DML inside their
function bodies was counted as migration-time mutation:

| Migration | Was | Is | The statements counted were |
|---|---|---|---|
| `20260818000000_inventory_movement_ledger` | C | B | Inside the four trigger/ledger functions it installs. The migration itself backfills nothing |
| `20260823020000_b3_group2_sync_completion` | C | B | Inside the two dispatcher functions |
| `20260823050000_b3_groups456_sync_completion` | C | B | Inside the two dispatcher functions |
| `20260827010000_b3_group9_sale_tax_snapshot` | C | B | Inside the snapshot trigger function. Sales are stamped as they are written, not retroactively |
| `20260905000000_b4_canonical_onboarding` | C | B | Inside `b4_onboard_owner`, which runs per registration |
| `20260909000000_h7_actor_binding_staff_reactivation` | C | B | Inside the binding function |
| `20260813000000_initial_schema` | C | C | Unchanged, but now for a DECLARED reason rather than an inferred one |

Two further descriptions were wrong in the first version and are corrected in
the table above: `20260831000000_b4_commercial_platform` replaces no policies
(it creates none and drops none), and `20260821000000_phase_b1_navigation_roles`
performs no policy swap — it adds two columns and ships two functions.

### What every class C row depends on

`README.md`'s "Required sequence for future migrations" already requires a
schema **and** data backup at step 2. That backup is the entire recovery path
for those eight. A migration applied without one has no way back at all.

---

## 3. Local SQLite — there is no rollback

The device runner applies Drizzle migrations forward, in journal order, with no
down-migration mechanism. That is not an omission waiting to be fixed: a
pharmacy phone has no operator, no backup window and no second attempt, so the
device's recovery story is re-hydration rather than reversal.

**The recovery path:** clear app data → relaunch or reinstall → phone + PIN
through `sync/databaseRecovery.ts`'s `recoverDatabaseFromServer`, which runs a
full `pullChanges(shopId, null)`. Whatever the server holds comes back.

**What it cannot return** — which is what a device rollback actually costs:

- Any row still sitting unpushed in the `sync_queue` outbox. Offline work since
  the last successful push is lost. Measuring that number is a C5 deliverable.
- Device-local state that is deliberately never synced: the H-4 attempt budget,
  the pull cursor, printer pairing, locale, business-day state. All rebuild
  themselves; none is business data.

Applying the same body-stripping rule to the 30 local migrations, the ones that
write DATA at migration time — where a half-applied upgrade is most expensive —
are:

`0001` · `0002` · `0006` · `0007` · `0009` · `0010` · `0011` · `0012` · `0018` ·
`0024` · `0029`

(The first audit listed seven of these and missed `0001`, `0009`, `0011` and
`0012`.) Of those, `0006`, `0011` and `0012` also **drop tables**, which no
re-run can undo. `0004`, `0028` and `0029` drop indexes, which are re-creatable.

### The encryption migration is separate

H-3's plain → SQLCipher step (`db/encryptionMigration.ts`) is a
copy-verify-swap, not a schema migration: the original file is retained until
the copy verifies byte-for-byte, so an interrupted run fails closed onto the
original rather than a half-converted file. Rehearsed on a populated clone and
signed off 2026-09-17.

What has **not** been measured is how long it takes at real scale — the only
figure is 4.3–5.0 s for 249 rows / 811 KB on one low-end device.
`scripts/generate-history-fixture.mjs` exists to close that gap, and C5 should
be timed against it.

---

## 4. What is still owed (C5)

This document is a plan. None of it is rehearsed. Before RC:

1. Restore drill executed end to end ([../checks/restore_drill.md](../checks/restore_drill.md)),
   including its value-and-hash comparison — row counts alone do not detect a
   corrupted amount.
2. Encryption-migration timing measured against the year-of-history fixture.
3. A forced mid-migration kill, on device, confirming the fail-closed path.
4. The unpushed-outbox loss in §3 measured, not estimated.

Until then, no row in §1 may be described as tested.
