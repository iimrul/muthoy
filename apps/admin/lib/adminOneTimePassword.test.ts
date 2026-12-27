// Migration 50 (founder 2026-12-15) — the one-time password generator.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';

const cryptoSpy = vi.hoisted(() => ({ randomIntCalls: [] as unknown[][] }));
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return {
    ...actual,
    randomInt: (...args: unknown[]) => {
      cryptoSpy.randomIntCalls.push(args);
      return (actual.randomInt as (min: number, max: number) => number)(args[0] as number, args[1] as number);
    },
  };
});

const {
  ONE_TIME_PASSWORD_ALPHABET,
  ONE_TIME_PASSWORD_LENGTH,
  PASSWORD_SALT_BYTES,
  generateOneTimePassword,
  newPasswordCredential,
} = await import('./adminOneTimePassword');
const { derivePasswordHash, PBKDF2_ITERATIONS } = await import('./adminLogin');

const SHAPE = /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/;

describe('the alphabet', () => {
  test('has no look-alikes: no 0, O, 1, l, I (and no L)', () => {
    for (const lookAlike of ['0', 'O', '1', 'l', 'I', 'L']) {
      expect(ONE_TIME_PASSWORD_ALPHABET).not.toContain(lookAlike);
    }
  });

  test('is 31 distinct symbols, letters and digits only', () => {
    expect(new Set(ONE_TIME_PASSWORD_ALPHABET).size).toBe(ONE_TIME_PASSWORD_ALPHABET.length);
    expect(ONE_TIME_PASSWORD_ALPHABET).toHaveLength(31);
    expect(ONE_TIME_PASSWORD_ALPHABET).toMatch(/^[A-Z2-9]+$/);
  });
});

describe('generateOneTimePassword', () => {
  test('is 16 characters from the alphabet, in four groups of four', () => {
    for (let run = 0; run < 50; run += 1) {
      const password = generateOneTimePassword();
      expect(password).toMatch(SHAPE);
      const characters = password.replaceAll('-', '');
      expect(characters).toHaveLength(ONE_TIME_PASSWORD_LENGTH);
      for (const character of characters) expect(ONE_TIME_PASSWORD_ALPHABET).toContain(character);
    }
  });

  test('maps each pick straight onto the alphabet', () => {
    const picks = [...Array(16).keys()];

    expect(generateOneTimePassword(() => picks.shift() ?? 0)).toBe('ABCD-EFGH-JKMN-PQRS');
  });

  test('draws every character from node:crypto randomInt, over the whole alphabet', () => {
    cryptoSpy.randomIntCalls.length = 0;

    generateOneTimePassword();

    expect(cryptoSpy.randomIntCalls).toEqual(Array(16).fill([0, ONE_TIME_PASSWORD_ALPHABET.length]));
  });

  test('the source code uses the CSPRNG and never Math.random', () => {
    const source = readFileSync(join(import.meta.dirname, 'adminOneTimePassword.ts'), 'utf8');

    expect(source).toMatch(/import \{ randomBytes, randomInt \} from 'node:crypto';/);
    expect(source).not.toContain('Math.random');
  });

  test('is not repeated, and reaches every symbol', () => {
    const passwords = new Set<string>();
    const seen = new Set<string>();
    for (let run = 0; run < 400; run += 1) {
      const password = generateOneTimePassword();
      passwords.add(password);
      for (const character of password.replaceAll('-', '')) seen.add(character);
    }

    expect(passwords.size).toBe(400);
    expect(seen.size).toBe(ONE_TIME_PASSWORD_ALPHABET.length);
  });

  test.each([[-1], [31], [1.5], [Number.NaN]])('refuses a source that answers %s', (bad) => {
    expect(() => generateOneTimePassword(() => bad)).toThrow(/out of range/);
  });
});

describe('newPasswordCredential', () => {
  test('a fresh 16-byte salt each time, and the hash of that password under it', () => {
    const first = newPasswordCredential('ABCD-EFGH-JKMN-PQRS', { derive: (password, salt) => salt + ':' + password.length });
    const second = newPasswordCredential('ABCD-EFGH-JKMN-PQRS', { derive: (password, salt) => salt + ':' + password.length });

    expect(first.passwordSalt).toMatch(new RegExp('^[0-9a-f]{' + PASSWORD_SALT_BYTES * 2 + '}$'));
    expect(second.passwordSalt).not.toBe(first.passwordSalt);
    expect(first.passwordHash).toBe(first.passwordSalt + ':19');
  });

  test('by default it is the panel KDF at 600,000 iterations, so sign-in can verify it', () => {
    const credential = newPasswordCredential('a long private passphrase');

    expect(PBKDF2_ITERATIONS).toBe(600_000);
    expect(credential.passwordHash).toBe(derivePasswordHash('a long private passphrase', credential.passwordSalt));
    expect(credential.passwordHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(credential)).not.toContain('passphrase');
  }, 30_000);
});
