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

- [ ] Migration 44 (pull server clock) on PROD.
- [ ] Migration 45 (staff opening stock) on PROD.
- [ ] Migration 46 (opening-stock hardening; written and applied on DEV
      2026-11-30) on PROD, after the DEV device tests above.
- [ ] PR #28 must not reach a PROD build before PROD has migrations 45 and 46.
      The app now enforces this itself (`config/serverFeatures.ts`:
      production = off); switch it on only together with the PROD apply.
- [ ] Not yet planned, needs its own approval: the staff purchase path
      (`inventory_add_purchase`, live on PROD) accepts a date far in the
      future the way 45 did. Found in the 46 review.
