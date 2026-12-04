import { supabase } from './supabase';

/* Thin typed wrapper around the real `stock_movements` table (Phase E). Rows
   are created automatically by Postgres triggers (post_grn_stock,
   post_delivery_note_stock, post_credit_note_stock) the moment a GRN,
   Delivery Note, or restock-flagged Credit Note line is saved with
   status = 'Approved' — this file never inserts a movement, only reads them.
   This is the real, perpetual ledger: qty is signed (+ in, − out), one row
   per document line, keyed so a document can never post twice. */
export interface StockMovementRow {
  id: string;
  company_id: string;
  item_id: string;
  warehouse_id: string | null;
  qty: number;
  movement_type: 'purchase_receipt' | 'sales_delivery' | 'sales_return';
  doc_type: string;
  doc_id: string;
  doc_number: string | null;
  movement_date: string;
  created_at: string;
}

export async function fetchStockMovements(companyId: string): Promise<StockMovementRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('stock_movements')
    .select('*')
    .eq('company_id', companyId)
    .order('movement_date', { ascending: true });
  if (error) { console.error('fetchStockMovements:', error.message); return []; }
  return (data ?? []) as unknown as StockMovementRow[];
}
