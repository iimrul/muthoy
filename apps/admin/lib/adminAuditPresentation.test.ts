// lib/adminAuditPresentation.ts — the plain words of the activity log
// (redesign 2026-12-14).

import { describe, expect, test } from 'vitest';
import { collectMissingTranslations, createTranslator, ENGLISH } from '../i18n/translate';
import {
  auditActionWord,
  auditFamilyWord,
  auditOutcomeCounts,
  auditOutcomeSeries,
  auditOutcomeTone,
  auditOutcomeWord,
  shopActionText,
} from './adminAuditPresentation';
import { AUDIT_OUTCOMES } from './adminAuditViews';

const BENGALI = createTranslator('bn');

// Every action name the panel's own code records today (lib/adminLogin.ts,
// lib/adminAuthz.ts, lib/adminActions.ts, lib/adminIdentityActions.ts,
// lib/adminSettingsActions.ts, lib/adminSupportActions.ts,
// lib/publicationWriter.ts, lib/adminFormRoute.ts, app/api/audit/export).
const KNOWN_ACTIONS = [
  'login', 'logout', 'login.throttled', 'login.oversized', 'login.bad_origin', 'authz.denied',
  'session.role_store_unavailable', 'session.role_mismatch', 'session.role_revoked',
  'session.account_disabled', 'session.sessions_revoked', 'admins.assign_role', 'admins.revoke_sessions',
  'settings.update', 'subscription.grant_plan', 'subscription.reconcile_limits',
  'payment.expire_stale_order', 'support.case_open', 'support.case_update', 'support.note_add',
  'audit.export', 'publication.publish', 'publication.refused', 'admin_form.bad_origin',
  'admin_form.oversized',
];

const FAMILIES = ['login', 'logout', 'authz.', 'session.', 'admins.', 'settings.', 'subscription.',
  'payment.', 'support.', 'audit.', 'publication.', 'admin_form.'];

describe('audit action words', () => {
  test('every recorded action has its own plain word, never its raw key', () => {
    const words = new Set<string>();
    for (const action of KNOWN_ACTIONS) {
      const word = auditActionWord(action, ENGLISH);
      expect(word.isKnown, action).toBe(true);
      expect(word.text).not.toContain('.');
      expect(word.text).not.toContain('_');
      words.add(word.text);
    }
    expect(words.size).toBe(KNOWN_ACTIONS.length);
  });

  test('an unknown action reads "Other action", even an inherited name', () => {
    for (const action of ['something.new', '', '__proto__', 'constructor']) {
      expect(auditActionWord(action, ENGLISH)).toEqual({ text: 'Other action', isKnown: false });
    }
  });

  test('families and outcomes have words; an unknown family is humanised', () => {
    for (const family of FAMILIES) expect(auditFamilyWord(family, ENGLISH).isKnown, family).toBe(true);
    expect(auditFamilyWord('reports.', ENGLISH)).toEqual({ text: 'Reports', isKnown: false });
    expect(AUDIT_OUTCOMES.map((outcome) => auditOutcomeWord(outcome, ENGLISH).text)).toEqual([
      'Done', 'Failed', 'Refused',
    ]);
    expect(auditOutcomeWord('odd_one', ENGLISH)).toEqual({ text: 'Odd one', isKnown: false });
  });

  test('every word has a Bengali translation', () => {
    const { missing } = collectMissingTranslations(() => [
      ...KNOWN_ACTIONS.map((action) => auditActionWord(action, BENGALI)),
      auditActionWord('unknown.thing', BENGALI),
      ...FAMILIES.map((family) => auditFamilyWord(family, BENGALI)),
      ...AUDIT_OUTCOMES.map((outcome) => auditOutcomeWord(outcome, BENGALI)),
    ]);
    expect(missing).toEqual([]);
  });
});

describe('audit outcomes as tones, colours and counts', () => {
  test('the tone and the colour follow the outcome', () => {
    expect(auditOutcomeTone('success')).toBe('good');
    expect(auditOutcomeTone('failure')).toBe('problem');
    expect(auditOutcomeTone('denied')).toBe('attention');
    expect(auditOutcomeTone('hasOwnProperty')).toBe('neutral');
    expect(AUDIT_OUTCOMES.map(auditOutcomeSeries)).toEqual([1, 3, 5]);
    expect(auditOutcomeSeries('other')).toBe(0);
  });

  test('counts keep a fixed order, include zeros and add up', () => {
    expect(auditOutcomeCounts([])).toEqual([
      { outcome: 'success', count: 0 },
      { outcome: 'denied', count: 0 },
      { outcome: 'failure', count: 0 },
    ]);
    const counts = auditOutcomeCounts([{ outcome: 'denied' }, { outcome: 'success' }, { outcome: 'denied' }]);
    expect(counts.find((entry) => entry.outcome === 'denied')?.count).toBe(2);
    expect(counts.reduce((sum, entry) => sum + entry.count, 0)).toBe(3);
  });

  test('a pharmacy log action is spaced into words', () => {
    expect(shopActionText('sale.voided')).toBe('Sale voided');
    expect(shopActionText('pin_changed')).toBe('Pin changed');
    expect(shopActionText('')).toBe('Unknown');
  });
});
