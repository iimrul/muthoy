# Pre-RC Master Plan — audit and wave plan

> **Temporary plan.** Initial audit — 2026-09-05; M-1 documentation closeout —
> 2026-09-06. No code, migration, deploy, or commit is part of this document. Durable outcomes move into
> `DECISIONS.md`, `README.md`, `apps/mobile/README.md`, and
> `backend/supabase/migrations/README.md` as each wave finishes; this file is
> then superseded and removed.
>
> Authority is unchanged: `docs/playbook/12-full-launch-roadmap-v3.md` (Volume 12
> V3) is the roadmap. `apps/prototype-web` defines WHAT the user sees.
> Production SQLite/domain/auth/sync/RLS defines HOW it works. This plan adds no
> second roadmap and no new architecture.
>
> **Delivery grouping note, added 2026-10-23.** Work now SHIPS in **six delivery
> batches** (the founder extended the grouping from five on 2026-10-23); the
> authoritative mapping of task to batch is
> `docs/plans/muthoy-five-batch-delivery-ledger.md`, whose filename is kept
> despite now describing six. **The waves below are unchanged** — a wave says
> what the work IS, a batch says when it ships, and nothing in this document's
> wave plan is altered by the regrouping. Batch references inside the wave
> tables are historical status annotations and stay as written.

---

## 1. Current Pre-RC baseline (evidence)

| Fact | Evidence |
|---|---|
| B1-B4 product code complete and committed | `8d4c503`, `d6a6d54` |
| B4 physical Android verification PASS (Trial + Multi-Shop) | `DECISIONS.md` 2026-09-05 |
| SQLite migrations `0000`-`0029` registered in runtime order | `apps/mobile/db/migrations/` |
| Hosted ledger 25/25 through `20260907020000_h7_fix_pass_b.sql`; `sync` v14 ACTIVE (2026-09-07 baseline, superseded below) | `backend/supabase/migrations/README.md` |
| H-7 actor-binding/reactivation follow-up deployed 2026-09-10: hosted ledger 26/26, `sync` v16 ACTIVE — confirmed by direct hosted verification 2026-09-12 (`supabase migration list` + `functions list`) | `backend/supabase/migrations/README.md`, `DECISIONS.md` 2026-09-12 (correction entry) |
| H-7 automated + single-device physical validation PASS, incl. the `0027`-`0029` on-device upgrade; no known H-7 application defect | `DECISIONS.md` 2026-09-12 |
| H-7 physical two-device convergence **NOT RUN** — no second device; deferred to post-RC/pilot, not verified | `DECISIONS.md` 2026-09-12 |
| Recorded suite: 170 files / 2,058 tests + typecheck + lint PASS | `DECISIONS.md` 2026-09-12 |
| Payment abstraction exists and fails closed; no live provider | `backend/supabase/functions/payment-webhook/index.ts`, `apps/mobile/app/settings/plan-payment.tsx` |
| Local DB is unencrypted | `apps/mobile/db/client.ts` — plain `openDatabaseSync`, no key PRAGMA |
| Admin is 2 read-only pages | `apps/admin/app/page.tsx`, `apps/admin/app/pharmacies/page.tsx` |
| No observability of any kind | no Sentry/Crashlytics/Bugsnag reference anywhere in `apps/**`, `backend/**` |
| `shops.latitude` / `shops.longitude` exist but nothing writes or reads them | `backend/.../20260813000000_initial_schema.sql:9`, `apps/mobile/db/schema.ts:54-55`; zero references in `apps/mobile/app`, `components`, `apps/admin` |

---

## 2. Phase 0 — 39/39 functional accounting

Screen list is Volume 12 V3 §4. Status includes the committed baseline plus the
reviewed local M-1 implementation (not yet committed), not the historical
`prototype-functional-gap-audit.md` (which is explicitly superseded).

**39/39 functionally accounted for.**

**Totals: DONE 34 · PARTIAL 4 · MISSING 0 · SUPERSEDED 1 = 39/39.**

This is functional accounting, not full completion or release sign-off: four
screens remain PARTIAL. M-1 physical Android validation is pending founder checks;
the remaining visual, hardware, and RC gates still apply.

### DONE (34) — do not reimplement

| # | Screen | Production file(s) |
|---:|---|---|
| 1 | Role Select | `app/(auth)/role-select.tsx` |
| 2 | Registration | `app/(auth)/register.tsx`, `components/forms/RegistrationForm.tsx` |
| 3 | OTP Verification | `app/(auth)/otp-verify.tsx`, `sync/otp.ts` |
| 4 | PIN Setup | `app/(auth)/pin-setup.tsx`, `components/ui/PinPad.tsx` |
| 5 | Owner / PIN Login | `app/(auth)/pin-login.tsx`, `device-login.tsx`, `forgot-pin.tsx` |
| 7 | Owner Home | `app/(tabs)/dashboard.tsx`, `db/ownerDashboard.ts` |
| 8 | Staff Home (+ Manager) | `app/(tabs)/staff-home.tsx`, `components/staff/ManagerDashboard.tsx`, `db/staffDashboard.ts` |
| 9 | Sale Entry | `app/(tabs)/sale.tsx` |
| 10 | Cart | `app/sale/cart.tsx` |
| 11 | Checkout | `app/sale/checkout.tsx`, `sale/held.tsx`, `sale/confirmation.tsx` |
| 12 | Sales History | `app/reports/sales-history.tsx`, `db/saleHistory.ts` |
| 13 | Staff Sales View | `app/staff/sales-view.tsx` |
| 14 | Inventory | `app/(tabs)/inventory.tsx` |
| 15 | Add Medicine | `app/inventory/add-medicine.tsx`, `edit-medicine.tsx`, `edit-batch.tsx`, `import.tsx` |
| 16 | OCR / Scan | `app/scan.tsx`, `components/scanner/MedicineTextScanner.tsx` |
| 17 | Expiry Management | `app/inventory/expiry.tsx` |
| 18 | Credit Sales | `app/credit/credit-sales.tsx` |
| 19 | Customer Credit Detail | `app/credit/customer-detail.tsx`, `components/credit/PaymentSheet.tsx` |
| 20 | Cash Summary | `app/cash-summary.tsx`, `components/cash/*` |
| 21 | Expense Tracking | `app/expenses.tsx`, `components/expenses/*` |
| 22 | End of Day | `app/end-of-day.tsx` |
| 23 | Reports | `app/reports/report.tsx`, `components/reports/ReportCharts.tsx`, `db/reports.ts` |
| 24 | Monthly Report | `app/reports/monthly-report.tsx` |
| 26 | Suppliers | `app/suppliers/list.tsx` |
| 27 | Supplier Detail | `app/suppliers/detail.tsx` |
| 28 | Supplier Invoices | `app/suppliers/invoices.tsx` |
| 29 | Purchase Create | `app/suppliers/purchase-create.tsx` |
| 30 | Supplier Invoice Detail | `app/suppliers/invoice-detail.tsx` |
| 31 | Staff Management | `app/staff/management.tsx`, `components/staff/*` |
| 33 | Notification Center | `app/notifications.tsx`, `db/notifications.ts` (incl. `markAllAsRead`) |
| 35 | Plans | `app/settings/plans.tsx`, `state/usePlan.ts` |
| 37 | Plan Success | `app/settings/plan-success.tsx` |
| 38 | Multi-Shop Management | `app/settings/multi-shop.tsx` (+ `app/multi-shop.tsx` alias), `sync/multiShop.ts`, `state/switchShop.ts` |
| 39 | Not Found / route fallback (M-1) | `app/+not-found.tsx`; physical Android validation pending |

Documented DONE-with-deviation: #21 Expense Tracking ships without receipt-photo
capture (deferred in `DECISIONS.md` 2026-08-30) and #32's backup-key restore is a
declared P1 stub (`db/settings.ts:252`).

### PARTIAL (4)

**P-1 · #25 Data Export — missing service-level Owner authorization**
- Gap: `services/reportExport.ts:85-86` calls only `requirePremiumFeature`. The
  Owner check lives on the route (`app/reports/data-export.tsx` → `useOwnerAccess`).
  Sales/refund/expense reads accept `reports`; only inventory/credit re-check Owner.
- Files: `apps/mobile/services/reportExport.ts` (+ `services/reportExport.test.ts`).
- Dependency: none. Migration: none. Rebuild: none.
- Security/data impact: **CRITICAL** — a non-Owner with `reports` reaching the
  service directly exports shop financial data. Recorded as a rollout
  authorization risk in `DECISIONS.md`; not yet closed.
- Order: first task of Wave 1.

**P-2 · #32 Settings — no fixed shop location capture**
- Gap: `shops.latitude` / `shops.longitude` exist in PG and SQLite, and nothing
  writes or reads them. Phase 3 (admin map) cannot function without a writer.
- Files: `apps/mobile/app/settings/settings.tsx`, `apps/mobile/db/settings.ts`,
  `apps/mobile/sync/push.ts` + `pull.ts` (field coverage), PG shop-update path.
- Dependency: decide capture model (one-time fix at onboarding vs Owner-editable)
  before implementation. Migration: only if a shop-update RPC/policy must accept
  the two columns. Rebuild: yes if `expo-location` is added.
- Security/data impact: location is shop-identifying data — Owner-only write,
  never staff-writable, never in telemetry.
- Order: Wave 4, immediately before admin map.

**P-3 · #34 Printer Settings — code complete, hardware coverage unproven**
- Gap: not a code gap. `native/printer.ts` + `domain/escpos.ts` + the screen are
  complete; only one real device class has been validated. `DECISIONS.md`:
  "B3 physical PASS does not prove every BLE printer/firmware model."
- Files: `apps/mobile/native/printer.ts`, `apps/mobile/domain/escpos.ts`.
- Dependency: physical printers. Migration/rebuild: none.
- Order: Wave 5, as a verification matrix, not new code.

**P-4 · #36 Plan Payment — fails closed, no live provider**
- Gap: no SSLCommerz credentials/account; `payment-webhook` is written but not
  production-ready; no sandbox or live validation has been run.
- Files: `backend/supabase/functions/payment-webhook/index.ts`,
  `backend/supabase/functions/sync/_shared/sslcommerz.ts`,
  `apps/mobile/app/settings/plan-payment.tsx`, `apps/mobile/native/paymentBrowser.ts`.
- Dependency: **external** — merchant account. Migration: none expected. Deploy:
  yes (function + secrets).
- Security/data impact: money path. Must stay fail-closed until verified.
- Order: Wave 3.

### MISSING (0) — M-1 closed functionally

**M-1 · #39 Not Found / route fallback — DONE (2026-09-06)**
- Implemented: `apps/mobile/app/+not-found.tsx`; existing i18n and role mapping.
  Home replaces to `/dashboard` for Owner, `/staff-home` for Manager/Staff, or
  `/` when signed out. Back is offered only when history exists.
- Router integration proof: `apps/mobile/tests/not-found.integration.test.tsx`
  discovers actual app files, uses the installed Expo route parser and
  StackRouter reducer, and renders the matched screen with the real
  NavigationBoundary. Tests verify unmatched-route resolution, role recovery,
  replacement/Back history, and retained denial/premium overlays on guarded
  invalid prefixes. Navigation architecture and guards are unchanged.
- Verification: focused/navigation 87 tests PASS; full mobile 113 files / 1,321
  tests PASS; typecheck, lint, and `git diff --check` PASS. Independent review:
  no blockers. No migration, deploy, or commit performed.
- Limitation: core integration adapts imperative transport and substitutes
  nested-layout/destination bodies; it is not a native navigator test.
- **Physical Android validation: PENDING until founder checks** deep links,
  Owner/Manager/Staff and signed-out recovery, primary CTA then hardware Back,
  guarded-prefix overlays, Bangla/English typography, and bottom-safe spacing.
- Accounting consequence: **39/39 functionally accounted for**, with four
  screens still PARTIAL; no claim of full completion or physical acceptance.

### SUPERSEDED (1)

**S-1 · #6 Staff Login** — the prototype's same-device staff picker is replaced by
hardened fresh-device phone + PIN (`app/(auth)/device-login.tsx`) and enrolled
local PIN. Locked in Volume 12 V3 §6.5 and `DECISIONS.md`. Never restore the picker.

### Shared-component accounting (Volume 12 V3 §5)

Present and reused: app shell (`components/navigation/AppNavigationShell.tsx`),
`StandardHeader`, bottom nav + center Scan + More, `LanguageToggle`, `PinPad`,
`AddStaffModal`, `StaffDetailSheet`, `PermissionMatrix`, `ShopSwitcher`,
`PlanBadge`, `PremiumGate`, `PremiumLock`, `TrialBanner`, `EmptyState`,
`AccessDenied`, cash modals/sheets, credit + supplier payment sheets,
`PurchaseReturnSheet`, `DuplicateExpenseModal`, `SupplierPickerField`, CSV import,
notification cards, error boundaries.

Not yet shared — Phase C Pass 1 work, not functional gaps:
- **Toast**: ad-hoc per screen (`app/cash-summary.tsx:77`, `app/suppliers/invoice-detail.tsx:42`, `app/(tabs)/sale.tsx:101`). No shared host/API.
- **Skeleton**: no primitive; loading is text/spinner.
- **BaseModal / bottom-sheet primitive**: each sheet re-implements its own `Modal`.
- **ManufacturerPicker**: inline suggestions inside `components/inventory/ManualEntryForm.tsx`, not a reusable picker like `SupplierPickerField`.
- **DiscountModal**: discount UI lives inline in `app/sale/cart.tsx` / `checkout.tsx`.

---

## 3. Phase 1 — final UI/UX parity (Volume 12 V3 §11-13)

Run the roadmap's five passes; do not invent a different pass structure. Every
screen must clear the §13 Visual Acceptance Gate before it counts as complete.

- **Pass 1 — shared design foundation.** Extract the five missing shared
  primitives above, then audit tokens/fonts/spacing/radius/shadows/colors,
  headers, buttons, cards, chips, inputs, badges, bottom navigation, Scan
  affordance, language control, loading/skeleton/empty/error states, safe area,
  keyboard behavior. Nothing else starts until Pass 1 lands — later passes reuse
  its output.
- **Pass 2 — main navigation.** Owner Dashboard, Staff Home (Owner/Manager/Staff
  variants), Sale, Inventory, More/shell.
- **Pass 3 — transaction-critical.** Cart, Checkout, confirmation/history,
  medicine/batch, OCR/scan, credit collection, purchase creation.
- **Pass 4 — management.** Expiry, customers, suppliers, cash, expenses, EOD,
  staff/permissions, notifications.
- **Pass 5 — platform/account.** Auth/onboarding, settings, reports, export,
  printer, plans, payment, multi-shop, `+not-found`. Auth/onboarding was
  pulled forward out of sequence and signed off 2026-09-28 (founder decision,
  see `DECISIONS.md`); the rest of Pass 5 is unaffected and still runs in its
  Wave 5 place below.

Per-screen audit axes: layout, spacing, typography, colors, cards, icons,
headers, bottom navigation, empty/loading/error states, Bangla/English microcopy,
buttons, forms, modals/sheets, badges, animation/interaction, premium/trial
states, Owner/Manager/Staff variants. Verify Android ~360dp and one larger width.

### Deliberate deviations from the prototype — keep, and record each one

These are production-safety differences, not parity misses. They must be listed
in the parity sign-off rather than "fixed":

1. Staff picker login → phone + PIN / enrolled local PIN (S-1).
2. Trial renders as **Trial**, never Ultra, while granting Ultra-equivalent access.
3. Stale-quote review/confirm interstitial at checkout — no prototype equivalent.
4. Refund is full-sale, reason-required, and requires an online server claim.
5. Closed-day guards block edits the prototype allows.
6. `inventory_add` is a 13th permission key with no prototype counterpart.
7. Expense receipt-photo capture is absent (deferred).
8. Thermal print is English-only in Beta.
9. Prototype "2 shops" is superseded by Pro = 3 active shops.
10. Downgrade suspends deterministic excess shops/staff instead of deleting.

---

## 4. Phase 2 — production hardening (Volume 12 V3 §14)

| # | Item | Status | Risk | Files | Migration / deploy / native rebuild | Verification |
|---:|---|---|---|---|---|---|
| H-1 | Export service-level Owner guard | NOT DONE | CRITICAL — non-Owner financial export | `services/reportExport.ts` | none | Negative test: `reports`-only Manager/Staff calling the service is denied for every dataset |
| H-2 | DEV bypass / diagnostics cleanup | **DONE in code 2026-09-06**; release-bundle grep + native rebuild PENDING | was HIGH — parallel auth path or host/config leakage in a store build | Removed: `dev/DevSkipOtpButton.tsx`, `dev/devAnonAuth.ts` (+ 2 test files), owner-link repair, `db/auth.ts` `clearUnverifiedOwnerPhone`, the `app/(auth)/register.tsx` render, the `app/index.tsx` placeholder-phone branch, `sync/supabaseClient.ts` `runtimeConfigDiagnostics`. Hardened: `dev/runtimeDiagnostics.ts`, `sync/linkDevice.ts` log | native rebuild to verify | `tests/dev-production-safety.test.ts` (static import-graph + `__DEV__` capability guard) and `tests/dev-production-safety.render.test.tsx` (production-mode Registration) PASS. Release-bundle grep on a native rebuild is still owed |
| H-3 | SQLCipher | **SIGNED OFF 2026-09-17** | was CRITICAL — real pharmacy money/stock at rest unencrypted | `app.json` (`android.useSQLCipher`), `db/encryptionPlan.ts`, `db/encryptionMigration.ts`, `db/encryptionVerify.ts`, `db/encryptionEnvironment.ts`, `db/databaseKey.ts`, `db/databaseRecovery.ts`, `sync/databaseRecovery.ts`, `db/client.ts`, `db/init.ts`, `modules/muthoy-db-key` (AndroidKeyStore), `plugins/withAndroidBackupProtection.js` | native rebuild DONE; on-device migration rehearsed on a populated Device A clone | **PASS.** Populated-clone migration complete; **independent 0-diff** verification against the pre-migration baseline (249 rows / 43 tables, payload+schema+Drizzle-journal hashes exact); stock/ledger, money and FTS `MATCH` exact; ciphertext confirmed in main **and** WAL; SIGKILL crash/restart replayed the WAL with no loss; missing-key AND wrong-key both fail closed byte-identical; first/second/third boot PASS; PIN login max **319 ms**. Migration 4.3–5.0 s for 249 rows / 811 KB |
| H-4 | PIN timing / security hardening | **SIGNED OFF 2026-09-22** | was HIGH — timing oracle on PIN verify; open latency gate | `db/auth.ts`, `native/crypto.ts`, `dev/authTiming.ts`, `db/pin-performance.sqlite.test.ts` | possible native rebuild | **PASS on SM-A047F.** Fixed-work compare + quantised response (`db/pinTiming.ts`); offline attempt budget (`db/pinAttemptLock.ts`) locks on the 5th miss with canonical state, survives force-stop, and a valid **Staff** PIN no longer refills the shop-wide budget. Owner recovery reachable during an active lock. Offline PIN login min 827 ms / median 1176 ms / max 1676 ms — inside the §16 gate |
| H-5 | Production OTP provider **+ delete the temporary DEV registration harness** | **DEV: REVE OTP live, hardware-validated; harness DELETED (client, server, DEV secret) 2026-10-06; uncommitted.** PROD not configured | CRITICAL — registration/recovery cannot run in production | `sync/otp.ts`, Supabase phone-auth provider config, rate limits, anonymous-auth hardening in `verifyCallerJwt()`; removal of `dev/devRegistrationHarness*`, `dev/devOwnerOnboarding.ts`, `dev/devOnlyResolver.cjs`, the `metro.config.js` swap and `RegisterShopInput.ownerPhone` (checklist in `apps/mobile/dev/README.md`) | hosted config + deploy | Real SMS delivered end-to-end; resend cooldown, retry cap and abuse limits verified against the live provider; harness gone and the full suite green without it |
| H-6 | `conflict_queue` wiring + resolution UI | **DETECTION + PERSISTENCE + UI CODE-COMPLETE 2026-10-20 (Batch 1 W3-01/W3-02)** · physical two-device run NOT RUN | was MEDIUM | migration `0031`, `db/conflicts.ts`, `domain/serverOwnedFields.ts`, `domain/conflictTables.ts`, the fail-soft detector in `db/sync-helpers.ts`, `app/sync-conflicts.tsx` | local SQLite migration only (additive `ALTER TABLE` on a table that is empty on every device, since nothing had ever written to it) | **SYNTHETIC AUTOMATED COVERAGE ONLY — no device run, so no Definition-of-Done pass.** `conflict_queue` had existed since migration `0000` with no writer at all. Two provable cases are now detected inside the apply transaction: `pull_local_pending` (a remote change arrives for a row with unpushed outbox work, compared against the QUEUED PAYLOAD rather than the local row) and `push_superseded` (the newest outbox row is `sent`, `remote.updated_at` is EXACTLY equal to the pushed timestamp, and a client-owned field differs — provably `sync_apply_row`'s strict-`<` predicate writing nothing while still answering `'applied'`). Deliberately silent on `remote > pushed` (ordinary LWW) and `remote < pushed` (a stale pull page, which proves nothing). De-duplicated by a partial unique index over unresolved rows; repeat sightings bump `occurrences`. FAIL-SOFT: `sync_queue.payload` is unvalidated TEXT, so a corrupt value emits `sync.conflict_detector.failed` and lets the row apply rather than wedging an incremental pull that never advances its cursor. Resolution is permission-aware per ROW (read gate to see, write gate to resolve); `keep_remote` uses a dedicated force-apply because `applyRemoteRow` returns `skipped_stale` for exactly these rows and would have been a silent no-op on 100% of real conflicts; superseded outbox rows are DELETED with their exact bytes kept in `conflict_queue.superseded_payloads` (no status keeps a row out of both the pusher and the detector while staying purgeable); a grouped operation refuses `keep_remote` outright. 59 tests. **The forced two-device PHYSICAL conflict is NOT RUN** — proven synthetically with both devices' timestamps simulated |
| H-7 | Final RLS / cross-shop isolation audit | CODE COMPLETE · AUTOMATED + SINGLE-DEVICE PHYSICAL PASS · TWO-DEVICE CONVERGENCE NOT RUN | CRITICAL — cross-shop leakage | H-7 migrations through `20260909000000_h7_actor_binding_staff_reactivation.sql`, SQLite `0027`-`0029`, `functions/sync/`, `apps/mobile/sync/` | **migration 26 + matching `sync` redeploy: DONE 2026-09-10 (26/26, `sync` v16) — confirmed 2026-09-12** | stale-JWT shared-device repro PASS; Owner-only reactivation PASS; single-device H-7 matrix PASS; no known application defect. Two-device convergence **NOT RUN** (one device only) — deferred to post-RC/pilot, must not be recorded as verified |
| H-8 | Observability | **STILL NOT DONE** · core abstraction landed 2026-10-20 (Batch 1 W3-04) | HIGH — a production crash/sync/payment failure is still invisible | `apps/mobile/domain/errorRedaction.ts`, `apps/mobile/monitoring/*`, call sites in `db/init.ts` and `sync/index.ts` | deploy + DSN as EAS env — NOT DONE | **NOT MET.** What landed is the half that must be right before a DSN exists: a closed-enum DTO where `error.message`, `error.cause` and the stack are DISCARDED rather than redacted (a stack's first line IS the message; `error.name` is caller-assignable, so it maps through a known-name table and anything else becomes `'unknown'`), a bounded offline MMKV ring buffer, and a no-op when no provider is configured. Batch 1 ships NO stack capture at all — a safe one needs a validated module-id allowlist that does not exist yet. `dev/runtimeDiagnostics.ts` keeps its DEV-only raw context and a test asserts `monitoring/` never imports it. 24 tests including adversarial redaction (a PIN in `error.name`, an OTP three levels deep in a `cause` chain, a JWT and a phone in the message). **Still owed: a provider, payment/auth/crash coverage, and the forced-failure proof on a device.** The gate is pass/fail and this is not a pass |
| H-9 | Secrets / env / EAS production config | PARTIAL | HIGH — `EXPO_PUBLIC_*` is transform-time inlined, not secret storage | `apps/mobile/.env.example`, `eas.json` (`production` profile exists), EAS Environment Variables, Vercel admin env | deploy | Startup fails fast on missing required config; store build contains no service-role key or provider secret |
| H-10 | Auth / device-link / session hardening | **A2.1 / A2.2 / A2.4 SIGNED OFF 2026-09-22** · **A2.3 device registry SIGNED OFF 2026-09-27 — H-10 CLOSED** | HIGH | `sync/sessionAuthority.ts`, `sync/sessionAuthorityStore.ts`, `sync/authMutation.ts`, `state/signOutDevice.ts`, `app/_layout.tsx`, `sync/deviceAuth.ts`, `sync/authClaims.ts` | none | **PASS on device.** 7-day authority lease with trusted high-water anchor; pre-navigation gate holds the authenticated tree closed until confirmation; server-side staff deactivation quarantines that actor on reconnect, the quarantine survives restart and a correct local PIN cannot bypass it; recovery requires authoritative credential proof, not merely re-enabling the account; a deliberate network drop writes **no** quarantine and reconnect reconfirms. **A2.3** adds `shop_devices`/`shop_device_bindings`/`device_registry_events` behind SECURITY DEFINER functions, an actor+shop re-enrolment hold requiring approval from another active Owner/Manager installation after revoke, a SQLCipher-encrypted local mirror with a monotonic version guard, PIN-only actor switching on a registered installation, independent binding vs whole-device revocation that does not heal itself, and an Owner/Manager device list. Two real defects were found and fixed before sign-off: a hosted-DEV PostgREST relationship-ambiguity (`PGRST201`) that took the whole `sync` function down for every caller once the registry tables gave `users -> shops` five paths instead of one, fixed by naming the FK constraint on every `shops!inner(...)` embed; and a client-side completion-ordering defect where a first-time Staff device-login got server 200 + persisted enrolment but the client discarded its own credential response as a stale replay and showed a generic failure — fixed in `db/deviceRegistry.ts`/`sync/deviceAuth.ts` (see `DECISIONS.md` 2026-09-27). **PASS on Samsung Galaxy A04s (SM-A047F), Android 14, scratch packages, `com.muthoy.pos` untouched, DEV-only**: Owner baseline, first Staff phone+PIN device-login, immediate and post-restart Staff PIN-only, Owner→Staff→Owner handover, binding/device revoke, persistent re-enrolment hold, exact A2 replacement approval, A3/new-installation block, consumed-approval non-transfer, Manager device administration by role (not `staff_manage`), and enforcement ON all confirmed; sale/stock/cash reconciled exactly (stock 20→17, sale ৳75.00, drawer ৳1,075.00). 76 pgtests + 38 SQLite (30 + 8 new) + 61 policy tests green, plus the full non-PG suite (186 files/2,529 tests) and typecheck/lint. **H-10 CLOSED** |
| H-11 | Migration / rollback / recovery readiness | **Documentation + tooling SIGNED OFF 2026-09-22** · **C5 rehearsal STILL OWED** | CRITICAL — recovery still unrehearsed against a real backup provider | `backend/supabase/migrations/ROLLBACK.md`, `backend/supabase/migrations/rollback-classification.json`, `scripts/classify-migrations.mjs`, `scripts/render-rollback-docs.mjs`, `backend/supabase/checks/restore_baseline.sql`, `backend/supabase/checks/restore_drill.md` | rehearsal only | Classification corrected to **A 6 · B 13 · C 7 of 26** from a single source of truth, generated into three documents and drift-guarded by test. 16-table restore fingerprint (ordered `md5` + summed paisa) with a corrupt → detect → restore cycle executing in PGlite — automated SQL validation only. **Every row of `restore_drill.md` still reads `_not run_`** |
| H-12 | Admin access hardening | NOT DONE | HIGH — shared Basic Auth publishes every pharmacy's name/phone to anyone holding one credential | `apps/admin/middleware.ts`, `apps/admin/lib/basicAuth.ts` | deploy | Individual admin accounts, RBAC, session handling, and admin-access audit logging |

Also unclosed from `DECISIONS.md`: `public.custom_access_token_hook` is a manual
hosted setting that must be re-checked after any auth change, and the expense-category /
Asia-Dhaka business-date backfills need real-data pre/postchecks.

**Carried forward from H-3's sign-off** (none of these reopen H-3; the encryption
itself is closed — see `DECISIONS.md` 2026-09-17):

- **Pre-RC:** post-migration sales/report **UI** smoke test against an encrypted
  connection. The data layer beneath those screens is proven exactly equal, but
  no screen was exercised — DEV onboarding/Metro is unavailable on the scratch
  build, which ties this to H-5.
- **Pre-wide-rollout:** large-database migration timing. The measured 4.3–5.0 s
  is for 249 rows / 811 KB on one low-end device; cost scales with database size
  and a shop with a year of history has not been measured. Belongs with H-11's
  migration/recovery rehearsal.
- **CI hygiene, not a release gate:** `npx vitest run` exits 1 on a pre-existing
  Vitest worker RPC timeout (`Timeout calling "onTaskUpdate"`) despite 167/167
  files and 1984/1984 tests passing with zero assertion failures. It predates
  H-3. Any pipeline gating on exit code will fail until it is fixed.
- **Scope note:** H-3 encrypts SQLite only. MMKV, generated exports/reports and
  attachments are separate scope and remain unencrypted at rest.

---

## 5. Phase 3 — admin + shop location

Current: two read-only server-rendered pages (`/` totals, `/pharmacies` list),
service-role confined to server modules, Basic Auth fail-closed, grants migration
undeployed. Volume 5 called the rest P1; it is now Pre-RC because support and
commercial operations depend on it.

Remaining work, no more:

| Item | Source of data | Notes |
|---|---|---|
| Shop list (exists) | `shops` | keep; add plan/entitlement/status columns |
| Owner / account overview | `billing_accounts`, owner `users` | one Owner may own many shops |
| Subscription / tier state | `subscriptions`, `plan_offerings` | show Trial vs Free/Pro/Ultra, grace, expiry |
| Revenue / MRR view | `payment_orders` + subscriptions | integer paisa, `formatMoney`, no client math |
| Shop drill-down | shops + sales + staff + entitlement | read-only, except "Add medicines from a sheet" (founder 2026-12-26, migration 51) |
| Staff / shop status | `users`, shop status | active / deactivated / plan-suspended / commercially suspended |
| Entitlement / commercial status | server entitlement | mirrors the mobile authority, never a second source |
| Support / admin actions | new server actions | the only writes; each needs RBAC + audit log; scope tightly (e.g. resend/repair, not money edits). The one that writes a shop's own rows is `admin_upload_medicines` (migration 51), and it only adds |
| Fixed shop location + map | `shops.latitude/longitude` | requires P-2 writer first |

Every new table read needs a matching `service_role` SELECT grant —
`lib/adminGrants.test.ts` fails the build otherwise. Admin writes must not bypass
the money/stock invariants; prefer existing `SECURITY DEFINER` RPCs.

---

## 6. Phase 4 — payment productionization

Existing and correct: order creation, provider abstraction, callback-hash check,
`val_id` server validation, `verificationMatchesOrder` amount/transaction match,
`payment_provider_events` upsert keyed by `(provider, validation_id)` and
`(provider, event_key)`, idempotent `b4_apply_verified_payment`, terminal
cancel/fail handling, body-size cap, per-IP rate limit, deep-link return.

Remaining:

1. **Credentials** — sandbox store ID/password as Supabase function secrets; live
   set separately. Missing config must keep failing closed.
2. **Callback/webhook validation against the real provider** — confirm the hash
   scheme and validation response shape match live SSLCommerz, not assumptions.
3. **Amount / currency / order validation** — assert BDT, exact integer-paisa
   equality, and correct plan/term binding on a real transaction.
4. **Replay protection** — re-deliver the same `val_id` and confirm exactly one
   entitlement grant; confirm a mismatched amount is rejected and recorded.
5. **Success / fail / cancel recovery** — user kills the browser mid-payment, app
   backgrounds, deep link lost, network drops: entitlement resolves only from
   server state on next hydration; no client path unlocks a plan.
6. **Entitlement activation** — verify grace, offline bounds, and downgrade after
   a real paid cycle.
7. **Monitoring** — payment failures into H-8 with no card/customer payload.
8. **Test matrix** — sandbox success, insufficient funds, user cancel, timeout,
   duplicate callback, tampered amount, tampered hash, unknown order, expired
   order, and one live low-value production transaction.

Payment is not production-ready until item 8 passes against the live account.

---

## 7. Phase 5 — RC critical gates

`FAIL` or `NOT VERIFIED` on any CRITICAL row blocks "RC ready". No date overrides
this. This list extends Volume 12 V3 §15-17; it does not replace it.

**AUTH / IDENTITY** (all CRITICAL): production OTP send/verify/resend/cooldown ·
PIN setup/login/change/reset/forgot · Owner, Manager, Staff routing and denials ·
device linking on a second device · logout and re-login · stale token/session
rejection · Owner recovery · deactivated/revoked staff blocked everywhere.

**SYNC / DATA** (CRITICAL): offline-first reads/writes · reconnect · push/pull ·
full and incremental hydration · grouped-operation idempotency and replay ·
conflict handling surfaced (H-6) · multi-device same shop · Asia/Dhaka business
date across midnight, device clock change, and clock rollback.

**SECURITY** (CRITICAL): RLS negative tests · cross-shop isolation on shared
device and after shop switch · role/permission enforcement at route, SQLite, sync
claim, and server · commercial entitlement enforcement · no client-side privilege
bypass · no DEV path in the release build (H-2) · SQLCipher active (H-3).

**INVENTORY / MONEY** (CRITICAL): `batches.stock` equals the sum of movements ·
FEFO by real expiry with null last · expired stock unsellable · offline oversell
recorded and flagged · full-sale refund restores exact batches and reverses cash,
credit, and collection allocations · purchase create/receive/void · purchase
return caps and supplier credit FIFO · supplier payable derivation · customer
credit and partial collection · cash drawer seven-term formula · opening cash
resets to 0 daily · EOD close and closed-day guards · MRP-inclusive tax snapshot
immutability · report and export totals reconcile to the ledger.

**COMMERCIAL** (CRITICAL): automatic 14-day trial, once per billing account,
non-resettable · Free/Pro/Ultra resolution · downgrade suspension without data
loss · 7-day paid grace, no trial grace · offline entitlement bounds (expiry or
30 days since verification, clock rollback fails closed) · Pro 3-shop and 4-staff
limits · full payment lifecycle (Phase 4).

**DEVICE / BUILD** (HIGH, CRITICAL where money is touched): fresh install ·
upgrade install preserving data · low-end Android · app restart ·
background/foreground · force-stop relaunch · network loss and recovery mid-sale ·
camera and notification permissions · EAS `production` build smoke test ·
production env resolution.

**BACKUP / RECOVERY** (CRITICAL): cloud backup verified · restore drill on a new
device · migration recovery/rollback rehearsed (H-11) · no irreversible data loss
in any tested path.

**OBSERVABILITY** (HIGH): crash reporting live · sync failures reported · payment
failures reported · auth failures reported · zero secrets or business payloads in
telemetry.

**PERFORMANCE** (§16, HIGH): enrolled PIN login ≤ 2s · staff creation ≤ 2-3s ·
search responsive at realistic inventory size · cart immediate · sync never
blocks checkout or navigation · no unacceptable startup freeze.

---

## 8. Phase 6 — controlled pilot gates

Only after every CRITICAL RC gate passes.

- Scope: 2-3 real pharmacies, one device each, Owner + one staff, real stock and
  real money, founder reachable daily.
- Entry: RC build installed from EAS; SQLCipher active (H-3, signed off
  2026-09-17); observability live;
  backup/restore drill passed; a written rollback path for the pilot data.
- Monitoring: daily crash, sync-failure, and payment-failure review; a daily
  ledger reconciliation (movements vs `batches.stock`, expected vs counted cash).
- Feedback: one structured log per shop per day; screenshots for UI issues.
- Change policy: blocker-only fixes. No new features, no scope additions, no
  schema change unless a money/stock defect requires it.
- Exit to production launch: ≥ 14 consecutive days with zero money/stock
  discrepancy, zero data-loss event, crash-free sessions above target, sync queue
  draining cleanly every day, and all pilot blockers closed.

---

## 9. Dependency order

```
H-1 export guard ──┐
M-1 DONE ──────────┼─► 39/39 functional accounting ─► Phase C UI parity (Pass 1..5)
H-2 DEV cleanup ───┘                                        │
                                                            │
H-3 SQLCipher ─► H-11 migration/recovery rehearsal ─────────┤
H-4 PIN hardening ──────────────────────────────────────────┤
H-5 production OTP ─► H-10 auth/device/session ─────────────┤
H-9 secrets/EAS ────────────────────────────────────────────┤
H-7 RLS audit ──────────────────────────────────────────────┤
H-8 observability ─► Phase 4 payment monitoring ────────────┤
H-6 conflict_queue ─────────────────────────────────────────┤
P-2 shop location writer ─► Phase 3 admin map ─► H-12 ──────┤
Phase 4 payment (blocked on external credentials) ──────────┤
                                                            ▼
                                          Phase 5 RC matrix + §16 device gate
                                                            ▼
                                                    Phase 6 pilot
```

Hard constraints: SQLCipher before any real pharmacy data. Observability before
the pilot. Production OTP before any non-DEV registration. Location writer before
the admin map. Payment monitoring before live payment acceptance.

---

## 10. Implementation waves

**Wave 1 — close functional parity and the authorization hole** (no migration, no rebuild)
1. H-1 export service-level Owner guard.
2. M-1 `app/+not-found.tsx` — DONE functionally; founder physical Android check pending.
3. H-2 DEV bypass/diagnostics production removal — DONE in code 2026-09-06.
   Release-bundle grep on a native rebuild remains owed. The temporary DEV
   registration harness that followed it was deleted by H-5 (2026-10-06).
4. H-7 RLS / cross-shop isolation audit (read-only + negative tests).
Accounting recorded in `DECISIONS.md`: **39/39 functionally accounted for**.
Four screens remain PARTIAL; this does not close remaining Wave 1 or physical gates.

**Wave 2 — local data protection and auth hardening** (native rebuild)
5. H-3 SQLCipher (key management, upgrade migration, recovery) — **SIGNED OFF 2026-09-17**.
6. H-4 PIN timing/security hardening + close the latency gate — **SIGNED OFF 2026-09-22**.
7. H-5 production OTP provider + anonymous-auth hardening, then delete the
   temporary DEV registration harness — DEV done and harness deleted
   2026-10-06; DEV now tests without SMS through Supabase test OTP numbers.
8. H-9 secrets/env/EAS production configuration.
9. H-10 auth/device-link/session hardening — A2.1/A2.2/A2.4 **SIGNED OFF 2026-09-22**;
   **A2.3 device registry SIGNED OFF 2026-09-27 — H-10 CLOSED.** Real-device
   validation passed on Samsung Galaxy A04s (SM-A047F): Owner PIN-only after
   restart, first Staff phone+PIN device-login, immediate and post-restart
   Staff PIN-only, Owner → Staff → Owner handover, binding revoke, device
   revoke, persistent re-enrolment hold, exact A2 replacement approval,
   A3/new-installation block, consumed-approval non-transfer, Manager device
   administration without `staff_manage`, and enforcement ON all PASS. Two
   real defects were found and fixed before sign-off: a hosted-DEV PostgREST
   relationship-ambiguity (`PGRST201`) that took the whole `sync` function
   down for every caller, and a client-side completion-ordering defect where
   a first-time Staff device-login got server 200 + persisted enrolment but
   the client discarded its own credential response as a stale replay and
   showed a generic failure (see `DECISIONS.md` 2026-09-27). Device identity
   remains INSTALL-scoped; explicit revocation still creates an actor+shop
   hold, and reinstall/clear-data cannot self-enrol until another active
   Owner/Manager installation approves the exact replacement id.
10. H-11 migration/rollback/recovery — documentation and tooling **SIGNED OFF
    2026-09-22**; the **C5 operational rehearsal is still owed**.
Parallel track: Phase C **Pass 1** (Toast, Skeleton, BaseModal, ManufacturerPicker,
DiscountModal, tokens/states) — it touches no DB, auth, or sync code.
**SIGNED OFF 2026-09-22** together with an end-to-end sale/stock/cash regression
(stock 100 → 99 exact; ৳10.00 − ৳2.00 discount = ৳8.00; drawer ৳1,008.00 =
৳1,000 opening + ৳8 cash). Carry-forward defects **D8/D9** (sale-complete and
Sales History are hardcoded English), **D10** (inventory list refresh) and
**D11** (language-toggle hit area) are recorded in `DECISIONS.md`.

**D8, D9, D10 and D11 are all FIXED as of 2026-10-20** (Batch 1 W3-08/W3-09/W3-10
— see `docs/plans/muthoy-batch-1-implementation-2026-10-20.md`). D8/D9 extended
to three sibling screens that had the same defect and no translator at all
(`inventory/batches.tsx`, `inventory/expiry.tsx`, `sale/held.tsx`); D11's fix
covers all three hand-rolled headers, not only the toggle, since none of them
read a safe-area inset. **Still unverified on a device** — the fixes are proven
by render and static tests, not by a physical tap at y ≤ 45px.

**Wave 3 — observability, conflicts, payment**
11. H-8 observability.
12. H-6 `conflict_queue` writer + resolution UI.
13. Phase 4 payment sandbox → live (blocked on credentials; start what is not blocked).
Parallel track: Phase C **Pass 2 and Pass 3**.

**Wave 4 — admin and location**
14. P-2 shop location capture + sync field coverage.
15. Phase 3 admin build-out + deploy `20260817000000_admin_read_grants.sql`.
16. H-12 admin authentication/RBAC/audit replacing Basic Auth.
Parallel track: Phase C **Pass 4**.

**Wave 5 — parity close-out and RC**
17. Phase C **Pass 5** + §13 Visual Acceptance Gate sign-off for all 39.
18. P-3 printer hardware coverage matrix.
19. Phase 5 RC matrix + §16 real-device/performance gate.
20. §17 Prototype-Complete Beta Gate checklist signed; then Phase 6 pilot.

---

## 11. First task to implement

**H-1 — add the service-level Owner guard to `apps/mobile/services/reportExport.ts`.**

Smallest, highest-severity, zero-dependency item: one CRITICAL authorization
boundary, no migration, no native rebuild, no UI change, and it closes a risk
already recorded in `DECISIONS.md`. Ship it with a negative test proving a
`reports`-permitted non-Owner is denied for every dataset. The originally next
M-1 implementation is now DONE functionally; its founder physical check remains pending.
