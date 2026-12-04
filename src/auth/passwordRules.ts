export const MIN_PASSWORD_LENGTH = 8;

// Checks the new password typed on the first-sign-in screen. Returns a message to show, or null when it is fine.
export function checkNewPassword(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password !== confirm) {
    return 'The two passwords do not match.';
  }
  return null;
}
