# Muthoy POS

## Current status — 2026-12-08

- **PROD is live.** The production project (`qfhntfxtnjalsxqsvkun`, Mumbai,
  Supabase Free) was set up on 2026-11-25. The first shop on it was registered
  from the founder's phone that day, with the production app
  (`com.muthoy.pos`).
- **Server.** PROD and DEV both run Postgres migrations 1–49. PROD got 44–49 on
  2026-12-02; afterwards its 28 sync functions matched DEV's exactly.
- **Backup.** An encrypted PROD dump runs daily to a private GitHub repository.
  A restore test runs monthly; the first one matched all 87 tables.
- **Production app on the founder's phone:** EAS f7cffe09, from main afb0dff
  (2026-12-07). It has the live-scanner fix (PR #34) and the strip-colour fix
  (PR #36).
- **Since 2026-11-24** (PRs #7–#37):
  - PROD set-up, the backup, and named failed-sync changes.
  - OTP that fills itself, and a deadline on every cloud request.
  - Separate shop and owner names, and oversells shown to the owner.
  - The gate re-check covers the screen instead of closing it; a faster sale.
  - Branded dialogs, and the bottom bar never covering a screen.
  - Suppliers and opening stock, by staff too (migrations 45–46).
  - Dosage forms, and CSV import.
  - A resumed held sale reaches the server (migration 47).
  - Staff never price below the shelf (migration 48).
  - The live scanner reads only its frame and the biggest print.
- **Testing.** Device tests run on one Galaxy A04s and two emulators, against
  DEV. What is still owed is in
  [`docs/testing/pending-device-tests.md`](docs/testing/pending-device-tests.md).
  iOS is authorized but has never been built.
- **Payments.** Only a direct bKash merchant is approved, and it is not built
  yet (B6-02). Paid plans are granted from the Admin panel.

See [`DECISIONS.md`](DECISIONS.md) for each decision and its evidence.

## Integration status — 2026-11-15 (historical)

The approved external source work is integrated file by file into this repository:
Android remediation, money/stock/transaction tests, role-scoped sync repair,
recovery source, the same-app iOS modules, and the separate Admin fixes/tests.
The integration plan (`PLAN.md`) and the verification report
(`INTEGRATION_REPORT.md`) are kept locally in
`docs/plans/external-integration-2026-11-15/`. That folder is git-ignored, so
they are not on GitHub.

This is source integration. Existing database schemas/data, hosted contracts,
installed applications and device state have not been changed. iOS native/XCTest,
physical hardware, hosted activation and current-source device acceptance remain
unverified here. Historical test receipts below retain their original scope.
At that date production was NO GO; see the current status above. B6-01 and
B6-02 remain deferred deliverables.

## Historical implementation receipt — 2026-11-09

Android remediation is in progress from source `a23ca61262497474bf85ede78948ca831657c8db`.
See [the dated implementation record](docs/plans/android-remediation-2026-11-09.md).
Historical completion statements below do not establish current hosted parity,
current-source Android acceptance or production readiness. iOS is authorized in
this same app (founder, confirmed 2026-11-24) but has never been built;
B6-01 and B6-02 remain mandatory deferred deliverables.


A Bangla-first, offline-first point-of-sale for independent pharmacies in
Bangladesh. SQLite is the source of truth on-device; Supabase provides sync,
backup, and the admin panel. See `PROJECT_CONTEXT.md` for the full product
vision.

## Read first

Every session starts with these four files, in order:
- [`CLAUDE.md`](CLAUDE.md) — non-negotiable AI operating rules
- [`PROJECT_CONTEXT.md`](PROJECT_CONTEXT.md) — vision, users, goals, non-goals
- [`TECH_STACK.md`](TECH_STACK.md) — the locked technology stack
- [`DEVELOPMENT_RULES.md`](DEVELOPMENT_RULES.md) — coding/naming/folder/git standards

The full day-by-day build plan lives in [`docs/playbook/`](docs/playbook/)
(Volumes 0-12). Real decisions made along the way are logged in
[`DECISIONS.md`](DECISIONS.md).

## Current production baseline — B1 to B4

`apps/prototype-web` is the UI/UX and product-flow source of truth. It is not
the implementation authority. Production correctness comes from the mobile
SQLite/domain/auth/native layers and the Supabase sync/RLS migrations. Web
state, localStorage, demo data, and web architecture are never copied into the
production app.

- **B1:** role-correct Owner/Manager/Staff navigation; route and data-action
  permission parity; global Bangla/English; Owner settings/profile; device-local
  shop-keyed notification preferences and per-user receipts. Production has the prototype's 12
  permissions plus the narrower `inventory_add` permission. `inventory_add`
  defaults OFF for every non-owner and permits only the Add Medicine + opening
  supplier-purchase graph when explicitly granted; it does not grant general
  inventory editing or purchase management.
- **B2:** SQLite-backed sale search/cart/checkout; transaction-time FEFO;
  promotions and sale discounts in integer paisa; cash/credit/split tender;
  holds; prescription metadata; barcode/OCR; inventory edit/archive/adjustment;
  expiry management; full-sale refunds; grouped sync and replay idempotency.
  Expired stock is unsellable against the Asia/Dhaka business date, null expiry
  sorts FEFO-last, and any changed stock/price allocation raises a stale quote
  that the cashier must review and confirm again.
- **B3:** opening cash, withdrawals, reconciliation, expenses, End of Day,
  customer credit and collections, suppliers, purchase invoices/pending lines,
  supplier payments, purchase returns and supplier credit, reports/monthly P&L,
  MRP-inclusive tax snapshots, CSV/XLSX export, and Android BLE ESC/POS printing.
- **B4:** server-authoritative Free/Pro/Ultra entitlements, automatic one-time
  14-day Ultra-equivalent trial, verified offline entitlement cache, Plans and
  payment states, premium gates, and Owner multi-shop create/rename/switch/
  archive/restore. One Owner billing account covers all owned shops; downgrade
  suspends deterministic excess shops/staff without deleting data.

Standing invariants: screens read SQLite only; money is integer paisa; business
dates are Asia/Dhaka; stock changes only through append-only inventory movements;
expected cash uses the fixed seven-term formula; grouped money/stock operations
apply atomically and idempotently; protected actor-initiated business writes are
shop-scoped and actor-checked. Deliberate background/system writes remain
shop-scoped without inventing an actor.

## Delivery status — 2026-09-05 (historical)

- B1-B4 product code is committed at `8d4c503` (`feat: complete B4 commercial
  flows and canonical onboarding`). B4 physical Android verification passed,
  including Trial discovery and Multi-Shop.
- Local SQLite migrations `0000` through `0026` are packaged in order and have
  automated fresh/upgrade coverage.
- Local and remote PostgreSQL migration ledgers match through
  `20260905000000_b4_canonical_onboarding.sql`; migration parity and B4 DB
  behavior are verified. The `sync` Edge Function is v10 ACTIVE.
- Recorded B4 completion suite: **PASS** — 146 files, 1,537 tests; typecheck and
  lint also passed. Migration tests cover canonical onboarding, hosted ACL/grant
  behavior, RLS, commercial/trial limits, and multi-shop isolation.
- Payment UI/domain/provider abstraction exists and fails closed while
  SSLCommerz is unconfigured. Live payment acceptance is **not** production-ready.

See [`backend/supabase/migrations/README.md`](backend/supabase/migrations/README.md)
for exact migration order and current parity, and [`DECISIONS.md`](DECISIONS.md)
for the durable B1-B4 contracts and remaining release gates.

## Pre-RC gates (as of 2026-09-06, historical)

Changed since: SQLCipher was signed off on 2026-09-17. SSLCommerz was retired
on 2026-10-21; a direct bKash merchant is the only approved payment gateway
and is not built yet. Today's open gates are in
[`docs/plans/release-readiness-checklist.md`](docs/plans/release-readiness-checklist.md)
and [`docs/testing/pending-device-tests.md`](docs/testing/pending-device-tests.md).

At that date, still incomplete: production OTP provider hardening, real SSLCommerz credentials
and validation, SQLCipher, `conflict_queue` UI/wiring, PIN timing/security
hardening, broader printer hardware coverage, the export service-level Owner
guard if still pending, admin completion, fixed shop location/map support,
production observability, final 39/39 UI parity and security/RLS audits, and the
RC fresh-install/upgrade/offline/multi-device matrix.

DEV bypass/debug removal is DONE in code (H-2, 2026-09-06) — the Skip-OTP entry,
its anonymous sign-in, the owner-link repair, and the B4 build-marker log are
gone, with static and behavioural guards against their return. A release-mode
JS bundle (`expo export`) was grepped clean on 2026-10-06; a grep of a native
release build is still owed.

The temporary DEV registration harness that followed it is deleted too (H-5,
2026-10-06), client and server: every project onboards an Owner only behind a
fresh phone OTP. On the DEV project, register or recover without an SMS through
Supabase test OTP numbers (fixed codes kept outside Git; Auth never calls the
SMS hook for them) — see `apps/mobile/dev/README.md`.

## Prerequisites

- Node 22 (see `.nvmrc`)
- `corepack enable` (this repo pins its pnpm version via the root
  `package.json`'s `packageManager` field — no separate pnpm install needed)

## Setup

```sh
pnpm install
```

## Monorepo layout

```
apps/
  mobile/           React Native (Expo) — the production app
  admin/            Next.js admin panel — Day 14 P0: dashboard + pharmacy list
  prototype-web/    Figma Make export — REFERENCE ONLY, never built/imported
backend/
  supabase/         Postgres schema, RLS policies, Edge Functions
packages/
  ui/               Shared components used by both apps
  types/            TypeScript types generated from the schema
  utils/            formatMoney/formatNumber, date helpers
  validation/       Every Zod schema — single source of truth
  constants/        Brand tokens (colors/fonts/spacing), plan limits
  config/           Shared ESLint/TypeScript/Tailwind base configs
docs/playbook/       Volumes 0-12 of the engineering playbook
```

`apps/prototype-web` is reference-only for UI/UX layout and flow — see its own
`README.md`. It is never imported by `apps/mobile` or `apps/admin`, isn't a
workspace package, and can be deleted without breaking anything.

## Common commands

```sh
pnpm turbo run lint
pnpm turbo run typecheck
```
