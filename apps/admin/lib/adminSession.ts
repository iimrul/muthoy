// W4-06 — the session cookie: signed, stateless, no table, therefore no migration.
//
// EDGE-SAFE ON PURPOSE. Both runtimes use it: middleware.ts verifies and
// refreshes the cookie in the Edge runtime, and the Node login route mints it.
// So everything here is Web Crypto (HMAC-SHA256) and base64url string work, and
// no password material is ever in reach of the Edge bundle.
//
// Two expiries, because they answer different questions:
//   - absolute 8h from iat      -> a forgotten open tab stops being a key by the
//     end of a shift, however busy that tab was;
//   - idle 30m from lastSeen    -> an unattended session dies even inside those
//     8 hours. The middleware re-signs the cookie per request to move it.
//
// Revocation is ADMIN_SESSION_EPOCH: bumping it rejects every live session
// without a table. HONEST LIMIT: it is all-or-nothing, and it takes effect only
// once the new environment is live (deployment propagation on a host such as
// Vercel). Node permission gates also enforce the per-user assignment cutoff.

import { constantTimeEquals } from './basicAuth';
import { AdminConfigError } from './errors';
import { isAdminRole, type AdminRole } from './adminRoles';

export const ADMIN_SESSION_COOKIE = 'muthoy_admin_session';
export const ABSOLUTE_TTL_MS = 8 * 60 * 60 * 1_000;
export const IDLE_TTL_MS = 30 * 60 * 1_000;
/** Minimum secret length, in bytes, for an HMAC-SHA256 key. */
export const MIN_SESSION_SECRET_BYTES = 32;
/** Forward tolerance for clock drift between the signing and verifying hosts. */
export const CLOCK_SKEW_MS = 60 * 1_000;

/**
 * Where the account behind a session lives (migration 50, founder 2026-12-15).
 *   - 'env': the server environment (ADMIN_ROLES). Every cookie minted before
 *     panel-made accounts existed carries no kind at all, and reads as 'env',
 *     so no live session was ended by adding the field.
 *   - 'db': an account made in the panel (`admin_accounts`). Its authority is
 *     the row, read on every Node request; the environment never vouches for it.
 */
export type AdminSessionKind = 'env' | 'db';
export const ADMIN_SESSION_KINDS: readonly AdminSessionKind[] = ['env', 'db'];

export interface AdminSessionPayload {
  /** The username this cookie proves. Authority comes from ADMIN_ROLES, not from here. */
  sub: string;
  /** Claimed at sign time. Audited on mismatch, never trusted. */
  role: AdminRole;
  iat: number;
  exp: number;
  lastSeen: number;
  epoch: number;
  /** Signed with everything else and kept by every refresh. An unknown value is refused. */
  kind: AdminSessionKind;
  /**
   * Present, and true, only on a 'db' session whose account must still choose
   * its own password. The Edge middleware reads it to send every page to the
   * password page; the Node gate reads the ROW and never trusts this claim.
   * It cannot go stale: both ways it changes (a reset, or a change) also end
   * every session issued before.
   */
  mustChangePassword?: true;
  /**
   * On every 'db' session, and on no other (S1): which password it was signed
   * in with, as its account row's password_changed_at in epoch milliseconds,
   * 0 while that is null (passwordChangeMark in lib/adminAccountRules.ts). The
   * Node gate refuses the session once the row says otherwise, so a sign-in
   * that was still under way with the old password when the password changed
   * cannot outlive the change. The Edge middleware never reads it; every
   * refresh keeps it.
   */
  pwc?: number;
}

export type SessionRejection =
  | 'absent'
  | 'malformed'
  | 'bad_signature'
  | 'expired'
  | 'idle'
  | 'epoch';

export type SessionVerification =
  | { ok: true; payload: AdminSessionPayload }
  | { ok: false; reason: SessionRejection };

/** Reads ADMIN_SESSION_SECRET and ADMIN_SESSION_EPOCH. A Record, not an
 * all-optional interface: a weak type accepts no ProcessEnv structurally. */
export type SessionEnvironment = Readonly<Record<string, string | undefined>>;

export function readSessionSecret(env: SessionEnvironment): string {
  const secret = env.ADMIN_SESSION_SECRET ?? '';
  if (new TextEncoder().encode(secret).length < MIN_SESSION_SECRET_BYTES) {
    throw new AdminConfigError(
      `ADMIN_SESSION_SECRET must be at least ${MIN_SESSION_SECRET_BYTES} bytes`,
    );
  }
  return secret;
}

/**
 * Unset means epoch 0 — a deployment that has never revoked anything. A value
 * that is set but is not a non-negative integer is a configuration ERROR rather
 * than a silent 0, because a typo there would quietly disable revocation.
 */
export function readSessionEpoch(env: SessionEnvironment): number {
  const raw = env.ADMIN_SESSION_EPOCH?.trim();
  if (!raw) return 0;
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
    throw new AdminConfigError('ADMIN_SESSION_EPOCH must be a non-negative safe integer');
  }
  return Number(raw);
}

/**
 * Batch 3 §8.11 — presence for the Settings diagnostics panel.
 *
 * It lives here for the reason lib/env.ts's equivalent does:
 * serviceRoleExposure.test.ts asserts that exactly one module's source contains
 * `ADMIN_SESSION_SECRET`, so a settings module naming it would be a second
 * reader of the session secret. The owner reports its own presence instead.
 *
 * A name and a boolean. There is no field a value could occupy.
 */
export const SESSION_ENV_NAMES = ['ADMIN_SESSION_SECRET', 'ADMIN_SESSION_EPOCH'] as const;

export function sessionEnvDiagnostics(
  env: SessionEnvironment,
): readonly { name: string; isSet: boolean }[] {
  return SESSION_ENV_NAMES.map((name) => ({
    name,
    isSet: (env[name] ?? '').trim().length > 0,
  }));
}

function base64urlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function base64urlDecode(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const padded = value.replaceAll('-', '+').replaceAll('_', '/')
    + '='.repeat((4 - (value.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return base64urlEncode(new Uint8Array(signature));
}

export async function signAdminSession(
  payload: AdminSessionPayload,
  secret: string,
): Promise<string> {
  const body = base64urlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  return `${body}.${await hmac(secret, body)}`;
}

/** A password mark (`pwc`): a whole number of milliseconds, 0 or more. */
function isPasswordChangeMark(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function parsePayload(body: string): AdminSessionPayload | null {
  const decoded = base64urlDecode(body);
  if (!decoded) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(decoded));
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

  const candidate = parsed as Record<string, unknown>;
  if (typeof candidate.sub !== 'string' || candidate.sub.length === 0) return null;
  if (!isAdminRole(candidate.role)) return null;
  for (const field of ['iat', 'exp', 'lastSeen', 'epoch'] as const) {
    const value = candidate[field];
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  }
  // Absent is 'env': the cookies minted before the field existed. Anything
  // else that is not one of the two kinds is not a session this deployment
  // issued, so it fails closed as malformed rather than falling back to 'env'.
  const kind = candidate.kind === undefined ? 'env' : candidate.kind;
  if (kind !== 'env' && kind !== 'db') return null;
  // Only `true`, and only on a panel account. A `false` is never written, so
  // one present is not ours either.
  const mustChangePassword = candidate.mustChangePassword;
  if (mustChangePassword !== undefined && (mustChangePassword !== true || kind !== 'db')) return null;
  // REQUIRED on 'db' and refused on 'env' (S1). Every 'db' cookie ever issued
  // carries it, so one without it is not ours: it fails closed rather than
  // reading as some default password. Read from the cookie's OWN keys only,
  // so nothing on Object.prototype can supply it.
  const pwc = Object.hasOwn(candidate, 'pwc') ? candidate.pwc : undefined;
  if (kind === 'db' && !isPasswordChangeMark(pwc)) return null;
  if (kind === 'env' && pwc !== undefined) return null;

  return {
    sub: candidate.sub,
    role: candidate.role,
    iat: candidate.iat as number,
    exp: candidate.exp as number,
    lastSeen: candidate.lastSeen as number,
    epoch: candidate.epoch as number,
    kind,
    ...(mustChangePassword === true ? { mustChangePassword: true as const } : {}),
    ...(isPasswordChangeMark(pwc) ? { pwc } : {}),
  };
}

async function verifySession(
  token: string | null | undefined,
  options: { secret: string; epoch: number; now: number },
  forRevocation: boolean,
): Promise<SessionVerification> {
  if (!token) return { ok: false, reason: 'absent' };

  const separator = token.lastIndexOf('.');
  if (separator <= 0 || separator === token.length - 1) return { ok: false, reason: 'malformed' };
  const body = token.slice(0, separator);
  const signature = token.slice(separator + 1);

  // Signature FIRST: nothing in the payload is read as data before it is proven
  // to be ours.
  const expected = await hmac(options.secret, body);
  if (!constantTimeEquals(signature, expected)) return { ok: false, reason: 'bad_signature' };

  const payload = parsePayload(body);
  if (!payload) return { ok: false, reason: 'malformed' };
  if (payload.epoch !== options.epoch) return { ok: false, reason: 'epoch' };
  // Timestamps must be sane BEFORE any window is measured against them.
  // Checking only `now >= exp` and `exp - iat <= TTL` left a hole: a token
  // signed with iat years in the future and exp = iat + 8h satisfies both, and
  // `now - lastSeen` is then negative, so the idle check passes too. Such a
  // token stayed valid for years, which is exactly the absolute-lifetime
  // property this file claims to enforce. A small forward skew is allowed for
  // ordinary clock drift between the signing and verifying hosts.
  // DEFENCE IN DEPTH, and implied today: any iat beyond the skew is already
  // rejected by the pair below (lastSeen must be within the skew AND not before
  // iat), so removing this line alone changes no outcome and no test can
  // isolate it. It stays because it makes the intent explicit and survives a
  // later edit to either of those two rules.
  if (payload.iat > options.now + CLOCK_SKEW_MS) return { ok: false, reason: 'malformed' };
  if (payload.lastSeen > options.now + CLOCK_SKEW_MS) return { ok: false, reason: 'malformed' };
  if (payload.lastSeen < payload.iat) return { ok: false, reason: 'malformed' };
  // Last seen AFTER the session ends is not a session this deployment issued.
  // It cannot extend anything past `exp`, but a token whose own timestamps
  // contradict each other is nonsense, and nonsense fails closed.
  if (payload.lastSeen > payload.exp) return { ok: false, reason: 'malformed' };
  if (payload.exp <= payload.iat) return { ok: false, reason: 'malformed' };
  if (options.now >= payload.exp) return { ok: false, reason: 'expired' };
  // An iat/exp pair wider than the absolute TTL came from someone holding the
  // secret, or from a broken clock. Either way it is not a session this
  // deployment issued.
  if (payload.exp - payload.iat > ABSOLUTE_TTL_MS) return { ok: false, reason: 'malformed' };
  if (!forRevocation && options.now - payload.lastSeen >= IDLE_TTL_MS) return { ok: false, reason: 'idle' };
  return { ok: true, payload };
}

export async function verifyAdminSession(
  token: string | null | undefined,
  options: { secret: string; epoch: number; now: number },
): Promise<SessionVerification> {
  return verifySession(token, options, false);
}

/**
 * Revocation only: an idle browser copy may have a recently refreshed stolen
 * sibling. Its authenticated iat can still revoke both. This grants no access;
 * absolute expiry, signature, epoch and timestamp checks remain mandatory.
 */
export async function verifyAdminSessionForRevocation(
  token: string | null | undefined,
  options: { secret: string; epoch: number; now: number },
): Promise<SessionVerification> {
  return verifySession(token, options, true);
}

interface NewSessionBase {
  sub: string;
  role: AdminRole;
  epoch: number;
  now: number;
  /** Honoured only with kind 'db'. */
  mustChangePassword?: boolean;
}

/**
 * What a new session is minted from. A 'db' (panel-account) session MUST say
 * which password it was signed in with (`pwc`; sign-in passes the mark of the
 * row it checked the password against), so a minting path that forgets that
 * binding does not compile, and throws if it runs anyway. An 'env' session
 * never carries it: `pwc` and `mustChangePassword` are accepted there and
 * ignored, so a caller holding a kind variable can pass both.
 */
export type NewSessionInput =
  /** No kind is 'env', so every existing caller mints what it always did. */
  | (NewSessionBase & { kind?: 'env'; pwc?: number })
  | (NewSessionBase & { kind: 'db'; pwc: number });

export function newSessionPayload(input: NewSessionInput): AdminSessionPayload {
  const kind = input.kind ?? 'env';
  if (input.kind === 'db' && !isPasswordChangeMark(input.pwc)) {
    throw new RangeError('A panel session\'s password mark must be a whole number of milliseconds, 0 or more');
  }
  return {
    sub: input.sub,
    role: input.role,
    iat: input.now,
    exp: input.now + ABSOLUTE_TTL_MS,
    lastSeen: input.now,
    epoch: input.epoch,
    kind,
    ...(kind === 'db' && input.mustChangePassword === true ? { mustChangePassword: true as const } : {}),
    ...(input.kind === 'db' ? { pwc: input.pwc } : {}),
  };
}

/** Moves the idle window without extending the absolute one. */
export function touchedSessionPayload(
  payload: AdminSessionPayload,
  now: number,
): AdminSessionPayload {
  // A verifier may lag the signer within CLOCK_SKEW_MS. Never move lastSeen
  // backwards: doing so could put it before iat and invalidate our own cookie.
  return { ...payload, lastSeen: Math.max(payload.lastSeen, now) };
}

export interface SessionCookieOptions {
  httpOnly: true;
  secure: true;
  sameSite: 'strict';
  path: '/';
  maxAge: number;
}

/**
 * SameSite=Strict is the CSRF defence for the write actions — a platform
 * console has no cross-site flow to break. maxAge tracks what remains of the
 * ABSOLUTE window, so the cookie cannot outlive the session it carries.
 */
export function sessionCookieOptions(
  payload: AdminSessionPayload,
  now: number,
): SessionCookieOptions {
  return {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    maxAge: Math.max(0, Math.floor((payload.exp - now) / 1_000)),
  };
}

export const EXPIRED_SESSION_COOKIE_OPTIONS: SessionCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: '/',
  maxAge: 0,
};
