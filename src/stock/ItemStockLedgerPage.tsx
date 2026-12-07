import { useEffect, useMemo, useState } from 'react';
import './ItemStockLedgerPage.css';
import SearchableDropdown from '../components/SearchableDropdown';
import { useCompany } from '../company/CompanyContext';
import { fetchStockMovements, type StockMovementRow } from '../lib/stockMovements';
import type { StockLedgerEntry } from './StockItemPage';

/* ─── Item Stock Ledger — one item's full movement history: every GRN
   receipt, Delivery Note dispatch, restocked Credit Note return, and manual
   Stock Adjustment / Transfer that touched it, in date order with a running
   balance. Read-only, computed from the same `stock_movements` ledger and
   stockLedgerEntries that Stock on Hand already reads — no schema change,
   no new storage, just a different, item-scoped view of data that already
   exists. ─── */

const ITEM_STORAGE = 'tallyprime_ksa_stock_items_v2';
const WH_STORAGE = 'ksa_erp_warehouses_v1';

interface GodownRef { warehouse: string; qty: number; }
interface StockItemRef {
  id: string; nameEn: string; skuCode: string; baseUom: string;
  godowns: GodownRef[]; stockLedgerEntries: StockLedgerEntry[];
}
function loadStockItemRefs(): StockItemRef[] {
  try {
    const raw = localStorage.getItem(ITEM_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.map((it: any) => ({
          id: it.id, nameEn: it.nameEn, skuCode: it.skuCode, baseUom: it.baseUom,
          godowns: Array.isArray(it.godowns) ? it.godowns.map((g: any) => ({ warehouse: g.warehouse || '', qty: Number(g.qty) || 0 })) : [],
          stockLedgerEntries: Array.isArray(it.stockLedgerEntries) ? it.stockLedgerEntries : [],
        }));
      }
    }
  } catch {}
  return [];
}

interface WarehouseRef { id: string; nameEn: string; }
function loadWarehouseRefs(): WarehouseRef[] {
  try {
    const raw = localStorage.getItem(WH_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return data.map((w: any) => ({ id: w.id, nameEn: w.nameEn }));
    }
  } catch {}
  return [];
}

interface LedgerRow {
  date: string; // '' for the opening row, sorted first
  label: string;
  docNumber: string;
  qty: number; // signed
  balance: number;
}

function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

const MOVEMENT_LABELS: Record<string, string> = {
  purchase_receipt: 'GRN Receipt',
  sales_delivery: 'Delivery Note',
  sales_return: 'Credit Note (Return)',
};
const LEDGER_LABELS: Record<StockLedgerEntry['type'], string> = {
  adjustment: 'Stock Adjustment',
  transfer_out: 'Transfer Out',
  transfer_in: 'Transfer In',
};

export default function ItemStockLedgerPage() {
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;

  const [items] = useState<StockItemRef[]>(loadStockItemRefs);
  const [warehouses] = useState<WarehouseRef[]>(loadWarehouseRefs);
  const [movements, setMovements] = useState<StockMovementRow[]>([]);
  const [itemId, setItemId] = useState('');

  useEffect(() => {
    if (!companyId) return;
    fetchStockMovements(companyId).then(setMovements);
  }, [companyId]);

  const item = items.find(it => it.id === itemId) || null;

  const warehouseNameById = useMemo(() => {
    const m = new Map<string, string>();
    warehouses.forEach(w => m.set(w.id, w.nameEn));
    return m;
  }, [warehouses]);

  const rows: LedgerRow[] = useMemo(() => {
    if (!item) return [];
    const opening = item.godowns.reduce((s, g) => s + g.qty, 0);
    const out: Omit<LedgerRow, 'balance'>[] = [
      { date: '', label: 'Opening stock', docNumber: '—', qty: opening },
    ];

    movements
      .filter(m => m.item_id === item.id)
      .forEach(m => out.push({
        date: m.movement_date,
        label: MOVEMENT_LABELS[m.movement_type] || m.movement_type,
        docNumber: m.doc_number || '—',
        qty: m.qty,
      }));

    item.stockLedgerEntries.forEach(e => out.push({
      date: e.date,
      label: `${LEDGER_LABELS[e.type]}${warehouseNameById.get(e.warehouseId) ? ` · ${warehouseNameById.get(e.warehouseId)}` : ''}`,
      docNumber: e.reason || '—',
      qty: e.qtyDelta,
    }));

    out.sort((a, b) => (a.date || '0000-00-00').localeCompare(b.date || '0000-00-00'));

    let running = 0;
    return out.map(r => {
      running += r.qty;
      return { ...r, balance: running };
    });
  }, [item, movements, warehouseNameById]);

  return (
    <div className="isl-page">
      <div className="isl-header">
        <div>
          <div className="isl-title">Item stock ledger</div>
          <div className="isl-subtitle">دفتر حركة الصنف · Every receipt, dispatch, return and adjustment for one item, in date order, with a running balance</div>
        </div>
      </div>

      <div className="minimal-card isl-card">
        <div className="isl-picker">
          <label className="isl-picker-label">Stock item</label>
          <SearchableDropdown
            options={items.map(it => `${it.nameEn} (${it.skuCode})`)}
            getMeta={opt => {
              const it = items.find(x => `${x.nameEn} (${x.skuCode})` === opt);
              if (!it) return undefined;
              const stockQty = it.godowns.reduce((s, g) => s + g.qty, 0);
              return { sublabel: `Unit: ${it.baseUom || '—'} · Stock: ${stockQty.toLocaleString()} ${it.baseUom || ''}`.trim() };
            }}
            value={item ? `${item.nameEn} (${item.skuCode})` : ''}
            onChange={(v) => {
              const found = items.find(it => `${it.nameEn} (${it.skuCode})` === v);
              setItemId(found?.id || '');
            }}
            placeholder="Search by item name or code…"
          />
        </div>

        {item && (
          <div className="isl-table-wrap">
            <table className="isl-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Reference</th>
                  <th className="isl-num">Qty</th>
                  <th className="isl-num">Balance</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td>{r.date || '—'}</td>
                    <td>{r.label}</td>
                    <td className="isl-mono">{r.docNumber}</td>
                    <td className={`isl-num ${r.qty < 0 ? 'isl-neg' : r.qty > 0 ? 'isl-pos' : ''}`}>
                      {r.qty > 0 ? '+' : ''}{money(r.qty)} {item.baseUom}
                    </td>
                    <td className="isl-num isl-balance">{money(r.balance)} {item.baseUom}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!item && <p className="isl-hint">Pick a stock item above to see its full movement history.</p>}
      </div>
    </div>
  );
}
