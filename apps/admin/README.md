# apps/admin/

Next.js 16 admin panel. Batch 3 built out Volume 5's P1 scope, so this is no
longer the two-page P0 console.

**Twelve pages, all CODE-COMPLETE, none PRODUCTION-VERIFIED.** The per-page
acceptance record — what each page does, the tests that prove it, and what is
still missing — is `docs/plans/admin-architecture-rbac.md`. Read that before
trusting any page.

| Route | Page | Permission |
| --- | --- | --- |
| `/` | Dashboard — headline tiles, five computed checks, 30-day charts, the newest pharmacies | `shops.read` |
| `/accounts`, `/accounts/[id]` | Owners — one row per owner with all of their pharmacies, and each owner's plan | `accounts.read` / `subscriptions.write` to give a plan |
| `/pharmacies`, `/shops/[id]` | Pharmacy Management, with the drill-down; a pharmacy's page also adds its medicines from a sheet | `shops.read` / `medicines.upload` to add medicines |
| `/subscriptions` | Subscriptions, with next billing and renewal history | `subscriptions.read` |
| `/revenue` | Revenue & Billing, plus W4-04's separately-labelled pharmacy section | `revenue.read` |
| `/analytics` | Analytics, k=5 suppressed | `analytics.read` |
| `/maps` | Maps — plots nothing until gates E13 and E14 | `maps.read` |
| `/support` | Support Management | `support.read` / `support.write` |
| `/admins` | Admin Users & Roles | `admins.read` / `admins.write` |
| `/audit` | Audit Logs — the platform audit, and a per-shop view | `audit.read` / `shop_audit.read` |
| `/reports`, `/api/reports/export` | Reports, CSV and PDF | `reports.read` / `reports.export` |
| `/settings` | Settings — flags editable, templates read-only | `settings.read` / `settings.write` |

`/payments` is not in the top navigation and **lost no functionality**: it is
linked from Revenue & Billing. `/accounts` was out of it too until 2026-12-15,
when the founder asked for one owner's pharmacies to show together; it is now
the "Owners" entry, right after Dashboard.

## Dependencies Batch 3 added

`recharts@3.10.1`, `leaflet@1.9.4`, `@types/leaflet`, and `@muthoy/validation`
as a workspace dependency. **`react-leaflet` was deliberately not added** —
`TECH_STACK.md` names Leaflet, and one thin client component driving the Leaflet
API directly avoids a wrapper whose releases are coupled to React's.

## Environment

| Variable | Required | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | yes | read by `lib/env.ts`. **Not** `NEXT_PUBLIC_SUPABASE_URL` — that name is read by nothing, so setting only it leaves the panel unconfigured |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | **server only**; see the rule below |
| `ADMIN_SESSION_SECRET` | yes | ≥ 32 bytes |
| `ADMIN_ROLES` | yes | JSON mapping username → role |
| `ADMIN_ACCOUNTS` | yes | the login credentials |
| `ADMIN_MAP_TILE_URL` | no | **unset by default.** With it unset no tile is requested (gate E14) |
| `ADMIN_MAP_TILE_ATTRIBUTION` | no | both halves gate readiness — a provider configured without its required attribution is one being used outside its own terms |

`/settings` shows whether each is **set or not set, and never a value**.

## Honest limits

- **Nothing here has been verified in a deployed browser.** Gate **E15** —
  Volume 5's devtools network-tab check — is open, and no page is DONE without
  it.
- **The audit, support and settings tables do not exist on any hosted project.**
  They ship in migration 35, which is **not applied** (gate E4-H). The audit
  page's platform view reads an in-memory ring buffer and says so; the record of
  account is the structured stderr line.
- **Maps plots nothing**, by design, until an explicit versioned revocable
  consent record exists (E13) and a tile provider is approved (E14).
- **The MRR trend and churn are reported BLOCKED**, not estimated: a renewal
  overwrites the same subscription row, so the history does not exist (E12).
- **No subscription lifecycle override exists** (E10) and the entitlement-refresh
  action was **removed** from the panel in Batch 3 (E11), because it extended
  paid access with no payment behind it.

## The one rule

Supabase is reached **only** from server code, using the service-role key. The
key must never reach the browser bundle or a network response.

How that is enforced, not just intended:

- `lib/env.ts` is the only module that names `SUPABASE_SERVICE_ROLE_KEY`, and
  the variable is deliberately **not** prefixed `NEXT_PUBLIC_`, so Next never
  inlines it into client JavaScript.
- `lib/env.ts`, `lib/supabaseAdmin.ts` and `lib/queries.ts` all start with
  `import 'server-only'` — importing any of them from a `'use client'` file is a
  **build** failure, not a runtime surprise.
- Pages are server components. The few client components are listed one by one
  in `lib/serviceRoleExposure.test.ts`, which fails when one is added or when
  one reaches a server module, and asserts each of the above on every test run.
- Errors are sanitised in `lib/errors.ts`: the browser gets a fixed sentence,
  the detail goes to the server log.

RLS is untouched. The panel mostly reads; its writes are the audited actions of
`lib/adminActions.ts`, its own admin and support tables, and, since 2026-12-26,
adding a pharmacy's medicines from a sheet (below). The service-role key
bypasses RLS by design; that is exactly why it is confined to the server.

## Database privileges

The panel needs one migration,
`backend/supabase/migrations/20260817000000_admin_read_grants.sql`:

```sql
grant select on table public.shops to service_role;
grant select on table public.sales to service_role;
```

It exists because `service_role`'s `BYPASSRLS` skips row-level *policies* but
confers **no table privileges** — PostgREST still runs `set role service_role`
and checks the table ACL first, and the initial schema grants nothing on either
table. Without this migration both pages die with `permission denied for table
shops` (SQLSTATE 42501).

Least-privilege scope: `SELECT` only, on the only two tables `lib/queries.ts`
reads, for `service_role` only. No `anon`/`authenticated` grant, no write
privilege, and deliberately no `ALTER DEFAULT PRIVILEGES` (which would silently
cover every future table). `lib/adminGrants.test.ts` derives the table list from
`queries.ts` itself and fails if a query is added without a matching grant.

## Access gate (W4-06)

Basic Auth is **retired**. A single shared credential had no identity, no
role, no session, no logout, no lockout and no record of who looked at or
changed anything. What replaced it, and where each part runs:

| Piece | Runtime | Reads |
| --- | --- | --- |
| `middleware.ts` | Edge, every request | the session cookie signature and its two expiries, plus `ADMIN_ROLES`. **No password material** |
| `app/api/admin/session/route.ts` -> `lib/adminLogin.ts` | Node, login only | `ADMIN_ACCOUNTS` (salts and hashes), verified with PBKDF2-SHA256 at 600,000 iterations |
| `lib/adminRoles.ts` | both | the frozen role -> permission table |
| `lib/adminAuthz.ts` | Node, per page/action | `requirePermission`, which throws and audits the denial |
| `lib/adminAudit.ts` | both | nothing; it WRITES one JSON line per event to stderr and keeps the last 200 in memory |

It still **fails closed**: with `ADMIN_SESSION_SECRET` or `ADMIN_ROLES` unset or
malformed every route returns 503, so a deployed admin URL never publishes a
pharmacy's name and phone anonymously.

Properties worth knowing before changing any of it:

- **The matcher stays broad; the two public paths are an exact-match set**
  (`/login`, `/api/admin/session`). Adding them to the matcher regex would be a
  PREFIX exemption and would also open `/login-anything`.
- **`ADMIN_ROLES` is authoritative and re-read per request**, so removing a
  username denies that account's next request even though its cookie is still
  signed and unexpired. The cookie's own role claim grants nothing; a mismatch
  is audited.
- **Login does constant work.** An unknown username runs the same 600,000-
  iteration KDF against a dummy salt, and every failure returns byte-identical
  bytes, so the route is not a username oracle.
- **Two throttles**: per-username backoff plus a 15-minute lockout, and a
  per-IP budget keyed on nothing from the request body.

Honest limits, all three per-instance or environment-bound:

- session revocation (`ADMIN_SESSION_EPOCH`) is all-or-nothing, and takes effect
  only once the new environment is live. Per-user revocation needs the Batch 3
  session table.
- both login throttles are module state, so N instances allow N times as many
  attempts. The real rate limit belongs at the host/edge layer.
- the `/audit` view is in-memory and per-instance. **stderr is the record of
  account** until the Batch 3 table exists.

## Admin accounts (migration 50, 2026-12-15)

A super_admin can give a new person access from the panel. Nobody else can.

**Apply migration 50 on DEV before running this build; apply it on PROD only
with the founder's approval**
(`backend/supabase/migrations/20261215000000_admin_accounts.sql`). Until it is
applied, a panel-made account cannot sign in (it gets "Those credentials were
not accepted.", like a wrong password), /admins says the accounts could not be
loaded, and the admins in `ADMIN_ACCOUNTS` / `ADMIN_ROLES` sign in exactly as
before. The server log then notes, on each sign-in, that the account table
could not be read; that note is expected until the migration is applied.

**Add an admin** (/admins, "Add an admin"): a username (3 to 32 small letters,
digits, `.`, `_` or `-`, starting with a letter), an optional name to show, and
one role:

| Role | Can |
| --- | --- |
| billing | plans and money pages |
| support | pharmacies and support notes |
| read_only | only look; cannot change anything |

super_admin is never made here: it stays in the server settings, and a
username that exists there cannot be used for a panel account. Each account
records who added it (`created_by`): the adding super_admin's name exactly as
the server settings spell it, capitals included (for example `Founder`).

**The one-time password.** The server makes it: 16 characters from 31 symbols
with no look-alikes (no 0, O, 1, l, I or L), shown as four groups of four, for
example `ABCD-EFGH-JKMN-PQRS`. It is hashed like every admin password
(PBKDF2-SHA256, 600,000 iterations, a fresh 16-byte salt) and shown **once**,
with a Copy button. It is never logged, recorded in the audit log, put in an
address, a cookie or a redirect, or stored as text. Copy it and give it to the
person yourself. Lost it? "Make a new password" on that account makes a new
one and signs the person out everywhere.

A one-time password works for **72 hours** from when it was made
(`ONE_TIME_PASSWORD_LIFETIME_HOURS` in `lib/adminAccountRules.ts`; the founder
may change this number). After that, sign-in refuses it like a wrong password
and /admins shows "Expired: make a new password" on that account. Making a new
one starts a fresh 72 hours. A password the person chose never expires.

**First sign-in.** With the one-time password the person can open nothing but
/account/password until they choose their own: 12 to 128 characters, not
containing their username, different from the current one. A wrong current
password counts toward the same lockout as sign-in. After any password change
every session of that account ends, and they sign in again. That includes a
sign-in that was still in progress with the old password at the moment of the
change: each session remembers which password it was signed in with (the
account's password-change time, signed into the session cookie), every page
and action compares it with the account, and a session from an older password
is ended on its next request instead of lasting up to 8 hours. The activity
log records that as "Session ended: signed out everywhere".

**On each account:** change role, turn off / on, sign out everywhere, make a
new password. All need `admins.write` (super_admin only) and are recorded in
the audit log: who, what, which account, the old and new role, never a
password. A role change applies on that person's next page: the account row
is read on every request of its session. Turning an account off signs that
person out everywhere at once and stops them signing in; nothing is deleted.
Turning it on again lets them sign in with their password; no old session
comes back. A new account's sign-out point starts at the moment it is made, so
if an account is ever deleted outside the panel and made again under the same
username, no session from the old account counts.

**Failed sign-ins all look the same.** Every sign-in attempt, for any name,
reads the account table once and checks one password, then answers. A wrong
name, a wrong password, a turned-off account, an expired one-time password and
an unreadable account table all get the same answer ("Those credentials were
not accepted."). The reason is written only to the audit log and the server
log. "Sign-in is unavailable right now" appears only after a right password,
when a session cannot be given yet because a clock is ahead; it says nothing
to someone who does not know the password.

**Admins set on the server** are listed as "Set on the server; change it
there", with no buttons. Their passwords change on the server
(`scripts/admin-hash-password.mjs`); every admin's "Change password" link says
so.

A name that could never be a panel account (it breaks the username rule
above) is answered without a database query. That tells nobody whether the
name belongs to a server admin: the rule is public and the same for every name.

## Medicines from a sheet (migration 51, 2026-12-26)

On a pharmacy's page a super_admin or a support admin uploads the sheet that the
field team filled in at the pharmacy, and the medicines go straight into its
stock. The steps for the person who does it are in
`docs/plans/admin-support-runbook.md`; this is how it is built.

**Apply migration 51 on DEV before running this build; apply it on PROD only
with the founder's approval**
(`backend/supabase/migrations/20261226000000_admin_medicine_upload.sql`). Until
it is applied, the card says that the pharmacy's medicines could not be read, and
the rest of the page works.

| Step | Where |
| --- | --- |
| bytes to numbered lines with named cells | `lib/medicineSheetRead.ts`, `lib/medicineSheetColumns.ts` |
| every cell read and judged | `lib/medicineSheetCells.ts`, `lib/medicineSheetDates.ts`, `lib/medicineSheetCheck.ts` |
| which medicine a line is, repeated lines, parts of 500 | `lib/medicineSheetPlan.ts` |
| permission, first or later sheet, adding, the audit record | `lib/medicineUploadActions.ts` |
| the two routes | `lib/medicineUploadRoutes.ts` |
| what the page says about an answer | `lib/medicineUploadView.ts`, `lib/medicineUploadPresentation.ts` |

- **The rule** (founder 2026-12-26): the first sheet of a pharmacy that has a
  mistake is only checked, and the database remembers it in
  `admin_medicine_uploads`. From then on every sheet goes in, mistakes and all.
  Each mistake has a safe value: no stock, no date or ৳0 rather than a wrong one.
- **It only adds.** `service_role` has no privilege on `medicines`, `batches` or
  `inventory_movements`; `admin_upload_medicines` is the only door. A batch that
  is already there is left as it is, and the same file sent twice adds nothing.
- **What one sheet may be:** CSV, 2 MB, 5,000 lines. The whole panel waits while
  a file is read, so the readers are tested with files made to hold them up.
- **The rows are filed under the pharmacy's oldest live owner,** because the
  tables ask for a person of the shop. The shop's own log line says that the
  panel did it.

Known limits: no undo button (the way back is in the migration's header); no
`.xlsx`; a medicine that is in a pharmacy twice under the same name, generic,
company and kind gets its new batches on the older entry; and on a server without
migration 52, a phone that was off while another phone edited a medicine can stop
receiving updates (DECISIONS, 2026-12-27).

## Environment

Copy `.env.example` to `.env.local` for local work; set the real values in
Vercel's project settings (Volume 8). Never commit a filled-in `.env`.

```
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
ADMIN_SESSION_SECRET=        # >= 32 bytes
ADMIN_SESSION_EPOCH=         # optional integer; unset means 0
ADMIN_ACCOUNTS=              # [{"username":"...","salt":"<32 hex>","hash":"<64 hex>"}]
ADMIN_ROLES=                 # {"...":"super_admin|billing|support|read_only"}
ADMIN_ORIGIN=                # optional exact origin for the login POST
```

Provision an account without a plaintext password entering the repo, an env
file in git, or a shell history line:

```bash
node scripts/admin-hash-password.mjs founder     # password on stdin
```

**Upgrading an existing local `.env.local`:** the two `ADMIN_BASIC_AUTH_*`
lines are now ignored. Add the four variables above or the panel answers 503.

## Commands

```bash
pnpm --filter @muthoy/admin dev        # local dev server
pnpm --filter @muthoy/admin build      # production build
pnpm --filter @muthoy/admin typecheck
pnpm --filter @muthoy/admin lint
pnpm test                              # includes apps/admin/lib/**/*.test.ts
```

## Verifying the key is not exposed (do this yourself — Volume 0, Day 14)

1. `pnpm --filter @muthoy/admin build && pnpm --filter @muthoy/admin start`
2. Open devtools → Network, load `/` and `/pharmacies`.
3. Search every response and every `_next/static/**` chunk for the key's value.
   It must not appear. `grep -r "$SUPABASE_SERVICE_ROLE_KEY" .next/static` is
   the fast version of the same check.

This check has been run with a **sentinel (fake) credential** and passed on both
pages, authenticated and unauthenticated — which proves the mechanism, not the
deployed secret. Volume 0's Human Review item is you performing step 2 yourself
against the real production key; that has not been done.

## Status

Day 14 P0 code is complete. Still outstanding before Day 14 counts as verified:

- `20260817000000_admin_read_grants.sql` is **written but not deployed**. Until
  it is, both pages fail against live Supabase — that failure is what surfaced
  the missing grant in the first place, and it has not been re-tested since.
- Day 14's Testing Checklist item — register a test shop on the mobile app, sync
  it, confirm it appears here within one sync cycle — has not been run.
- The panel has not been deployed to Vercel.

## Design, language and browser safety (redesign, 2026-12-14)

- **One kit.** Pages are built from `components/ui/*` (hero, cards, tiles,
  callouts, disclosures, filter row, tables) and `components/charts/*`. Every
  chart says its point in one sentence and keeps a "Show numbers" table, so
  nothing is told by colour alone. Chart colours come from
  `theme/palette.json`; day and night are server-applied from the
  `muthoy_admin_appearance` cookie.
- **Bengali.** The English | বাংলা switch writes `muthoy_admin_locale`; the
  dictionaries in `i18n/bn/*.ts` are keyed by the English text, and a Bengali
  render fails its test on any missing key. Bengali script uses Hind Siliguri;
  digits stay Latin, so money is still DM Mono and every other number Plus
  Jakarta Sans.
- **Security headers** are set in `next.config.ts` (one Content-Security-Policy
  with `frame-ancestors 'none'`, Permissions-Policy, Cross-Origin-Opener and
  -Resource-Policy, `X-Robots-Tag: noindex`). They are fixed at `next build`:
  changing `ADMIN_MAP_TILE_URL` needs a rebuild.
- **Income what-if on `/revenue`: on.** The founder approved it on 2026-12-15
  (CLAUDE.md rule 10). Commit `896a03d` had held it back; commit `4f7d2db`
  turned it back on.

## Conventions

- Brand colors and radii come from `@muthoy/constants`' JSON tokens via
  `tailwind.config.ts`; they are never re-typed here.
- Money renders in DM Mono and every other number in Plus Jakarta Sans
  (CLAUDE.md rule 6), bound through `next/font` CSS variables — no font name is
  hardcoded in a component.
- Money is formatted by `@muthoy/utils`' `formatMoney`, on branded `Paisa`
  values from `@muthoy/types`. This app never re-implements money formatting or
  arithmetic.
