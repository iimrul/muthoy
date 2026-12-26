// lib/adminAuditPresentation.ts — the plain words of the activity log
// (redesign 2026-12-14).

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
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
import { ADMIN_PERMISSIONS } from './adminRoles';

const BENGALI = createTranslator('bn');
const ADMIN_ROOT = join(import.meta.dirname, '..');

// Every action name the panel's own code records today (lib/adminLogin.ts,
// lib/adminAuthz.ts, lib/adminActions.ts, lib/adminIdentityActions.ts,
// lib/adminAccountActions.ts, lib/adminSettingsActions.ts,
// lib/adminSupportActions.ts, lib/publicationWriter.ts, lib/adminFormRoute.ts,
// lib/medicineUploadActions.ts, app/api/audit/export).
const KNOWN_ACTIONS = [
  'login', 'logout', 'login.throttled', 'login.oversized', 'login.bad_origin', 'authz.denied',
  'session.role_store_unavailable', 'session.role_mismatch', 'session.role_revoked',
  'session.account_disabled', 'session.sessions_revoked', 'admins.assign_role', 'admins.revoke_sessions',
  'session.account_missing', 'session.account_role_invalid', 'session.account_conflict',
  'session.account_store_unavailable', 'admins.create_account', 'admins.reset_password',
  'admins.change_account_role', 'admins.set_account_active', 'admins.revoke_account_sessions',
  'admins.change_own_password',
  'settings.update', 'subscription.grant_plan', 'subscription.reconcile_limits',
  'payment.expire_stale_order', 'support.case_open', 'support.case_update', 'support.note_add',
  'audit.export', 'publication.publish', 'publication.refused', 'admin_form.bad_origin',
  'admin_form.oversized', 'shop_medicines.check', 'shop_medicines.add',
];

// Migration 50 (founder 2026-12-15): the panel-made accounts' actions. Each
// must read as its own plain words, never "Other action".
const ACCOUNT_ACTIONS = [
  'admins.create_account', 'admins.reset_password', 'admins.change_account_role', 'admins.set_account_active',
  'admins.revoke_account_sessions', 'admins.change_own_password', 'session.account_missing',
  'session.account_disabled', 'session.account_role_invalid', 'session.account_conflict',
  'session.account_store_unavailable',
];

/** Every non-test source file under a folder of the admin app, `/`-separated. */
function listSources(relativeDirectory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(join(ADMIN_ROOT, relativeDirectory), { withFileTypes: true })) {
    const path = relativeDirectory + '/' + entry.name;
    if (entry.isDirectory()) {
      if (!['node_modules', '.next', '.turbo'].includes(entry.name)) found.push(...listSources(path));
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      found.push(path);
    }
  }
  return found;
}

/**
 * Every 'admins.*' and 'session.*' string in the panel's code, read with the
 * TypeScript parser (so comments do not count), minus the permission names
 * and this module's own words: the actions the code records.
 */
function recordedAdminsAndSessionActions(): string[] {
  const permissions = new Set<string>(ADMIN_PERMISSIONS);
  const found = new Set<string>();
  const files = [...listSources('lib'), ...listSources('app'), 'middleware.ts']
    .filter((path) => path !== 'lib/adminAuditPresentation.ts');
  for (const path of files) {
    const source = ts.createSourceFile(
      path,
      readFileSync(join(ADMIN_ROOT, path), 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const visit = (node: ts.Node): void => {
      if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
        && /^(admins|session)\.[a-z_]+$/.test(node.text) && !permissions.has(node.text)) {
        found.add(node.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return [...found].sort();
}

const FAMILIES = ['login', 'logout', 'authz.', 'session.', 'admins.', 'settings.', 'subscription.',
  'payment.', 'support.', 'audit.', 'publication.', 'admin_form.', 'shop_medicines.'];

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

  test('an uploaded medicine sheet does not claim that medicines went in', () => {
    // The same sheet sent again adds nothing, and is logged as done all the same.
    expect(auditActionWord('shop_medicines.add', ENGLISH).text).toBe('Medicine sheet uploaded');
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

describe('every admins.* and session.* action the code records has its words', () => {
  const recorded = recordedAdminsAndSessionActions();

  test('the scan finds every panel-account action', () => {
    expect(recorded).toEqual(expect.arrayContaining(ACCOUNT_ACTIONS));
  });

  test('none reads as "Other action", in English or in Bengali', () => {
    for (const action of recorded) {
      const word = auditActionWord(action, ENGLISH);
      expect(word.isKnown, action).toBe(true);
      expect(word.text, action).not.toBe('Other action');
      expect(auditActionWord(action, BENGALI).isKnown, action).toBe(true);
    }
    const { missing } = collectMissingTranslations(() => recorded.map((action) => auditActionWord(action, BENGALI)));
    expect(missing).toEqual([]);
  });

  test('each is in the hand-written list above, so its words are checked to be distinct', () => {
    expect(KNOWN_ACTIONS).toEqual(expect.arrayContaining(recorded));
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
