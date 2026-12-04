import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

// Who is signed in. The session comes from Supabase and is kept in the browser between visits.
interface AuthState {
  configured: boolean;
  loading: boolean;
  session: Session | null;
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));

  useEffect(() => {
    if (!supabase) return;
    let active = true;

    const DEV_EMAIL = import.meta.env.VITE_DEV_EMAIL;
    const DEV_PASSWORD = import.meta.env.VITE_DEV_PASSWORD;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      if (!data.session && DEV_EMAIL && DEV_PASSWORD) {
        // Auto-login in dev when VITE_DEV_EMAIL / VITE_DEV_PASSWORD are set
        const { data: signInData } = await supabase!.auth.signInWithPassword({
          email: DEV_EMAIL,
          password: DEV_PASSWORD,
        });
        if (active) {
          setSession(signInData.session);
          setLoading(false);
        }
      } else {
        setSession(data.session);
        setLoading(false);
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      configured: Boolean(supabase),
      loading,
      session,
      signIn: async (email, password) => {
        if (!supabase) return 'Supabase is not configured.';
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        return error ? authMessage(error.message) : null;
      },
      signOut: async () => {
        await supabase?.auth.signOut();
      },
    }),
    [loading, session],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

// Turns the server's sign-in error into a short message the user can act on.
export function authMessage(raw: string): string {
  const text = raw.toLowerCase();
  if (text.includes('invalid login')) return 'Email or password is not correct.';
  if (text.includes('email not confirmed')) return 'Confirm your email first, then sign in.';
  if (text.includes('network') || text.includes('fetch')) return 'Cannot reach the server. Check your connection.';
  return 'Could not sign in. Try again.';
}
