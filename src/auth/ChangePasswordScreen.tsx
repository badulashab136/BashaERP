import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { useCompany } from '../company/CompanyContext';
import { useAuth } from './AuthProvider';
import { checkNewPassword, MIN_PASSWORD_LENGTH } from './passwordRules';

// Shown before the app to a person signing in for the first time with a temporary password.
export function ChangePasswordScreen() {
  const { signOut } = useAuth();
  const { reload } = useCompany();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const problem = checkNewPassword(password, confirm);
    if (problem) {
      setError(problem);
      return;
    }
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }
    setBusy(true);
    const { error: authError } = await supabase.auth.updateUser({ password });
    if (authError) {
      setBusy(false);
      // Show the reason the server gave (for example: too weak, reused, or found in a breach list) so the person can choose another password.
      setError(`Could not change the password: ${authError.message || 'try again.'}`);
      return;
    }
    const { error: rpcError } = await supabase.rpc('finish_password_change');
    setBusy(false);
    if (rpcError) {
      setError('Password changed, but the app could not continue. Reload the page and try again.');
      return;
    }
    // Reloads the memberships, which now carry the cleared flag, so the app opens.
    reload();
  };

  return (
    <div className="signin">
      <form className="signin-card" onSubmit={submit}>
        <h1>Change your password</h1>
        <p className="muted">
          Your administrator gave you a temporary password. Choose your own password to continue. It must be at least{' '}
          {MIN_PASSWORD_LENGTH} characters.
        </p>
        <label>
          New password
          <input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <label>
          Confirm new password
          <input
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save password and continue'}
        </button>
        <button type="button" onClick={() => void signOut()} disabled={busy}>
          Sign out
        </button>
      </form>
    </div>
  );
}
