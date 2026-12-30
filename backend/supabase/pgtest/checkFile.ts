// One reader for the post-migration check files, because there are now two of
// them and every parser in this directory was hardcoded to the first.
//
// h9-cron-cleanup.pgtest.ts owned a private `checkSection` that read
// backend/supabase/checks/h9_postmigration_checks.sql by a literal path — as do
// h9-api-role-model.ts, h9-api-role-privileges.pgtest.ts and
// h9-environment-parity.pgtest.ts. E4 adds a SUCCESSOR check file with the
// identical format, so the choice was to write a fifth copy or to parameterise
// one. DEVELOPMENT_RULES.md is explicit — "Never duplicate a type, a Zod
// schema, or a business-logic constant" — and DECISIONS.md records the same
// mistake at "D10 — one error-to-text map, not two".
//
// SCOPE, deliberately limited: this is used by the files Batch 3 legitimately
// touches — the cron test it must re-scope, and the two new E4 tests. The other
// three H-9 files keep their private copies. They are signed-off evidence and
// churning them for tidiness would put hash-recorded work at risk for no
// behavioural gain, which is the opposite of what consolidation is for.
//
// The format both check files share: sections delimited by "-- section: <name>"
// lines, each section ONE select returning rows of (check_name, pass, detail),
// each run inside a read-only transaction.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { migrationFiles, type Harness } from './harness';

/** The H-9 baseline check. BYTE-IDENTICAL, hash-pinned, founder-signed-off. */
export const H9_CHECK_FILE = 'backend/supabase/checks/h9_postmigration_checks.sql';
/** The E4 successor, which governs the live chain. */
export const E4_CHECK_FILE = 'backend/supabase/checks/e4_postmigration_checks.sql';

/** Migration 34 — the last file of the H-9 baseline. */
export const M34_FILE = '20261015000000_h9_api_role_table_privileges.sql';

/**
 * The chain as it stood when H-9 was signed off: everything up to and including
 * migration 34.
 *
 * h9_postmigration_checks.sql's `history_post_h9` section asserts
 * `count(*) = 34` and `not exists (version > '20261015000000')`. That is a
 * correct description of THIS set and of nothing else, so a test exercising
 * that section has to record THIS set. Recording the whole directory — which is
 * what the test did before E4 existed — stopped describing the baseline the
 * moment the chain was extended.
 */
export function h9BaselineMigrationFiles(): string[] {
  return migrationFiles().filter((name) => name <= M34_FILE);
}

/** Migration 35 — the last file of the E4 chain. */
export const M35_FILE = '20261023000000_e4_batch3_admin_platform.sql';

/**
 * Migrations approved AFTER E4, in chain order. Empty until one is approved.
 *
 * OPTION B, approved by the founder on 2026-10-30. The problem it solves: four
 * gates described the live chain by reading the migrations directory and
 * asserting nothing followed migration 35, so adding migration 36 broke 13
 * tests in four files — measured, not argued. Three of those files are E4
 * acceptance evidence, which must not be weakened to accommodate a later
 * migration.
 *
 * So the E4 and H-9 fixtures are re-scoped to the histories they actually
 * describe, exactly as `h9BaselineMigrationFiles` already did for H-9 when E4
 * extended the chain, and live-chain-succession.pgtest.ts gates the live
 * directory against this declaration.
 *
 * This is the ONE place a later migration joins the chain for gate purposes.
 * It must also be classified in rollback-classification.json and recorded in
 * the evidence manifest; the successor gate asserts the first of those, and a
 * missing manifest entry is drift.
 */
export const POST_E4_MIGRATIONS: readonly string[] = Object.freeze([
  // Migration 36, E4-B. The financial publication snapshot: the persisted,
  // immutable state that lets a published pharmacy money figure be READ rather
  // than recomputed. See the file's own header for why no stateless rule
  // closes the revision channel, and for the part it deliberately does NOT
  // close (the k=5 refund-side floor, which stands).
  '20261030000000_e4b_publication_snapshots.sql',
  // Migration 37, E11. verify-then-stamp on b4_refresh_entitlement_snapshot.
  // The offline verification ceiling was being reset by a function that checked
  // nothing; it now refuses to attest a premium claim no payment evidence
  // backs. Class B, and applied to no hosted project.
  '20261031000000_e11_entitlement_verification.sql',
  // Migration38: local role-switch repair; no hosted activation.
  '20261111000000_role_switch_credit_link_contract.sql',
  // Migration39: Staff sale metadata permission repair, independently gated.
  '20261115172840_staff_sale_credit_reconciliation.sql',
  // Migration 40: server time bounds 39's Staff-supplied reconciliation clock,
  // so a handset whose clock runs ahead cannot win every later LWW comparison.
  '20261116020000_staff_reconciliation_server_clock.sql',
  // Migration 41: admin plan grants (founder-approved 2026-11-21). Service-role
  // RPC that grants or extends Pro/Ultra exactly as a verified payment would,
  // without stamping verified_at, recording every grant with its reason.
  '20261121000000_admin_plan_grants.sql',
  '20261122000000_admin_grant_cycle.sql',
  // Migration 43: one owner, many shops (founder-approved plan 2026-11-23).
  // The token hook names the SESSION's bound shop; owner_set_pin_all_shops
  // writes one owner PIN to every owner actor.
  '20261123000000_owner_session_shop_and_pin.sql',
  // Migration 44: the pull orders and pages by server_changed_at, stamped on
  // arrival, so a late offline row is never skipped (founder plan 2026-11-26).
  '20261126000000_sync_pull_server_clock.sql',
  // Migration 45: Staff with inventory_add may add one-row opening stock
  // without a supplier (founder decision B2, 2026-11-27).
  '20261127000000_staff_opening_stock.sql',
  // Migration 46: hardens 45; staff never below an existing medicine's
  // current sale price (founder decision খ, 2026-11-28).
  '20261130000000_staff_opening_stock_hardening.sql',
  // Migration 47: a resumed held sale reaches the server (sale_drafts
  // applied after sales; founder 2026-12-01).
  '20261201000000_held_sale_completion_order.sql',
  // Migration 48: Staff never set a price below the shelf, on any path
  // (founder decision খ, "গ", 2026-12-01).
  '20261201010000_staff_price_floor_everywhere.sql',
  // Migration 49: a stock movement keeps its batch's edit time (2026-12-01).
  '20261201020000_movement_keeps_batch_edit_time.sql',
  // Migration 50: admin sign-in accounts made in the panel (founder
  // 2026-12-15). One table, service_role only, no DELETE; class A.
  '20261215000000_admin_accounts.sql',
  // Migration 51: the team adds a pharmacy's medicines from the panel (founder
  // 2026-12-26). One table and four functions, service_role only; class B.
  '20261226000000_admin_medicine_upload.sql',
  // Migration 52: a page of the pull brings along the rows it points at, so a
  // phone that was closed for long never sticks (founder 2026-12-27). One
  // function added, one renamed; class B.
  '20261227000000_sync_pull_sends_parents.sql',
  // Migration 53: whoever sells gets the medicines and the batches, also with
  // "View Stock" switched off (founder 2026-12-27). Two arms of the read rule
  // and the read policy of the two tables; class B.
  '20261227010000_sellers_get_medicines.sql',
  // Migration 54: a sale brings the medicines, the batch and the customer it
  // names, also to a phone those lists are closed to (founder 2026-12-27). The
  // body of one function; class B.
  '20261227020000_sales_bring_what_they_name.sql',
  // Migration 55: whoever may view the credit book gets the customers and the
  // credits (founder 2026-12-27). Two arms of the read rule and the read policy
  // of the two tables; class B.
  '20261227030000_credit_viewers_get_credits.sql',
  // Migration 56: a batch number that was corrected can be used for another
  // batch without stopping another phone (founder 2026-12-27). One table with
  // its trigger, one function added, one renamed; class C, for filling that
  // table once.
  '20261227040000_reused_batch_numbers.sql',
  // Migration 57: one cash drawer for a day, also when two phones make one
  // (founder 2026-12-30). Five functions added, two of them in front of two that
  // are renamed; class B.
  '20261227050000_one_cash_drawer_per_day.sql',
]);

/**
 * The chain as it stood when E4 was signed off: everything up to and including
 * migration 35.
 *
 * e4_postmigration_checks.sql's `history_e4` section hard-codes those 35
 * versions and asserts nothing else is present. That is a correct description
 * of THIS set and of nothing else, so a test exercising it has to record THIS
 * set — and that file is hash-pinned, so it cannot be restated.
 */
export function e4ChainMigrationFiles(): string[] {
  return migrationFiles().filter((name) => name <= M35_FILE);
}

/** The live chain as it must be: the E4 chain, then exactly what was approved after it. */
export function expectedLiveMigrationFiles(): string[] {
  return [...e4ChainMigrationFiles(), ...POST_E4_MIGRATIONS];
}

/** One section's SQL, by file and section name. */
export function checkSectionFrom(file: string, section: string): string {
  const text = readFileSync(resolve(file), 'utf8');
  const body = text.split(/^-- section: /m).find((part) => part.split(/\r?\n/, 1)[0] === section);
  if (!body) throw new Error(`missing check section ${section} in ${file}`);
  return body.slice(body.indexOf('\n') + 1);
}

/** check_name -> pass, for one section, inside a read-only transaction. */
export async function readOnlySectionFrom(
  h: Harness,
  file: string,
  section: string,
): Promise<Record<string, boolean>> {
  await h.exec('begin transaction read only');
  try {
    const rows = await h.all<{ check_name: string; pass: boolean }>(checkSectionFrom(file, section));
    return Object.fromEntries(rows.map((row) => [row.check_name, row.pass]));
  } finally {
    // In a finally so one section cannot leave an open transaction behind and
    // quietly change what the next one proves.
    await h.exec('rollback');
  }
}

/**
 * check_name -> detail, for the cases where WHICH version drifted is the point.
 * `pass` alone cannot distinguish "one version is missing" from "a different
 * one is extra", and the successor check exists precisely to tell those apart.
 */
export async function readOnlyDetailFrom(
  h: Harness,
  file: string,
  section: string,
): Promise<Record<string, string>> {
  await h.exec('begin transaction read only');
  try {
    const rows = await h.all<{ check_name: string; detail: string }>(
      checkSectionFrom(file, section),
    );
    return Object.fromEntries(rows.map((row) => [row.check_name, row.detail]));
  } finally {
    await h.exec('rollback');
  }
}
