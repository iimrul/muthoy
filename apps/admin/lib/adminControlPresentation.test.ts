// lib/adminControlPresentation.ts — the plain words and the access simulator
// of the control pages, /admins and /settings (redesign 2026-12-14).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { collectMissingTranslations, createTranslator, ENGLISH } from '../i18n/translate';
import type { AdminAuditEntry } from './adminAudit';
import {
  ACCESS_DESTINATIONS,
  ACCESS_GROUPS,
  avatarInitial,
  flagStateWord,
  flagWords,
  lastSeenAt,
  permissionWord,
  personState,
  personStateWord,
  roleAccess,
  systemCheck,
  systemCheckPurposes,
  templatePreview,
  templateWords,
  type SystemCheckPurpose,
} from './adminControlPresentation';
import { ACCOUNTS_ENV_NAMES } from './adminIdentity';
import { MAP_TILE_URL_ENV } from './adminGeo';
import { humanizeKey } from './adminPresentation';
import { ADMIN_PERMISSIONS, ADMIN_ROLE_NAMES, hasPermission } from './adminRoles';
import { SESSION_ENV_NAMES } from './adminSession';
import { ADMIN_FEATURE_FLAG_KEYS, ADMIN_NOTIFICATION_TEMPLATE_KEYS, NOTIFICATION_TEMPLATE_DEFAULTS } from './adminSettings';
import { SUPABASE_ENV_NAMES } from './env';

const BENGALI = createTranslator('bn');

/** Runs `draw` in Bengali and returns the sentences that had no translation. */
function untranslated(draw: () => unknown): string[] {
  return collectMissingTranslations(draw).missing;
}

describe('every permission has a plain name', () => {
  test.each([...ADMIN_PERMISSIONS])('%s has its own words, in both languages', (permission) => {
    const english = permissionWord(permission, ENGLISH);
    // Not the fallback: a permission added to the matrix without a label
    // would fall through to the humanised code.
    expect(english).not.toBe(humanizeKey(permission.replace(/[._]/g, ' ')));
    expect(english).not.toContain(permission);
    expect(untranslated(() => permissionWord(permission, BENGALI))).toEqual([]);
  });

  test('no two permissions read the same', () => {
    const words = ADMIN_PERMISSIONS.map((permission) => permissionWord(permission, ENGLISH));
    expect(new Set(words).size).toBe(words.length);
  });

  test('an unknown permission is spaced out, never printed raw', () => {
    expect(permissionWord('stock.write', ENGLISH)).toBe('Stock write');
  });
});

describe('the access simulator mirrors the navigation and the enforced matrix', () => {
  test('the destinations are exactly NAV_LINKS in app/layout.tsx, in order', () => {
    const layout = readFileSync(join(__dirname, '..', 'app', 'layout.tsx'), 'utf8');
    const navLinks = [...layout.matchAll(
      /\{ href: '([^']+)', label: '([^']+)', permission: '([^']+)', group: '([^']+)'/g,
    )].map((match) => ({ href: match[1], label: match[2], permission: match[3], group: match[4] }));

    // Twelve since 2026-12-15: "Owners" (/accounts) right after Dashboard.
    expect(navLinks).toHaveLength(12);
    expect(ACCESS_DESTINATIONS.map((item) => ({ ...item }))).toEqual(navLinks);
  });

  test('every destination word and group title has Bengali', () => {
    const words = [
      ...ACCESS_DESTINATIONS.map((item) => item.label),
      ...ACCESS_GROUPS.flatMap((group) => (group.title === null ? [] : [group.title])),
    ];
    expect(untranslated(() => words.map((word) => BENGALI(word)))).toEqual([]);
  });

  test.each([...ADMIN_ROLE_NAMES])('%s: every answer is the matrix answer', (role) => {
    const access = roleAccess(role);
    for (const group of access.groups) {
      for (const item of group.destinations) {
        const destination = ACCESS_DESTINATIONS.find((candidate) => candidate.href === item.href);
        expect(item.canOpen, role + ' ' + item.href).toBe(hasPermission(role, destination?.permission ?? ''));
      }
    }
    for (const ability of access.abilities) {
      expect(ability.can, role + ' ' + ability.permission).toBe(hasPermission(role, ability.permission));
    }
    expect(access.openCount).toBe(
      ACCESS_DESTINATIONS.filter((item) => hasPermission(role, item.permission)).length,
    );
    expect(access.abilityCount).toBe(access.abilities.filter((item) => item.can).length);
  });

  test('every permission is shown: as a page of the menu or as another ability', () => {
    const shown = new Set<string>([
      ...ACCESS_DESTINATIONS.map((item) => item.permission),
      ...roleAccess('read_only').abilities.map((item) => item.permission),
    ]);
    expect([...shown].sort()).toEqual([...ADMIN_PERMISSIONS].sort());
  });

  test('the four roles really differ, the way the matrix says', () => {
    expect(roleAccess('super_admin').openCount).toBe(12);
    expect(roleAccess('super_admin').abilityCount).toBe(roleAccess('super_admin').abilities.length);
    const readOnly = roleAccess('read_only');
    expect(readOnly.openCount).toBe(9);
    const closed = readOnly.groups.flatMap((group) => group.destinations).filter((item) => !item.canOpen);
    expect(closed.map((item) => item.href).sort()).toEqual(['/admins', '/maps', '/revenue']);
    // accounts.read is a page of the menu now ("Owners"), so it is no longer
    // listed among the other abilities.
    expect(readOnly.abilities.filter((item) => item.can).map((item) => item.permission).sort()).toEqual([
      'payments.read',
    ]);
  });

  test('"Owners" opens for exactly the roles that hold accounts.read, right after Dashboard', () => {
    expect(ACCESS_DESTINATIONS.map((item) => item.href).slice(0, 3)).toEqual(['/', '/accounts', '/pharmacies']);
    for (const role of ADMIN_ROLE_NAMES) {
      const owners = roleAccess(role)
        .groups.flatMap((group) => group.destinations)
        .find((item) => item.href === '/accounts');
      expect(owners?.label, role).toBe('Owners');
      expect(owners?.canOpen, role).toBe(hasPermission(role, 'accounts.read'));
    }
  });
});

describe('an admin account in plain words', () => {
  test('the state follows the effective authority', () => {
    expect(personState({ ok: true, permissions: ['shops.read'] })).toBe('active');
    expect(personState({ ok: true, permissions: [] })).toBe('no_access');
    expect(personState({ ok: false, reason: 'assignment_disabled' })).toBe('paused');
    expect(personState({ ok: false, reason: 'sessions_revoked' })).toBe('signed_out');
    expect(personState({ ok: false, reason: 'no_environment_role' })).toBe('no_access');
  });

  test('each state has a word, a tone and Bengali', () => {
    expect(personStateWord('active', ENGLISH)).toEqual({ label: 'Active', tone: 'good' });
    expect(personStateWord('paused', ENGLISH)).toEqual({ label: 'Paused', tone: 'attention' });
    for (const state of ['active', 'paused', 'signed_out', 'no_access'] as const) {
      expect(untranslated(() => personStateWord(state, BENGALI))).toEqual([]);
    }
  });

  test('the avatar letter is never empty', () => {
    expect(avatarInitial('founder')).toBe('F');
    expect(avatarInitial('  ops')).toBe('O');
    expect(avatarInitial('')).toBe('?');
  });
});

describe('last seen counts only entries that prove who acted', () => {
  const entry = (overrides: Partial<AdminAuditEntry>): AdminAuditEntry => ({
    at: '2026-12-01T00:00:00.000Z',
    actor: 'ops',
    actorVerified: true,
    role: 'billing',
    action: 'admins.assign_role',
    target: null,
    outcome: 'success',
    meta: {},
    ...overrides,
  });

  test('the latest proven entry wins, in any order', () => {
    const entries = [
      entry({ at: '2026-12-02T00:00:00.000Z' }),
      entry({ at: '2026-12-05T00:00:00.000Z', actorVerified: false, action: 'login', outcome: 'success' }),
      entry({ at: '2026-12-03T00:00:00.000Z' }),
    ];
    expect(lastSeenAt(entries, 'ops')).toBe('2026-12-05T00:00:00.000Z');
  });

  test('a failed sign-in with a TYPED name is not that person being seen', () => {
    const entries = [
      entry({ at: '2026-12-09T00:00:00.000Z', actorVerified: false, action: 'login', outcome: 'failure' }),
      entry({ at: '2026-12-01T00:00:00.000Z' }),
    ];
    expect(lastSeenAt(entries, 'ops')).toBe('2026-12-01T00:00:00.000Z');
  });

  test('nobody else’s entry and no entry at all give null', () => {
    expect(lastSeenAt([entry({ actor: 'founder' })], 'ops')).toBeNull();
    expect(lastSeenAt([], 'ops')).toBeNull();
  });
});

describe('feature switches and message templates', () => {
  test.each([...ADMIN_FEATURE_FLAG_KEYS])('%s has a name and a sentence, in both languages', (key) => {
    const words = flagWords(key, ENGLISH);
    expect(words.name).not.toContain('flag.');
    expect(words.sentence.length).toBeGreaterThan(10);
    expect(untranslated(() => flagWords(key, BENGALI))).toEqual([]);
  });

  test('an unknown flag falls back to readable words', () => {
    expect(flagWords('flag.stock_alerts_enabled', ENGLISH)).toEqual({
      name: 'Stock alerts',
      sentence: 'A switch for one part of this panel.',
    });
  });

  test('a flag state never shows its stored key', () => {
    expect(flagStateWord('enabled', ENGLISH)).toEqual({ label: 'On', tone: 'good' });
    expect(flagStateWord('disabled', ENGLISH)).toEqual({ label: 'Off', tone: 'neutral' });
    expect(flagStateWord('unknown', ENGLISH)).toEqual({ label: 'Unclear', tone: 'attention' });
  });

  test.each([...ADMIN_NOTIFICATION_TEMPLATE_KEYS])('%s has a name, in both languages', (key) => {
    expect(templateWords(key, ENGLISH).name).not.toContain('notification');
    expect(untranslated(() => templateWords(key, BENGALI))).toEqual([]);
  });

  test.each([...NOTIFICATION_TEMPLATE_DEFAULTS.entries()])(
    'the preview of %s leaves no placeholder behind',
    (_key, text) => {
      const parts = templatePreview(text);
      const joined = parts.map((part) => part.text).join('');
      expect(joined).not.toMatch(/[{}]/);
      expect(parts.some((part) => part.isSample)).toBe(true);
    },
  );

  test('examples are marked; an unknown placeholder reads "…", never its name', () => {
    expect(templatePreview('Ends {date}. Plan {tier}. Hi {owner}!')).toEqual([
      { text: 'Ends ', isSample: false },
      { text: '15 Jan 2027', isSample: true },
      { text: '. Plan ', isSample: false },
      { text: 'Pro', isSample: true },
      { text: '. Hi ', isSample: false },
      { text: '…', isSample: true },
      { text: '!', isSample: false },
    ]);
    expect(templatePreview('No placeholder.')).toEqual([{ text: 'No placeholder.', isSample: false }]);
    expect(templatePreview('')).toEqual([]);
  });
});

describe('the system check', () => {
  const purposes = systemCheckPurposes({
    database: SUPABASE_ENV_NAMES,
    session: SESSION_ENV_NAMES,
    accounts: ACCOUNTS_ENV_NAMES,
    map: [MAP_TILE_URL_ENV],
  });

  test('each reported name gets its own job, from its owner’s list', () => {
    expect(purposes.get('SUPABASE_URL')).toBe('database_address');
    expect(purposes.get('SUPABASE_SERVICE_ROLE_KEY')).toBe('database_key');
    expect(purposes.get('ADMIN_SESSION_SECRET')).toBe('session_secret');
    expect(purposes.get('ADMIN_SESSION_EPOCH')).toBe('session_epoch');
    expect(purposes.get('ADMIN_ACCOUNTS')).toBe('admin_passwords');
    expect(purposes.get('ADMIN_ROLES')).toBe('admin_roles');
    expect(purposes.get('ADMIN_MAP_TILE_URL')).toBe('map_pictures');
  });

  test('a required setting that is missing is "missing"; an optional one is not', () => {
    expect(systemCheck('database_key', false, ENGLISH).state).toBe('missing');
    expect(systemCheck('database_key', true, ENGLISH).state).toBe('ready');
    expect(systemCheck('map_pictures', false, ENGLISH).state).toBe('optional');
    expect(systemCheck('session_epoch', false, ENGLISH).state).toBe('optional');
    expect(systemCheck('other', false, ENGLISH).state).toBe('optional');
  });

  test('no sentence names a setting or shows a value; every one has Bengali', () => {
    const all: SystemCheckPurpose[] = [
      'database_address', 'database_key', 'session_secret', 'session_epoch',
      'admin_passwords', 'admin_roles', 'map_pictures', 'other',
    ];
    for (const purpose of all) {
      for (const isSet of [true, false]) {
        const check = systemCheck(purpose, isSet, ENGLISH);
        expect(check.title + check.sentence).not.toMatch(/[A-Z]{3,}_/);
        expect(untranslated(() => systemCheck(purpose, isSet, BENGALI))).toEqual([]);
      }
    }
  });
});
