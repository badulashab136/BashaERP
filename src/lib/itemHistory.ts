import { fetchStockMovements } from './stockMovements';

/* ─── Item History popup — data layer ───
   "By warehouse" reads the real, perpetual stock ledger (`stock_movements`,
   populated by Postgres triggers only when a GRN/Delivery Note/Credit Note
   is Approved) plus each item's opening balance from Stock Item Master, so
   it agrees with what's actually confirmed in the warehouse right now —
   not a re-derivation that also counts Draft/Pending documents the way
   Stock Position's forward-looking view does.

   "Sales history" / "Purchase history" read straight from the Sales
   Invoice / GRN documents themselves, since price and the counterparty
   name live there, not in the stock ledger. */

const ITEM_STORAGE = 'tallyprime_ksa_stock_items_v2';
const WH_STORAGE = 'ksa_erp_warehouses_v1';
const SI_STORAGE = 'ksa_erp_sales_invoices_v1';
const GRN_STORAGE = 'ksa_erp_grns_v1';

interface GodownRef { warehouse: string; qty: number; }
interface WarehouseRef { id: string; nameEn: string; active: boolean; }

function normalizeWh(s: string): string {
  return (s || '').toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
}

function loadItemGodowns(itemId: string): GodownRef[] {
  try {
    const raw = localStorage.getItem(ITEM_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        const item = data.find((it: any) => it.id === itemId);
        if (item && Array.isArray(item.godowns)) {
          return item.godowns.map((g: any) => ({ warehouse: g.warehouse || '', qty: Number(g.qty) || 0 }));
        }
      }
    }
  } catch {}
  return [];
}

function loadWarehouseRefs(): WarehouseRef[] {
  try {
    const raw = localStorage.getItem(WH_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.filter((w: any) => w.active !== false).map((w: any) => ({ id: w.id, nameEn: w.nameEn, active: true }));
      }
    }
  } catch {}
  return [];
}

export interface WarehouseStockRow { warehouseName: string; qty: number; }
export interface ItemStockResult { rows: WarehouseStockRow[]; total: number; reorderLevel: number; }

export function loadItemReorderLevel(itemId: string): number {
  try {
    const raw = localStorage.getItem(ITEM_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        const item = data.find((it: any) => it.id === itemId);
        return item?.reorderLevel || 0;
      }
    }
  } catch {}
  return 0;
}

/** Current stock on hand for one item, split by warehouse. */
export async function fetchItemStockByWarehouse(companyId: string | null, itemId: string): Promise<ItemStockResult> {
  const warehouses = loadWarehouseRefs();
  const godowns = loadItemGodowns(itemId);
  const movements = companyId ? await fetchStockMovements(companyId) : [];
  const itemMovements = movements.filter(m => m.item_id === itemId);

  const byWarehouseId = new Map<string, number>();
  warehouses.forEach(w => byWarehouseId.set(w.id, 0));

  const nameToId = new Map<string, string>();
  warehouses.forEach(w => nameToId.set(normalizeWh(w.nameEn), w.id));
  godowns.forEach(g => {
    const id = nameToId.get(normalizeWh(g.warehouse));
    if (id) byWarehouseId.set(id, (byWarehouseId.get(id) || 0) + g.qty);
  });

  itemMovements.forEach(m => {
    if (!m.warehouse_id) return;
    byWarehouseId.set(m.warehouse_id, (byWarehouseId.get(m.warehouse_id) || 0) + m.qty);
  });

  const rows = warehouses
    .map(w => ({ warehouseName: w.nameEn, qty: byWarehouseId.get(w.id) || 0 }))
    .filter(r => r.qty !== 0);
  const total = rows.reduce((s, r) => s + r.qty, 0);
  return { rows, total, reorderLevel: loadItemReorderLevel(itemId) };
}

export interface SalesHistoryRow { date: string; customerName: string; qty: number; price: number; }
export interface PurchaseHistoryRow { date: string; supplierName: string; qty: number; price: number; }
export interface HistoryResult<T> { rows: T[]; totalCount: number; }

export function loadSalesHistory(itemId: string, limit = 10): HistoryResult<SalesHistoryRow> {
  try {
    const raw = localStorage.getItem(SI_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        const rows: SalesHistoryRow[] = [];
        data.forEach((si: any) => {
          if (si.status === 'Cancelled' || si.status === 'Rejected') return;
          (si.lines || []).forEach((l: any) => {
            if (l.itemId === itemId && (l.qty || 0) > 0) {
              rows.push({ date: si.invoiceDate || '', customerName: si.customerName || '', qty: l.qty || 0, price: l.price || 0 });
            }
          });
        });
        rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
        return { rows: rows.slice(0, limit), totalCount: rows.length };
      }
    }
  } catch {}
  return { rows: [], totalCount: 0 };
}

export function loadPurchaseHistory(itemId: string, limit = 10): HistoryResult<PurchaseHistoryRow> {
  try {
    const raw = localStorage.getItem(GRN_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        const rows: PurchaseHistoryRow[] = [];
        data.forEach((g: any) => {
          if (g.status === 'Cancelled' || g.status === 'Rejected') return;
          (g.lines || []).forEach((l: any) => {
            if (l.itemId === itemId && (l.receivedQty || 0) > 0) {
              rows.push({ date: g.grnDate || '', supplierName: g.supplierName || '', qty: l.receivedQty || 0, price: l.price || 0 });
            }
          });
        });
        rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
        return { rows: rows.slice(0, limit), totalCount: rows.length };
      }
    }
  } catch {}
  return { rows: [], totalCount: 0 };
}
