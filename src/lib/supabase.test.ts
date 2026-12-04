import { describe, expect, it } from 'vitest';
import { createSupabase } from './supabase';

describe('supabase client', () => {
  it('creates a client for a given address and key', () => {
    const client = createSupabase('https://example.supabase.co', 'sb_publishable_test');
    expect(client).toBeTruthy();
    expect(typeof client.from).toBe('function');
  });
});
