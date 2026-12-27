// Migration 50 (founder 2026-12-15) — the session cookie's `kind`.
//
// 'env' is an account in ADMIN_ROLES, 'db' a panel-made one. Every cookie
// minted before the field existed carries none and must keep working as 'env';
// every sign, verify and refresh must keep the kind; an unknown kind fails
// closed. The must-change claim rides only on 'db', only as `true`. The
// password a 'db' session was signed in with (`pwc`, S1) rides on every 'db'
// cookie and on no other.

import { describe, expect, test } from 'vitest';
import {
  ADMIN_SESSION_KINDS,
  newSessionPayload,
  signAdminSession,
  touchedSessionPayload,
  verifyAdminSession,
  verifyAdminSessionForRevocation,
} from './adminSession';

const SECRET = 'k'.repeat(32);
const NOW = Date.UTC(2026, 11, 15, 6, 0, 0);
const OPTIONS = { secret: SECRET, epoch: 0, now: NOW };

function base64url(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64url');
}

async function signRawBody(body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return body + '.' + Buffer.from(signature).toString('base64url');
}

function rawPayload(extra: Record<string, unknown>): Record<string, unknown> {
  return {
    sub: 'rahim',
    role: 'billing',
    iat: NOW,
    exp: NOW + 60_000,
    lastSeen: NOW,
    epoch: 0,
    ...extra,
  };
}

describe('the session kind', () => {
  test('there are exactly two kinds', () => {
    expect([...ADMIN_SESSION_KINDS]).toEqual(['env', 'db']);
  });

  test('a new payload is env unless asked otherwise', () => {
    expect(newSessionPayload({ sub: 'founder', role: 'super_admin', epoch: 0, now: NOW }).kind).toBe('env');
    expect(newSessionPayload({ sub: 'rahim', role: 'billing', epoch: 0, now: NOW, kind: 'db', pwc: 0 }).kind).toBe('db');
  });

  test('a cookie minted BEFORE the field existed still verifies, as env', async () => {
    const token = await signRawBody(base64url(JSON.stringify(rawPayload({}))));

    const verified = await verifyAdminSession(token, OPTIONS);

    expect(verified).toEqual({ ok: true, payload: { ...rawPayload({}), kind: 'env' } });
  });

  test('a db payload survives sign and verify unchanged', async () => {
    const payload = newSessionPayload({ sub: 'rahim', role: 'support', epoch: 0, now: NOW, kind: 'db', pwc: 0 });

    expect(await verifyAdminSession(await signAdminSession(payload, SECRET), OPTIONS))
      .toEqual({ ok: true, payload });
    expect(await verifyAdminSessionForRevocation(await signAdminSession(payload, SECRET), OPTIONS))
      .toEqual({ ok: true, payload });
  });

  test('the refresh keeps the kind and the claim, and moves only lastSeen', () => {
    const payload = newSessionPayload({
      sub: 'rahim', role: 'billing', epoch: 0, now: NOW, kind: 'db', mustChangePassword: true, pwc: 0,
    });

    const refreshed = touchedSessionPayload(payload, NOW + 5_000);

    expect(refreshed).toEqual({ ...payload, lastSeen: NOW + 5_000 });
    expect(refreshed.kind).toBe('db');
    expect(refreshed.mustChangePassword).toBe(true);
  });

  test.each([
    ['an unknown kind', { kind: 'owner' }],
    ['an empty kind', { kind: '' }],
    ['a kind of the wrong type', { kind: 1 }],
    ['a null kind', { kind: null }],
    ['an upper-case kind', { kind: 'DB' }],
  ])('refuses %s, even correctly signed', async (_label, extra) => {
    const token = await signRawBody(base64url(JSON.stringify(rawPayload(extra))));

    expect(await verifyAdminSession(token, OPTIONS)).toEqual({ ok: false, reason: 'malformed' });
  });
});

describe('the must-change claim', () => {
  test('is written only as true, and only on a db session', () => {
    expect(newSessionPayload({
      sub: 'rahim', role: 'billing', epoch: 0, now: NOW, kind: 'db', mustChangePassword: true, pwc: 0,
    }).mustChangePassword).toBe(true);
    expect('mustChangePassword' in newSessionPayload({
      sub: 'rahim', role: 'billing', epoch: 0, now: NOW, kind: 'db', mustChangePassword: false, pwc: 0,
    })).toBe(false);
    // An environment account has no one-time password, so it never carries one.
    expect('mustChangePassword' in newSessionPayload({
      sub: 'founder', role: 'super_admin', epoch: 0, now: NOW, mustChangePassword: true,
    })).toBe(false);
  });

  test('a db session with the claim verifies with it', async () => {
    const payload = newSessionPayload({
      sub: 'rahim', role: 'billing', epoch: 0, now: NOW, kind: 'db', mustChangePassword: true, pwc: 0,
    });

    expect(await verifyAdminSession(await signAdminSession(payload, SECRET), OPTIONS))
      .toEqual({ ok: true, payload });
  });

  test('control: a raw db cookie with the claim and a password mark verifies', async () => {
    const token = await signRawBody(base64url(JSON.stringify(rawPayload({ kind: 'db', pwc: 0, mustChangePassword: true }))));

    expect(await verifyAdminSession(token, OPTIONS)).toMatchObject({ ok: true, payload: { mustChangePassword: true } });
  });

  // Each db cookie below carries a valid password mark, so the claim is the
  // only thing wrong with it.
  test.each([
    ['false', { kind: 'db', pwc: 0, mustChangePassword: false }],
    ['a string', { kind: 'db', pwc: 0, mustChangePassword: 'true' }],
    ['true on an env session', { kind: 'env', mustChangePassword: true }],
    ['true on a cookie with no kind', { mustChangePassword: true }],
  ])('refuses the claim as %s', async (_label, extra) => {
    const token = await signRawBody(base64url(JSON.stringify(rawPayload(extra))));

    expect(await verifyAdminSession(token, OPTIONS)).toEqual({ ok: false, reason: 'malformed' });
  });
});

// S1 (re-review 2026-12-15). A 'db' session is bound to the password it was
// signed in with: its account row's password_changed_at in epoch milliseconds,
// 0 while that was null. The Node gate compares it with the row on every
// request; here, only its shape: REQUIRED on 'db' (fail closed), refused on
// 'env', and never read from anywhere but the cookie's own keys.
describe('the password a panel session was signed in with (pwc)', () => {
  const MARK = Date.UTC(2026, 11, 14, 9, 30, 0);

  test('a new db payload carries the mark it is given; an env payload never does', () => {
    expect(newSessionPayload({ sub: 'rahim', role: 'billing', epoch: 0, now: NOW, kind: 'db', pwc: MARK }).pwc).toBe(MARK);
    expect(newSessionPayload({ sub: 'rahim', role: 'billing', epoch: 0, now: NOW, kind: 'db', pwc: 0 }).pwc).toBe(0);
    expect('pwc' in newSessionPayload({ sub: 'founder', role: 'super_admin', epoch: 0, now: NOW, pwc: MARK })).toBe(false);
  });

  test('a db payload without its mark is never minted: a type error, and a throw if it runs anyway', () => {
    // @ts-expect-error a 'db' session must say which password it was signed in with
    expect(() => newSessionPayload({ sub: 'rahim', role: 'billing', epoch: 0, now: NOW, kind: 'db' }))
      .toThrow(RangeError);
  });

  test.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    'a db payload is never minted with the mark %s',
    (pwc) => {
      expect(() => newSessionPayload({ sub: 'rahim', role: 'billing', epoch: 0, now: NOW, kind: 'db', pwc }))
        .toThrow(RangeError);
    },
  );

  test.each([0, MARK])('a db cookie with the mark %s verifies with it, and a refresh keeps it', async (pwc) => {
    const token = await signRawBody(base64url(JSON.stringify(rawPayload({ kind: 'db', pwc }))));

    const verified = await verifyAdminSession(token, OPTIONS);

    expect(verified).toEqual({ ok: true, payload: { ...rawPayload({}), kind: 'db', pwc } });
    expect(await verifyAdminSessionForRevocation(token, OPTIONS)).toEqual(verified);
    expect(verified.ok && touchedSessionPayload(verified.payload, NOW + 5_000).pwc).toBe(pwc);
  });

  test('a db payload survives sign and verify with its mark', async () => {
    const payload = newSessionPayload({ sub: 'rahim', role: 'support', epoch: 0, now: NOW, kind: 'db', pwc: MARK });

    expect(await verifyAdminSession(await signAdminSession(payload, SECRET), OPTIONS)).toEqual({ ok: true, payload });
  });

  test.each([
    ['a db cookie without it', { kind: 'db' }],
    ['a db cookie with it null', { kind: 'db', pwc: null }],
    ['a db cookie with it as text', { kind: 'db', pwc: '0' }],
    ['a db cookie with it as the text of a time', { kind: 'db', pwc: '2026-12-14T09:30:00.000Z' }],
    ['a db cookie with it true', { kind: 'db', pwc: true }],
    ['a db cookie with it an object', { kind: 'db', pwc: {} }],
    ['a db cookie with it a list', { kind: 'db', pwc: [0] }],
    ['a db cookie with it negative', { kind: 'db', pwc: -1 }],
    ['a db cookie with it not a whole number', { kind: 'db', pwc: 1.5 }],
    ['a db cookie with it past the safe integers', { kind: 'db', pwc: 2 ** 53 }],
    ['a db cookie with it 1e21', { kind: 'db', pwc: 1e21 }],
    ['an env cookie with it', { kind: 'env', pwc: 0 }],
    ['an env cookie with it null', { kind: 'env', pwc: null }],
    ['a cookie with no kind (env) with it', { pwc: MARK }],
  ])('refuses %s, even correctly signed', async (_label, extra) => {
    const token = await signRawBody(base64url(JSON.stringify(rawPayload(extra))));

    expect(await verifyAdminSession(token, OPTIONS)).toEqual({ ok: false, reason: 'malformed' });
    expect(await verifyAdminSessionForRevocation(token, OPTIONS)).toEqual({ ok: false, reason: 'malformed' });
  });

  test('a "__proto__" key carrying a mark is no mark: JSON makes it an own key that names no field', async () => {
    const withProto = (extra: Record<string, unknown>) =>
      JSON.stringify(rawPayload(extra)).replace(/\}$/, ',"__proto__":{"pwc":0}}');

    const panel = await signRawBody(base64url(withProto({ kind: 'db' })));
    const environment = await signRawBody(base64url(withProto({ kind: 'env' })));

    expect(await verifyAdminSession(panel, OPTIONS)).toEqual({ ok: false, reason: 'malformed' });
    // An environment cookie stays one, and gains no mark.
    expect(await verifyAdminSession(environment, OPTIONS)).toEqual({ ok: true, payload: { ...rawPayload({}), kind: 'env' } });
  });

  test('a mark only Object.prototype holds is no mark either: only the cookie\'s own keys count', async () => {
    const panel = await signRawBody(base64url(JSON.stringify(rawPayload({ kind: 'db' }))));
    const environment = await signRawBody(base64url(JSON.stringify(rawPayload({}))));

    Object.defineProperty(Object.prototype, 'pwc', { value: 0, configurable: true, writable: true });
    try {
      expect(await verifyAdminSession(panel, OPTIONS)).toEqual({ ok: false, reason: 'malformed' });
      const verified = await verifyAdminSession(environment, OPTIONS);
      expect(verified.ok).toBe(true);
      expect(verified.ok && Object.hasOwn(verified.payload, 'pwc')).toBe(false);
    } finally {
      delete (Object.prototype as { pwc?: unknown }).pwc;
    }
    expect('pwc' in {}).toBe(false);
  });
});
