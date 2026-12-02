# Pending device tests (tracker)

যা এখনো ফোনে/ডিভাইসে পরীক্ষা হয়নি — সব এখানে। প্রতিটা পাস/ফেল হলে এখানেই
টিক দেওয়া হবে, প্রমাণসহ (স্ক্রিনশট/সার্ভারের সারি)। কিছু বাদ পড়লে এখানে
যোগ হবে, মুখে মনে রাখা হবে না।

Started 2026-11-30 at the founder's request ("এতোদিন যা টেস্ট হয় নি সব ট্র্যাক
রাখো"). The overall release gate stays in
[release-readiness-checklist.md](../plans/release-readiness-checklist.md). This
file lists only what the open PRs still owe on a device. Rules for this file:

- A row is ticked only with evidence: the device, the build (git sha), and what
  was seen (screenshot path, DEV server row, or test log). "Should work" is not
  a tick.
- Everything runs against **DEV** (`btfprhticjgeihcngpif`). Nothing here is run
  on PROD; PROD steps are listed separately and each needs the founder's own
  approval (CLAUDE.md rule 16).
- Devices: founder's phone `RZ8W40HDRMK` (check Muthoy is the focused window
  before every tap), emulator-5554, emulator-5556.
- Order: the dev-client build (EAS quota resets 2026-12-01), Metro tests on
  every PR branch, then one Preview build of the merged result, then a re-run of
  the money/stock rows on Preview.

## 0. Before anything

- [ ] EAS dev-client build from `main` (founder approved 2026-11-27; waits for
      the quota). Installs on the phone and both emulators (x86_64 and arm64).
- [ ] App starts on every device. Build check: the new `\p{L}` / `\p{M}` Unicode
      regexes (dosage form, company names) compile under Hermes.

## 1. PR #21 — gate cover and notification time (`fix/gate-overlay-and-times`)

- [ ] Turn the network off and on, and background then foreground the app,
      during a checkout. The checkout is still there afterwards (G1).
- [ ] While "checking" shows, an open sheet (cash withdraw, credit payment,
      opening cash, the scanner) can NOT be tapped. *(review finding 1; fix
      pending)*
- [ ] While "checking" shows, the keyboard closes, a Bluetooth scanner types
      nothing, and Android Back does nothing. *(review finding 2; fix pending)*
- [ ] A revoked staff member is sent to the blocked screen, not left covered.
- [ ] Notification times match the clock, with no 6 h shift (G2), in Bangla and
      in English.

## 2. PR #22 — fast sale (`fix/fast-sale`)

- [ ] A sale whose FEFO batch split changed but whose price and total did not
      does NOT ask to re-confirm (G4).
- [ ] A changed price or total DOES ask to re-confirm.
- [ ] The quantity box is not clipped on any size (G3).
- [ ] After a sale: beep, amount shown, back to Sale after ~3 s; tapping pauses;
      "New sale" works.
- [ ] Split and free sales show the right payment label. *(review finding;
      fix pending)*
- [ ] TalkBack reads the amount on the confirmation screen.

## 3. PR #23 — dialogs and the bottom bar (`fix/ui-dialogs-nav`)

- [ ] On every tab-bar screen, nothing is hidden behind the bar (check each
      screen's last button: Inventory, Sale, Cart, Expiry, Suppliers, Staff,
      Reports, Credit, Cash, Settings, More).
- [ ] The bar hides while the keyboard is open and comes back after.
- [ ] Expiry "discount all" button and list end sit right, with no gap.
      *(review finding; fix pending)*
- [ ] Staff management bottom padding. *(review finding; fix pending)*
- [ ] Every branded dialog (20 sites, including staff removal): cancel works,
      Back closes, the action runs once.
- [ ] A dialog open during sign-out or user switch does NOT come back for the
      next user. *(review finding; fix pending)*
- [ ] The credit icon differs from the multi-shop icon. Report dates use the
      calendar.

## 4. PR #24 — suppliers and opening stock (`feat/supplier-add-optional`)

- [ ] Suppliers "+" opens the prototype-style sheet: +880 phone, company
      suggestions, note. A duplicate is refused with the Bangla message.
- [ ] "017…" and "+8801…" for the same supplier count as a duplicate.
      *(review finding; fix pending)*
- [ ] Owner adds a medicine without a supplier: no payment method shown, saved
      as opening stock. It syncs and appears on DEV (inventory_imports,
      batch, csv_import movement, audit row), and nothing in purchases,
      payments or cash_drawer.
- [ ] A repeated batch shows "this batch already exists", not "try again".
      *(review finding; fix pending)*

## 5. PR #25 — dosage form (`feat/dosage-form`)

- [ ] The form tag and colour show on Sale, Cart, Inventory, Expiry and the scan
      choice.
- [ ] Add Medicine: the form chips work, tapping one again clears it, and
      catalogue prefill selects the right chip.
- [ ] OCR, real strips: a Telmepress-style tablet strip and capsule strip each
      add the right product. A contradicting form only offers it, never adds.
- [ ] A "Soft Gel" capsule strip is not read as a cream. *(review finding; fix
      pending)*

## 6. PR #26 — CSV import (`feat/csv-import`)

- [ ] Download the template and share it to WhatsApp and Drive.
- [ ] Open it in Excel and in Google Sheets. Bangla names survive the round
      trip.
- [ ] Choose the file from Downloads, from WhatsApp and from Drive.
- [ ] Import as downloaded: the example rows are refused with the Bangla
      message.
- [ ] A sheet with several mistakes: every row's card shows the medicine name,
      the Bangla column and the exact value.
- [ ] A Bangla company name, a near-miss company spelling (warning) and a
      tablet/capsule pair all behave as described. *(review fixes done
      2026-11-30, 3827e23)*
- [ ] "ACI" and "ACI HealthCare" stay two companies; "Ltd" and "Limited" are
      one.
- [ ] A row with the form left blank, after a row of the same medicine that
      says "tablet", joins that tablet (one medicine, not two).
- [ ] A form the app does not know ("Suppository") is saved with no form,
      and listed as a warning.
- [ ] A column with a wrong name ("Exp" instead of expiry_date) is listed
      under "Whole file" before importing.
- [ ] An Excel-mangled barcode (E+) is refused.
- [ ] A UPC barcode that lost its leading 0 in Excel is saved as written, and
      the warning shows the code the box probably carries. Scan the box: if
      it does not match, the warning's advice is right.
- [ ] A CSV shared from WhatsApp or Drive that reports its size as 0 still
      imports (or says "too large" over 2 MB).
- [ ] The import syncs to DEV, and the owner's second device sees it.
- [ ] A 1,000-row file and a bigger file both behave correctly.

## 7. PR #27 + #28 — Staff opening stock (`feat/staff-opening-stock-*`)

- [ ] Staff WITH Add Medicine saves without a supplier. It syncs to DEV
      (migration 45), and the owner sees the stock and the audit row.
- [ ] Staff WITHOUT the grant cannot reach it.
- [ ] Staff adding to an existing medicine below its current sale price is
      refused on the phone with "ask the owner to lower it", and nothing
      syncs. At the price, or above, it saves. *(decision খ; migration 46
      APPLIED ON DEV 2026-11-30; app 6634a7b)*
- [ ] The Owner can still add the same medicine at a lower price.
- [ ] "Current price" means: the highest sale price of the batches that still
      have stock; when all are sold out, the newest batch's price.
- [ ] After migration 46, an ordinary staff sale, purchase and opening stock
      still sync on DEV (migration 46 removed service_role's direct access to
      two internal functions; the sync path never used it).
- [ ] A production build (or production variant) asks Staff for a supplier,
      as before. Do not install a production build on DEV.
- [ ] Staff signed in on an owner-enrolled phone: does the server accept the
      add? *(review finding, unverified)*

## 8. Older items still open

- [ ] ঘ: Settings shop name and owner name fields (2026-11-26 list).
- [ ] OCR live-scan hands-on: real strips, the beep (memory: ocr-live-scan).
- [ ] iOS: never built (authorized 2026-11-24).

## PROD steps (each needs the founder's own approval; never run from this list)

- [x] Migration 44 (pull server clock) on PROD. **Done 2026-12-02.**
- [x] Migration 45 (staff opening stock) on PROD. **Done 2026-12-02.**
- [x] Migration 46 (opening-stock hardening) on PROD. **Done 2026-12-02.**
- [x] PR #28 / production flags: PROD has 45 and 46, so `config/serverFeatures.ts`
      is now on for production (PR #32). Reaches users with the next PROD build.
- [x] Migration 47 (held-sale completion order) on PROD + production flag on
      (PR #32). **Done 2026-12-02.**
- [x] Migration 48 (Staff price floor on every batch path) on PROD. **Done 2026-12-02.**
- [x] Migration 49 (a movement keeps the batch edit time, PR #31) on DEV and PROD.
      **Done 2026-12-02.** PROD = DEV: 28/28 sync functions identical, history 49.
- [x] PRs #21–#31 merged into main (e4b618f), 2026-12-02.
- [ ] Not yet planned, needs its own approval: the staff purchase path
      (`inventory_add_purchase`, live on PROD) accepts a date far in the
      future the way 45 did. Found in the 46 review.

## Device run 2026-12-01 (Metro, DEV)

What ran, against what:

- Dev client: EAS build `1d83d1b2-0449-46b5-aecf-4c04367deaaf` from `main`
  a6dbba1 (all four ABIs). Installed on the phone (A04s) and emulator-5554
  (Pixel_7). The phone's old dev app (local build of 2026-11-10, different
  signing key) had to be uninstalled first; its local DEV data went with it.
- JS: a local, unpushed branch `test/integration-20261201` that merges #21–#28
  in PR order. DECISIONS.md and vitest.config.ts conflicts were unions only.
  `tsc` exit 0; the 26 test files the PRs touch: 456/456 pass.
- Phone = owner (signed in by the founder). Emulator = staff John (PIN reset
  by the owner on the phone; not recorded anywhere).
- Every "DEV" below was checked with a read-only query on
  `btfprhticjgeihcngpif`.

### Passed, with evidence

| Item | What was seen |
|---|---|
| 0. Build + start | Bundle loads on both devices; `\p{L}`/`\p{M}` code runs under Hermes (dosage forms, Bangla company names matched in CSV). |
| 1. G1 checkout survives the gate | Staff checkout open → airplane on → app to background → foreground → airplane off: checkout and cart still there. Sale then completed and reached DEV (INV-…010, staff, cash ৳8). |
| 1. G2 notification times | List shows 7:38 AM / 8:11 AM, matching the clock (the 8:11 sync alert is the moment the held sale failed). |
| 2. G3 quantity box | "1" and "31" fully visible in the cart. |
| 2. G4 no needless re-confirm | Resumed cart of 31 needed 29 + 2 from two batches at the same price: went straight to success, no "price or stock changed". |
| 2. Beep + auto-return | Audio player starts on confirm (logcat: ExoPlayer / MediaSession for the dev app); "returns to Sale in 2 s · tap to stop"; returned. Audible beep not judged (needs a human ear). |
| 3. Bottom bar | Suppliers "+", Cart checkout + held link, Checkout confirm/hold/cancel, Staff "+ add", CSV import button, staff Add-medicine Save: all above the bar. |
| 3. Credit icon / report dates | Credit = book, multi-shop = grid. Report start/end dates are calendar fields. |
| 4. Supplier duplicate | Adding "01…" for a supplier saved as "+8801…" did not create a second supplier (list still shows one). |
| 4. Owner opening stock | Owner added a medicine with no supplier. DEV: inventory_imports committed, batch stock 12, one `csv_import` movement, audit `inventory_opening_stock_added`; 0 purchases, 0 payments, 0 cash_drawer rows. |
| 5. Dosage form | Tags on Sale, Cart, Inventory (capsule icon), staff Add-medicine chips. |
| 6. CSV mistakes file | "9 rows, 8 with errors — nothing added"; each card shows row, medicine, Bangla column and value: stock "abc", missing name, "31/12/2027", barcode "3.6E+11", empty sale price, EXAMPLE-1, Progut MUPS with no form (asks for type), duplicate batch in file. |
| 6. CSV good file | Imported (11 rows). DEV: ACI and ACI HealthCare = two medicines; "Ltd." and "Limited" = one (two batches); tablet/capsule = two; Bangla name/company kept; blank-form row joined its tablet; "Opsonnin" kept separate; Suppository saved with no form; UPC barcode saved as written `36000291452`. Staff emulator later listed these medicines (another device sees the import). |
| 6. "Exp" column | Listed under "Whole file" before importing. |
| 6. Too large | 2.3 MB file: "file is too large (over 2 MB)". |
| 6. 1,000 rows | Preview: 1,000 new medicines / 1,000 batches / 10,000 units. Not imported (founder: validate only). |
| 7. Staff opening stock + floor | Staff manual entry below the current price (৳1 < ৳2): refused on the phone with "ask the owner to lower it", nothing synced. At ৳2: DEV batch stock 2, `csv_import` movement by staff, import committed, audit by staff (migrations 45/46). |
| 7. Owner not limited | Owner added a batch at ৳1.50 under a ৳2 medicine; reached DEV. |
| 7. After migration 46 | Ordinary staff sale still syncs (INV-…010). |

### Failed / new findings

1. **HIGH, pre-existing (server): a held sale that is resumed and completed is
   always refused.** INV-…032 (owner, 31 × Telmi, ৳248) shows "1 sale did not
   reach the server"; the server raised MU003 "cross-shop sale draft
   reference". Cause: `sync_apply_operation` applies rows parent-first and
   orders `sale_drafts` (35) before `sales` (40), so the draft's
   `completed_sale_id` points at a sale that is not inserted yet. Confirmed in
   DEV's live `sync_apply_operation_pre_b3_withdrawal`. Present since
   migration 20260821010000, so PROD has it too. The sale exists only on the
   phone; server stock was not reduced. Needs a migration (Rule 10 plan).
   Until then: do not use Hold → resume in a real shop.
   **FIXED ON DEV 2026-12-01 — PR #29, migration 47.** Device check: the
   phone re-sent INV-2026-000032 once; DEV has the sale (৳248, 31 units),
   stock −31, the held draft `completed`. PROD still has the bug until 47 is
   applied there (founder approval).
2. **MEDIUM (decision খ gap): "Add stock to existing medicine" has no price
   floor.** Staff added batch ZT-STAFF1 at ৳1 under a ৳2 medicine through the
   add-batch screen; it saved and synced (`purchase` movement by staff). The
   floor covers only the supplier-less manual-entry path.
   **FIXED ON DEV 2026-12-01 — PR #30, migration 48 (option গ: every path,
   and a Staff batch edit can no longer lower a price).** Device check as
   Staff on the emulator: add-batch at ৳2 under ৳3 refused; edit ৳3 → ৳2.50
   refused; nothing reached DEV.
3. LOW: the CSV screen shows "document:100008441x" instead of the file name,
   and keeps the previous name after a refused pick.
4. LOW: report trend chart's first x-axis label is clipped ("2-01").
5. Tooling: uiautomator cannot dump most Muthoy screens (the Scan button's
   endless animation keeps the UI from going idle).

### Still open (needs the founder's hands or was not reached)

- Template share to WhatsApp/Drive; Excel / Google Sheets round trip; picking
  from WhatsApp/Drive; a 0-byte-size content URI.
- OCR with real strips (tablet, capsule, soft gel); audible beep; TalkBack;
  Bluetooth scanner during "checking".
- Sheets blocked while "checking" is shown (the state is too brief to catch by
  hand here); revoked staff → blocked screen; the 20 branded dialogs one by
  one; dialog cleared on user switch.
- Repeated batch message on the opening-stock path; staff without the grant;
  production variant asking staff for a supplier; shared owner-enrolled phone.
- Expiry "discount all" spacing, staff management padding, keyboard hiding
  the bar (not re-checked this run); split/free payment label.
- Section 8 (Settings shop/owner name, OCR hands-on, iOS).
