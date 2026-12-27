// Pure presentation helpers for the activity log (app/audit): how an audit
// entry's action, outcome and actor are SHOWN. No request, no database, no
// React. Unit-tested in lib/adminAuditPresentation.test.ts.
//
// The stored action names ('subscription.grant_plan', 'authz.denied') stay
// what the filters post and what the queries match on; the page prints them
// unchanged under "Technical details". Only the plain word a reader sees comes
// from here. An action this file does not know is never printed as its raw key
// in the primary line: it reads "Other action", and the key stays one click
// away.

import type { Translate } from '../i18n/translate';
import { humanizeKey, type Tone } from './adminPresentation';

/** A plain word for a stored key, and whether it came from the known list. */
export interface AuditWord {
  text: string;
  isKnown: boolean;
}

function known(text: string): AuditWord {
  return { text, isKnown: true };
}

/** One admin-panel action in plain words. */
export function auditActionWord(action: string, t: Translate): AuditWord {
  switch (action) {
    case 'login':
      return known(t('Sign-in'));
    case 'logout':
      return known(t('Sign-out'));
    case 'login.throttled':
      return known(t('Sign-in paused after too many tries'));
    case 'login.oversized':
      return known(t('Sign-in request was too large'));
    case 'login.bad_origin':
      return known(t('Sign-in sent from another website'));
    case 'authz.denied':
      return known(t('Page or action refused'));
    case 'session.role_store_unavailable':
      return known(t('Admin list could not be read'));
    case 'session.role_mismatch':
      return known(t('Session role did not match'));
    case 'session.role_revoked':
      return known(t('Session ended: role removed'));
    case 'session.account_disabled':
      return known(t('Session ended: account turned off'));
    case 'session.sessions_revoked':
      return known(t('Session ended: signed out everywhere'));
    // Migration 50: a session of an admin added from the panel.
    case 'session.account_missing':
      return known(t('Session ended: account not found'));
    case 'session.account_role_invalid':
      return known(t('Session ended: role not allowed'));
    case 'session.account_conflict':
      return known(t('Session ended: name belongs to a server admin'));
    case 'session.account_store_unavailable':
      return known(t('Admin accounts could not be read'));
    case 'admins.assign_role':
      return known(t('Admin role changed'));
    case 'admins.revoke_sessions':
      return known(t('Admin signed out everywhere'));
    // Migration 50: admins added from the panel.
    case 'admins.create_account':
      return known(t('Admin added'));
    case 'admins.reset_password':
      return known(t('New password made for an added admin'));
    case 'admins.change_account_role':
      return known(t('Role changed for an added admin'));
    case 'admins.set_account_active':
      return known(t('Added admin turned on or off'));
    case 'admins.revoke_account_sessions':
      return known(t('Added admin signed out everywhere'));
    case 'admins.change_own_password':
      return known(t('Admin chose a new password'));
    case 'settings.update':
      return known(t('Setting changed'));
    case 'subscription.grant_plan':
      return known(t('Plan given to a pharmacy'));
    case 'subscription.reconcile_limits':
      return known(t('Plan limits checked again'));
    case 'payment.expire_stale_order':
      return known(t('Unfinished payment closed'));
    case 'support.case_open':
      return known(t('Support case opened'));
    case 'support.case_update':
      return known(t('Support case changed'));
    case 'support.note_add':
      return known(t('Note added to a case'));
    case 'audit.export':
      return known(t('Activity log downloaded'));
    case 'publication.publish':
      return known(t('Monthly figures published'));
    case 'publication.refused':
      return known(t('Monthly figures not published'));
    case 'admin_form.bad_origin':
      return known(t('Form sent from another website'));
    case 'admin_form.oversized':
      return known(t('Form was too large'));
    // Migration 51: the field team's sheets.
    case 'shop_medicines.check':
      return known(t('Medicine sheet checked, nothing added'));
    case 'shop_medicines.add':
      return known(t('Medicine sheet uploaded'));
    default:
      return { text: t('Other action'), isKnown: false };
  }
}

/** A filter option for an action FAMILY ('support.', 'login'). */
export function auditFamilyWord(family: string, t: Translate): AuditWord {
  switch (family) {
    case 'login':
    case 'login.':
      return known(t('Sign-ins'));
    case 'logout':
      return known(t('Sign-outs'));
    case 'authz.':
      return known(t('Refusals'));
    case 'session.':
      return known(t('Sessions'));
    case 'admins.':
      return known(t('Admin changes'));
    case 'settings.':
      return known(t('Settings changes'));
    case 'subscription.':
      return known(t('Plan changes'));
    case 'payment.':
      return known(t('Payment changes'));
    case 'support.':
      return known(t('Support cases'));
    case 'audit.':
      return known(t('Log downloads'));
    case 'publication.':
      return known(t('Monthly figures'));
    case 'admin_form.':
      return known(t('Refused forms'));
    case 'shop_medicines.':
      return known(t('Medicine sheets'));
    default:
      return { text: humanizeKey(family.replace(/\.$/, '')), isKnown: false };
  }
}

/** success / failure / denied in plain words. */
export function auditOutcomeWord(outcome: string, t: Translate): AuditWord {
  switch (outcome) {
    case 'success':
      return known(t('Done'));
    case 'failure':
      return known(t('Failed'));
    case 'denied':
      return known(t('Refused'));
    default:
      return { text: humanizeKey(outcome), isKnown: false };
  }
}

const OUTCOME_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  success: 'good',
  failure: 'problem',
  denied: 'attention',
});

export function auditOutcomeTone(outcome: string): Tone {
  return Object.hasOwn(OUTCOME_TONES, outcome) ? (OUTCOME_TONES[outcome] ?? 'neutral') : 'neutral';
}

/**
 * The chart series an outcome is drawn in, on every view (colour follows the
 * outcome, never its position): Done 1 (green), Refused 5 (amber), Failed 3
 * (orange). 0 = the neutral colour for anything else.
 */
export function auditOutcomeSeries(outcome: string): number {
  if (outcome === 'success') return 1;
  if (outcome === 'denied') return 5;
  if (outcome === 'failure') return 3;
  return 0;
}

/** How many entries ended each way, in a fixed order, zeros included. */
export function auditOutcomeCounts(
  entries: readonly { outcome: string }[],
): readonly { outcome: string; count: number }[] {
  const order = ['success', 'denied', 'failure'];
  const counts = new Map<string, number>(order.map((outcome) => [outcome, 0]));
  for (const entry of entries) counts.set(entry.outcome, (counts.get(entry.outcome) ?? 0) + 1);
  return [...counts.entries()].map(([outcome, count]) => ({ outcome, count }));
}

/**
 * A pharmacy's own log entry ('sale.voided', 'pin_changed'). These names are
 * written by the mobile app and are not a fixed list here, so they are spaced
 * out into words and stay English: "Sale voided".
 */
export function shopActionText(action: string): string {
  return humanizeKey(action.replaceAll('.', ' '));
}
