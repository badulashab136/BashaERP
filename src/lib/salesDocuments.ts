import { supabase } from './supabase';

/* ── Sales Order / Delivery Note / Sales Invoice / Credit Note ──────────────
   All four share one wide table (`sales_documents`, discriminated by doc_type)
   since they share nearly the same shape (customer snapshot, warehouse, lines,
   approval, posted_amount). This file is a thin, typed wrapper so each page
   can keep working with its own familiar field names (soNumber, dnNumber, …)
   while translating to/from the shared row shape underneath. */

export type DocType = 'sales_order' | 'delivery_note' | 'sales_invoice' | 'credit_note';

export interface SalesDocRow {
  id: string;
  company_id: string;
  doc_type: DocType;
  doc_number: string;
  status: string;
  original_id: string | null;
  original_number: string | null;
  secondary_id: string | null;
  secondary_number: string | null;
  customer_name: string;
  customer_id: string | null;
  customer_segment: string | null;
  customer_vat: string | null;
  customer_cr: string | null;
  customer_address: string | null;
  customer_contact: string | null;
  customer_phone: string | null;
  customer_email: string | null;
  payment_terms: string | null;
  customer_credit_limit: number | null;
  customer_balance: number | null;
  doc_date: string;
  due_date: string | null;
  delivery_date: string | null;
  delivery_address: string | null;
  shipping_terms: string | null;
  currency: string | null;
  reference: string | null;
  warehouse_id: string | null;
  delivered_by: string | null;
  reason: string | null;
  lines: unknown[];
  notes: string | null;
  approver_name: string | null;
  approved_on: string | null;
  posted_amount: number;
  created_at: string;
  updated_at: string;
}

const SELECT_COLS = '*';

export async function fetchSalesDocuments(companyId: string, docType: DocType): Promise<SalesDocRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('sales_documents')
    .select(SELECT_COLS)
    .eq('company_id', companyId)
    .eq('doc_type', docType)
    .order('created_at', { ascending: true });
  if (error) { console.error(`fetchSalesDocuments(${docType}):`, error.message); return []; }
  return (data ?? []) as unknown as SalesDocRow[];
}

export async function upsertSalesDocument(row: Partial<SalesDocRow> & { id: string; company_id: string; doc_type: DocType; doc_number: string }): Promise<string | null> {
  if (!supabase) return null;
  // created_at/updated_at are `timestamp with time zone not null default now()` in
  // the DB. The page-side xToRow() builders always pass these as '' since they
  // don't track real timestamps themselves — sending '' explicitly overrides the
  // column default and Postgres rejects it ("invalid input syntax for type
  // timestamp with time zone"), which silently failed every single save. Drop them
  // so the DB default (and its updated_at trigger) do the right thing instead.
  const { created_at: _createdAt, updated_at: _updatedAt, ...toSave } = row;
  const { error } = await supabase.from('sales_documents').upsert(toSave);
  if (error) { console.error(`upsertSalesDocument(${row.doc_type}):`, error.message); return error.message; }
  return null;
}

export async function deleteSalesDocument(id: string): Promise<string | null> {
  if (!supabase) return null;
  const { error } = await supabase.from('sales_documents').delete().eq('id', id);
  if (error) { console.error('deleteSalesDocument:', error.message); return error.message; }
  return null;
}
