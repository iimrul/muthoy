import 'server-only';

// Migration 50 (founder 2026-12-15) — the one-time password a new or reset
// panel account starts with, and the salt and hash every panel password is
// stored as.
//
// GENERATED ON THE SERVER with node:crypto's randomInt, which is uniform (no
// modulo bias): 16 characters from an alphabet with no look-alikes (no 0, O,
// 1, l or I, and no L either), shown as four groups of four, ABCD-EFGH-JKMN-PQRS.
// 31 symbols, 16 picks: about 79 bits, for a password that is used once and
// must be replaced at the first sign-in. The person types exactly what is
// shown, dashes included, and that exact text is what is hashed.
//
// THE PASSWORD IS NEVER KEPT. It is hashed here with the panel's one KDF
// (lib/adminLogin.ts, 600,000 iterations) and a fresh 16-byte salt, handed back
// to the request that asked for it, and shown once. Nothing here logs, audits
// or stores it.

import { randomBytes, randomInt } from 'node:crypto';
import { derivePasswordHash } from './adminLogin';

export const ONE_TIME_PASSWORD_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ONE_TIME_PASSWORD_LENGTH = 16;
export const ONE_TIME_PASSWORD_GROUP = 4;
/** The width lib/adminIdentity.ts and the table both require: 16 bytes, 32 hex. */
export const PASSWORD_SALT_BYTES = 16;

/** A uniform index in [0, size). The default is the operating system's CSPRNG. */
export type RandomIndex = (size: number) => number;

const cryptoIndex: RandomIndex = (size) => randomInt(0, size);

export function generateOneTimePassword(randomIndex: RandomIndex = cryptoIndex): string {
  const size = ONE_TIME_PASSWORD_ALPHABET.length;
  let characters = '';
  for (let position = 0; position < ONE_TIME_PASSWORD_LENGTH; position += 1) {
    const pick = randomIndex(size);
    // A source that answers outside the alphabet is broken; a password with a
    // hole in it must never be issued.
    if (!Number.isInteger(pick) || pick < 0 || pick >= size) {
      throw new Error('The one-time password source answered out of range');
    }
    characters += ONE_TIME_PASSWORD_ALPHABET[pick];
  }
  const groups: string[] = [];
  for (let start = 0; start < characters.length; start += ONE_TIME_PASSWORD_GROUP) {
    groups.push(characters.slice(start, start + ONE_TIME_PASSWORD_GROUP));
  }
  return groups.join('-');
}

export interface PasswordCredential {
  passwordSalt: string;
  passwordHash: string;
}

export interface CredentialDeps {
  /** Injected in tests, which need not pay 600,000 iterations each. */
  derive?: (password: string, saltHex: string) => string;
  salt?: () => string;
}

/** A fresh salt and the hash of `password` under it. The password is not kept. */
export function newPasswordCredential(password: string, deps: CredentialDeps = {}): PasswordCredential {
  const passwordSalt = (deps.salt ?? (() => randomBytes(PASSWORD_SALT_BYTES).toString('hex')))();
  return { passwordSalt, passwordHash: (deps.derive ?? derivePasswordHash)(password, passwordSalt) };
}
