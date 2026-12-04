import type { ReactNode } from 'react';
import { useAuth } from './AuthProvider';
import { SignIn } from './SignIn';

// Shows the app only to a signed-in user. Everyone else sees the sign-in page.
export function RequireAuth({ children }: { children: ReactNode }) {
  const { loading, session } = useAuth();
  if (loading) return <p className="empty">Loading…</p>;
  if (!session) return <SignIn />;
  return <>{children}</>;
}
