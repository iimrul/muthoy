// config/serverFeatures.ts — what the backend this build talks to can accept.
//
// The app ships ahead of the server: a client change that needs a new
// migration must not reach a build whose backend lacks it, or the write is
// refused there and sits in the failed-sync list. Each app variant is bound to
// exactly one backend (config/environmentPolicy.js): development and preview to
// DEV, production to PROD. A feature is switched on for production only in the
// same change that records the founder-approved PROD migration (CLAUDE.md 16).

import { readEnvironmentConfiguration } from "../native/environmentIdentity";
import type { AppVariant } from "./environmentPolicy";

/**
 * Staff opening stock without a supplier (decision B2): migrations 45 and 46.
 * DEV has both (2026-11-27, 2026-11-30); PROD has both since 2026-12-02
 * (founder-approved PROD apply of 44–49).
 */
const STAFF_OPENING_STOCK: Readonly<Record<AppVariant, boolean>> = {
  development: true,
  preview: true,
  production: true,
};

/** True only when this build's backend accepts a staff member's supplier-less add. */
export function serverAcceptsStaffOpeningStock(): boolean {
  return isOnFor(STAFF_OPENING_STOCK);
}

/**
 * Migration 47: the server applies a resumed held sale's draft AFTER its sale,
 * so the completion is no longer refused (MU003). DEV has it (2026-12-01),
 * PROD since 2026-12-02 (founder-approved PROD apply of 44–49).
 */
const HELD_SALE_COMPLETION_FIX: Readonly<Record<AppVariant, boolean>> = {
  development: true,
  preview: true,
  production: true,
};

/** True only when this build's backend applies a held-sale completion. */
export function serverHasHeldSaleCompletionFix(): boolean {
  return isOnFor(HELD_SALE_COMPLETION_FIX);
}

function isOnFor(feature: Readonly<Record<AppVariant, boolean>>): boolean {
  try {
    return feature[readEnvironmentConfiguration().appVariant] === true;
  } catch {
    // An app that cannot name its backend cannot sync either: refuse.
    return false;
  }
}
