# Loading the medicine catalogue so Add Medicine fills in generic and company: plan (2026-12-26)

Status: **approved by the founder on 2026-12-26 with option A, step 6 in and the 8
rows out. On 2026-12-27 he changed step 4 to option B, then asked for the
simplest way with no limit and no cost, and that evening picked option C: the
file inside the app and committed to the public repository ("গ করো এবং মার্জ করো
মেইনে"). Options A, B and D are closed; their sections below are kept for the
record.**

**Done, 2027-01-01.** Merged (PR #49 and #52, main `fb882ad`), measured on the founder's
phone, and inside the production app on that phone: see "Status of the lighter loader
(2027-01-01)". The three code comments of step 10 are in PR #54. The check for little free
room (section "2026-12-31") was decided against by the founder on 2027-01-01 and is not built.

How it stood on 2026-12-27: built and tested on the PC, and in main since 2026-12-27 (PR #45 = main
`8118fcf`): steps 1, 2, 3, 5 and 6. The wiring that calls the loader is built
too, with the data file (PR #49; its build plan is under "2026-12-27,
evening"), but it is not merged: on the founder's phone the load was too
heavy (step 8, 2026-12-27, 19:00). That evening he said yes to a lighter
loader; its plan is the section "2026-12-27, night", and step 8 is done
again after it. Steps 9 and 10 are open. Where the code departs from this
plan is listed in `DECISIONS.md`, entries of 2026-12-27.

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

## 2026-12-27: the founder changed step 4 from option A to option B

After the founder asked what GitHub has to do with the medicine file, the
relation was explained in plain words (the app is built only from files
committed in git, git's online copy is GitHub, and GitHub is public). The three
options were shown again. Founder, 2026-12-27: "তুমি খ পথে যাও। ক দরকার নেই".

What that changes:

- The data file never goes into git and never into the APK. The repository
  stays public. The questions about a private repository and GitHub Actions
  minutes are closed, and secret push protection stays.
- Dropped from this plan: `expo-asset` as a declared dependency, the `.jsonl`
  asset type in `apps/mobile/metro.config.js`, the data file in git, the
  whole-file test in CI.
- Kept exactly as built: everything in PR #45 (PC script, row module, search
  fix, loader, empty-search texts).

## Option B design (proposed 2026-12-27, waiting for the founder's yes)

Status: **proposed**. Nothing below is built. The founder was shown this design
in Bengali on 2026-12-27 and asked for a yes; CLAUDE.md rule 10 applies
(database and sync), so no code is written before that yes.

### Intent

A pharmacist types a brand, finds it, and gets generic and company filled in,
without the catalogue file being in GitHub or in the APK. The phone fetches the
file once from our own Supabase Storage after sign-in and works offline from
then on.

Why B and not A: the founder does not want to change anything on GitHub
(private repository, payment method, Actions minutes). This is the writer's
reading of his answer; he was told it and can correct it.

### Goals, non-goals, anti-goals

Goals:

- One download per install (5,574,107 bytes), in the background, never in the
  way of a sale.
- It finishes on weak mobile data: small parts, resume, never a restart from
  zero.
- The phone accepts only the exact bytes this app version was built for.
- Owner phones and staff phones alike.
- No new screen and no new text.

Non-goals (not in this work):

- A newer catalogue without a new app build.
- Compression, delta updates, a Wi-Fi-only switch, a download limit per user.
- Any change to the loader, the search, the row module or the empty-search
  texts of PR #45.

Anti-goals (a build that does one of these has failed):

- A screen or component calls Supabase (rule 1).
- A retry loop that burns the user's mobile data or the organisation's egress.
- Objects copied from DEV to Production (rule 16).
- A download that starts before sign-in, before the database is ready, or
  while a recovery restore swaps the database files.

### Constraints (checked in the code on 2026-12-27)

- Every app user, owner or staff, holds a real Supabase Auth session after
  device login or actor switch: the server mints it
  (`backend/supabase/functions/sync/_shared/identity.ts`,
  `mintSessionForAppUser`) and the phone stores it
  (`apps/mobile/sync/deviceAuth.ts:370`, `:671`). A Storage rule
  `to authenticated` therefore covers both. To be seen on a real staff phone in
  the DEV check, not assumed.
- The app's Supabase client refuses any other origin and any redirect, and puts
  a 120 s deadline on `/storage/v1/` (`apps/mobile/sync/supabaseClient.ts`,
  `apps/mobile/sync/requestDeadline.ts:18`).
- The pieces B needs exist already: a Storage download with a size cap and a
  strict UTF-8 decode (`apps/mobile/sync/recoveryStorage.ts:69-80`), SHA-256 of
  bytes (`apps/mobile/native/recoveryCrypto.ts`), files on the phone through
  `expo-file-system` (`apps/mobile/sync/attachments.ts`), a reconnect signal
  (`apps/mobile/sync/connectivity.ts`, `subscribeToReconnect`). No new
  dependency and no lockfile change.
- Storage rules live in a migration
  (`backend/supabase/migrations/20260821010000_phase_b2_sales_inventory_sync.sql:353-362`)
  and are tested on real PostgreSQL with a minimal storage schema
  (`backend/supabase/pgtest/recovery-storage-contract.pgtest.ts`).
- A new migration moves these together, as commit 8840fea did for 51: the SQL
  file, `README.md`, `ROLLBACK.md`, `post-e4-source-hashes.json`,
  `rollback-classification.json` and its test, a pgtest,
  `backend/supabase/pgtest/checkFile.ts`, `scripts/h9-prod-preflight.mjs`.
  The chain is at 51 on DEV and in main; Production is at 49.
- DEV and Production are two projects of one Free organisation. Supabase counts
  egress per organisation: 5 GB a month uncached for both together. Over it,
  after an email and a grace period, every API request of the organisation's
  projects gets HTTP 402 until the next cycle or an upgrade (Supabase
  documentation, read 2026-12-27).
- The loader takes the whole file as `{ sha256, text }`, checks the hash first
  and never hashes by itself (`apps/mobile/db/medicineCatalogLoad.ts:60-82`).
  The sync engine starts from `apps/mobile/app/_layout.tsx:296` once a session
  exists.

### Approaches

1. **One object, one request.** Least code. On a slow link 5.3 MB does not
   finish inside the 120 s deadline; every retry starts from zero; every failed
   try costs the user data and the organisation egress. Not taken.
2. **One object, native resumable download to disk.** One object on the server.
   It goes around the guarded client (origin check, deadline, environment
   gate), needs a phone-side interface this app has never used, and needs byte
   ranges to work end to end. Not taken.
3. **Parts (chosen).** The PC script cuts the prepared file into parts of whole
   lines; the manifest compiled into the app lists every part's name, size and
   SHA-256. The app fetches one part at a time with the client it already has,
   checks it, keeps it on the phone, and when all are there joins them and
   gives the loader the whole file. It uses only what the app already does, a
   part is small enough for a slow link, and resume is "skip the parts already
   here".

The founder speaks of outcomes and left the how to the builder; 3 is the
builder's call, told to him in plain words.

### Design

**PC script (`scripts/medicine-catalog/build.ts`)**

- Besides the one prepared file it writes the parts. A part is a run of whole
  lines, at most 262,144 bytes; the header line is the start of part 0. Joining
  the parts in order gives the prepared file byte for byte (about 22 parts).
- The manifest gains `bytes` and `parts` (index, object name, bytes, SHA-256).
  Object names are content-addressed so that another catalogue version never
  overwrites this one:
  `<source>/<sourceVersion>/<sha256 of the whole file>/<3-digit index>.<sha256 of the part>.jsonl`.
- The script also writes the manifest as a small module that is committed and
  compiled into the app. It holds hashes, sizes and names, no row. A test pins
  its form: 64 lower-case hex, sizes that add up to `bytes`, indexes 0 to n-1,
  names of the pattern above.
- Same input, same bytes, every run, as today.

**Supabase (migration 52, DEV first)**

- A private bucket `medicine-catalog` with a file size limit.
- One rule: signed-in users may read objects of this bucket
  (`for select to authenticated using (bucket_id = 'medicine-catalog')`).
- No rule for insert, update or removal: only the service role writes.
- A pgtest on real PostgreSQL: an owner and a staff member can read; an
  anonymous caller cannot; a signed-in caller cannot write, change or remove;
  the rules of the other buckets are unchanged.
- The rollback note and the classification that the migrations README asks
  for.

**Upload (a PC script next to the build script)**

- Arguments: the build's output folder and the project ref. It refuses every
  ref but DEV. Production needs its own flag together with the Production ref,
  and that run happens only after the founder's yes for that step.
- Before uploading it checks the whole prepared file, because CI never sees
  it: every row is one the row module accepts, ids are unique, hash, size and
  row count equal the manifest, and no line or field is over the caps.
- It uploads each part without overwrite. "Already there" is settled by
  downloading the object and comparing its hash. It ends by downloading every
  part and comparing size and SHA-256.
- The service key is read at run time and is never written to disk, to the log
  or to git.
- Production gets its parts from the PC build, never from DEV.

**App**

- A pure module for the parts: which are missing, the object path of a part,
  the join, the percent, the waits between tries. Tested with made-up data.
- A storage adapter over the existing client, in the form of
  `recoveryStorage.ts`: the path is checked against the pattern,
  `ensureCloudStartupAllowed()` runs first, the answer is capped in size.
- A download service (not a screen): for each part in order, keep the copy on
  the phone when its size and SHA-256 are right; otherwise fetch it, check it,
  store it. A wrong part is thrown away. After three failures in one run the
  run ends and waits for the next trigger. When every part is there it joins
  them, computes the SHA-256 of the very bytes it decodes (strict UTF-8, no
  change of line ends), and returns `{ sha256, text }`. That is the `readFile`
  the loader of PR #45 already takes.
- Parts are kept in the app's cache folder and removed after a completed load.
- Triggers: behind the same gate as the sync engine
  (`apps/mobile/app/_layout.tsx:295`: database ready, Supabase configured,
  signed in, authority allowed) and on reconnect, as long as the catalogue is
  not loaded. One run at a time. No flag for a running recovery restore was
  found in the code; the builder must show that the database-ready gate
  covers it, or add the check.
- The screen: unchanged. Offline or not started: today's "not connected" text.
  While it runs: the existing "loading (N%)" line, one percent for both halves.
  Reader errors never reach the screen; paths are stripped before anything is
  reported.

**Security**

- Integrity: a part is accepted only when its SHA-256 is in the compiled
  manifest, and the loader checks the whole file's hash again. The server
  cannot make a phone load other rows.
- Confidentiality: none is claimed. Every signed-in user can read the bucket,
  as every user could have unpacked the APK under option A.
- Availability: one install costs 5.3 MB of the 5 GB that DEV and Production
  share each month. A signed-in user could download in a loop and use it up;
  accepted for the pilot and told to the founder. A limit can come later (an
  Edge Function that hands out signed URLs and counts).
- Of the seven conditions of the security review (DECISIONS, 2026-12-27):
  1, 2, 3, 6 and 7 hold as written. 4 becomes: the manifest is a build constant
  and the bytes come only from this bucket through the guarded client. 5
  becomes: the upload script checks the whole file, because CI has none.

**Tests**

- Unit tests with made-up rows, never rows of the file: cut and join byte for
  byte; the manifest's form; the download service (resume, wrong hash, wrong
  size, offline, three failures then stop, complete then one loader call and an
  empty cache).
- The pgtest of migration 52. The whole suite in CI.
- DEV phone check, DEV app from Metro, on the founder's phone: owner and
  staff; airplane mode at first start; the app closed in the middle; measured
  download time, load time, memory and search speed.

**Not known until tried on a phone**

- Reading the bytes of a downloaded object. `recoveryStorage.ts` calls
  `arrayBuffer()` on the Blob that the client returns, but React Native
  0.86.2's own `Libraries/Blob/Blob.js` has no `arrayBuffer`; its
  `FileReader.readAsArrayBuffer` exists. Whether the recovery path has ever
  run on a device is not known in this session. The first thing of step 4 is
  to prove on the DEV app that one part's exact bytes can be read; if the
  Blob cannot give them, read through `FileReader` or `expo/fetch`, behind
  the same checks. The size and hash check does not depend on which is used.
- Memory and time of the join and of about 21,600 inserts (open since the
  security review), and the download time on mobile data.

**Order**

1. PC script: parts and manifest. No database.
2. Migration 52 and its pgtest; then DEV.
3. Upload to DEV, read back and compared.
4. App: parts module, storage adapter, download service, triggers.
5. Phone check on DEV.
6. Production, each step with the founder's yes: migration 52, upload from the
   PC, build.

**Left to the builder**

- The exact part size (at most 262,144 bytes) and object names of the pattern
  above.
- How the upload script reads the service key at run time (the CLI's storage
  copy, or the Storage REST interface).
- How the percent is shared between the download and the load.
- The waits between tries.

**Told to the founder, 2026-12-27**

Mobile data is used, not only Wi-Fi. A newer catalogue needs a new build. Every
signed-in user can read the file. The monthly download limit and what a loop
could do. Production is touched only step by step with his yes.

### Builder check of this design (2026-12-27)

A fresh reviewer read this design and the code as a builder who has to plan
from it. It read sources and ran nothing. If option B returns, these are
settled first.

Where the code contradicts the design:

1. The Storage download would not work on a phone as written.
   `apps/mobile/sync/recoveryStorage.ts` reads the Blob with `arrayBuffer()`,
   which React Native 0.86.2's Blob lacks, and `expo-blob` is not installed.
   Its only caller is a test that fakes a Node Blob; its bucket SQL is a held
   file; it refuses every project but DEV. Read the bytes as a stream
   (`download().asStream()`, storage-js 2.112.3) and prove one part on the DEV
   phone first.
2. The 120 s deadline ends when the response starts. `fetchWithDeadline`
   (`apps/mobile/sync/requestDeadline.ts`) clears its timer when `fetch`
   resolves, and the phone's `fetch` is Expo's
   (`expo/src/winter/runtime.native.ts`), which by the reviewer's reading
   resolves before the body on a client without timeouts. A part whose body
   stalls could hang, and "one run at a time" would then block every later
   trigger. The adapter needs its own abort for each part.
3. "Where the sync engine starts" is every foreground and reconnect
   (`apps/mobile/app/_layout.tsx`): the gate closes on each and
   `startSyncEngine` runs again when it reopens. "Three failures, then the next
   trigger" is three failures per foreground, up to about 0.75 MB each.
4. One percentage for download and load needs a change to
   `apps/mobile/services/catalogLoad.ts` (it shows 0% while the file is read,
   then counts rows from 0), against "kept exactly as built", or a wrapper.
5. The list of files that move with a migration misses `.gitattributes`:
   commit 8840fea added the SQL file's `text eol=lf` line there, which keeps
   its recorded hash stable on Windows.
6. The chain's storage rules have no database test today. The block in
   `20260821010000_phase_b2_sales_inventory_sync.sql` is skipped where
   `storage.objects` is absent, and the cited test loads a held file. The new
   migration would have to be re-runnable and applied by its own test after a
   minimal storage schema exists (`createHarness({ through })`).

Questions the code does not answer:

1. What caps retries across runs? With finding 3, a failure that cannot heal
   (wrong hash, full disk, cleared cache) costs data at every foreground, which
   is the stated anti-goal; a stop until the next app start could leave a
   weak-data phone without the catalogue for days.
2. Does the Production step carry migrations 50 and 51? Production is at 49
   and the preflight pins the chain by exact membership, so the new migration
   cannot go alone.
3. Whom does "every signed-in user" include? `to authenticated` also admits a
   session that has only passed OTP and has no shop yet, so the loop that can
   use up the shared 5 GB would be open to any phone number.

Also: the number 52 is no longer free. Another session's migration file,
`20261227000000_sync_pull_sends_parents.sql`, sat uncommitted in the shared
folder on 2026-12-27; a migration for B takes the next free number of its day.

## 2026-12-27, later: the founder asks for the simplest way with no limit and no cost

Founder, after the option B design was put to him: "তোমার কাছে সব কমপ্লেক্সিটি
কমায় এমন সলিউশন কি কি আছে? আমি চাচ্ছি না কোন সীমা থাকুক এবং ফ্রি তেই আমি আপাততো থাকতে
চাচ্ছি". Three conditions, for now: the least complexity, no usage limit, free
plans only.

Status: **decided. Options C and D below were put to him on 2026-12-27, and
he picked C that evening (see "2026-12-27, evening" below). D is dropped.**

### The options against the three conditions

| Option | Limit | Cost | To build and to keep | Internet on the phone |
|---|---|---|---|---|
| A. In the app, private repository | Actions minutes a month, shared by CI and the Production backup | free inside the allowance | the wiring | none |
| B. Downloaded from Supabase Storage | 5 GB of egress a month, DEV and Production together | free inside the quota | parts, a migration, an upload, a download service, a DEV and a Production step for each | once per install |
| C. In the app, file public in the repository | none | free | the wiring | none |
| D. In the app, file on the PC only | none | free | the wiring and one pinned exception in the build guard | none |

Only C and D meet all three. On the phone they are the same. Recommended: **D**,
because C is the one step that cannot be undone and D can become C on any later
day by committing the file. C if the founder does not mind the file being
public for good; it is the simplest of all.

### What C and D share: the wiring

- The file sits at `apps/mobile/assets/catalog/medicine-catalog.jsonl`. Its
  manifest (source, version, rows, SHA-256) is committed next to it and
  compiled into the app.
- `expo-asset` becomes a declared dependency of the app. Version 57.0.13 is
  already installed as a dependency of `expo` 57.0.15 and ships inside every
  build, but the app cannot resolve it today. The lockfile changes by the
  importer entry; the admin session is told first.
- `apps/mobile/metro.config.js` learns the `.jsonl` asset type.
- A reader makes the `readFile` that `loadBundledCatalog` takes: one read of
  the bundled file, the hash of those very bytes, strict UTF-8.
- A service starts the load, never a screen. Proposed: once after the database
  is ready, in the background, and from the Search tab if it has not finished
  (`loadCatalogForSearch` in `apps/mobile/services/catalogLoad.ts`, whose
  states the Search tab already shows).
- The seven conditions of the security review (`DECISIONS.md`, 2026-12-27,
  "seven conditions for the wiring step") apply as written.
- No new native code, so the installed DEV app can run this from Metro without
  a new build (to be seen in step 8).

### C: the file is committed

- The data file and the test over the whole file (condition 5) go into git,
  and CI runs that test on every push.
- The build guard does not change: a tracked file under `apps/mobile/` is an
  approved input. Its secret scan finds nothing in the prepared file (checked
  on 2026-12-27 with the guard's own two patterns, UTF-8 and UTF-16LE, and a
  control string that the same code refuses).
- All 21,639 rows are then published on GitHub for anyone to see and copy. A
  public push cannot be taken back.

### D: the file stays on the PC

- A committed `.gitignore` line keeps the data file out of git; the manifest is
  committed. The two lines in the local exclude file are replaced by this.
- The file reaches the build because EAS CLI 21.8.0 copies the working tree
  filtered by `.easignore` alone, and `.easignore` keeps `apps/mobile`.
- The H-9 archive guard (`scripts/validate-mobile-environment.mjs`) refuses
  exactly that today. It gets one pinned exception: that one path becomes an
  approved and required input whose SHA-256 must equal the manifest's value.
  - `assertNoUntrackedArchiveInputs`: the listing may hold that path and
    nothing else; a missing file or another hash is refused.
  - `inspectArchive`: the approved set gains that path; the archived copy must
    have the pinned hash; the existing loop already refuses an archive without
    it.
  - `--worker` (the hook on the EAS machine, which today reads no input file):
    the file must be there with the pinned hash, so a build without it stops
    before install.
  - `assertCleanRevision` stays as it is, because git ignores the file.
  The guard's promise is kept: the archive is fixed byte for byte by the
  approved commit, since the commit holds the hash.
- Tests first, with a made-up file and manifest: in the group of
  `apps/mobile/tests/eas-archive.test.ts` that CI runs (accepted with the right
  hash; refused when missing, when changed, when tracked, and when any other
  untracked file is present), in the group that needs the pinned EAS CLI on the
  PC (the real archive holds the file), and for the worker hook.
- The test over the whole file (condition 5) runs on the PC, where the file
  is, and is skipped where the file is absent, as the tests that need the EAS
  CLI are skipped in CI. It is run and recorded for the very hash the manifest
  pins; from then on the guard and the loader hold every build and every phone
  to that hash.
- Lint, type check and the tests in CI must pass without the file: the one
  line that names the asset lives in a file of its own, which tests replace.
- One `archive:inspect` run shows the real archive holding the file and
  nothing else, before any build.
- A copy of `archive.zip` (3,101,350 bytes) is kept somewhere outside the PC:
  the prepared file is rebuilt from it by `scripts/medicine-catalog/build.ts`,
  which refuses any other input.
- This is a change to a reviewed security guard: the founder's yes and a
  security review of the diff come first.

### Limits of C and D alike

- A newer catalogue needs a new app build.
- The download grows by about 1.6 MiB (deflate of the file, measured on the
  PC; an estimate for the store). The file's 5.3 MiB and the loaded tables are
  on the phone's storage.
- Anyone who has the app can take the file out of it, as with any data shipped
  in an app. D keeps the file off an open web page; it does not make it secret.
- For D alone: a build can start only from a PC that holds the file. Every
  build starts from this PC today.

### Not known until tried

- How long the first load of 21,639 rows takes on the founder's phone, and
  what reading the file as one text of 5.3 MiB does to memory.
- Whether `expo-asset` hands over a readable local file for a `.jsonl` asset
  in a built app as it does from Metro: seen first on the DEV app from Metro
  (step 8), then in a build. Every build is asked for separately.
- For D: that EAS CLI 21.8.0 uploads a file that git ignores and `.easignore`
  keeps. The guard's comments and its EAS tests say so for untracked files;
  the `archive:inspect` run shows it for this file.

### Order of work after the founder's pick

1. PR #45 into main (needs his yes).
2. A short design note for the picked option, then the plan; tests first.
3. C: the data file, the manifest and the whole-file test. D: the guard
   exception with its tests, the `.gitignore` line, the manifest, and the
   whole-file test on the PC.
4. The wiring: dependency (the admin session is told before the lockfile
   changes), Metro, reader, start of the load.
5. Reviews: code, and security (for D the guard's diff).
6. Phone check on the DEV app from Metro (step 8).
7. Builds and Production: each asked for separately (step 9).

## 2026-12-27, evening: the founder picked C; PR #45 is merged; the build plan for the wiring

Founder, asked what "cannot be taken back" means and told again that a public
push stays public: "গ করো এবং মার্জ করো মেইনে". That is option C (the file inside
the app and committed to the public repository) and the merge of PR #45.
Options B and D are dropped. The old rule "never commit the catalogue data
file" is lifted by this decision, for this file.

Done on 2026-12-27: main had moved (PR #47), so the branch was merged with main
in memory (no conflict, tree = main plus the 21 files), CI ran on it (run
52080846057: 435 test files, 10,835 tests passed, 7 skipped), and PR #45 was
merged = main `8118fcf`. Nothing calls the loader yet.

Still asked for separately, each time: the merge of the wiring PR, every EAS
build, every Production step. The phone check (step 8) runs on the DEV app
from Metro.

### Wiring of option C: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the app loads the catalogue file it was built with into SQLite once,
in the background, after the database is ready.

**Architecture:** the file and its manifest are committed under
`apps/mobile/assets/catalog/`. A reader in `native/` hands the loader of PR #45
the file's text and hash; a service in `services/` puts manifest, reader and
loader together, reports how the load ended and never throws; the root layout
calls that service when the database is ready. No screen imports any of it.

**Tech stack:** Expo SDK 57 (`expo-asset` 57.0.13, `expo-file-system` 57.0.5,
`expo-crypto` 57.0.1, all already inside every build), Metro, vitest.

**Spec:** "What C and D share: the wiring" and "C: the file is committed"
above; the seven conditions in `DECISIONS.md` (2026-12-27, "seven conditions
for the wiring step"); and "Design as approved" below, which says where the
build departs from them.

#### Design as approved, and three places where it departs from the sketch

1. **The reader hashes the text, not the bytes** (conditions 1 and 2 as
   written asked for one buffer, hashed and then strictly decoded). On the
   phone a strict decode of 5.3 MiB would run in JavaScript and is slow, so
   the reader takes the file as text from native code (one read) and asks for
   the SHA-256 of that text's own UTF-8 bytes. It is the same guarantee: a
   hash equal to the manifest's proves that the text, encoded, is the
   committed bytes, and a test over the committed file proves those bytes are
   valid UTF-8 with no byte-order mark, no carriage return and no character
   outside the Basic Multilingual Plane. That last point is what makes the
   encoding exact, so the reader refuses a text that holds a surrogate. The
   security reviewer is asked to sign this off.
2. **No retry from the Search tab.** A load that fails is tried again at the
   next start of the app. The Search tab already says what state it is in.
3. **The root `.gitattributes` is not touched.** Its SHA-256 is recorded as
   evidence (`post-e4-source-hashes.json`). The pin for the data file is a
   two-line `.gitattributes` inside the catalogue folder: `-text` for the
   `.jsonl` (git on Windows would otherwise check it out with CRLF, and every
   phone would refuse the file), `text eol=lf` for the manifest.

Also decided: no runtime check of the manifest's form (the test over the
committed files pins it; the manifest is a build constant); `tsx` is not added
as a dependency; the build guard and `.easignore` do not change.

#### Global constraints

- One new declared dependency: `"expo-asset": "~57.0.13"`. No new native code.
- The reader reads only the asset named in `native/catalogAsset.ts`. No picked
  file, link or update channel. (In a development build Metro serves the asset
  over HTTP; the hash check covers that too.)
- A failure is never shown on a screen. Monitoring gets an event and the error
  kind. The reader's errors carry a fixed message and a step: no path, no cause.
- The load writes `medicine_catalog` and `medicine_catalog_imports` only (the
  loader's own invariant; nothing here writes the database).
- Not changed: root `.gitattributes`, `scripts/validate-mobile-environment.mjs`,
  `.easignore`, anything of sync or Supabase.
- Shared folder: blobs of existing files are built from `origin/main`, commits
  go through a temporary index, CRLF working copies stay CRLF.
- Words: "loaded by the founder's decision; the licence condition is not met".
  Never "licensed" or "verified".

#### Review focus

1. The data file checked out with CRLF (git on Windows, `core.autocrlf=true`):
   every phone would refuse it. Pinned in Task 1 (bytes, hash, attribute line).
2. No room or no Metro when the copy is made: the load fails quietly, is
   reported, and the app works as before. Pinned in Tasks 4 and 6.
3. A restore of the database in the same run: the load is asked for again.
   Pinned in Task 7.
4. Two starts that overlap: one load, one report. Pinned in Task 6.
5. A digest in another form (upper case, base64) or a text with a character
   outside the Basic Multilingual Plane: refused with its own step, not a
   silent "hash" refusal on every phone. Pinned in Task 4.

#### Tasks

**Task 1: the file, its manifest and the test over both.**
Create `apps/mobile/assets/catalog/medicine-catalog.jsonl` (5,574,107 bytes,
SHA-256 `4bbe93ce…5674d`, 21,639 rows), `medicine-catalog.manifest.json`,
`.gitattributes`. Test: `apps/mobile/domain/bundledCatalogFile.test.ts`.
- [ ] Write the test: size and SHA-256 of the bytes equal the manifest's
  `bytes` and `sha256` (64 lower-case hex); no byte-order mark, CR or NUL;
  strict UTF-8; the text has no U+FFFD, no surrogate, no control character but
  LF, and ends in one LF; SHA-256 of the text encoded again equals the
  manifest's; the header is read by `readCatalogFileHeader` and equals the
  manifest's source, version and rows; every row is read by
  `readCatalogFileRow` and passes `isOwnCatalogRow`; ids are unique; no line
  over 1,000 characters, no value over 255; the folder's `.gitattributes`
  holds the `-text` line; `native/catalogAsset.ts` names this file.
- [ ] Run: fails (no file). Put a CRLF copy in place: fails on the bytes. Put
  the real files in place: passes.

**Task 2: the real file through the real loader.**
Create `apps/mobile/db/medicine-catalog-bundled.sqlite.test.ts`; add it to the
include list of `vitest.config.ts`.
- [ ] Test: with the committed manifest and a `readFile` that does what the
  phone's reader does, `loadBundledCatalog` answers `loaded` with 21,639 rows,
  the table holds 21,639 rows of source `medex`, a second call answers
  `already-loaded` without reading the file, and `searchCatalog` finds a brand
  of the file. Written before Task 1's files exist, so it is seen to fail.

**Task 3: Metro and the dependency.**
Modify `apps/mobile/metro.config.js`, `apps/mobile/tests/environment-policy.test.ts`,
`apps/mobile/package.json`, `pnpm-lock.yaml`.
- [ ] Test first: the Metro fixture gets `assetExts`; the config must add
  `jsonl` to it and leave `sourceExts` without it. Fails, then
  `config.resolver.assetExts.push('jsonl')`.
- [ ] `"expo-asset": "~57.0.13"` and its importer entry; the admin session is
  told first; `pnpm install --frozen-lockfile --offline` must exit 0.

**Task 4: the asset reference and the reader.**
Create `apps/mobile/native/catalogAsset.ts`
(`export const CATALOG_ASSET_MODULE: number = require("../assets/catalog/medicine-catalog.jsonl")`),
`apps/mobile/native/catalogFileReader.ts`, test `catalogFileReader.test.ts`.
Produces: `readBundledCatalogFile(): Promise<CatalogFileContent>`;
`class CatalogFileReadError extends Error { name = "CatalogFileReadError"; step: "asset" | "read" | "text" | "digest" }`.
- [ ] Tests: returns the text and the SHA-256 of its UTF-8 bytes; reads once;
  removes the cache copy afterwards, also after a failure, and a copy that
  cannot be removed fails nothing; a later read copies again; each failing
  step rejects with `CatalogFileReadError` of that step, a message without a
  path and no cause (asset missing, copy fails, no `file://` address, read
  fails, surrogate in the text, digest fails, digest not 64 lower-case hex).
- [ ] Implement: `Asset.fromModule` → `downloadAsync` → `new File(uri).text()`
  → `digestStringAsync(SHA256, text)`.

**Task 5: three events.**
Modify `apps/mobile/domain/errorRedaction.ts` (+ its test): events
`db.medicine_catalog.loaded`, `db.medicine_catalog.refused`,
`db.medicine_catalog.failed`; error kind `CatalogFileReadError`.

**Task 6: the start.**
Create `apps/mobile/services/catalogStart.ts` (+ test). Consumes Task 4 and
`loadCatalogForSearch`, `loadBundledCatalog`, `catalogHasRows`.
Produces: `startCatalogLoad(): Promise<void>`, which never rejects.
- [ ] Tests: the loader gets the committed manifest's four fields and the
  reader; `loaded` reports `db.medicine_catalog.loaded` once; `already-loaded`
  reports nothing; `refused` reports `db.medicine_catalog.refused`; a failure
  reports `db.medicine_catalog.failed` with the error and route `startup` and
  the promise still resolves; a start during a load joins it (one load, one
  report); a start after a load has ended asks the loader again.

**Task 7: the layout.**
Modify `apps/mobile/app/_layout.tsx`, `tests/app-layout.test.tsx`,
`tests/environment-gate.render.test.tsx`.
- [ ] Tests: the load starts once when the database is ready, with nobody
  signed in; not while the database is not ready (recovery or refusal screen);
  again when the database becomes ready again after a restore.
- [ ] One effect on `isDatabaseReady` that calls `startCatalogLoad()`.

**Task 8: checks and hand-over.**
- [ ] `tsc --noEmit` and ESLint for `apps/mobile`; the whole suite (the admin
  session is told first); commits through a temporary index on a new branch
  from main; PR; CI green.
- [ ] Reviews: code and security (the substitution in "Design as approved",
  point 1, and the seven conditions). Findings are fixed test-first.
- [ ] `DECISIONS.md`, memory. Then the founder is asked for the phone check
  and, separately, the merge.

### Status of the wiring (2026-12-27, 17:45)

Tasks 1 to 8 are done, except what Task 8 leaves to the founder. The wiring is
PR #49 (`feat/medicine-catalog-wiring`, tip `8eb6d59`, seven commits on main
`8118fcf`), not merged. Two reviews found nothing critical; two findings were
fixed test-first (`3d861fa`, `8eb6d59`). CI on the merge with main `f212c11`:
440 test files, 10,953 tests passed, 7 skipped. `DECISIONS.md`, sixth entry of
2026-12-27, has the decisions taken while building, the reviews' findings and
what was left as it is.

Open, in this order:

1. The phone check of step 8, now with more to measure: one `loaded`, 21,639
   rows, no copy left in the cache folder, a silent second start; and the
   times: the whole load, the longest write, taps while the load runs, the
   check at every start. Both reviewers put it before the merge.
2. The merge of PR #49 (the founder's yes).
3. If the numbers ask for it: a remedy for the weight of the load (smaller
   writes, or writes bounded by time; an index that holds `updated_at`, or the
   every-start check moved). That is loader code: a plan and the founder's yes
   first (rule 10).
4. Before the first release build: the reader's step and the loader's reason
   as closed monitoring sub-events, and the same phone check on that build.
   Before the first iOS build: the copy is recognised by its name as well.
5. Step 10 (documents).

### Status of the wiring (2026-12-27, 19:00): the phone check failed on weight

The check of step 8 ran on the founder's phone (dev app, DEV), 18:39 to 18:50.
The catalogue goes in whole: `loaded` with 21,639 rows, no copy left in the
cache folder, `already-loaded` and silence on the next two starts. But in dev
mode on that phone the load takes 276 s and holds the JS thread for 99 % of it
(109 writes of about 2.2 s each; one hold of 4.55 s before the first write),
and the every-start check holds it for 0.5 to 0.7 s. PR #49 is therefore not
merged (tip `8eb6d59`, main `f212c11`). `DECISIONS.md`, seventh entry of
2026-12-27, has the numbers and how they were taken.

Open, in this order:

1. The founder's yes to a remedy, and then its plan in this document before
   any code (rule 10): writes bounded by time, one prepared statement for all
   rows, the file check and the reader's scan in short pieces, a cheap
   every-start check.
2. The remedy, test-first, reviewed, CI green.
3. The phone check again with the pass line stated beforehand. The catalogue's
   rows have to be taken out of the dev app on the founder's phone once for it
   (his yes). The search screen with the catalogue in is looked at in the same
   check.
4. The merge of PR #49 (the founder's yes, after a check that passes).
5. Before the first release build: the reader's step and the loader's reason
   as closed monitoring sub-events, and the same phone check on that build.
   Before the first iOS build: the copy is recognised by its name as well.
6. Step 10 (documents).

## 2026-12-27, night: the founder said yes to a lighter loader; its build plan

Asked on 2026-12-27 at about 19:00 whether the loader's code may be made
lighter by the plan put to him, and whether the catalogue's rows may be taken
out of the dev app on his phone once for the new measurement, the founder
answered: "হ্যা, হালকা করো এবং আবার মাপো। একটা প্রোডাকশন এপ বিল্ড করো এবং ওটা-তে টেস্ট
করো". That is the yes of rule 10 for the remedy as it was put to him, the yes
to taking the catalogue's rows and the file's row in the ledger out of his dev
app once (reference rows of the file only, no shop data), and a new ask: a
production build to test on. Nothing is built for that ask before he has
answered one question about it ("The build he asked for", at the end).

What was put to him, and so what this plan has to deliver:

1. the rows go in in small pieces, each a few milliseconds long, and whatever
   waits (a tap, a redraw) gets a turn between two pieces;
2. storing one medicine is made light: one prepared statement, used again;
3. reading the file and checking it happen in small pieces too;
4. the check at every start of the app is made light: the phone looks at its
   own record that the load finished and no longer walks over the rows;
5. tests first, then review, then the measurement on his phone again. The
   pass line, said beforehand: **no hold caused by the catalogue longer than
   0.1 second**. A check that passes is followed by the merge of PR #49.

Promised with it: sync, money, stock, the server and Production are not
touched; no EAS build is part of the remedy; a change to the structure of the
database would be told to him first (this plan has none); how long the whole
load takes after the fix is not known until it is measured.

### Why it was heavy: what the PC shows

Measured with Node 22 (`node:sqlite`), the committed file and migration 0032
as it is, by scripts that are kept outside the repository.

- **A new statement for every medicine.** The old write path takes 20.1 s for
  the 21,639 rows, 0.93 ms a row: 437 microseconds for the library to build
  the statement, 80 for SQLite to prepare it, 65 to run it, 4 to 7 to read
  the line. Each row got a statement of its own, built, prepared and never
  freed. With one statement prepared once the same rows take 2.0 to 2.6 s,
  and eight rows in one statement halve the time inside SQLite again.
- **The search index tidies up in bursts.** The index (FTS5, kept by triggers)
  writes one piece per statement and from time to time merges pieces inside
  one native call: 26 to 46 ms in a single call near row 11,072 on the PC,
  and such a call cannot be cut in two. With the index's own automatic merge
  switched off for the load, and small merges (4 pages) asked for after every
  fourth statement, the longest single call is 1.6 ms, the whole load takes
  1.0 to 1.4 s in memory, and the index ends the same on every run (13
  pieces, its integrity check passes, a search for "napa" finds its 20 rows).
- **The file crossed between native code and JavaScript as one text.** 5.57
  million characters, three times in single steps (read, scan, hash): the
  holds of 0.25 to 0.96 s on the phone.
- **Three steps walk over every row of the table:** the check at every start
  (0.5 to 0.7 s on the phone), the search for a time no row carries yet, and
  the last step of a load.
- **The dev app on the founder's phone is a debug build,** which runs
  JavaScript several times slower than a built app. The pass line is measured
  on it all the same.
- **What a PC cannot tell:** what one COMMIT costs on the phone's storage
  (there is one per piece), and what SQLite's own checkpoint costs when it
  falls inside a COMMIT. On the PC's disk a commit is about 4 ms, and 50 to
  68 ms when the checkpoint of 1,000 frames lands in it; a checkpoint asked
  for after every 100 rows is about 20 ms, in a turn of its own. The phone
  decides how long a piece may be and whether the loader asks for
  checkpoints itself.

### Lighter loader: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** loading the catalogue never holds the phone's JS thread longer than
0.1 s, at the first start and at every later one.

**Architecture:** the reader hands the loader the file's bytes and their
SHA-256, and the loader decodes one line at a time. Every stretch of work
(checking the file, writing rows, the last step) runs in turns bounded by a
clock: a turn that writes is one whole transaction, opened and committed
without a pause in it, and after every turn whatever waits runs. Rows go in
through statements prepared once per load; the search index merges in small
steps inside those transactions. What the app asks at every start is answered
from the ledger and one count read from an index.

**Tech stack:** as before (expo-sqlite 57.0.1 with SQLCipher, drizzle-orm
0.45.2, `expo-file-system` 57.0.5, `expo-crypto` 57.0.1, vitest). No new
dependency, no native code, no migration.

**Spec:** the five points and the promises above; the loader's own invariants
(head of `db/medicineCatalogLoad.ts`); CLAUDE.md rules 1, 7, 9, 10, 16.

#### Design, and where it departs from what was built before

1. **The reader hands over bytes, not text.** This takes back point 1 of
   "Design as approved" above, which chose the text because a strict decode
   of the whole file in JavaScript is slow. It is slow only when done in one
   go. Now the file is read once as bytes (`File.bytes()`), native code
   hashes exactly those bytes (`Crypto.digest`, no copy), and a line is
   decoded only when it is needed, by a strict UTF-8 decoder of the app's own
   (`domain/utf8.ts`): overlong forms, halves of a surrogate pair, anything
   above U+10FFFF and cut-off sequences make a line "not a row". That is
   conditions 1 and 2 of the first security review as they were written: one
   buffer, hashed, then strictly decoded. The reader's step "text" goes away.
   The security reviewer is asked again.
2. **A turn is bounded by time and is one whole transaction.** A turn takes
   statements of 8 rows (single rows for a remainder) until `TURN_BUDGET_MS`
   is used or 200 rows are in, writes the place it reached into the ledger
   and commits. Nothing stays open across a pause. That is safe because the
   app uses SQLite only through its synchronous calls (no `…Async` call in
   app code; a test pins that), so no other writer can run inside a turn. The
   clock is a parameter (`now`), which is how the tests drive it.
3. **Statements are prepared once per load,** through drizzle from the schema
   (placeholders for the values, `excluded.<column>` for the update), so the
   loader cannot drift from the table. The importer's `upsertCatalogRows`
   stays as it is, and one list of the columns a re-write updates serves
   both. The test "stores the same row as the importer does" guards it.
4. **The search index merges in small steps.** For the load the index's own
   `automerge` is set to 0 (a setting of that index, stored in its config
   table; SQLite's default is 4), after every fourth statement the loader
   asks for merges of `FTS_MERGE_PAGES` pages until one of them finds nothing
   to do (`total_changes()` grows by less than 2), inside the turn's
   transaction and its time, and the load's last transaction sets `automerge`
   back to 4. `usermerge` and `crisismerge` are not touched. A load that
   stops leaves `automerge` at 0 until it completes at a later start; nothing
   else writes that index.
5. **The check at every start reads the ledger and one index.** A file counts
   as loaded when (a) its ledger row says "completed", (b) no other ledger
   row of the same source began at or after it, and (c) the source holds
   exactly the manifest's number of rows, all under the manifest's version:
   one count over `medicine_catalog_source_idx`, no table row is read. A new
   load's time (`started_at`, the mark on its rows) is the later of now and
   one millisecond after the latest `started_at` the ledger holds for the
   source, so it no longer needs a pass over the table. A load that stopped
   goes on from its place only while no other load of the source began at or
   after it; otherwise it begins again from the first row. With these three
   rules the load that began last is always the one whose rows the source
   holds, whatever order loads ran in.
   *What this gives up:* the old check also noticed a row whose `updated_at`
   had been changed behind the loader's back while the counts stayed the
   same. Nothing in the app writes the catalogue outside the loader and the
   importer (which keeps its own ledger rows, so rule (b) sees it). Recorded
   as a ruling; cost if wrong: name suggestions from a stale row until the
   next catalogue version, never money or stock.
6. **The last step looks first and removes afterwards, in turns.** It reads
   the table in windows of rows by rowid (one statement per window: rows of
   this load, rows of the source that are not of this load), resting when the
   turn's time is used. A count that is not the manifest's throws before
   anything is removed, with the old message. Rows an earlier file left are
   then removed in turns like the writes (transactions, time, merges), and a
   last short transaction checks the source's count from the index once more,
   sets `automerge` back and writes "completed". A load stopped in this step
   goes on at the next start: its place is the end of the file.
7. **Checkpoints, if the phone says so.** After a turn's pause, once
   `CHECKPOINT_AFTER_ROWS` rows went in since the last one, the loader asks
   for `PRAGMA wal_checkpoint(PASSIVE)` in a turn of its own, so that SQLite's
   automatic checkpoint does not fall into a COMMIT. It moves pages that are
   already committed from the log into the database file and changes neither
   what is stored nor how safely. One that cannot run (a query still open
   elsewhere makes SQLite answer "locked") is passed over. The measurement
   decides its value; 0 switches it off.
8. **Left out on purpose:** `PRAGMA synchronous` (the safety setting of the
   database that holds the money: not without the founder's own yes, also
   not for the loader's transactions alone), a second connection, SQLite's
   background-thread calls, a ready-made database shipped inside the app (a
   bigger app and a change of structure), any stopwatch or log line in
   product code.

#### Global constraints

- No new dependency, no native code, no migration, no change of a table,
  index or trigger. The one stored setting that changes is the catalogue
  index's `automerge`, through the index's own command.
- The load writes `medicine_catalog`, `medicine_catalog_imports` and, through
  the first, the search index that belongs to it. Nothing of a shop.
- Not changed: journal mode, `synchronous`, `foreign_keys`, the key, any
  other setting of the connection; sync, Supabase, money, stock.
- An existing assertion changes only where this plan says so: the reader's
  step "text" is gone, a file is bytes, and a test that counts pauses counts
  the checkpoint turns too.
- No observer in product code. The measurement uses a file that is never
  committed, opens a database of its own for the trials, and never wraps
  expo-sqlite (the probe of 2026-11-20 that did locked the database).
- Start values, set again from the phone: `TURN_BUDGET_MS` 12,
  `ROWS_PER_STATEMENT` 8, `FTS_MERGE_AFTER_STATEMENTS` 4, `FTS_MERGE_PAGES`
  4, `CHECKPOINT_AFTER_ROWS` 100, `LOAD_TURN_MAX_ROWS` 200.
- Shared folder: commits through a temporary index on
  `feat/medicine-catalog-wiring` (PR #49, parent `8eb6d59`); the other session
  is told before a whole-suite run, a Metro start or a lockfile change.
- Words: "loaded by the founder's decision; the licence condition is not
  met". Never "licensed" or "verified".

#### Review focus

1. A slow moment of the phone's storage: one COMMIT or one checkpoint that
   by itself takes longer than the line allows. No test can show it. The
   measurement reads the length of every turn; if it happens, the only
   remedies left are settings that need the founder's own yes (point 8).
2. The app is closed or killed between two turns, also in the last step: the
   ledger holds the place, the next start goes on. Pinned in Tasks 6 and 7
   (a load stopped in each phase).
3. Something else writes between two turns (a sale): it never lands inside a
   turn. Pinned in Task 6 (no `…Async` SQLite call in app code; the ledger
   and the rows agree at every pause).
4. The phone's clock jumps: the marks on the rows come from the ledger's
   order, the length of a turn from a clock that only runs forward. Pinned
   in Task 5.
5. A file with a line that is twice in it, or a row gone missing under the
   load: the count is taken before anything is removed. Pinned in Task 7.
6. A line that is not UTF-8, or far too long: refused as a row, never
   guessed at. Pinned in Tasks 1 and 3.
7. The search index after turns, merges and removals: its own integrity
   check passes and a search finds what it should. Pinned in Tasks 6 and 7.

#### Task 1: strict UTF-8 for a range of bytes

**Files:** create `apps/mobile/domain/utf8.ts`, `apps/mobile/domain/utf8.test.ts`.

**Produces:** `decodeUtf8(bytes: Uint8Array, start: number, end: number): string | null`
(the text of `bytes[start, end)`, or null when it is not well-formed UTF-8).

- [ ] Tests first: ASCII and 2-, 3- and 4-byte characters come back as
  written; only the given range is read; null for a lone continuation byte,
  a sequence cut off by `end` (also when the next bytes would finish it),
  overlong forms (`C0 80`, `E0 80 80`, `F0 80 80 80`), surrogates
  (`ED A0 80`, `ED BF BF`), above U+10FFFF (`F4 90 80 80`), `F5`..`FF`, a
  wrong continuation; equal to `new TextDecoder("utf-8", { fatal: true,
  ignoreBOM: true })` on 2,000 seeded random byte strings (text or refusal);
  a line of 5,000 characters; a NUL and a byte-order mark stay characters.
- [ ] Run them: they fail (no module). Implement. Run: they pass. Commit.

#### Task 2: turns

**Files:** create `apps/mobile/domain/turns.ts`, `apps/mobile/domain/turns.test.ts`.

**Produces:**
`interface Turns { due(): boolean; rest(): Promise<void> }` and
`turnsOf(input: { now: () => number; pause: () => Promise<void>; budgetMs: number }): Turns`.
`due()` is true once `budgetMs` have passed since the last `rest()` (or since
`turnsOf`); `rest()` awaits `pause()` and starts the clock again.

- [ ] Tests first: not due before the budget, due at it; `rest` awaits the
  pause and starts again; a pause that rejects rejects `rest`.
- [ ] Fail, implement, pass, commit.

#### Task 3: the file check over bytes, in turns

**Files:** create `apps/mobile/domain/catalogFileCheck.ts` and its test.

**Consumes:** Task 1, Task 2, `readCatalogFileHeader`, `readCatalogFileRow`,
`isOwnCatalogRow` (`domain/catalogFile.ts`).

**Produces:**
`checkCatalogFile(file: { sha256: string; bytes: Uint8Array }, wanted: { source: string; sourceVersion: string; rows: number; sha256: string }, turns: Turns): Promise<CheckedCatalogFile>`,
`type CheckedCatalogFile = { ok: true; rowLine: (rowIndex: number) => string | null } | { ok: false; reason: "hash" | "header" | "row-count" | "sample" }`,
`CATALOG_LINE_MAX_BYTES = 65_536`. `rowLine` is null for a line that is not
UTF-8 or longer than the limit. Order and meaning of the refusals as today:
hash, header (first line), row count (the file ends in a line feed, the
header's count is the manifest's, the lines are that many), 25 sample rows
made again with the app's own code. It rests when a turn's time is used
while it looks for the line ends and between sample rows.

- [ ] Tests first: each refusal with the file that causes it (also: a header
  that is not UTF-8 is "header", a sample row that is not UTF-8 is
  "sample"); a good file gives every row line back as it was written,
  Bangla and a 4-byte character included; a line over the limit is null;
  with a clock that moves, it rests more than once and reads the clock
  between two rests.
- [ ] Fail, implement, pass, commit.

#### Task 4: the reader hands over bytes and the loader takes them

**Files:** modify `apps/mobile/native/catalogFileReader.ts` and its test,
`apps/mobile/db/medicineCatalogLoad.ts`,
`apps/mobile/db/medicine-catalog-load.sqlite.test.ts` (its helpers),
`apps/mobile/db/medicine-catalog-bundled.sqlite.test.ts`,
`apps/mobile/domain/bundledCatalogFile.test.ts`.

**Produces:** `CatalogFileContent = { sha256: string; bytes: Uint8Array }`;
`CatalogLoadInput.now?: () => number` (left out: `performance.now()`);
`CatalogFileReadStep = "asset" | "read" | "digest"`.

- [ ] Reader tests first: hands over the bytes that were read and their
  SHA-256 in lower-case hex; the digest is asked for exactly those bytes;
  a read that fails, or gives something that is not bytes, is step "read"; a
  digest that rejects, or is not 32 bytes, is step "digest"; the copy is
  removed as before; each step says its own fixed words; no step "text".
- [ ] Loader: the file check is Task 3's, run in turns of `TURN_BUDGET_MS`;
  a row line that is null is "not a row". The test helpers build bytes and
  pass a clock that stands still, so every existing test keeps its writes of
  200 rows. The whole-file tests hand over bytes; the test over the
  committed file also pins that no line is longer than
  `CATALOG_LINE_MAX_BYTES`.
- [ ] Run the catalogue tests: all pass. Commit.

#### Task 5: the check at every start, the load's time and going on, from the ledger

**Files:** modify `apps/mobile/db/medicineCatalogLoad.ts` and its test.

- [ ] Tests first: at a start with the catalogue in, no statement reads the
  table's rows (every statement the second load prepares is explained:
  `medicine_catalog` appears only with `USING COVERING INDEX
  medicine_catalog_source_idx`); a load's time is later than every earlier
  load's of the source also when the clock stands still or goes back; a load
  that stopped begins again from the first row once another file of the
  source has begun after it.
- [ ] They fail. Implement point 5 of the design. The existing tests of this
  kind stay as they are and pass: the four changes made behind the loader's
  back, "same millisecond", "took its place", "wrote some of its products
  over and then stopped". Commit.

#### Task 6: writing in turns

**Files:** create `apps/mobile/db/medicineCatalogWrite.ts` and
`apps/mobile/db/medicine-catalog-load-turns.sqlite.test.ts` (added to the list
in `vitest.config.ts`); modify the loader and
`apps/mobile/db/medicineCatalogImport.ts` (the shared list of updated
columns, and its comment).

**Produces** (used by Task 7): a writer opened once per load that holds the
prepared statements and the index's merge state, with one entry for a turn:
`turn(step: () => number, seal: () => void, turns: Turns, maxRows: number): number`
(one transaction; `step` runs one statement and says how many rows it
handled, 0 when nothing is left; after every fourth statement merges run
until one finds nothing; `seal` runs last, inside the transaction; the
number of rows handled comes back).

- [ ] Tests first, with a clock that moves: a turn ends when its time is
  used, well before 200 rows, and at every pause the ledger's place is the
  number of rows stored; the statements of a load are prepared once (the
  count does not grow with the rows); 17 rows (two statements of eight and
  one alone) are stored as the importer stores them, and a second load with
  one changed row keeps `created_at`; the index's integrity check passes
  after a load of 2,000 rows, it holds few pieces, `automerge` is back at
  4, and a search finds a row from a statement of eight and one that went in
  alone; a damaged line takes back only the turn it is in (refused "row",
  the ledger's place is what is stored); a checkpoint is asked for after
  every 100 rows in a turn of its own (places seen at the pauses of the
  450-row load: 200, 200, 400, 400, 450), and one that throws does not stop
  the load; no file of the app outside tests calls an `…Async` method of
  SQLite.
- [ ] They fail. Implement points 2, 3, 4 and 7. Run every catalogue test:
  the one that counts pauses now counts 5. Commit.

#### Task 7: the last step in turns

**Files:** modify the loader (or a module beside it) and the turns test.

- [ ] Tests first, with a clock that moves: what an earlier file left (40
  rows of an older version) goes out over several turns, the bystander
  source keeps its rows, a search no longer finds the removed products and
  the index's integrity check passes; the pass over the table uses the rowid
  (`USING INTEGER PRIMARY KEY`) and rests more than once for 2,000 rows; a
  load stopped while it removed goes on at the next start and ends
  "loaded"; the two existing tests of an incomplete load keep their message
  and leave the older rows in.
- [ ] They fail. Implement point 6. Run every catalogue test. Commit.

#### Task 8: words, review, CI

- [ ] "Three small queries" is reworded in `app/_layout.tsx`,
  `services/catalogStart.ts` and the loader; the loader's head says what it
  holds to now.
- [ ] `tsc`, the catalogue tests, then the whole branch to fresh reviewers
  (code and security; the security reviewer gets point 1 and point 5 by
  name). Critical and important findings are fixed test-first in one pass;
  the rest is ledgered. CI green on the PR. PR text brought up to date.

### The measurement on the phone, in one sitting

Dev app from Metro on DEV, as on 2026-12-27; the other session is told first.

1. **Trials on a database of its own.** A file that is never committed stands
   in for `services/catalogStart.ts`. It opens a scratch database through the
   ordinary expo-sqlite calls (its own file, a throwaway key, WAL, the DDL of
   migration 0032), runs the write loop in a few shapes (rows per statement
   1, 8, 16; turn 8, 12, 16 ms; checkpoint off, every 100, every 200 rows)
   and logs, per kind of call, how long statements, merges, commits and
   checkpoints take, and the reader's steps (copy, read, hash). The scratch
   file is deleted. The founder's database is not touched by this.
2. The constants are set from those numbers (a commit of the branch, tests
   green), Metro is started again.
3. **The real loader.** The catalogue's rows and the file's ledger row are
   taken out of the dev app once (his yes of 19:05). The stand-in now calls
   the real loader with a `now` and a `pause` that record every turn's length
   and every gap, plus a 16 ms heartbeat. Two more starts for the check at
   every start. The size of the log file beside the database is read from
   outside during the load. The Search screen is looked at with the catalogue
   in.
4. **Pass line, as said to him:** no turn, and no gap of the heartbeat that
   falls into the load, longer than 100 ms. Pass: the PR is merged (CI green,
   the other session told the new main). Fail: the numbers, and the choice
   that is then his.
5. Everything put back: the stand-in removed after Metro has stopped (hash
   checked), port and adb closed.

### The build he asked for

Put to him before anything is built, with one plain line on what EAS does
for us (it builds the installable app on Expo's machines; free plan: a
monthly number of builds and a queue of about an hour):

- **First a built app that talks to DEV** (the profile `internal` that exists:
  a built app like the real one, its own install beside the others, with the
  tap stopwatch that is already in the code). It is the first run of the
  catalogue as a file packed inside the app. Rule 16: tests go to DEV first.
- **Then the production app, from main after the merge.** It is the real app
  on the real server, carries everything merged since the build on his phone,
  and cannot carry a stopwatch. What is tested on it is looked at by hand.
- Before the first of the two: the reader's step and the loader's reason for
  a refusal reach monitoring as closed sub-events (deferred minor L4, now
  due).

### Status of the lighter loader (2026-12-28, 02:50)

Tasks 1 to 8 are done, except what Task 8 leaves to the phone and to the
founder. The lighter loader is on PR #49 (`feat/medicine-catalog-wiring`, tip
`5f8c618`: eleven commits on `8eb6d59`), not merged. Two fresh reviewers read
the whole branch: nothing Critical or Important inside the diff. One finding
was graded Important by its effect and fixed test-first in the one fix pass
(`0adcc3d`: a load gives way before its first row), two comments were
corrected (`5f8c618`). CI on the merge with main `9a5b503`: 445 test files,
11,132 tests passed, 7 skipped. `DECISIONS.md`, entry of 2026-12-28, has the
decisions taken while building, the reviews' findings, what was corrected and
what was left as it is.

Where the build departs from the words of this plan:

- Task 6's writer has the entries `writeTurn` and `removeTurn`; the generic
  `turn(step, seal, turns, maxRows)` of the plan is inside the writer, under
  both.
- The planned pin "no `.get(` in the loader" is dropped: a select's `.get()`
  reads its statement to the end. The pin is "no `getFirstSync(` in the loader
  and the writer".
- Task 7 rewrote two tests of Task 6, whose assertions the rests of the
  checkpoints and of the pass would have satisfied whatever the turns did.
- Before its first row a load rests twice when the time of a turn is used
  (after the ledger's begin, and once its statements are made). The plan did
  not name these two rests.
- The trials of the measurement also time the three queries with which a load
  begins, and close their scratch databases by letting go of every statement
  first.

Open, in this order:

1. The measurement on the founder's phone, in one sitting, as written above.
   The dev app is stopped and started, never reloaded (see the close fault in
   `DECISIONS.md`).
2. The start values set from its numbers (a commit on the branch), the tests
   that hold an old value brought in line, CI green.
3. The merge of PR #49, if the measurement passes (his condition of
   2026-12-27).
4. Before the first release-type build: the reader's step and the loader's
   reason for a refusal as closed monitoring sub-events, and the question
   "a built app on DEV first?" put to him.
5. His answers that are still open: a floor of free room in the loader; a
   reproduction of the close fault on a DEV emulator and then its fix; slim
   catalogue tables; the R8 test build.
6. Step 10 (documents).

### Status of the monitoring follow-up (2026-12-28, 03:50)

Point 4 of the list above has two halves. The first is built: a refused load
and a failed read of the file reach monitoring under an event of their own
(five reasons, three steps). It is draft PR #52
(`feat/medicine-catalog-load-reasons`, commit `637f6a6` on `5f8c618`), opened
against `main` and stacked on PR #49: tests first, ten planted mistakes
caught, a code review and a security review with nothing above Minor or Low.
CI on the merge with main `9a5b503`: 445 test files, 11,161 tests passed,
7 skipped. Not merged: after #49, and with the founder's yes.
`DECISIONS.md`, second entry of 2026-12-28, has the decisions and what is
deferred. The second half, the question "a built app on DEV first?", is put
to the founder with the next report.

The order proposed for the build he asked for: the measurement on his phone;
the merge of #49 if it passes; the merge of #52; a built app on DEV (the
first run of the file reader's release path, and the look for one catalogue
event in Sentry); then the production app from main.

### Status of the lighter loader (2026-12-30): measured on the phone

Points 1 and 2 of the list of 2026-12-28 are done. Point 3, the merge of
PR #49, waits for the founder: the pass line was not met to the letter.

- The real load on the founder's Galaxy A04s (DEV app from Metro): the whole
  list in, 146 s where the first loader took 276 s, in 3,631 pieces of
  usually 27 ms. Two pieces were over the line of 0.1 s: 143.7 ms (a commit
  that waited for the phone's storage) and 104.7 ms (the first turn of rows
  in a new process of a development build).
- No start value was changed. The trials with 16 rows a statement and with a
  quieter commit are in `DECISIONS.md`, entry of 2026-12-30, with what each
  would cost.
- Two things the measurement found are fixed on the branch, tests first: the
  lower case of a name (`packages/utils/src/bengali.ts`) and the check at
  every start (`isLoaded`: four written-out questions, a rest between them,
  the count 2,000 rows at a time). The check held the thread for 0.32 s and
  holds it for 0.075 s now.
- The one take-out of the catalogue's rows from his dev app is used. Another
  one needs a new yes. A fresh install of a built DEV app loads the catalogue
  at its first start, so the next measurement needs none.

Open, in this order: his word on the merge of PR #49; the merge of PR #52
(own yes); a built app on DEV, if he wants it first, and the same measurement
there; then the production app from main (own yes for each build).

### Status of the lighter loader (2027-01-01): in main, and in a built DEV app

- PR #49 is merged (main `aece4e8`, 2026-12-31) with the two pieces over the line that
  the founder accepted, and PR #52 after it (main `fb882ad`).
- A DEV app is built from `fb882ad` (profile `internal`). What it showed on an emulator is in
  `DECISIONS.md`, entry of 2027-01-01.
- **Measured on the founder's phone in that built app (2027-01-01, morning): the line of 0.1 s
  is met.** The whole load 63 s (target of step 3: under 60 s), the longest piece 88 ms, no
  piece over 100 ms; the check at every later start 26 ms at the most. Not tried: selling
  while the list goes in.
- The production app is built from `fb882ad` and checked (EAS `2ce139c6`), and since 13:17 of
  the same day it is on the founder's phone, over the one in use, with the shop's data kept.
  Its first start, measured the same way: the whole load 64 s, the longest piece 98.5 ms, no
  piece over 100 ms. The line is met by a hair, and the time went into waiting for the
  phone's storage: a phone with slower storage can go over it.
- Step 8's airplane mode is done on an emulator with the built DEV app (search and prefill
  without any network). Of its list these were never done on a device: five real additions end
  to end, a staff account on a second device, and killing the app in the middle of the load
  (that one is covered by tests only).
- Step 10 (documents) is done: `docs/plans/medicine-catalog-provenance.md` section 7, the
  B6-01 lines of the ledger, `DECISIONS.md`. Left for the next code change, because a pull
  request for three comments is not worth one: `apps/mobile/db/medicineCatalog.ts` (lines 11
  to 14), `apps/mobile/domain/medicineSearchProvider.ts` (lines 1 to 6) and
  `apps/mobile/tests/inventory/inventory-remediation.test.tsx` (lines 284 and 285) still speak
  of an empty catalogue. They are corrected in PR #54 (2027-01-01, evening). Migration 0032 says
  so too and must stay as it is (its hash is kept).

## 2026-12-31: do not start the load when the phone has little free room (plan; decided against on 2027-01-01)

**Decided against.** On 2027-01-01 the founder picked two of three questions ("১ এবং ৩ করো শুধু");
this was the one left out. Nothing of it is built, and it is not to be proposed again unless he
brings it up. What "What happens today" describes stays so.

The founder asked for this plan on 2026-12-31. It is database code by rule 10 (the loader
would get one more way to end), so it needed his yes first.

### What happens today

The loader never looks at free room. A load needs about 16 MB at its peak: about
11.3 MB of tables that stay, and 4.6 MB of log that goes again (PC, plain SQLite; the
encrypted database on an emulator agrees: 13.0 MB with a log of 4.2 MB right after the
load, about 1 MB of it the app's own). On a
phone with less than that the load takes what is left and stops. Until somebody frees
room, another write of the app, a sale for one, may then fail to save. Nothing that was
saved is lost, and the load goes on at the next start, where it takes the freed room
again.

### What the plan changes

One question before a load begins, and one more answer.

1. The loader first asks what it asks today: is the catalogue in? A phone that has it is
   asked nothing more, whatever its room.
2. Only when a load is needed: how much room is free? Under **200 MB** the load does not
   start. Nothing is read, nothing is written, and the ledger is not touched.
3. The next start of the app asks again. There is no timer and no new button.
4. When the phone cannot say how much room it has, the load starts as it does today.

The search card then says why nothing is found, instead of "not connected yet". It says
so only on a phone that holds no catalogue row at all; a phone with some rows goes on
searching in them, as today.

| | English | Bangla |
|---|---|---|
| Title | Phone storage is low, so the medicine database was not loaded | ফোনে জায়গা কম, তাই মেডিসিন ডেটাবেস আনা হয়নি |
| Hint | Free at least 200 MB and open the app again. For now, add the medicine manually below. | অন্তত ২০০ MB খালি করে অ্যাপটি আবার খুলুন। আপাতত নিচে ম্যানুয়ালি যোগ করুন। |

Monitoring gets one more event from the closed list, `db.medicine_catalog.skipped.no_room`,
with no number in it.

### Why 200 MB, and why one check is enough

- The load needs 16 MB. The other 184 MB stay for the shop's own records.
- Android warns its user about low storage at 5 % of the phone or 500 MB, whichever is
  less, so a phone under 200 MB has been warning for a while.
- A second check in the middle of a load was considered and left out. A load that began
  with 200 MB free can take 16 of them. For the phone to be full at the end, something
  else has to take 184 MB in the same two and a half minutes. If that happens the load
  stops as it does today, and the next start finds less than 200 MB and leaves it alone.

### Which number to ask for (checked in the installed library, expo-file-system 57.0.5)

There are two, and they differ.

- `Paths.availableDiskSpace` answers with Java's `freeSpace` on Android. That counts the
  blocks which the system keeps for itself and which no app can write to. On the
  emulator (Android API 37, 5.8 GB data partition) it is 145.6 MB more than an app has:
  908,503 blocks free, 872,950 available, 4,096 bytes each. A floor of 200 MB on this
  number would be a floor of about 64 MB there.
- `getFreeDiskStorageAsync` from `expo-file-system/legacy` answers with the available
  blocks on Android and with the volume's available capacity on iOS. **This is the one
  to use.** It is the library's older part, still shipped in this version; if a later
  one drops it, the same number is one line in a native module of our own.

### Tasks, tests first

1. **`apps/mobile/native/freeRoom.ts`**, `freeRoomBytes(): Promise<number | null>`.
   Tests: the library's number is handed on; a rejection, a negative number and NaN
   become `null`.
2. **`apps/mobile/domain/catalogRoom.ts`**, `CATALOG_LOAD_NEEDS_FREE_BYTES` (200 × 1024 ×
   1024) and `hasRoomForTheCatalog(freeBytes: number | null): boolean`. Tests: one byte
   under the floor is no, the floor is yes, `null` is yes.
3. **`apps/mobile/db/medicineCatalogLoad.ts`**: `CatalogLoadInput` gets
   `freeRoom?: () => Promise<number | null>`, `CatalogLoadResult` gets
   `{ status: "no-room" }`. The question comes after `isLoaded` and before `readFile`.
   Tests on real SQLite: with no room neither the file is read nor the ledger or the
   table written; a phone that has the catalogue is not asked about room; a load that was
   stopped half way and finds no room keeps its place and goes on once there is room;
   without the input everything is as before.
4. **`apps/mobile/domain/catalogLoadState.ts`** (phase `no-room` when no row is there,
   `incomplete` when some are), **`services/catalogLoad.ts`**, **`services/catalogStart.ts`**
   (hands in `freeRoomBytes`, reports the event), **`domain/errorRedaction.ts`** (the
   event), **`i18n/catalog.ts`** (the two texts, English and Bangla). Tests in the files
   that hold these today.
5. **On an emulator:** fill the data partition until less than 200 MB are available, start
   the app, see the card and an unchanged database; remove the filler, start again, see
   the load run to its end.

No change of the database's structure, none of sync, money, stock or the server, and no
new dependency.

### Cost and order

About 60 lines of code and the tests: about two hours with review and CI. It can go into
the next app build after the founder's yes. It does not hold up the build of 2026-12-31:
the catalogue in that build behaves as described under "What happens today".

### What the founder is asked

- Build this as written, or not?
- The two texts of the card, as they stand above?

## Known limits that this plan does not remove

- The data is from July 2022. It holds about 83% of the brands MedEx lists
  today and nothing launched since. A missing medicine is added by hand, as
  now. The user sees every filled-in field and can change it before Save.
- 844 rows have no strength and 7 have no generic; those fields stay empty.
- Typing a brand in Bangla letters fails for about 31% of brands (a "c" that
  is not "ch" has no Bangla spelling the fold can match). Banglish and English
  work.
- The shop's own inventory search is not changed by this plan.
