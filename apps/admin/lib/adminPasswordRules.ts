// Migration 50 (founder 2026-12-15) — the rules a panel account's own new
// password must meet. Pure: no password is stored, logged or returned here.
//
// Length is counted in characters as a person sees them (code points), so a
// Bengali password is measured the way it is typed. The upper bound also bounds
// the work the KDF is asked to do.

import type { Translate } from '../i18n/translate';

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

export type PasswordProblem =
  | 'too_short'
  | 'too_long'
  | 'contains_username'
  | 'same_as_current'
  | 'mismatch';

export const PASSWORD_PROBLEMS: readonly PasswordProblem[] = [
  'too_short',
  'too_long',
  'contains_username',
  'same_as_current',
  'mismatch',
];

export function isPasswordProblem(value: unknown): value is PasswordProblem {
  return typeof value === 'string' && (PASSWORD_PROBLEMS as readonly string[]).includes(value);
}

export function passwordLength(value: string): number {
  return Array.from(value).length;
}

export interface NewPasswordInput {
  username: string;
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

/**
 * The first rule the new password breaks, or null when it meets them all:
 * 12 to 128 characters, not containing the username (ignoring case), not the
 * current password, and typed the same way twice.
 */
export function checkNewPassword(input: NewPasswordInput): PasswordProblem | null {
  const length = passwordLength(input.newPassword);
  if (length < MIN_PASSWORD_LENGTH) return 'too_short';
  if (length > MAX_PASSWORD_LENGTH) return 'too_long';
  const username = input.username.toLowerCase();
  if (username.length > 0 && input.newPassword.toLowerCase().includes(username)) return 'contains_username';
  if (input.newPassword === input.currentPassword) return 'same_as_current';
  if (input.newPassword !== input.confirmPassword) return 'mismatch';
  return null;
}

/** The sentence for one broken rule, in the reader's language. */
export function passwordProblemSentence(problem: PasswordProblem, t: Translate): string {
  switch (problem) {
    case 'too_short':
      return t('The new password must be at least {count} characters long.', { count: MIN_PASSWORD_LENGTH });
    case 'too_long':
      return t('The new password can be at most {count} characters long.', { count: MAX_PASSWORD_LENGTH });
    case 'contains_username':
      return t('The new password must not contain your username.');
    case 'same_as_current':
      return t('The new password must be different from your current one.');
    case 'mismatch':
      return t('The two new passwords are not the same.');
    default:
      return t('Something went wrong');
  }
}
