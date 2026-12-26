# Loading the medicine catalogue so Add Medicine fills in generic and company: plan (2026-12-26)

Status: **approved by the founder on 2026-12-26 with option A, step 6 in and the 8
rows out (see "Founder's answers" below).**

Built and tested on the PC by 2026-12-27: steps 1, 2, 3, 5 and 6 (PR #45, branch
`feat/medicine-catalog-load`, not merged). Not built: the wiring that calls the
loader, the data file in git (the repository is still public), and steps 8 to
10. Where the code departs from this plan is listed in `DECISIONS.md`, entry of
2026-12-27.

## The ask

Founder, 2026-12-26: "তোমার লাইসেন্স নিয়ে টেনশন করতে হবে না আমি যা বলেছি তা-ই করো,
এই ফাইলই ইউজ করবা। ২। রাখো ৩। ড্রপ ৪। জেনেরিক আর কোম্পানি আগে থেকে ভরে দেওয়া।
তুমি আমাকে আগে প্ল্যান দাও কিভাবে করবে।"

In English, against the four questions of the 2026-12-24 report:

1. Source: use this file (`archive.zip`, Kaggle dataset 1978382 version 5, a
   2022 copy of medex.com.bd). The founder sets the licence concern aside.
2. Keep the 351 herbal and the 126 hygiene products.
3. Eye, ear and nose drops (978 rows) get the unit "drop", not "bottle".
4. "Medicine database" means: Add Medicine fills in generic and company. No
   drug-information screen.

And: a plan first. No code before the founder approves it (rule 10).

One thing the founder has not said and this plan assumes: the 8 government IV
fluids marked "Not for sale" are left out. The founder can reverse that.

## What the decision changes in the documents (rule 11)

- B6-01 says "Never scrape an unlicensed database"
  (`docs/plans/muthoy-five-batch-delivery-ledger.md:267`) and gate E7 keeps the
  catalogue BLOCKED until a licensed dataset exists
  (`docs/plans/medicine-catalog-provenance.md:3`, `:77-96`). The founder's
  decision overrides both **for this one source**. It is the founder's decision
  and the founder's risk. It is not a licence.
- The documents will say exactly that. They will not call the data "licensed"
  or the count "verified": of the provenance document's four conditions, the
  licence one stays unmet. Provenance, the count read back from a phone, and
  offline use will be met and recorded.
- Rule 9 is not touched: a catalogue is reference data, not shop data
  (`DECISIONS.md:4107`).

## Scope

- In: turning the file into the catalogue, getting it onto every phone, the
  search that finds it, and the text of the empty state. This is B6-01, built
  on the Batch 2 pieces that already exist (table, search provider, prefill).
- Not in: prices (they are from 2022), the clinical text of `generic.csv`, drug
  class (the form has no category field), Bangla names (the file has none),
  "needs a prescription", barcodes, a drug-information screen, matching camera
  scans against the catalogue, updating the catalogue without a new app build,
  and a catalogue on the server or in the admin panel.

## What exists today (checked in the code)

- Tables `medicine_catalog` (with an FTS5 index) and `medicine_catalog_imports`
  exist and are empty on every phone
  (`apps/mobile/db/migrations/0032_medicine_catalog.sql`). No `shop_id`, never
  synced, not in the recovery snapshot (`apps/mobile/domain/recoveryArchive.ts`).
- Add Medicine opens on the Search tab (`apps/mobile/app/inventory/add-medicine.tsx:41`).
  Picking a result fills the form: name, generic, manufacturer, strength, type
  and unit (`apps/mobile/domain/catalogPrefill.ts`). Nothing is saved until the
  user presses Save. So the founder's item 4 is already built and tested. Only
  the data is missing.
- The importer (`apps/mobile/db/medicineCatalogImport.ts`) has no caller
  outside tests. It is Owner-only (`:253`). For every row it runs the fold and
  two SHA-1 hashes in JavaScript (`:104-148`) and one insert (`:151-179`).
- The empty state says "Medicine database not connected yet" for every search
  with no result (`apps/mobile/components/inventory/SearchMedicineTab.tsx:148-155`).
  That is wrong from the moment data exists.
- A re-import only upserts. Rows that have left the file stay for ever.
- The app has no over-the-air update. An app-side change reaches a phone only
  in a new build.
- An EAS build takes only committed files
  (`scripts/validate-mobile-environment.mjs:65-67`, `:107-150`), and the GitHub
  repository is public (checked 2026-12-26).

## Measured for this plan

Scratch files and the real data. The repository was not changed.

| What | Result |
|---|---|
| Rows after the rules of step 1 | 21,639 of 21,714 |
| Preparing every row with the app's own fold and id code, on the PC | 29 s (fold 7.5 s, ids 8.1 s, row checksums 2.3 s) |
| Ready-to-insert file | about 5.5 MB (1.6 MB gzip) |
| Insert-only load, desktop SQLite in WAL mode | about 5.5 s; the database grows by about 11.7 MB |

The 29 s is why the phone must not do this work: the phone's JavaScript engine
is far slower than the PC's, the work would run for minutes on the one thread
that also draws the screen, and a sale could be in progress.

Search, on the real rows (throwaway database, the app's real table definition):

| Typed | Today | With step 6 |
|---|---|---|
| napa syrup | 0 results | Napa syrup |
| napa 500mg | 0 results | 4 results, Napa 500 mg first |
| aclox | 0 results | the 4 A-Clox rows |
| Ace | 440 matches; of the 7 Ace rows 4 show, at places 36 to 39 | places 1 to 7 |
| napa, নাপা | the 8 Napa rows at places 1 to 5, 12, 13 and 18 | places 1 to 8 |
| a (one letter) | 7,394 matches, 31 ms on the PC | a brand-only path, 14 ms on the PC |

## The plan

### Step 1. A build script on the PC makes the file

New `scripts/medicine-catalog/` (TypeScript, run with the repo's `tsx`). Input:
the path to `medicine.csv` from `archive.zip` (SHA-256
`75dc5b2f...e19e05aaf`), given as an argument. The CSV and the zip are never
committed.

Rules, in this order:

1. Take six things from `medicine.csv`: brand name, generic, strength, dosage
   form, manufacturer, and the first label of `package container`. The slug is
   read only for rule 3. Everything else is ignored (43 of 49 columns across
   the six CSVs).
2. Tidy spaces: no-break spaces become spaces, runs collapse, ends are trimmed
   (213 cells).
3. Percent strengths that the site rounded or padded are restored from the
   slug (63 wrong values, 539 padded).
4. Leave out the 8 "Not for sale" rows.
5. Unit: the first package label becomes one bare word, spelled the app's way
   where the app knows the word. A "N ml drop" label becomes `drop` (978 rows,
   founder's item 3). Words the app does not know (bag, kit, container, pen,
   cartridge: 186 rows) stay as text and the form keeps its default unit.
6. Three dosage-form labels get a known word added, so the form picks the right
   chip and icon instead of "other": "Ophthalmic Solution (Eye Drops)",
   "IV Infusion (Injection)", "Oral Solution (Syrup)" (1,444 rows). No app code
   changes for this.
7. Drop exact duplicates (17).
8. One record per app id (brand, strength, form and maker after the fold): 49
   groups. Where the rows of a group disagree on the unit, the unit is left
   empty (44). Where they disagree on the generic, the generic is left empty
   (5: Chemocain-A, Feroson, Retigel, Seemaplex, Vitaplus). One spelling pair
   (Doxizen, Doxyzen) keeps the first.
9. Output is deterministic: UTF-8, LF, no BOM, stable order. The same input
   gives the same bytes and the same SHA-256.

Output: one JSON Lines file. Line 1 is a header (format version, source, source
version, row count, key recipe). Every other line is one row with its id,
search key and row checksum already computed, by the same functions the app
uses (step 2), so the phone only inserts. Beside it, a small manifest: source,
version, rows, bytes, SHA-256.

The script prints the count for every rule, to be compared with the numbers
above. Expected: 21,714 in, 21,639 out.

### Step 2. One pure module for "how a catalogue row is made"

Move `catalogRowId` (`apps/mobile/db/medicineCatalog.ts:46-51`) and the body of
`prepare` (`apps/mobile/db/medicineCatalogImport.ts:104-148`) into a new
`apps/mobile/domain/catalogRow.ts` with no database import. The importer and the
build script both call it, so the script cannot drift from the app. Behaviour
is unchanged in this step; the existing tests must pass untouched.

### Step 3. A loader on the phone

New `apps/mobile/db/medicineCatalogLoad.ts`, plus a small status store in
`apps/mobile/state/`.

- It reads the prepared file, checks the header against the manifest that is
  compiled into the app, and re-computes the id and key of about 25 sample rows
  with the app's own functions. Any mismatch refuses the whole file and leaves
  the current rows alone.
- It inserts in chunks of at most 200 rows, one transaction per chunk, and
  gives the screen a turn between chunks. It reuses the importer's upsert and
  its ledger table, so an interrupted load resumes where it stopped.
- When the last chunk is in, it deletes rows of the same source with an older
  version, in the same transaction that marks the load complete. Rows from any
  other source are not touched.
- "Is it already loaded?" is two small queries at start-up: a completed ledger
  row for this manifest, and the row count. If rows are missing, it loads again.
- It starts from `apps/mobile/app/_layout.tsx` after the database is ready and
  the first screen is up. It never runs inside `ensureDatabaseInitialized`
  (`apps/mobile/db/init.ts`), so it cannot delay app start, and never in the
  background notification task.
- **No Owner gate, and this departs from the documented design**
  (`apps/mobile/db/medicineCatalogImport.ts:251-253`,
  `docs/plans/medicine-catalog-provenance.md:73`). A staff member with the "add
  medicine" permission, on their own phone, needs the catalogue too, and nobody
  picks this file: its hash is fixed in the app. The Owner-only importer for a
  file somebody picks stays exactly as it is.
- Target on the founder's phone, to be measured and reported, not assumed: the
  whole load under 60 s, no single pause over 100 ms, a sale usable throughout.

### Step 4. Where the file lives (the founder chooses)

- **A. Inside the app, after the GitHub repository is made private.** The file
  is committed and shipped in the APK (about 5.5 MB more). No internet needed,
  no server work, least code. Changing the repository's visibility is the
  founder's own action. On a free GitHub account a private repository gets
  2,000 Actions minutes a month and may lose branch protection and secret push
  protection; to be confirmed before the switch. Nothing in the repo's gates
  depends on it being public (checked `scripts/`, `.github/workflows/`).
- **B. Downloaded once from our own Supabase Storage after sign-in.** The file
  is in neither GitHub nor the APK. Needs the internet once per install (about
  5.5 MB), then works offline. More to build and test: a private bucket with a
  read-for-signed-in-users policy (DEV first; Production only with the
  founder's yes), an upload step (the same), and a download with size and
  SHA-256 checks and retry. The bucket policy would be a held SQL contract with
  its own database test, like `backend/supabase/held-migrations/recovery-storage-contract.sql`,
  until it can join the numbered chain behind the admin work's migration.
- **C. Inside the app, repository stays public.** Same build as A. The file is
  then published on GitHub for anyone to see and copy, and a public push cannot
  be taken back.

Recommendation: **A**. If the repository must stay public: **B**. C is the
only option with a step that cannot be undone.

Looked at and not proposed: keeping the file untracked and teaching the EAS
archive guard an exception (it changes a reviewed security guard); injecting
the file on the EAS worker from a secret (unknown size limit, new failure mode
in a build that costs an hour per try); building from a local-only commit
(the shipped APK would match no pushed commit); a public bucket (anyone could
burn the free plan's download quota and stop Production).

For A and C: `expo-asset` becomes a declared dependency (it already ships
inside every build as part of `expo`), and `apps/mobile/metro.config.js` learns
the `.jsonl` asset type. No new native code, so the installed DEV app can run
it from Metro without a new build.

### Step 5. The empty state says the right thing

Three states in `SearchMedicineTab`, same card, same look:

- loaded, nothing matches: "No medicine found with this name" and the existing
  "add manually" button;
- loading: one line, "Medicine database is loading (NN%)", shown above any
  results and in the empty card, because a medicine may simply not be in yet;
- not loaded (and, in option B, waiting for the internet): today's text.

New strings in both languages in `apps/mobile/i18n/catalog.ts`. The founder
sees the Bangla wording on the phone before it is final.

### Step 6. Search finds what people type (recommended; can be struck)

- The search key also carries the dosage form, the strength without spaces and
  the brand without punctuation. That fixes "napa syrup", "napa 500mg" and
  "aclox". It is a change to the key recipe in the step 2 module. The catalogue
  is empty everywhere, so there is nothing to migrate.
- Results whose brand begins with what was typed come first, shortest brand
  first; then the rest by relevance. That fixes "Ace" and "napa".
- One- and two-letter searches match thousands of rows. If the phone shows a
  lag while typing, those searches use the cheap brand-only path.

Without this step the catalogue loads but the first thing the founder types
("Ace") appears to be missing.

### Step 7. Tests, written first

- Build script: one synthetic case per rule; two runs give identical bytes.
  The real file's counts are checked on the PC.
- Step 2 module: for the existing fixtures the id, key and checksum are
  byte-identical before and after the move.
- Loader: loads; resumes after a crash in the middle with no row lost or
  doubled; a second run does nothing; the purge removes only the older version
  of this source; a wrong header, hash or sample refuses the file and leaves
  the rows alone; the row count equals the manifest; the prepared path and the
  importer path produce identical rows.
- Search: the cases of the table above, on fixtures shaped like the real rows.
- Empty state: the three texts. String keys match in both languages.
- A and C: every row of the committed file re-computed by the app's own code.
  B: the download with a short file, a wrong hash, a timeout and a retry, and
  the bucket policy in the database test (signed-out cannot read, signed-in
  can read, neither can write).
- The root `vitest.config.ts` lists test files by name, so each new test file
  is added there and shown failing first. That file is shared with the admin
  session's uncommitted work: message that session before touching it.
- Whole suite, typecheck and lint, with the output shown.

### Step 8. On the founder's phone, DEV app, from Metro

No build is needed for this step. Checked and shown to the founder:

- load time and the longest pause; the row count read back from the phone's
  database equals the manifest (the provenance document's condition 3);
- airplane mode: search and prefill still work (condition 4);
- the searches of the table above, and typing speed for one, two and three
  letters;
- five real additions end to end, including an eye drop (unit "drop", chip
  "drops"), an insulin, a hygiene product and a herbal product: generic and
  company arrive filled in, and nothing is saved before Save;
- a staff account with the "add medicine" permission on the second device;
- killing the app in the middle of the load, then opening it again.

### Step 9. Builds and Production

- Ask the founder before every EAS build. Preview build (DEV) first, checked on
  the phone; then the production build, only with the founder's yes.
- A and C need no server step. B needs the bucket and the upload on Production
  first, each with the founder's yes. Nothing is copied from DEV to Production:
  the file is built on the PC and uploaded to each environment separately.

### Step 10. Documents

`docs/plans/medicine-catalog-provenance.md` (status, source, retrieval date,
SHA-256 of the zip and of the shipped file, the rules, the counts, "loaded by
the founder's decision, licence condition not met"), the B6-01 lines of the
ledger, the code comments that still say "until a licensed file is imported",
and a DECISIONS entry after each step.

## Working in the shared folder

- `D:\Muthoy` is checked out on `feat/admin-redesign-20261208`, where the
  admin session is building (bulk medicine upload). The founder's rule is one
  folder and no second clone.
- No file this plan changes differs between `main` and that branch, except
  the root `vitest.config.ts` (checked 2026-12-26). So steps 1 to 3, 5 and 6
  and their tests can be written beside the admin work and committed onto a
  branch from `main` through a temporary index. `vitest.config.ts` is then
  built from main's copy plus this plan's lines, after a message to the admin
  session, which has uncommitted edits in it.
- Step 8 and every EAS build must run from a tree that is `main` plus this
  work. The admin branch does not have main's PR #44 in about 40 screen
  files, so a phone check from the shared tree would not show the app that
  ships. That needs the folder for a while: the admin session commits and
  pauses, or step 8 waits until its work is merged.
- The admin work needs no catalogue on the server (its session, 2026-12-26).

## What the founder is asked

1. Approve steps 1 to 3, 5 and 7 to 10.
2. Choose A, B or C for step 4.
3. Step 6: yes or no.
4. The 8 "Not for sale" rows stay out: yes or no.

Later, each on its own: every EAS build; for B, each Production step.

## Founder's answers (2026-12-26) and what follows

Founder: "ক, রিপো প্রাইভেট করব, খোঁজা ঠিক করো, স্যালাইন বাদ".

1. Step 4: **A**. The founder will make the GitHub repository private.
2. Step 6: **yes**.
3. The 8 "Not for sale" rows stay out (21,639 rows).
4. Item 1 was not answered in words. The choices and "fix the search" are read
   as approval of steps 1 to 3, 5 and 7 to 10, including the loader without an
   Owner gate (step 3). The founder was told this reading and can stop it.

Not answered, so not part of this plan: slimmer catalogue tables and an R8 test
build (DECISIONS.md, 2026-12-26, app size).

Order that follows from A:

- The data file is committed only after the repository is checked to be
  private. Until then it stays out of git like `archive.zip`. Tests use made-up
  rows, never rows of the file.
- Steps 1, 2 and 6 (build script, pure module, key recipe) need no data file in
  git and come first. Steps 3 and 5 follow.
- Step 8 needs the shared folder on main plus this work.

Checked before the switch to private (read-only, 2026-12-26):

- Nothing in the app, the admin panel, the scripts or CI reads the repository
  through a public URL. There are no forks, stars, Pages, rulesets or branch
  protection.
- Secret scanning's push protection is on today. GitHub's documents sell it for
  private repositories only on the Team and Enterprise plans, so it is lost.
- GitHub Actions is free only for public repositories. A private repository on
  the Free plan draws on 12 USD of included use a month, about 2,000 minutes of
  the standard Linux runner, and that runner has 2 cores, not the 4 a public
  repository gets. CI used 1,448 minutes in its busiest 30 days on the 4-core
  runner; expect about twice that when private (estimate). With no payment
  method GitHub then blocks all Actions on the account until the billing month
  ends, and that includes the daily Production backup.

The founder decides before switching: a payment method with a small budget,
fewer CI minutes, or option B instead of A.

## Known limits that this plan does not remove

- The data is from July 2022. It holds about 83% of the brands MedEx lists
  today and nothing launched since. A missing medicine is added by hand, as
  now. The user sees every filled-in field and can change it before Save.
- 844 rows have no strength and 7 have no generic; those fields stay empty.
- Typing a brand in Bangla letters fails for about 31% of brands (a "c" that
  is not "ch" has no Bangla spelling the fold can match). Banglish and English
  work.
- The shop's own inventory search is not changed by this plan.
