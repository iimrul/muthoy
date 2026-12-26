// Pure presentation helpers for the control pages (app/admins, app/settings):
// the plain words for permissions, admin statuses, feature flags, message
// templates and the system check, and the access simulator's view of a role.
// No request, no database, no React. Unit-tested in
// lib/adminControlPresentation.test.ts.
//
// NOTHING HERE DECIDES ACCESS. The simulator reads `permissionMatrix()` — the
// table lib/adminAuthz.ts enforces — and only arranges it the way the
// navigation is arranged. The destination list mirrors NAV_LINKS in
// app/layout.tsx; the unit test reads that file and fails when the two differ.
// Every word goes through `t('…')` as a literal, so the Bengali completeness
// scan sees it.

import type { Translate } from '../i18n/translate';
import type { AdminAuditEntry } from './adminAudit';
import {
  ADMIN_PERMISSIONS,
  permissionMatrix,
  type AdminPermission,
  type AdminRole,
} from './adminRoles';
import { humanizeKey, type Tone } from './adminPresentation';

// ───────────────────────────────────────────────────────────── permissions

/** One permission in plain words: what a person holding it can do. */
export function permissionWord(permission: string, t: Translate): string {
  switch (permission) {
    case 'shops.read':
      return t('See the pharmacy list and each pharmacy');
    case 'accounts.read':
      return t('See owner accounts');
    case 'subscriptions.read':
      return t('See subscriptions and plans');
    case 'subscriptions.write':
      return t('Give a plan or change a subscription');
    case 'payments.read':
      return t('See payment orders');
    case 'revenue.read':
      return t('See income figures');
    case 'analytics.read':
      return t('See the analytics charts');
    case 'maps.read':
      return t('See where pharmacies are on the map');
    case 'support.read':
      return t('Read support cases');
    case 'support.write':
      return t('Answer and close support cases');
    case 'audit.read':
      return t('Read the panel’s activity log');
    case 'shop_audit.read':
      return t('Read one pharmacy’s own activity log');
    case 'audit.export':
      return t('Download the activity log');
    case 'admins.read':
      return t('See the admins and their roles');
    case 'admins.write':
      return t('Change an admin’s role, pause or sign out an admin');
    case 'reports.read':
      return t('See the reports');
    case 'reports.export':
      return t('Download reports');
    case 'settings.read':
      return t('See the settings');
    case 'settings.write':
      return t('Turn features on or off');
    case 'publications.write':
      return t('Publish a money summary for good');
    case 'medicines.upload':
      return t('Add medicines to a pharmacy from a sheet');
    default:
      return humanizeKey(permission.replace(/[._]/g, ' '));
  }
}

// ──────────────────────────────────────────────────────── access simulator

export type AccessGroupId = 'home' | 'business' | 'insight' | 'help' | 'control';

/**
 * The twelve destinations of the navigation, in its order, with the permission
 * each one requires. `label` is the navigation's own English word (translated
 * with `t(label)` by the caller; every one is in i18n/bn/shell.ts or common.ts).
 *
 * 2026-12-15, founder: "Owners" (/accounts, accounts.read) joined the menu
 * right after Dashboard, so one owner's pharmacies are found together.
 */
export const ACCESS_DESTINATIONS: readonly {
  href: string;
  label: string;
  permission: AdminPermission;
  group: AccessGroupId;
}[] = [
  { href: '/', label: 'Dashboard', permission: 'shops.read', group: 'home' },
  { href: '/accounts', label: 'Owners', permission: 'accounts.read', group: 'business' },
  { href: '/pharmacies', label: 'Pharmacies', permission: 'shops.read', group: 'business' },
  { href: '/subscriptions', label: 'Subscriptions', permission: 'subscriptions.read', group: 'business' },
  { href: '/revenue', label: 'Revenue', permission: 'revenue.read', group: 'business' },
  { href: '/analytics', label: 'Analytics', permission: 'analytics.read', group: 'insight' },
  { href: '/maps', label: 'Maps', permission: 'maps.read', group: 'insight' },
  { href: '/reports', label: 'Reports', permission: 'reports.read', group: 'insight' },
  { href: '/support', label: 'Support', permission: 'support.read', group: 'help' },
  { href: '/admins', label: 'Admins', permission: 'admins.read', group: 'control' },
  { href: '/audit', label: 'Audit', permission: 'audit.read', group: 'control' },
  { href: '/settings', label: 'Settings', permission: 'settings.read', group: 'control' },
];

/** The navigation's group captions (English; null = the untitled home group). */
export const ACCESS_GROUPS: readonly { id: AccessGroupId; title: string | null }[] = [
  { id: 'home', title: null },
  { id: 'business', title: 'Business' },
  { id: 'insight', title: 'Insight' },
  { id: 'help', title: 'Help' },
  { id: 'control', title: 'Control' },
];

export interface AccessDestination {
  href: string;
  label: string;
  canOpen: boolean;
}

export interface AccessAbility {
  permission: AdminPermission;
  can: boolean;
}

export interface RoleAccess {
  role: AdminRole;
  groups: readonly { id: AccessGroupId; title: string | null; destinations: readonly AccessDestination[] }[];
  /** Every permission that is not "open a page of the menu", in matrix order. */
  abilities: readonly AccessAbility[];
  openCount: number;
  abilityCount: number;
}

/** What one role can open and do, read from the enforced matrix. */
export function roleAccess(role: AdminRole): RoleAccess {
  const granted = new Set<AdminPermission>(
    permissionMatrix()
      .filter((row) => row.roles.some((cell) => cell.role === role && cell.granted))
      .map((row) => row.permission),
  );
  const pagePermissions = new Set<AdminPermission>(ACCESS_DESTINATIONS.map((item) => item.permission));
  const groups = ACCESS_GROUPS.map((group) => ({
    ...group,
    destinations: ACCESS_DESTINATIONS.filter((item) => item.group === group.id).map((item) => ({
      href: item.href,
      label: item.label,
      canOpen: granted.has(item.permission),
    })),
  }));
  const abilities = ADMIN_PERMISSIONS.filter((permission) => !pagePermissions.has(permission)).map(
    (permission) => ({ permission, can: granted.has(permission) }),
  );
  return {
    role,
    groups,
    abilities,
    openCount: groups.reduce((sum, group) => sum + group.destinations.filter((item) => item.canOpen).length, 0),
    abilityCount: abilities.filter((item) => item.can).length,
  };
}

// ─────────────────────────────────────────────────────────── admin people

export type PersonState = 'active' | 'paused' | 'signed_out' | 'no_access';

/** The state of one admin account, from its effective authority. */
export function personState(
  authority: { ok: true; permissions: readonly string[] } | { ok: false; reason: string },
): PersonState {
  if (!authority.ok) {
    if (authority.reason === 'assignment_disabled') return 'paused';
    if (authority.reason === 'sessions_revoked') return 'signed_out';
    return 'no_access';
  }
  return authority.permissions.length === 0 ? 'no_access' : 'active';
}

export function personStateWord(state: PersonState, t: Translate): { label: string; tone: Tone } {
  switch (state) {
    case 'active':
      return { label: t('Active'), tone: 'good' };
    case 'paused':
      return { label: t('Paused'), tone: 'attention' };
    case 'signed_out':
      return { label: t('Signed out'), tone: 'attention' };
    default:
      return { label: t('No access'), tone: 'problem' };
  }
}

/** The first letter of a username, for the round avatar. Never empty. */
export function avatarInitial(username: string): string {
  const first = [...username.trim()][0];
  return first === undefined ? '?' : first.toUpperCase();
}

/**
 * When this person last did something in the panel, or null.
 *
 * Counts only entries that PROVE who acted: a verified session, or a sign-in
 * that succeeded (a password was checked). A failed sign-in carries the name
 * somebody TYPED, which says nothing about the account's owner. The entries
 * are not assumed to be in order.
 */
export function lastSeenAt(entries: readonly AdminAuditEntry[], username: string): string | null {
  let latest: string | null = null;
  let latestMs = Number.NEGATIVE_INFINITY;
  for (const entry of entries) {
    if (entry.actor !== username) continue;
    const proven = entry.actorVerified || (entry.action === 'login' && entry.outcome === 'success');
    if (!proven) continue;
    const ms = Date.parse(entry.at);
    if (Number.isFinite(ms) && ms > latestMs) {
      latestMs = ms;
      latest = entry.at;
    }
  }
  return latest;
}

// ─────────────────────────────────────────────────────────── feature flags

/** A feature flag's plain name and one sentence. Unknown keys stay readable. */
export function flagWords(key: string, t: Translate): { name: string; sentence: string } {
  switch (key) {
    case 'flag.analytics_enabled':
      return {
        name: t('Analytics page'),
        sentence: t('Charts about how pharmacies use Muthoy.'),
      };
    case 'flag.maps_enabled':
      return {
        name: t('Maps page'),
        sentence: t('Where pharmacies are, by district.'),
      };
    case 'flag.reports_pdf_enabled':
      return {
        name: t('Report downloads as PDF'),
        sentence: t('Lets admins save a report as a PDF file.'),
      };
    default:
      return {
        name: humanizeKey(key.replace(/^flag\./, '').replace(/_enabled$/, '')),
        sentence: t('A switch for one part of this panel.'),
      };
  }
}

export function flagStateWord(state: string, t: Translate): { label: string; tone: Tone } {
  if (state === 'enabled') return { label: t('On'), tone: 'good' };
  if (state === 'disabled') return { label: t('Off'), tone: 'neutral' };
  return { label: t('Unclear'), tone: 'attention' };
}

// ───────────────────────────────────────────────────── message templates

export function templateWords(key: string, t: Translate): { name: string; when: string } {
  switch (key) {
    case 'notification.template.trial_ending':
      return { name: t('Trial is ending'), when: t('For an owner whose free trial ends soon.') };
    case 'notification.template.payment_failed':
      return { name: t('Payment not confirmed'), when: t('For an owner whose payment could not be checked.') };
    case 'notification.template.subscription_expired':
      return { name: t('Subscription ended'), when: t('For an owner whose plan has run out.') };
    default:
      return {
        name: humanizeKey(key.replace(/^notification\.template\./, '')),
        when: t('A message to a pharmacy owner.'),
      };
  }
}

/** The example values a preview puts in a template's `{placeholders}`. */
export const TEMPLATE_SAMPLES: Readonly<Record<string, string>> = Object.freeze({
  date: '15 Jan 2027',
  tier: 'Pro',
});

export interface PreviewPart {
  text: string;
  /** True for an example value standing in for a placeholder. */
  isSample: boolean;
}

/**
 * A template split into its own words and example values, for the phone
 * preview. A placeholder with no example reads "…", never its raw `{name}`.
 */
export function templatePreview(text: string): readonly PreviewPart[] {
  const parts: PreviewPart[] = [];
  let cursor = 0;
  for (const match of text.matchAll(/\{([A-Za-z_]+)\}/g)) {
    const index = match.index ?? 0;
    if (index > cursor) parts.push({ text: text.slice(cursor, index), isSample: false });
    const name = match[1] ?? '';
    const sample = Object.hasOwn(TEMPLATE_SAMPLES, name) ? TEMPLATE_SAMPLES[name] : undefined;
    parts.push({ text: sample ?? '…', isSample: true });
    cursor = index + match[0].length;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), isSample: false });
  return parts;
}

// ─────────────────────────────────────────────────────────── system check

export type SystemCheckPurpose =
  | 'database_address'
  | 'database_key'
  | 'session_secret'
  | 'session_epoch'
  | 'admin_passwords'
  | 'admin_roles'
  | 'map_pictures'
  | 'other';

/**
 * Which job each reported variable does, keyed by name. Built from the owners'
 * own name lists (passed in by the page) so this module never names a secret.
 */
export function systemCheckPurposes(owners: {
  database: readonly string[];
  session: readonly string[];
  accounts: readonly string[];
  map: readonly string[];
}): ReadonlyMap<string, SystemCheckPurpose> {
  const purposes = new Map<string, SystemCheckPurpose>();
  const place = (names: readonly string[], jobs: readonly SystemCheckPurpose[]): void => {
    names.forEach((name, index) => purposes.set(name, jobs[index] ?? 'other'));
  };
  place(owners.database, ['database_address', 'database_key']);
  place(owners.session, ['session_secret', 'session_epoch']);
  place(owners.accounts, ['admin_passwords', 'admin_roles']);
  place(owners.map, ['map_pictures']);
  return purposes;
}

export type SystemCheckState = 'ready' | 'missing' | 'optional';

export interface SystemCheck {
  title: string;
  sentence: string;
  state: SystemCheckState;
}

/** Optional settings: nothing is wrong when they are not set. */
const OPTIONAL_PURPOSES: ReadonlySet<SystemCheckPurpose> = new Set(['session_epoch', 'map_pictures', 'other']);

export function systemCheck(purpose: SystemCheckPurpose, isSet: boolean, t: Translate): SystemCheck {
  const state: SystemCheckState = isSet ? 'ready' : OPTIONAL_PURPOSES.has(purpose) ? 'optional' : 'missing';
  switch (purpose) {
    case 'database_address':
      return {
        title: t('Database address'),
        sentence: isSet ? t('The panel knows where the data is.') : t('The panel does not know where the data is, so nothing loads.'),
        state,
      };
    case 'database_key':
      return {
        title: t('Database key'),
        sentence: isSet ? t('The panel can open the data.') : t('The panel cannot open the data, so nothing loads.'),
        state,
      };
    case 'session_secret':
      return {
        title: t('Sign-in protection'),
        sentence: isSet ? t('Sign-ins are protected.') : t('Sign-ins cannot be protected, so nobody can sign in.'),
        state,
      };
    case 'session_epoch':
      return {
        title: t('Sign everyone out'),
        sentence: isSet
          ? t('Ready. Changing it signs every admin out.')
          : t('Not set. This is normal.'),
        state,
      };
    case 'admin_passwords':
      return {
        title: t('Admin passwords'),
        sentence: isSet ? t('Admin passwords are set up.') : t('No admin password is set up, so nobody can sign in.'),
        state,
      };
    case 'admin_roles':
      return {
        title: t('Admin roles'),
        sentence: isSet ? t('Every admin has a role.') : t('No admin has a role, so nobody can sign in.'),
        state,
      };
    case 'map_pictures':
      return {
        title: t('Map pictures'),
        sentence: isSet
          ? t('A map picture service is set up.')
          : t('No map picture service is chosen yet, so the Maps page draws no map. This is expected for now.'),
        state,
      };
    default:
      return {
        title: t('Other setting'),
        sentence: isSet ? t('Set.') : t('Not set. This is optional.'),
        state,
      };
  }
}
