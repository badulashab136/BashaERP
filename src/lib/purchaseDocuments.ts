import { supabase } from './supabase';

/* ── Purchase Order / Goods-in-Transit / GRN / Purchase Invoice ──────────────
   All four share one wide table (`purchase_documents`, discriminated by
   doc_type) mirroring the sales side's `sales_documents`. This file is a
   thin, typed wrapper so each page can keep working with its own familiar
   field names (poNumber, grnNumber, …) while translating to/from the shared
   row shape underneath. */

export type PurchaseDocType = 'purchase_order' | 'goods_in_transit' | 'grn' | 'purchase_invoice';

export interface PurchaseDocRow {
  id: string;
  company_id: string;
  doc_type: PurchaseDocType;
  doc_number: string;
  status: string;
  original_id: string | null;
  original_number: string | null;
  secondary_id: string | null;
  secondary_number: string | null;
  supplier_name: string;
  supplier_id: string | null;
  supplier_group: string | null;
  supplier_vat: string | null;
  supplier_cr: string | null;
  supplier_address: string | null;
  supplier_contact: string | null;
  supplier_phone: string | null;
  supplier_email: string | null;
  payment_terms: string | null;
  doc_date: string;
  due_date: string | null;
  warehouse_id: string | null;
  buyer_name: string | null;
  received_by: string | null;
  delivery_date: string | null;
  delivery_address: string | null;
  shipping_terms: string | null;
  currency: string | null;
  exchange_rate: number | null;
  reference: string | null;
  supplier_invoice_no: string | null;
  supplier_invoice_date: string | null;
  order_confirmation_date: string | null;
  order_confirmation_ref: string | null;
  loading_date: string | null;
  shipped_date: string | null;
  carrier: string | null;
  tracking_no: string | null;
  expected_arrival_date: string | null;
  actual_arrival_date: string | null;
  lines: unknown[];
  notes: string | null;
  approver_name: string | null;
  approved_on: string | null;
  posted_amount: number;
  created_at: string;
  updated_at: string;
}

const SELECT_COLS = '*';

export async function fetchPurchaseDocuments(companyId: string, docType: PurchaseDocType): Promise<PurchaseDocRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('purchase_documents')
    .select(SELECT_COLS)
    .eq('company_id', companyId)
    .eq('doc_type', docType)
    .order('created_at', { ascending: true });
  if (error) { console.error(`fetchPurchaseDocuments(${docType}):`, error.message); return []; }
  return (data ?? []) as unknown as PurchaseDocRow[];
}

export async function upsertPurchaseDocument(row: Partial<PurchaseDocRow> & { id: string; company_id: string; doc_type: PurchaseDocType; doc_number: string }): Promise<string | null> {
  if (!supabase) return null;
  // created_at/updated_at are `timestamp with time zone not null default now()` in
  // the DB, with a trigger that refreshes updated_at on every UPDATE. The page-side
  // xToRow() builders always pass these as '' (empty string) since they don't track
  // real timestamps themselves — sending '' explicitly overrides the column default
  // and Postgres rejects it ("invalid input syntax for type timestamp with time
  // zone"), which silently failed every single save. Drop them so the DB default
  // and trigger do the right thing instead.
  const { created_at: _createdAt, updated_at: _updatedAt, ...toSave } = row;
  const { error } = await supabase.from('purchase_documents').upsert(toSave);
  if (error) { console.error(`upsertPurchaseDocument(${row.doc_type}):`, error.message); return error.message; }
  return null;
}

export async function deletePurchaseDocument(id: string): Promise<string | null> {
  if (!supabase) return null;
  const { error } = await supabase.from('purchase_documents').delete().eq('id', id);
  if (error) { console.error('deletePurchaseDocument:', error.message); return error.message; }
  return null;
}
