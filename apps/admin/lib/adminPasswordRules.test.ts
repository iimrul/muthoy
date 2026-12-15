// Migration 50 (founder 2026-12-15) — a panel account's own new password.

import { describe, expect, test } from 'vitest';
import { createTranslator } from '../i18n/translate';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  PASSWORD_PROBLEMS,
  checkNewPassword,
  isPasswordProblem,
  passwordLength,
  passwordProblemSentence,
} from './adminPasswordRules';

const GOOD = 'river-lamp-copper-71';

function check(overrides: Partial<Parameters<typeof checkNewPassword>[0]> = {}) {
  const input = { username: 'rahim', currentPassword: 'ABCD-EFGH-JKMN-PQRS', newPassword: GOOD, confirmPassword: GOOD, ...overrides };
  return checkNewPassword({ ...input, confirmPassword: overrides.confirmPassword ?? input.newPassword });
}

describe('checkNewPassword', () => {
  test('a good password passes', () => {
    expect(check()).toBeNull();
  });

  test('12 characters is enough, 11 is not', () => {
    expect(check({ newPassword: 'x'.repeat(MIN_PASSWORD_LENGTH) })).toBeNull();
    expect(check({ newPassword: 'x'.repeat(MIN_PASSWORD_LENGTH - 1) })).toBe('too_short');
  });

  test('128 characters is allowed, 129 is not', () => {
    expect(check({ newPassword: 'x'.repeat(MAX_PASSWORD_LENGTH) })).toBeNull();
    expect(check({ newPassword: 'x'.repeat(MAX_PASSWORD_LENGTH + 1) })).toBe('too_long');
  });

  test('length is counted in characters, so a Bengali password is measured as typed', () => {
    const bengali = 'আমারসোনারবাংলাআমি';
    expect(passwordLength(bengali)).toBe(Array.from(bengali).length);
    expect(check({ newPassword: 'ক'.repeat(12) })).toBeNull();
    expect(check({ newPassword: 'ক'.repeat(11) })).toBe('too_short');
  });

  test('it must not contain the username, ignoring case', () => {
    expect(check({ newPassword: 'my-RAHIM-password-9' })).toBe('contains_username');
    expect(check({ newPassword: 'rahimrahimrahim' })).toBe('contains_username');
  });

  test('it must differ from the current password', () => {
    expect(check({ currentPassword: GOOD, newPassword: GOOD })).toBe('same_as_current');
  });

  test('the two new entries must match exactly', () => {
    expect(check({ confirmPassword: GOOD + ' ' })).toBe('mismatch');
    expect(check({ confirmPassword: GOOD.toUpperCase() })).toBe('mismatch');
  });

  test('every problem has its own sentence, in both languages, with Latin digits', () => {
    const english = createTranslator('en');
    const bengali = createTranslator('bn');
    const sentences = new Set<string>();
    for (const problem of PASSWORD_PROBLEMS) {
      expect(isPasswordProblem(problem)).toBe(true);
      sentences.add(passwordProblemSentence(problem, english));
      expect(passwordProblemSentence(problem, bengali)).not.toMatch(/[A-Za-z]{3,}|[০-৯]/);
    }
    expect(sentences.size).toBe(PASSWORD_PROBLEMS.length);
    expect(passwordProblemSentence('too_short', english)).toContain('12');
    expect(isPasswordProblem('wrong_current')).toBe(false);
  });
});
