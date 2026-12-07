import { supabase } from './supabase';

/* Thin typed wrapper around the real `drivers` table (Phase C). */
export interface DriverRow {
  id: string;
  company_id: string;
  name: string;
  phone: string | null;
  vehicle_no: string | null;
  license_no: string | null;
  active: boolean;
  created_at: string;
}

export async function fetchDrivers(companyId: string): Promise<DriverRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('drivers')
    .select('*')
    .eq('company_id', companyId)
    .order('created_at', { ascending: true });
  if (error) { console.error('fetchDrivers:', error.message); return []; }
  return (data ?? []) as unknown as DriverRow[];
}

export async function upsertDriver(row: Partial<DriverRow> & { id: string; company_id: string; name: string }): Promise<string | null> {
  if (!supabase) return null;
  // created_at is `timestamp with time zone not null default now()` in the DB.
  // driverToRow() always passes it as '' since it doesn't track a real timestamp
  // itself — sending '' explicitly overrides the column default and Postgres
  // rejects it, which silently failed every save. Drop it so the DB default applies.
  const { created_at: _createdAt, ...toSave } = row;
  const { error } = await supabase.from('drivers').upsert(toSave);
  if (error) { console.error('upsertDriver:', error.message); return error.message; }
  return null;
}

export async function deleteDriver(id: string): Promise<string | null> {
  if (!supabase) return null;
  const { error } = await supabase.from('drivers').delete().eq('id', id);
  if (error) { console.error('deleteDriver:', error.message); return error.message; }
  return null;
}
