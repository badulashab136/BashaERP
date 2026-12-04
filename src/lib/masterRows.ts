import { supabase } from './supabase';

/* ── Generic JSONB-backed master data (customers, suppliers, and their small
   helper lookups) — see the `master_rows` table. One row per record; the
   record's own shape lives in `data`. A `code` column (optional) lets a
   collection have a unique human code per company, e.g. an account code. ──
   Every call is company-scoped and silently does nothing when Supabase isn't
   configured, so pages keep working (against their local cache) in dev/demo
   contexts where no backend is wired up. */

export interface MasterRow<T> { id: string; code: string | null; data: T; updatedAt: string }

/** Result of a master-rows fetch: `error` is null on success (including a
   genuinely empty collection) and set to a message when the fetch itself
   failed — e.g. an expired session, a network blip, or an RLS/policy
   problem. Callers should surface `error` to the person rather than silently
   treating a failed fetch the same as "no records yet": those are very
   different situations and look identical if only `rows` is checked. */
export interface MasterRowsResult<T> { rows: MasterRow<T>[]; error: string | null }

export async function fetchMasterRows<T>(companyId: string, collection: string): Promise<MasterRowsResult<T>> {
  if (!supabase) return { rows: [], error: null };
  const { data, error } = await supabase
    .from('master_rows')
    .select('id, code, data, updated_at')
    .eq('company_id', companyId)
    .eq('collection', collection);
  if (error) {
    console.error(`fetchMasterRows(${collection}):`, error.message);
    return { rows: [], error: error.message };
  }
  const rows = (data ?? []).map((r: { id: string; code: string | null; data: T; updated_at: string }) => ({
    id: r.id, code: r.code, data: r.data, updatedAt: r.updated_at,
  }));
  return { rows, error: null };
}

export async function upsertMasterRow<T>(companyId: string, collection: string, id: string, code: string | null, data: T): Promise<string | null> {
  if (!supabase) return null;
  const { error } = await supabase.from('master_rows').upsert({ id, company_id: companyId, collection, code: code || null, data });
  if (error) { console.error(`upsertMasterRow(${collection}):`, error.message); return error.message; }
  return null;
}

/** Merges `patch` into an existing master row's `data` without needing the
   caller to hold (or risk overwriting) the record's other fields — reads the
   row fresh, shallow-merges, writes it back. Used for small, targeted updates
   (e.g. a credit limit change or a note appended) from pages that only know
   about one or two fields of a much larger record. */
export async function patchMasterRowData<T extends object>(companyId: string, collection: string, id: string, patch: Partial<T>): Promise<string | null> {
  if (!supabase) return null;
  const { data, error: selErr } = await supabase
    .from('master_rows')
    .select('data')
    .eq('id', id)
    .eq('company_id', companyId)
    .eq('collection', collection)
    .maybeSingle();
  if (selErr) { console.error(`patchMasterRowData(${collection}) select:`, selErr.message); return selErr.message; }
  const merged = { ...(data?.data as object || {}), ...patch };
  const { error } = await supabase
    .from('master_rows')
    .update({ data: merged })
    .eq('id', id)
    .eq('company_id', companyId)
    .eq('collection', collection);
  if (error) { console.error(`patchMasterRowData(${collection}) update:`, error.message); return error.message; }
  return null;
}

/** Prepends `entry` to the array stored at `field` inside a master row's
   `data`, without the caller needing to hold the row's other fields (or even
   that array) — reads the row fresh, prepends, writes it back in one round
   trip. Used for small running logs kept inside a record (e.g. a credit limit
   change appended to a customer's history) from pages that only know about
   one field of a much larger record. */
export async function appendToMasterRowArray(companyId: string, collection: string, id: string, field: string, entry: unknown): Promise<string | null> {
  if (!supabase) return null;
  const { data, error: selErr } = await supabase
    .from('master_rows')
    .select('data')
    .eq('id', id)
    .eq('company_id', companyId)
    .eq('collection', collection)
    .maybeSingle();
  if (selErr) { console.error(`appendToMasterRowArray(${collection}) select:`, selErr.message); return selErr.message; }
  const current = (data?.data as Record<string, unknown>) || {};
  const existingArray = Array.isArray(current[field]) ? (current[field] as unknown[]) : [];
  const merged = { ...current, [field]: [entry, ...existingArray] };
  const { error } = await supabase
    .from('master_rows')
    .update({ data: merged })
    .eq('id', id)
    .eq('company_id', companyId)
    .eq('collection', collection);
  if (error) { console.error(`appendToMasterRowArray(${collection}) update:`, error.message); return error.message; }
  return null;
}

export async function deleteMasterRow(id: string): Promise<string | null> {
  if (!supabase) return null;
  const { error } = await supabase.from('master_rows').delete().eq('id', id);
  if (error) { console.error('deleteMasterRow:', error.message); return error.message; }
  return null;
}

export function newRowId(): string {
  // A real UUID, since master_rows.id is a uuid column referenced by other tables later.
  return crypto.randomUUID();
}
