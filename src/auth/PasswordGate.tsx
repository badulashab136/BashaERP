import type { ReactNode } from 'react';
import { useCompany } from '../company/CompanyContext';
import { ChangePasswordScreen } from './ChangePasswordScreen';

// Sits above the company gate: a person with a temporary password sets their own before anything else opens.
export function PasswordGate({ children }: { children: ReactNode }) {
  const { loading, mustChangePassword } = useCompany();
  if (loading) return <p className="empty">Loading…</p>;
  if (mustChangePassword) return <ChangePasswordScreen />;
  return <>{children}</>;
}
