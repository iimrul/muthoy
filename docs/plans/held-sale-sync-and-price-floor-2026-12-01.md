# Plan: held-sale sync fix and the staff price floor everywhere (2026-12-01)

Status: **PROPOSED — waiting for the founder's approval (CLAUDE.md rule 10).**
Nothing below has been written yet. DEV first; PROD only with a separate
approval per migration (rule 16).

Founder, 2026-12-01: "১ আর ২ দুটোই করো, পরিকল্পনা দাও" — fix the held-sale
sync, and put the price floor (decision খ) on the add-batch path too.

Evidence: [device run 2026-12-01](../testing/pending-device-tests.md#device-run-2026-12-01-metro-dev).

---

## Plan 1 — a resumed held sale must reach the server (migration 47)

### The defect

A sale that is held, resumed and completed is pushed as one `draft_complete`
operation: the sale, its items, payments, movements, the draft update
(`status=completed`, `completed_sale_id=<the new sale>`) and the audit row.
The server applies an operation's rows parent-first, ranked in
`sync_apply_operation` (first written in
`20260821010000_phase_b2_sales_inventory_sync.sql:1242-1248`, live today as
`sync_apply_operation_pre_b3_withdrawal`):

```
... 'batches' 30, 'sale_drafts' 35, 'sales' 40, 'sale_draft_items' 45 ...
```

So the draft row is applied before the sale it points to, `sync_apply_b2_row`
finds no sale for `completed_sale_id`, and raises MU003 "cross-shop sale draft
reference". The whole operation rolls back. The phone marks every row of it
permanently failed and never sends it again (`sync/push.ts:322-324`,
`markSyncRowPermanentFailure`). The sale exists only on that phone; server
stock is not reduced.

This has been true since 2026-08-21, so PROD has it too.

### Server fix (migration 47, `20261201000000_held_sale_completion_order`)

- Rank `sale_drafts` **42**, i.e. after `sales` (40) and before
  `sale_draft_items` (45). Nothing else moves.
- Safe: `sale_drafts` points at users, customers (10) and sales (40), all now
  earlier; the only table pointing at `sale_drafts` is `sale_draft_items` (45),
  still later. `draft_hold` operations (draft + items) keep their order.
- Method, following `20261115172840_staff_sale_credit_reconciliation.sql`: a
  `do` block reads the live definition with `pg_get_functiondef`, requires the
  text `when 'sale_drafts' then 35` exactly once, replaces it with
  `when 'sale_drafts' then 42`, executes the result, and re-reads it to prove
  the new text is present and the old absent. Owner, `security definer`,
  `search_path` and the ACL are unchanged (md5 before/after recorded).
- No data change, no new table, no FK change.

### Phone fix: send the stuck completions once more

- New `requeueRefusedHeldSaleCompletions()` in `db/sync-helpers.ts`: for every
  `sync_queue` group with `operation_kind='draft_complete'`, `status='failed'`
  and `last_error` containing "sale draft reference", set the whole group back
  to `pending`, `attempts=0`, `last_error=null`. Nothing else is touched.
- It runs once per install (a stored flag), at the start of a sync cycle, and
  only when `config/serverFeatures.ts` says the server has migration 47
  (development/preview: yes; production: **no until PROD has 47**, switched in
  the same change as the PROD apply). Re-sending is safe: the failed attempt
  rolled back completely, and every row has a fixed id.

### Tests

- pgtest, written first and seen failing (MU003) today: `draft_hold` then
  `draft_complete` → applied; the draft is `completed` with the sale id; sale,
  items, payment and movements exist; batch stock goes down once; a replay is a
  no-op; `draft_hold` alone still works; a draft from another device is still
  refused (MU024). Mutation: put 35 back → the test fails.
- SQLite tests for the re-send: only matching groups, the whole group, once,
  never when the feature flag is off, a non-matching failure stays failed.
- The usual migration declarations move together (checkFile.ts,
  h9-prod-preflight.mjs, rollback classification + counts, README/ROLLBACK,
  `.gitattributes`, post-e4 source hashes).

### Device check on DEV after apply

Hold → resume → complete on the phone reaches DEV; the stuck INV-…032 from
2026-12-01 is re-sent and applied once; DEV stock for that batch drops by 31.

---

## Plan 2 — staff never set a price below the shelf (migration 48)

### The gap

Decision খ is enforced only on the supplier-less manual-entry path (#28,
migration 46). On 2026-12-01 staff added batch ZT-STAFF1 at ৳1 under a ৳2
medicine through "Add stock to existing medicine"
(`ReceiptlessBatchForm` → `db/inventory.ts addBatchToMedicine`), and it
synced as two ordinary rows (`batches` insert + `purchase` movement).
Two more paths can do the same: a supplier purchase by staff with Add Medicine
(`addBatchWithPurchase`), and editing a batch's sale price
(`app/inventory/edit-batch.tsx`, gated by Stock Update).

### The rule (founder to confirm the scope)

- (a) **New batch, any path:** a non-Owner may not create a batch of an
  existing medicine below its current price ("current price" exactly as in
  migration 46: the highest sale price among live batches with stock, else the
  newest live batch's). Recommended.
- (b) **Edit:** a non-Owner may not lower an existing batch's sale price.
  Recommended; without it (a) can be undone in one edit.
- The Owner is never limited.

### Server (migration 48, `20261201010000_staff_price_floor_everywhere`)

Replace the `sync_apply_b2_row` wrapper from migration 45 (same signature, the
inner function is untouched) and add, for non-Owner actors only:

- `batches` insert of an id not yet stored → the floor check above; below it →
  MU024, nothing written.
- (b) `batches` write to an id already stored with a lower `sale_price` →
  MU024.
- A replay of an identical stored row passes, so retries stay idempotent.
- The opening-stock operation keeps its own check (migration 46); the two
  agree.

### Phone

- `addBatchToMedicine` and `addBatchWithPurchase`: read the role inside the
  transaction; for a non-Owner below `currentSalePriceFloor` throw
  `BelowCurrentPriceError` (both from #28). The form shows the existing
  "cannot be lower than the current price — ask the owner" message.
- (b) the batch edit: refuse a lower price for a non-Owner with a new message
  ("Staff cannot lower a price. Ask the owner.").
- The check on the phone only ever refuses more than the server, so the app can
  ship before PROD has 48; the server is the backstop.

### Tests

SQLite (staff below / at / above, sold-out fallback, Owner unlimited, nothing
written on refusal) for each path; component tests for the messages; pgtest for
the wrapper (staff below refused with no ledger change, at price applied, Owner
unlimited, replay unaffected, purchase path, edit path); mutation tests; the
migration declarations.

---

## Order and approvals

1. Founder approves this plan (and the scope of Plan 2).
2. Build both on new branches stacked on #28 (they reuse its
   `serverFeatures.ts`, `currentSalePrice.ts` and `BelowCurrentPriceError`).
3. Apply 47, then 48, on DEV; device-check both on the phone and emulator.
4. Merge #21–#28, then these two, after the founder's go.
5. PROD: migrations 44 → 45 → 46 → 47 → 48, **each with its own approval**;
   switch the production feature flags in the same change.
