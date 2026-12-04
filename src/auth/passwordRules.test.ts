import { describe, expect, it } from 'vitest';
import { checkNewPassword, MIN_PASSWORD_LENGTH } from './passwordRules';

describe('checkNewPassword', () => {
  it('accepts a password of the minimum length that matches the confirmation', () => {
    const pw = 'a'.repeat(MIN_PASSWORD_LENGTH);
    expect(checkNewPassword(pw, pw)).toBeNull();
  });

  it('refuses a password shorter than the minimum', () => {
    expect(checkNewPassword('short1!', 'short1!')).toBe('Use at least 8 characters.');
  });

  it('refuses when the confirmation does not match', () => {
    expect(checkNewPassword('longenough1', 'longenough2')).toBe('The two passwords do not match.');
  });

  it('checks length before matching', () => {
    expect(checkNewPassword('abc', 'xyz')).toBe('Use at least 8 characters.');
  });
});
