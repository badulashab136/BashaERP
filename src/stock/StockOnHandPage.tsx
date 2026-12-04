import { useEffect, useMemo, useState } from 'react';
import './StockOnHandPage.css';
import Dropdown from '../components/Dropdown';
import { useCompany } from '../company/CompanyContext';
import { fetchStockMovements, type StockMovementRow } from '../lib/stockMovements';
import { fetchPurchaseDocuments } from '../lib/purchaseDocuments';
import type { StockLedgerEntry } from './StockItemPage';
import { canSeeStockCost } from '../lib/permissions';

/* ─── Shared-store reference data this module reads (read-only) ───
   Stock on hand = opening stock recorded on the Stock Item master (godown-wise)
   + everything posted to the real `stock_movements` ledger (Phase E): GRN
   receipts, Delivery Note issues, and restocked Credit Note returns. Movements
   are posted automatically, once each, by Postgres triggers the moment a
   document is saved as Approved — so only Approved documents move stock here
   (Draft/Pending Approval no longer do, unlike the old client-side estimate). */

interface GodownRef { warehouse: string; qty: number; }
interface StockItemRef {
  id: string; nameEn: string; skuCode: string; baseUom: string;
  reorderLevel: number; stdCost: number; godowns: GodownRef[];
  stockLedgerEntries: StockLedgerEntry[];
}
interface GRNLineRef { itemId: string; receivedQty: number; price: number; }
interface WarehouseRef { id: string; nameEn: string; active: boolean; }
interface GITLineRef { itemId: string; inTransitQty: number; }
interface GITRef { status: string; warehouseId: string; lines: GITLineRef[]; }

const ITEM_STORAGE = 'tallyprime_ksa_stock_items_v2';
const WH_STORAGE = 'ksa_erp_warehouses_v1';
const GIT_STORAGE = 'ksa_erp_goods_in_transit_v1';
// Shipments still on the way — shown for visibility only. Once "Arrived" the
// goods are either already in a GRN (counted as Received, via the ledger) or
// about to be, so they drop out of this count rather than double-counting.
const COUNTED_GIT_STATUSES = ['Order Confirmed', 'Loaded', 'In Transit'];

function normalizeWh(s: string): string {
  return (s || '').toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
}

function loadStockItemRefs(): StockItemRef[] {
  try {
    const raw = localStorage.getItem(ITEM_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.map((it: any) => ({
          id: it.id, nameEn: it.nameEn, skuCode: it.skuCode, baseUom: it.baseUom,
          reorderLevel: it.reorderLevel || 0, stdCost: it.stdCost || 0,
          godowns: Array.isArray(it.godowns) ? it.godowns.map((g: any) => ({ warehouse: g.warehouse || '', qty: Number(g.qty) || 0 })) : [],
          stockLedgerEntries: Array.isArray(it.stockLedgerEntries) ? it.stockLedgerEntries : [],
        }));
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
      if (Array.isArray(data)) return data.filter((w: any) => w.active !== false).map((w: any) => ({ id: w.id, nameEn: w.nameEn, active: w.active !== false }));
    }
  } catch {}
  return [];
}

function loadGITs(): GITRef[] {
  try {
    const raw = localStorage.getItem(GIT_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return data;
    }
  } catch {}
  return [];
}

function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

interface Row {
  id: string; nameEn: string; skuCode: string; baseUom: string; reorderLevel: number; stdCost: number; avgCost: number;
  opening: number; received: number; delivered: number; returned: number; adjusted: number; inTransit: number; onHand: number;
}

export default function StockOnHandPage() {
  const { company: activeCompany } = useCompany();
  const companyId = activeCompany?.companyId ?? null;
  const myRole = activeCompany?.role ?? null;
  const showCost = canSeeStockCost(myRole);
  const [items] = useState<StockItemRef[]>(loadStockItemRefs);
  const [warehouses] = useState<WarehouseRef[]>(loadWarehouseRefs);
  const [movements, setMovements] = useState<StockMovementRow[]>([]);
  const [gits] = useState<GITRef[]>(loadGITs);
  const [grnLines, setGrnLines] = useState<GRNLineRef[]>([]);
  const [search, setSearch] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('All warehouses');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  useEffect(() => {
    if (!companyId) return;
    fetchStockMovements(companyId).then(setMovements);
    // Live weighted-average cost is computed from every Approved GRN's actual
    // received qty × price — the real purchase history — rather than relying
    // on the flat, manually-typed Std Cost on the item master.
    fetchPurchaseDocuments(companyId, 'grn').then(rows => {
      const lines = rows
        .filter(r => r.status === 'Approved')
        .flatMap(r => (r.lines as GRNLineRef[]).filter(l => l.itemId && l.receivedQty > 0));
      setGrnLines(lines);
    });
  }, [companyId]);

  const warehouseIdByName = useMemo(() => {
    const m = new Map<string, string>();
    warehouses.forEach(w => m.set(w.id, w.nameEn));
    return m;
  }, [warehouses]);

  const selectedWhNorm = warehouseFilter === 'All warehouses' ? null : normalizeWh(warehouseFilter);

  const movementsInScope = useMemo(() => {
    return movements.filter(m => !selectedWhNorm || normalizeWh(warehouseIdByName.get(m.warehouse_id || '') || '') === selectedWhNorm);
  }, [movements, selectedWhNorm, warehouseIdByName]);

  const rows: Row[] = useMemo(() => {
    return items.map(it => {
      const opening = it.godowns
        .filter(g => !selectedWhNorm || normalizeWh(g.warehouse) === selectedWhNorm)
        .reduce((s, g) => s + g.qty, 0);
      const itemMovements = movementsInScope.filter(m => m.item_id === it.id);
      const received = itemMovements
        .filter(m => m.movement_type === 'purchase_receipt')
        .reduce((s, m) => s + m.qty, 0);
      const delivered = itemMovements
        .filter(m => m.movement_type === 'sales_delivery')
        .reduce((s, m) => s - m.qty, 0); // stored negative; shown as a positive "Delivered" total
      const returned = itemMovements
        .filter(m => m.movement_type === 'sales_return')
        .reduce((s, m) => s + m.qty, 0);
      // Manual Adjustments and warehouse Transfers (Stock Adjustments screen) —
      // signed, so a transfer's out/in pair nets to zero across all warehouses.
      const adjusted = it.stockLedgerEntries
        .filter(e => !selectedWhNorm || normalizeWh(warehouseIdByName.get(e.warehouseId) || '') === selectedWhNorm)
        .reduce((s, e) => s + e.qtyDelta, 0);
      // Informational only — shipments still in transit never add to onHand below.
      const inTransit = gits
        .filter(g => COUNTED_GIT_STATUSES.includes(g.status))
        .filter(g => !selectedWhNorm || normalizeWh(warehouseIdByName.get(g.warehouseId) || '') === selectedWhNorm)
        .reduce((s, g) => s + g.lines.filter(l => l.itemId === it.id).reduce((ls, l) => ls + (l.inTransitQty || 0), 0), 0);
      const itemGrnLines = grnLines.filter(l => l.itemId === it.id);
      const grnQty = itemGrnLines.reduce((s, l) => s + l.receivedQty, 0);
      const grnValue = itemGrnLines.reduce((s, l) => s + l.receivedQty * l.price, 0);
      const avgCost = grnQty > 0 ? grnValue / grnQty : it.stdCost; // no purchase history yet — fall back to Std Cost
      return {
        id: it.id, nameEn: it.nameEn, skuCode: it.skuCode, baseUom: it.baseUom,
        reorderLevel: it.reorderLevel, stdCost: it.stdCost, avgCost,
        opening, received, delivered, returned, adjusted, inTransit,
        onHand: opening + received - delivered + returned + adjusted,
      };
    });
  }, [items, movementsInScope, gits, grnLines, selectedWhNorm, warehouseIdByName]);

  const filtered = rows.filter(r => {
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      if (!r.nameEn.toLowerCase().includes(q) && !r.skuCode.toLowerCase().includes(q)) return false;
    }
    if (lowStockOnly && !(r.reorderLevel > 0 && r.onHand <= r.reorderLevel)) return false;
    return true;
  });

  const totalQty = filtered.reduce((s, r) => s + r.onHand, 0);
  const totalValue = filtered.reduce((s, r) => s + r.onHand * r.avgCost, 0);
  const lowStockCount = rows.filter(r => r.reorderLevel > 0 && r.onHand <= r.reorderLevel).length;

  const warehouseOptions = ['All warehouses', ...warehouses.map(w => w.nameEn)];

  return (
    <div className="soh-page">
      <div className="soh-header">
        <div>
          <div className="soh-title">Stock on hand</div>
          <div className="soh-subtitle">المخزون المتاح · opening stock (per item master) plus GRN receipts and restocked Credit Notes, minus Delivery Note dispatches, to date — "In Transit" is shown for visibility only and is not part of On hand</div>
        </div>
      </div>

      <div className="soh-summary-row">
        <div className="soh-summary-card">
          <div className="soh-summary-label">Items shown</div>
          <div className="soh-summary-value">{filtered.length}</div>
        </div>
        <div className="soh-summary-card">
          <div className="soh-summary-label">Total quantity on hand</div>
          <div className="soh-summary-value">{money(totalQty)}</div>
        </div>
        {showCost && (
          <div className="soh-summary-card">
            <div className="soh-summary-label">Stock value (avg. cost)</div>
            <div className="soh-summary-value">SAR {money(totalValue)}</div>
          </div>
        )}
        <div className={`soh-summary-card ${lowStockCount > 0 ? 'soh-summary-warning' : ''}`}>
          <div className="soh-summary-label">Below reorder level</div>
          <div className="soh-summary-value">{lowStockCount}</div>
        </div>
      </div>

      <div className="minimal-card soh-card">
        <div className="soh-card-header">
          <i className="fa-solid fa-sliders" />
          <span>Filters</span>
          <span className="soh-card-header-hint">Opening stock + GRN receipts + CN restocks − DN deliveries, as of now</span>
        </div>

        <div className="soh-toolbar">
          <input
            className="soh-search"
            placeholder="Search by item name or code…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <Dropdown value={warehouseFilter} onChange={setWarehouseFilter} options={warehouseOptions} style={{ width: 220 }} />
          <label className="soh-checkbox">
            <input type="checkbox" checked={lowStockOnly} onChange={e => setLowStockOnly(e.target.checked)} />
            Low stock only
          </label>
        </div>

        <div className="soh-table-wrap">
          <table className="soh-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Code</th>
                <th>Unit</th>
                {showCost && <th className="soh-num">Opening</th>}
                {showCost && <th className="soh-num">Received (GRN)</th>}
                {showCost && <th className="soh-num">Delivered (DN)</th>}
                {showCost && <th className="soh-num">Returned (CN)</th>}
                {showCost && <th className="soh-num">Adjusted</th>}
                {showCost && <th className="soh-num soh-intransit-col">In Transit</th>}
                <th className="soh-num">On hand</th>
                <th className="soh-num">Reorder level</th>
                {showCost && <th className="soh-num">Avg. cost</th>}
                {showCost && <th className="soh-num">Value (SAR)</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map(r => {
                const low = r.reorderLevel > 0 && r.onHand <= r.reorderLevel;
                return (
                  <tr key={r.id} className={low ? 'soh-row-low' : ''}>
                    <td>{r.nameEn}</td>
                    <td className="soh-mono">{r.skuCode}</td>
                    <td>{r.baseUom}</td>
                    {showCost && <td className="soh-num">{money(r.opening)}</td>}
                    {showCost && <td className="soh-num">{money(r.received)}</td>}
                    {showCost && <td className="soh-num">{money(r.delivered)}</td>}
                    {showCost && <td className="soh-num">{money(r.returned)}</td>}
                    {showCost && <td className={`soh-num${r.adjusted < 0 ? ' soh-adj-neg' : r.adjusted > 0 ? ' soh-adj-pos' : ''}`}>{r.adjusted ? `${r.adjusted > 0 ? '+' : ''}${money(r.adjusted)}` : '—'}</td>}
                    {showCost && <td className="soh-num soh-intransit-col">{r.inTransit ? money(r.inTransit) : '—'}</td>}
                    <td className="soh-num soh-onhand">
                      {money(r.onHand)}
                      {low && <span className="soh-low-badge">Low</span>}
                    </td>
                    <td className="soh-num">{r.reorderLevel ? money(r.reorderLevel) : '—'}</td>
                    {showCost && <td className="soh-num">{money(r.avgCost)}</td>}
                    {showCost && <td className="soh-num">{money(r.onHand * r.avgCost)}</td>}
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr><td colSpan={showCost ? 13 : 5} className="soh-empty-row">No stock items match this filter.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
