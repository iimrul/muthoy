# Bulk medicine upload by the field team: plan (2026-12-24)

Status: **answered by the founder on 2026-12-26, and built differently from what
this plan recommends.** What was built is in `DECISIONS.md` (2026-12-27),
`apps/admin/README.md` ("Medicines from a sheet") and
`docs/plans/admin-support-runbook.md`. The rest of this page is the plan as it was
proposed, kept for its reasons and for the risks it found.

What the founder chose, in short:

- The panel itself puts the medicines into the pharmacy (design গ below, not ক).
  The owner presses nothing.
- The first sheet with mistakes is only checked, and the panel names every line
  and column. From the second sheet on, everything goes in.
- The expiry date is not required.
- Stock and prices are per smallest unit: a tablet, a piece.

## The ask

Founder, 2026-12-24: "এডমিন প্যানেল থেকে প্রত্যেক ফার্মেসিতে চাইলে বাল্কে মেডিসিন এড
করে দিতে পারবে, দোকানে কি পরিমান মেডেসিন আছে এবং কি কি মেডিসিন আছে সেটি আমাদের
মার্কেটিং টিম গিয়ে কালেক্ট করে আসবে। তারপর তারা এডমিন প্যানেল থেকে পুরো সব কিছু
আপ্লোড করে দিতে পারবে। তুমি আমাকে কিভাবে এটার সলিউশন করা যায় তার একটা শর্ট প্ল্যান দাও"

In English: the marketing team visits a pharmacy, writes down which medicines it
has and how many of each, and uploads the whole list from the admin panel.

## Scope (rules 10, 11 and 13)

- Bulk upload by the company's team is in no P0/P1/P2 list
  (`docs/playbook/00-execution-roadmap.md:30-78`). The pilot also has a feature
  freeze (`docs/playbook/09-beta-launch.md`, "FEATURE FREEZE"). Building it needs
  the founder's explicit exception.
- It touches stock and prices, so rule 10 applies: nothing is built before the
  founder approves the plan, and the approval must name the phases below.
- Rule 11: the recommended design does **not** let the panel write stock into a
  pharmacy by itself. The owner adds it with one button in the app. The reasons
  are below. The founder chooses.

## What exists today (checked in the code)

- The app already has a bulk import: Inventory → Import CSV. It is
  **Owner-only** on the phone (`apps/mobile/db/inventoryImport.ts:315`, `:337`)
  and on the server (MU015, `20260821010000_phase_b2_sales_inventory_sync.sql:782-787`).
- It is **all-or-nothing**: every problem in the file is listed at once, and
  any problem refuses the whole file (`inventoryImport.ts:264-296`).
- It is **add-only**: if a medicine already has the same batch number in the
  shop, the file is refused (`domain/inventoryCsvMatch.ts:165-170`). There is no
  "set the count to X".
- Imported stock is **opening stock** (ledger reason `csv_import`). It writes no
  purchase, no supplier due, no expense and no cash-drawer row
  (`inventoryImport.ts:464-474`, `:502-506`). The cash formula does not move
  (`domain/cashFormula.ts`). Prices still matter: the sale price becomes the
  counter price, and the buying price drives profit.
- Template: 12 columns, `name*`, `generic*`, `manufacturer*`, `type`,
  `batch_no*`, `expiry_date`, `stock*`, `purchase_price*`, `sale_price*`,
  `unit`, `threshold`, `barcode` (`domain/inventoryCsvTemplate.ts:22-40`). There
  is no column for strength or for "needs a prescription".
- Limits: 1000 rows and 2 MiB per file (`packages/utils/src/csv.ts:1-2`).
  Money: taka with at most 2 decimals, stored as exact paisa. Dates:
  `YYYY-MM-DD` only.
- A row joins an existing medicine only if name and generic match exactly and
  the company matches after dropping words like "Ltd" and "Pharma"
  (`inventoryCsvMatch.ts:51-90`). "Napa 500mg" and "Napa 500 mg" become two
  medicines.
- Picking a CSV file on the phone came with the 2026-11-27 work (PR #26, merged
  2026-12-02). The production builds of 2026-12-07 (EAS fa1826af and f7cffe09)
  have it. An owner on the 2026-11-25 build must update first.
- The panel writes no shop table, by design
  (`docs/plans/admin-support-runbook.md:106`; `apps/admin/lib/adminGrants.test.ts`).

## Three designs compared

| | Design | Verdict |
|---|---|---|
| ক | The panel checks the team's sheet and makes ready files. The owner imports them with the existing Import CSV button. | **Recommended now.** No new table, no sync change, no app release. |
| খ | The panel stores the checked list for one shop. The owner's app shows a "stock list from the Muthoy team" card; one tap applies it with the same import code, and a server claim lets only one phone apply it. | **Later upgrade.** Smoothest and safest, but needs a migration, a sync-function deploy and a new app version on every owner's phone. |
| গ | The panel writes medicines, batches and stock straight into the shop. | **Not recommended.** It records the owner as the person who entered stock they never saw, reverses "no admin write to any shop table", and a sheet sent to the wrong shop reaches every phone with no review. A server-made import reaching phones has never been tested. |

## How design ক works

1. **Founder approves** the scope exception and this plan (a dated DECISIONS
   entry). Nothing is built before that.
2. **The shop exists and is active.** The owner has registered with OTP (later
   shops of a multi-shop owner are made in the app). The pharmacy's panel page
   shows it active; a read-only, archived or over-limit shop refuses imports.
3. **Template.** Pharmacy page → "Stock sheet" → "Download template": the app's
   12 columns plus a `shop_code` column, with Bangla hints. One Google Sheet per
   pharmacy; `batch_no`, `expiry_date` and `barcode` set to plain text.
4. **Count in the shop.** One line per batch. Name, generic, company, batch and
   expiry as printed. Count in the shop's smallest selling unit. The owner gives
   the buying and selling price per unit. Import the same day if possible.
5. **Save as CSV** (Google Sheets: File → Download → CSV). Never send `.xlsx`.
6. **Upload.** Phase 1: the agent sends the CSV to the founder, who uploads it in
   the PRODUCTION panel. Phase 2: the agent signs in and uploads it.
7. **Fix every problem.** The panel runs the app's own rules plus stricter ones
   and lists every problem by row and column, in Bangla. Any problem means no
   files.
8. **Confirm the pharmacy.** A card shows the pharmacy name, owner, shop code, a
   DEV/PROD banner (from the project address, not free text) and totals (lines,
   batches, units, buying and selling value). The uploader ticks "this is the
   right pharmacy". The panel makes ready files of about 250 lines each, a Bangla
   card for the owner, and an audit record (who counted, who uploaded, counts,
   fingerprints; never the price list itself).
9. **Send to one phone only:** the owner's own phone, as a document.
10. **Owner imports.** Open the right shop → Inventory → Import CSV → choose the
    file → check that batches and units match the card → Import. One part at a
    time.
11. **Stock reaches the staff phones** by the normal sync.
12. **Check.** The pharmacy's "who changed what" page shows one
    `inventory_csv_imported` line per part. The agent checks 10 random items on
    the shelf.
13. **Mistakes.** Before import: fix the sheet and check again. After import:
    fix a line with Edit batch. Wrong file or wrong shop: adjust each batch to 0
    and archive it, then archive the medicine (Inventory tab or Edit medicine).
    Nothing is deleted. This is slow for a big file, which is why step 8 matters.

## Stricter checks in the panel

- Refused: a missing or wrong shop code; stock or threshold over 10,00,000; a
  price over ৳10,00,000 (the server columns are 32-bit and the phone has no cap
  today); cells starting with `=`, `+` or `@`; and, if the founder decides so, a
  blank or past expiry.
- Fixed safely: Bangla digits, the ৳ sign and thousands commas.
- Warned: selling below the buying price, a buying price of 0, names that look
  alike.
- The panel cannot see the shop's existing medicines and batches, so a clean
  sheet can still be refused on the phone (`batch_exists`, look-alike medicine).
  Version 1 is for first-time stock of new or empty shops only.

## Build phases

- **Phase 0 (DEV, no code, needs approval):** with invented `TEST-` data on a DEV
  shop and a DEV app whose import code equals the production build:
  - import a CSV sent through WhatsApp;
  - import a 250-line and a 1000-line file;
  - check that a staff device receives every row;
  - time each part on the server;
  - drills: read-only shop, same file twice, a second owner phone.
- **Phase 1a (local + CI):** move the import's pure rules into `@muthoy/utils`
  so the panel and the app run one rule set. Tests pin today's results first.
  The phone's behaviour does not change.
- **Phase 1b (local panel on DEV):** the "Stock sheet" page on `/shops/[id]`:
  - template download;
  - a JSON upload route with its own 2 MiB limit (the shared form route stops at
    128 KB);
  - the checks, the shop-code check, the DEV/PROD banner, part splitting, ready
    files and the owner card;
  - admin audit entries;
  - a new `stock_sheets.write` permission, super_admin only.

  `adminGrants.test.ts` must still pass unchanged: no shop-table write and no
  new RPC.
- **Phase 1c (DEV end to end):** panel → ready files → DEV app import → staff
  device, with the drills, and a DECISIONS entry. DEV files stay on emulators: a
  phone that also runs the production app must never receive one (rule 16).
- **Phase 1d (PROD, one approval per step):**
  1. merge the admin redesign;
  2. merge this feature;
  3. set up a separate PROD copy of the panel (PROD address and key, a new
     session secret, its own browser profile);
  4. the founder changes their admin password;
  5. the first real pharmacy, with the owner's written consent and a shelf check.
- **Phase 2 (optional):** team members sign in themselves:
  - HTTPS hosting;
  - migration 50 on PROD;
  - a narrow "field" role (migration 51), or the support role (which also sees
    payment amounts);
  - one account per person.
- **Phase 3 (optional, later):** design খ, or small app fixes (shop name on the
  import screen, the same caps on the phone). Each needs an EAS build, and an
  EAS build needs the founder's permission.

Rough effort (one developer with AI help): Phase 1 about 10 working days,
Phase 2 about 3 more. Design খ alone was estimated at about 12.

## Risks found in today's code (they affect the existing import too)

1. **Same file on two owner phones.** The phone refuses a repeat only against
   its own data. A second owner phone that imports the same file before it has
   pulled the first one's record:
   - its push fails for good, because the server allows one record per (shop,
     fingerprint) (`20260821010000…sql:229`) and error 23505 is permanent
     (`functions/sync/_shared/syncErrors.ts:8`);
   - then pulling the first phone's record breaks its own local unique index
     (`apps/mobile/db/schema.ts:1234-1236`; the insert skips a clash only on the
     id, `apps/mobile/db/sync-helpers.ts:1465-1469`);
   - the whole page rolls back, and the cursor does not move
     (`apps/mobile/sync/pull.ts:455-475`), so that phone's pull is stuck.

   Until an app fix ships, the rule is: one file, one phone.
2. **Long imports and the 2-second pull window.** Rows are stamped with the time
   each is written (`clock_timestamp()`), and a phone pulls only rows at least
   2 seconds old (`20261126000000_sync_pull_server_clock.sql`). A whole import
   is applied in one call (`functions/sync/pushGroup.ts:111`). If that call takes
   longer than 2 seconds while other phones are syncing, those phones can skip
   its earliest rows for good. Phase 0 must measure this. Parts stay small
   (about 250 lines) until a fix is approved.
3. **Expiry is optional and past dates are accepted.** A blank expiry sorts last
   in FEFO and gets no expiry alert (rule 3). Field sheets should require it.
4. **Strength and "needs a prescription" cannot be imported.** Imported
   prescription medicines lose the checkout warning until they are edited.
5. A read-only or over-limit shop shows a generic import failure, and the server
   error MU035 is retried for ever, holding later rows behind it.

Fixing 1, 2 or 5 changes sync or app code: each needs its own approval.

## Decisions for the founder

1. Approve this as a scope exception during the pilot, or defer it.
2. Design ক now, with design খ later (recommended); or design খ straight away
   (app update for every owner); design গ is not recommended.
3. Must every line have an expiry date (recommended: yes)? For strips printed
   with only month and year, store the last day of that month?
4. Count in the smallest selling unit (tablet or piece; bottle or tube), with
   both prices per that unit?
5. A buying price that is not known: refuse the line (recommended) or allow 0?
6. In Phase 1 only the founder uploads, from their own PC. Team sign-in comes in
   Phase 2 (hosting and a role).
7. A written consent line from each owner. Ready files are deleted from the
   agents' phones after import.

## Evidence

- Workflow run `wf_ac9b312a-63d`, 2026-12-24:
  - four read-only readers (device import, sync and server, admin panel, scope
    and rules);
  - three designers;
  - a judge;
  - an adversarial checker, who confirmed 39 of 41 code claims and corrected 2:
    - archive medicine lives on the Inventory tab and Edit medicine, not Edit
      batch;
    - a multi-shop owner makes later shops in the app without OTP.
- Risks 1 and 2 were re-read in the code after the run.
