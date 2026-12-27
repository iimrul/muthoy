import 'server-only';

// Migration 50 (founder 2026-12-15) — the ONLY module that reads or writes
// `admin_accounts`, the admin sign-in accounts made in the panel.
//
// It holds no authorization of its own, like lib/adminIdentityStore.ts: the
// calling action checks the permission, applies its guards and audits, then
// calls down to here. It never derives a hash either. It stores the salt and
// hash it is given and refuses anything that is not that shape, so a plain
// password handed to it by mistake is refused here as well as by the database.
//
// WHAT THE TABLE CANNOT DO, by privilege (20261215000000_admin_accounts.sql):
//   - no DELETE grant: an account is disabled, never removed;
//   - UPDATE is column-level and leaves out username, created_by and
//     created_at. So this module never upserts (the conflict branch would name
//     them), and no update here names them.
//
// A MALFORMED ROW IS A FAILURE, NOT A NULL. A row with an unknown role
// (super_admin included), a salt or hash of the wrong shape, or a timestamp
// that will not parse throws AdminDataError: read upstream as "no such
// account", it would mean the opposite of what an unreadable row means.
// Absence is null from a read, or 'not_found' from a write, and only absence.
//
// THE LIST NEVER CARRIES SECRETS. It selects the summary columns only and
// builds each entry from named fields, so a client that answers whole rows
// (the local acceptance mock does) still cannot leak a salt or hash through it.
//
// LOGS name the operation and the driver's error CODE only. A driver message or
// detail can quote the failing row, salt and hash included.
//
// TWO NAME RULES. `username` is a panel account and follows the table's strict
// pattern below. `created_by` is the server-environment super_admin who added
// it (only that role can), so it follows the environment's rule instead,
// isAdminUsername: 1 to 64 characters, no whitespace, any case.

import { isAdminUsername } from '@muthoy/validation';
import { type AdminRole } from './adminRoles';
import { AdminDataError } from './errors';
import { getSupabaseAdmin } from './supabaseAdmin';

/** The roles a panel-made account may hold. super_admin stays environment-only. */
export const ADMIN_ACCOUNT_ROLES = ['billing', 'support', 'read_only'] as const satisfies readonly AdminRole[];
export type AdminAccountRole = (typeof ADMIN_ACCOUNT_ROLES)[number];

/** The database's username check, verbatim (admin_accounts_username_check). */
export const ADMIN_ACCOUNT_USERNAME_PATTERN = /^[a-z][a-z0-9._-]{2,31}$/;

/** The most accounts one list returns. The table holds one row per person. */
export const ADMIN_ACCOUNT_LIST_LIMIT = 200;

/** Every column except the two secrets: what a list or an account page reads. */
export const ADMIN_ACCOUNT_SUMMARY_COLUMNS =
  'username,display_name,role,is_active,must_change_password,sessions_revoked_at,'
  + 'password_changed_at,last_sign_in_at,created_by,created_at,updated_at';

/** The summary plus the salt and hash: what sign-in alone reads. */
export const ADMIN_ACCOUNT_RECORD_COLUMNS =
  ADMIN_ACCOUNT_SUMMARY_COLUMNS + ',password_salt,password_hash';

const SALT_PATTERN = /^[0-9a-f]{32}$/;
const HASH_PATTERN = /^[0-9a-f]{64}$/;
const DISPLAY_NAME_MAX = 80;
const REVOCATION_ATTEMPTS = 3;

/** The service-role surface this module needs. Injected whole in tests. */
export type AdminAccountClient = Pick<ReturnType<typeof getSupabaseAdmin>, 'from'>;

export interface AdminAccountStoreDeps {
  client?: AdminAccountClient;
  /** The clock every write stamps. */
  now?: () => Date;
}

/** One account without its secrets: safe to list and to render. */
export interface AdminAccountSummary {
  username: string;
  displayName: string | null;
  role: AdminAccountRole;
  isActive: boolean;
  mustChangePassword: boolean;
  /** Every session issued at or before this instant is refused. */
  sessionsRevokedAt: string | null;
  sessionsRevokedAtMs: number | null;
  passwordChangedAt: string | null;
  lastSignInAt: string | null;
  /** The server-environment super_admin who added it (isAdminUsername, any case). */
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** One account WITH its salt and hash, for the sign-in check only. */
export interface AdminAccountRecord extends AdminAccountSummary {
  passwordSalt: string;
  passwordHash: string;
}

export interface NewAdminAccount {
  username: string;
  /** Trimmed before it is stored; null for none. */
  displayName: string | null;
  role: AdminAccountRole;
  /** 32 lower-case hex characters. */
  passwordSalt: string;
  /** 64 lower-case hex characters, derived from the password with the salt. */
  passwordHash: string;
  /**
   * The acting super_admin's server-environment name, recorded once; the grant
   * makes it immutable. isAdminUsername decides it, not the username pattern.
   */
  createdBy: string;
  /** Defaults to true: a password set by somebody else is changed at first sign-in. */
  mustChangePassword?: boolean;
}

export interface AdminAccountPasswordWrite {
  username: string;
  passwordSalt: string;
  passwordHash: string;
  /** True when an admin set it for somebody else; false when its owner chose it. */
  mustChangePassword: boolean;
  /**
   * The hash the caller checked the current password against, when an owner
   * changes their own. Both writes then also match on it, so a reset that
   * landed in between wins and this write reports 'not_found'.
   */
  expectedPasswordHash?: string;
}

export type AdminAccountInsertEffect = 'created' | 'username_taken';
export type AdminAccountWriteEffect = 'updated' | 'not_found';
export type AdminAccountRevocationEffect = 'revoked' | 'already_revoked' | 'not_found';

type Row = Readonly<Record<string, unknown>>;

export function isAdminAccountRole(value: unknown): value is AdminAccountRole {
  return typeof value === 'string' && (ADMIN_ACCOUNT_ROLES as readonly string[]).includes(value);
}

export function isAdminAccountUsername(value: unknown): value is string {
  return typeof value === 'string' && ADMIN_ACCOUNT_USERNAME_PATTERN.test(value);
}

// ─────────────────────────────────────────────── reading a row

function unreadable(column: string): AdminDataError {
  return new AdminDataError('admin_accounts.' + column + ' is not readable');
}

function toRow(value: unknown): Row {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new AdminDataError('admin_accounts answered something that is not a row');
  }
  return value as Row;
}

function toRows(data: unknown): Row[] {
  if (!Array.isArray(data)) {
    throw new AdminDataError('admin_accounts answered something that is not a list');
  }
  return data.map(toRow);
}

/** Code points, as the database's char_length counts them. */
function codePoints(value: string): number {
  return [...value].length;
}

function readUsername(row: Row): string {
  const value = row.username;
  if (!isAdminAccountUsername(value)) throw unreadable('username');
  return value;
}

/** A server-environment name: isAdminUsername, not the username pattern. */
function readCreator(row: Row): string {
  const value = row.created_by;
  if (!isAdminUsername(value)) throw unreadable('created_by');
  return value;
}

function readFlag(row: Row, column: string): boolean {
  const value = row[column];
  if (typeof value !== 'boolean') throw unreadable(column);
  return value;
}

/** A required timestamp. A missing column is unreadable, not absent. */
function readInstant(row: Row, column: string): string {
  const value = row[column];
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw unreadable(column);
  return value;
}

/** A nullable timestamp: null is absence, anything else must parse. */
function readOptionalInstant(row: Row, column: string): string | null {
  return row[column] === null ? null : readInstant(row, column);
}

/** The check is char_length(btrim(display_name)) between 1 and 80; btrim strips spaces only. */
function readDisplayName(row: Row): string | null {
  const value = row.display_name;
  if (value === null) return null;
  if (typeof value !== 'string') throw unreadable('display_name');
  const length = codePoints(value.replace(/^ +| +$/g, ''));
  if (length < 1 || length > DISPLAY_NAME_MAX) throw unreadable('display_name');
  return value;
}

function readSecret(row: Row, column: 'password_salt' | 'password_hash', pattern: RegExp): string {
  const value = row[column];
  if (typeof value !== 'string' || !pattern.test(value)) throw unreadable(column);
  return value;
}

/**
 * One account without its secrets. Built from named fields only, so extra keys
 * on the row (a salt, a hash, a mock's `id`) are never copied into the result.
 */
export function parseAdminAccountSummaryRow(value: unknown): AdminAccountSummary {
  const row = toRow(value);
  const role = row.role;
  if (!isAdminAccountRole(role)) {
    // The CHECK makes this unreachable through the database, which is exactly
    // why it is refused rather than tolerated: super_admin above all.
    throw new AdminDataError('admin_accounts.role is not a panel account role');
  }
  const sessionsRevokedAt = readOptionalInstant(row, 'sessions_revoked_at');
  return {
    username: readUsername(row),
    displayName: readDisplayName(row),
    role,
    isActive: readFlag(row, 'is_active'),
    mustChangePassword: readFlag(row, 'must_change_password'),
    sessionsRevokedAt,
    sessionsRevokedAtMs: sessionsRevokedAt === null ? null : Date.parse(sessionsRevokedAt),
    passwordChangedAt: readOptionalInstant(row, 'password_changed_at'),
    lastSignInAt: readOptionalInstant(row, 'last_sign_in_at'),
    createdBy: readCreator(row),
    createdAt: readInstant(row, 'created_at'),
    updatedAt: readInstant(row, 'updated_at'),
  };
}

/** One account with its salt and hash, for the sign-in check only. */
export function parseAdminAccountRecordRow(value: unknown): AdminAccountRecord {
  const summary = parseAdminAccountSummaryRow(value);
  const row = toRow(value);
  return {
    ...summary,
    passwordSalt: readSecret(row, 'password_salt', SALT_PATTERN),
    passwordHash: readSecret(row, 'password_hash', HASH_PATTERN),
  };
}

// ─────────────────────────────────────────────── checking a write's input

/** The value is never quoted: a caller that mixed up its arguments may hold a password. */
function invalid(field: string): AdminDataError {
  return new AdminDataError('admin account ' + field + ' is not valid');
}

function checkedUsername(value: unknown): string {
  if (!isAdminAccountUsername(value)) throw invalid('username');
  return value;
}

/** The acting super_admin: a server-environment name (isAdminUsername), any case. */
function checkedCreator(value: unknown): string {
  if (!isAdminUsername(value)) throw invalid('creator');
  return value;
}

/** A caller's instant, as the ISO text a write stores. */
function checkedInstant(value: unknown, field: string): string {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) throw invalid(field);
  return value.toISOString();
}

function checkedRole(value: unknown): AdminAccountRole {
  if (!isAdminAccountRole(value)) throw invalid('role');
  return value;
}

function checkedFlag(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw invalid(field);
  return value;
}

function checkedSecret(value: unknown, field: string, pattern: RegExp): string {
  if (typeof value !== 'string' || !pattern.test(value)) throw invalid(field);
  return value;
}

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

/** Trimmed, 1 to 80 code points and no control character; or null for none. */
function checkedDisplayName(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw invalid('display name');
  const trimmed = value.trim();
  const length = codePoints(trimmed);
  if (length < 1 || length > DISPLAY_NAME_MAX || hasControlCharacter(trimmed)) {
    throw invalid('display name');
  }
  return trimmed;
}

// ─────────────────────────────────────────────── the client

function clientFor(deps: AdminAccountStoreDeps | undefined): AdminAccountClient {
  return deps?.client ?? getSupabaseAdmin();
}

function nowIso(deps: AdminAccountStoreDeps | undefined): string {
  const now = deps?.now?.() ?? new Date();
  if (!Number.isFinite(now.getTime())) throw new AdminDataError('admin account clock is not a time');
  return now.toISOString();
}

/** Logs the operation and the driver's error CODE, never its message or detail. */
function failed(operation: string, error: unknown): AdminDataError {
  const code = (error as { code?: unknown } | null)?.code;
  const safeCode = typeof code === 'string' && /^[A-Z0-9]{1,12}$/.test(code) ? code : 'unknown';
  console.error('[admin] admin_accounts ' + operation + ' failed: code ' + safeCode);
  return new AdminDataError('admin account ' + operation + ' failed');
}

/** Matches a row whose revocation point is unset or earlier than `iso`. */
function earlierRevocation(iso: string): string {
  // Quoted, because the timestamp's punctuation is filter syntax.
  return 'sessions_revoked_at.is.null,sessions_revoked_at.lt."' + iso + '"';
}

/** True when a write touched exactly `username`, false when it touched nothing. */
function touchedOne(operation: string, data: unknown, username: string): boolean {
  const rows = toRows(data);
  if (rows.length === 0) return false;
  if (rows.length > 1 || rows[0]?.username !== username) {
    throw new AdminDataError('admin account ' + operation + ' touched an unexpected row');
  }
  return true;
}

// ─────────────────────────────────────────────── reads

async function readOne(
  username: string,
  columns: string,
  deps: AdminAccountStoreDeps | undefined,
): Promise<Row | null> {
  const { data, error } = await clientFor(deps)
    .from('admin_accounts')
    .select(columns)
    .eq('username', username)
    .limit(2);
  if (error) throw failed('read', error);

  const rows = toRows(data);
  if (rows.length === 0) return null;
  // A primary key cannot answer twice, or for somebody else.
  if (rows.length > 1 || rows[0]?.username !== username) {
    throw new AdminDataError('admin_accounts answered for a different account');
  }
  return rows[0] ?? null;
}

/**
 * One account without its secrets, or null when there is none. A username the
 * table could never hold is null without a query. A failed read THROWS, so a
 * caller deciding access fails closed rather than reading "absent".
 */
export async function findAdminAccount(
  username: string,
  deps?: AdminAccountStoreDeps,
): Promise<AdminAccountSummary | null> {
  if (!isAdminAccountUsername(username)) return null;
  const row = await readOne(username, ADMIN_ACCOUNT_SUMMARY_COLUMNS, deps);
  return row === null ? null : parseAdminAccountSummaryRow(row);
}

/** As findAdminAccount, with the salt and hash: the sign-in check alone calls this. */
export async function findAdminAccountForSignIn(
  username: string,
  deps?: AdminAccountStoreDeps,
): Promise<AdminAccountRecord | null> {
  if (!isAdminAccountUsername(username)) return null;
  const row = await readOne(username, ADMIN_ACCOUNT_RECORD_COLUMNS, deps);
  return row === null ? null : parseAdminAccountRecordRow(row);
}

/** Every account, by username, at most ADMIN_ACCOUNT_LIST_LIMIT, never a secret. */
export async function listAdminAccounts(deps?: AdminAccountStoreDeps): Promise<AdminAccountSummary[]> {
  const { data, error } = await clientFor(deps)
    .from('admin_accounts')
    .select(ADMIN_ACCOUNT_SUMMARY_COLUMNS)
    .order('username', { ascending: true })
    .range(0, ADMIN_ACCOUNT_LIST_LIMIT - 1);
  if (error) throw failed('list', error);
  return toRows(data).map(parseAdminAccountSummaryRow);
}

// ─────────────────────────────────────────────── writes

async function updateOne(
  operation: string,
  username: string,
  values: Record<string, unknown>,
  deps: AdminAccountStoreDeps | undefined,
): Promise<AdminAccountWriteEffect> {
  const { data, error } = await clientFor(deps)
    .from('admin_accounts')
    .update(values)
    .eq('username', username)
    .select('username');
  if (error) throw failed(operation, error);
  return touchedOne(operation, data, username) ? 'updated' : 'not_found';
}

/**
 * Writes `values` and ends every session issued up to `revokeAt`.
 *
 * The revocation point only moves FORWARD, in the WHERE clause rather than from
 * a read, as in lib/adminIdentityStore.ts. When nothing matches that filter
 * (the point is already at or past `revokeAt`, or there is no such account),
 * `values` are written without touching the point, and only that second write
 * decides 'not_found'. `expectedHash`, when given, scopes BOTH writes to a row
 * that still holds that password hash.
 */
async function updateMovingRevocationForward(
  operation: string,
  target: string,
  values: Record<string, unknown>,
  revokeAt: string,
  deps: AdminAccountStoreDeps | undefined,
  expectedHash?: string,
): Promise<AdminAccountWriteEffect> {
  const client = clientFor(deps);
  const scoped = (update: Record<string, unknown>) => {
    const query = client.from('admin_accounts').update(update).eq('username', target);
    return expectedHash === undefined ? query : query.eq('password_hash', expectedHash);
  };

  const revoking = await scoped({ ...values, sessions_revoked_at: revokeAt })
    .or(earlierRevocation(revokeAt))
    .select('username');
  if (revoking.error) throw failed(operation, revoking.error);
  if (touchedOne(operation, revoking.data, target)) return 'updated';

  const keeping = await scoped(values).select('username');
  if (keeping.error) throw failed(operation, keeping.error);
  return touchedOne(operation, keeping.data, target) ? 'updated' : 'not_found';
}

/**
 * Adds an account: active, with no sign-ins or password change yet. Its
 * revocation point starts at its creation time, so no session minted before
 * this row existed is ever let in: one signed in on an earlier account of the
 * same name, deleted outside the panel (the panel deletes nothing), would
 * otherwise match on name, role and password mark 0. A sign-in on the new
 * account mints strictly after that point (accountSessionIssuedAt).
 * 'username_taken' when the username already exists (the primary key).
 */
export async function insertAdminAccount(
  input: NewAdminAccount,
  deps?: AdminAccountStoreDeps,
): Promise<AdminAccountInsertEffect> {
  const at = nowIso(deps);
  const values = {
    username: checkedUsername(input.username),
    display_name: checkedDisplayName(input.displayName),
    role: checkedRole(input.role),
    password_salt: checkedSecret(input.passwordSalt, 'salt', SALT_PATTERN),
    password_hash: checkedSecret(input.passwordHash, 'hash', HASH_PATTERN),
    is_active: true,
    must_change_password: checkedFlag(input.mustChangePassword ?? true, 'must-change flag'),
    sessions_revoked_at: at,
    password_changed_at: null,
    last_sign_in_at: null,
    created_by: checkedCreator(input.createdBy),
    created_at: at,
    updated_at: at,
  };

  const { data, error } = await clientFor(deps)
    .from('admin_accounts')
    .insert(values)
    .select('username');
  if (error) {
    if ((error as { code?: unknown }).code === '23505') return 'username_taken';
    throw failed('insert', error);
  }
  if (!touchedOne('insert', data, values.username)) {
    throw new AdminDataError('admin account insert returned no row');
  }
  return 'created';
}

/** Changes the role. super_admin is refused here, before any client call. */
export async function updateAdminAccountRole(
  username: string,
  role: AdminAccountRole,
  deps?: AdminAccountStoreDeps,
): Promise<AdminAccountWriteEffect> {
  const target = checkedUsername(username);
  const values = { role: checkedRole(role), updated_at: nowIso(deps) };
  return updateOne('role update', target, values, deps);
}

/**
 * Turns an account on or off. A turned-off account stays as a record.
 *
 * Turning it OFF also ends every session issued up to now, forward-only as a
 * password change does, so turning it on again later can never bring back a
 * cookie issued before it went off. Turning it ON writes is_active and
 * updated_at alone, and never moves the revocation point.
 */
export async function setAdminAccountActive(
  username: string,
  isActive: boolean,
  deps?: AdminAccountStoreDeps,
): Promise<AdminAccountWriteEffect> {
  const target = checkedUsername(username);
  const values = { is_active: checkedFlag(isActive, 'active flag'), updated_at: nowIso(deps) };
  if (values.is_active) return updateOne('active update', target, values, deps);
  return updateMovingRevocationForward('active update', target, values, values.updated_at, deps);
}

/** Stamps last_sign_in_at after a successful sign-in. */
export async function recordAdminAccountSignIn(
  username: string,
  deps?: AdminAccountStoreDeps,
): Promise<AdminAccountWriteEffect> {
  const target = checkedUsername(username);
  const at = nowIso(deps);
  return updateOne('sign-in record', target, { last_sign_in_at: at, updated_at: at }, deps);
}

/**
 * Sets a new salt and hash, and ends every session issued up to now, with the
 * forward-only two-step write above. The caller must issue any new session
 * with an issued-at strictly later than the point, or that session is refused
 * too.
 *
 * With `expectedPasswordHash` (an owner changing their own password), both
 * writes also match on that hash: a reset that landed after the caller checked
 * the current password wins, and this reports 'not_found'.
 */
export async function setAdminAccountPassword(
  input: AdminAccountPasswordWrite,
  deps?: AdminAccountStoreDeps,
): Promise<AdminAccountWriteEffect> {
  const target = checkedUsername(input.username);
  const expectedHash = input.expectedPasswordHash === undefined
    ? undefined
    : checkedSecret(input.expectedPasswordHash, 'expected hash', HASH_PATTERN);
  const at = nowIso(deps);
  const values = {
    password_salt: checkedSecret(input.passwordSalt, 'salt', SALT_PATTERN),
    password_hash: checkedSecret(input.passwordHash, 'hash', HASH_PATTERN),
    must_change_password: checkedFlag(input.mustChangePassword, 'must-change flag'),
    password_changed_at: at,
    updated_at: at,
  };
  return updateMovingRevocationForward('password change', target, values, at, deps, expectedHash);
}

/**
 * Ends every session issued at or before `revokeAt`, by default now. Sign-out
 * passes its cookie's issued-at, so that session and older ones end while a
 * newer sign-in elsewhere survives. updated_at is always now.
 *
 * Forward-only in the WHERE clause; a zero-row update is told apart by a read
 * whose answer is CHECKED, and an update that matches nothing while the read
 * shows an earlier point is retried, then THROWS. A revocation never reports
 * success without one.
 */
export async function revokeAdminAccountSessions(
  username: string,
  deps?: AdminAccountStoreDeps,
  revokeAt?: Date,
): Promise<AdminAccountRevocationEffect> {
  const target = checkedUsername(username);
  const fixedPoint = revokeAt === undefined ? null : checkedInstant(revokeAt, 'revocation time');
  const client = clientFor(deps);

  for (let attempt = 0; attempt < REVOCATION_ATTEMPTS; attempt += 1) {
    const at = nowIso(deps);
    const point = fixedPoint ?? at;
    const { data, error } = await client
      .from('admin_accounts')
      .update({ sessions_revoked_at: point, updated_at: at })
      .eq('username', target)
      .or(earlierRevocation(point))
      .select('username');
    if (error) throw failed('session revocation', error);
    if (touchedOne('session revocation', data, target)) return 'revoked';

    const existing = await findAdminAccount(target, deps);
    if (existing === null) return 'not_found';
    if (existing.sessionsRevokedAtMs !== null && existing.sessionsRevokedAtMs >= Date.parse(point)) {
      return 'already_revoked';
    }
  }

  console.error('[admin] admin_accounts session revocation did not converge');
  throw new AdminDataError('admin account session revocation failed');
}
