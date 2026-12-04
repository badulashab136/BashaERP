import { supabase } from './supabase';

/* Thin typed wrapper around the real `dispatches` table (Phase C). Rows are
   created automatically by the `create_dispatch_from_delivery_note` Postgres
   trigger the moment a Delivery Note's status is synced as 'Approved' — this
   file never inserts a new dispatch, only reads and updates existing ones. */
export interface DispatchRow {
  id: string;
  company_id: string;
  dispatch_number: string;
  status: string;
  delivery_note_id: string;
  delivery_note_number: string;
  sales_invoice_number: string | null;
  customer_name: string | null;
  customer_address: string | null;
  customer_phone: string | null;
  warehouse_id: string | null;
  dispatch_date: string;
  promised_date: string | null;
  last_location: string | null;
  driver_id: string | null;
  driver_name: string | null;
  vehicle_no: string | null;
  assigned_at: string | null;
  loaded_at: string | null;
  on_the_way_at: string | null;
  delivered_at: string | null;
  rejected_at: string | null;
  lines: unknown[];
  notes_log: unknown[];
  created_at: string;
  updated_at: string;
}

export async function fetchDispatches(companyId: string): Promise<DispatchRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('dispatches')
    .select('*')
    .eq('company_id', companyId)
    .order('created_at', { ascending: true });
  if (error) { console.error('fetchDispatches:', error.message); return []; }
  return (data ?? []) as unknown as DispatchRow[];
}

export async function updateDispatch(id: string, patch: Partial<DispatchRow>): Promise<string | null> {
  if (!supabase) return null;
  const { error } = await supabase.from('dispatches').update(patch).eq('id', id);
  if (error) { console.error('updateDispatch:', error.message); return error.message; }
  return null;
}

/** Subscribes to realtime INSERT/UPDATE on `dispatches` for a company. Returns an unsubscribe function. */
export function subscribeDispatches(companyId: string, onChange: (row: DispatchRow) => void): () => void {
  if (!supabase) return () => {};
  const channel = supabase
    .channel(`dispatches-company-${companyId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'dispatches', filter: `company_id=eq.${companyId}` },
      (payload) => { if (payload.new) onChange(payload.new as DispatchRow); },
    )
    .subscribe();
  return () => { supabase!.removeChannel(channel); };
}
