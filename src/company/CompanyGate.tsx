import { useState, type FormEvent, type ReactNode } from 'react';
import { useCompany } from './CompanyContext';
import { useAuth } from '../auth/AuthProvider';
import { companyFormError, type Membership } from './companyChoice';

// Shows the app only once a company is open. Otherwise: a loading note, a retry, the create form, or the picker.
export function CompanyGate({ children }: { children: ReactNode }) {
  const { loading, loadError, memberships, choice, reload } = useCompany();
  const { signOut } = useAuth();
  if (loading) return <p className="empty">Loading companies…</p>;
  if (loadError) {
    return (
      <div className="signin">
        <div className="signin-card">
          <p className="error" role="alert">
            {loadError}
          </p>
          <button type="button" className="primary" onClick={reload}>
            Try again
          </button>
          <button type="button" className="secondary" style={{ marginTop: '0.5rem' }} onClick={async () => { await signOut(); window.location.reload(); }}>
            Sign out and try again
          </button>
        </div>
      </div>
    );
  }
  if (choice.kind === 'none') return <CreateCompany />;
  if (choice.kind === 'pick') return <PickCompany memberships={memberships} />;
  return <>{children}</>;
}

// First company for a new user. Base currency is SAR (the database default).
export function CreateCompany() {
  const { createCompany } = useCompany();
  const [name, setName] = useState('');
  const [vatNumber, setVatNumber] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const problem = companyFormError(name, vatNumber);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    const message = await createCompany(name, vatNumber);
    setBusy(false);
    if (message) setError(message);
  };

  return (
    <div className="signin">
      <form className="signin-card" onSubmit={submit}>
        <h1>Create your company</h1>
        <p className="muted">You will be its administrator. Base currency is Saudi riyal (SAR).</p>
        <label>
          Company name
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          VAT number
          <input
            inputMode="numeric"
            maxLength={15}
            placeholder="15 digits, optional"
            value={vatNumber}
            onChange={(e) => setVatNumber(e.target.value)}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Creating…' : 'Create company'}
        </button>
      </form>
    </div>
  );
}

// Shown when the user belongs to several companies and none is remembered.
export function PickCompany({ memberships }: { memberships: Membership[] }) {
  const { selectCompany } = useCompany();
  return (
    <div className="signin">
      <div className="signin-card">
        <h1>Choose a company</h1>
        <ul className="master-list">
          {memberships.map((m) => (
            <li key={m.companyId}>
              <button type="button" onClick={() => selectCompany(m.companyId)}>
                {m.name}
              </button>{' '}
              <span className="muted">{m.role}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
