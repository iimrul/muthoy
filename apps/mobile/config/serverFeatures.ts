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
 * DEV has both (2026-11-27, 2026-11-30); PROD has neither yet.
 */
const STAFF_OPENING_STOCK: Readonly<Record<AppVariant, boolean>> = {
  development: true,
  preview: true,
  production: false,
};

/** True only when this build's backend accepts a staff member's supplier-less add. */
export function serverAcceptsStaffOpeningStock(): boolean {
  try {
    return STAFF_OPENING_STOCK[readEnvironmentConfiguration().appVariant] === true;
  } catch {
    // An app that cannot name its backend cannot sync either: refuse.
    return false;
  }
}
