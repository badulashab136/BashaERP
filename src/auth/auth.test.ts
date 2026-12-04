import { describe, expect, it } from 'vitest';
import { authMessage } from './AuthProvider';

describe('authMessage', () => {
  it('explains a wrong email or password', () => {
    expect(authMessage('Invalid login credentials')).toBe('Email or password is not correct.');
  });

  it('asks for email confirmation when it is pending', () => {
    expect(authMessage('Email not confirmed')).toBe('Confirm your email first, then sign in.');
  });

  it('falls back to a generic message', () => {
    expect(authMessage('something odd')).toBe('Could not sign in. Try again.');
  });
});
