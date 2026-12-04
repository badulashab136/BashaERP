import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// The client reads its address and public key from the environment. Nothing secret is stored here.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export function isSupabaseConfigured(): boolean {
  return Boolean(url && key);
}

export function createSupabase(address: string, publicKey: string): SupabaseClient {
  return createClient(address, publicKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
}

// The app's client. Null when the environment is not set, so the app can say so instead of failing.
export const supabase: SupabaseClient | null = isSupabaseConfigured() ? createSupabase(url as string, key as string) : null;
