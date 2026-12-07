import { useMemo, useState } from 'react';
import './StockPositionPage.css';
import Dropdown from '../components/Dropdown';

/* ─── Stock Position — a focused view of where each item stands:
   Closing Stock (same formula as Stock on Hand), In Transit (shipments on
   the way), Back Order (supplier orders still outstanding with nothing
   moving on them yet), and a simple Total of the three. ─── */

interface GodownRef { warehouse: string; qty: number; }
interface StockItemRef {
  id: string; nameEn: string; skuCode: string; baseUom: string;
  reorderLevel: number; stdCost: number; godowns: GodownRef[];
}
interface WarehouseRef { id: string; nameEn: string; active: boolean; }
interface GRNLineRef { itemId: string; receivedQty: number; }
interface GRNRef { status: string; warehouseId: string; poId: string; lines: GRNLineRef[]; }
interface DNLineRef { itemId: string; deliveredQty: number; }
interface DNRef { id: string; status: string; warehouseId: string; lines: DNLineRef[]; }
interface DispatchRef { dnId: string; status: string; }
interface CNLineRef { itemId: string; qty: number; restock: boolean; }
interface CNRef { status: string; warehouseId: string; lines: CNLineRef[]; }
// poId is optional here: a shipment can now consolidate several orders, so the
// order reference lives per line (l.poId) rather than on the shipment header;
// older shipments saved before that still carry it at the top level below.
interface GITLineRef { itemId: string; inTransitQty: number; poId?: string; }
interface GITRef { status: string; poId?: string; warehouseId: string; lines: GITLineRef[]; }
interface POLineRef { itemId: string; qty: number; }
interface PORef { id: string; status: string; warehouseId: string; lines: POLineRef[]; }

const ITEM_STORAGE = 'tallyprime_ksa_stock_items_v2';
const WH_STORAGE = 'ksa_erp_warehouses_v1';
const GRN_STORAGE = 'ksa_erp_grns_v1';
const DN_STORAGE = 'ksa_erp_delivery_notes_v1';
const CN_STORAGE = 'ksa_erp_credit_notes_v1';
const GIT_STORAGE = 'ksa_erp_goods_in_transit_v1';
const PO_STORAGE = 'ksa_erp_purchase_orders_v1';
const DISPATCH_STORAGE = 'ksa_erp_dispatches_v1';

// Same conventions as Stock on Hand, kept identical so the two reports never disagree.
const COUNTED_GRN_STATUSES = ['Draft', 'Pending Approval', 'Approved'];
const COUNTED_DN_STATUSES = ['Draft', 'Pending Approval', 'Approved'];
const COUNTED_CN_STATUSES = ['Draft', 'Pending Approval', 'Approved'];
const COUNTED_GIT_STATUSES = ['Order Confirmed', 'Loaded', 'In Transit'];
// POs this report still owes delivery on
const OUTSTANDING_PO_STATUSES = ['Approved', 'Received'];
// A GIT shipment still counts against the PO's outstanding balance unless it was cancelled —
// once a shipment exists for a line, that quantity is "moving" and drops out of Back Order.
const ACTIVE_GIT_STATUSES = ['Order Confirmed', 'Loaded', 'In Transit', 'Arrived'];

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

function loadGRNs(): GRNRef[] {
  try {
    const raw = localStorage.getItem(GRN_STORAGE);
    if (raw) { const data = JSON.parse(raw); if (Array.isArray(data)) return data; }
  } catch {}
  return [];
}
function loadDNs(): DNRef[] {
  try {
    const raw = localStorage.getItem(DN_STORAGE);
    if (raw) { const data = JSON.parse(raw); if (Array.isArray(data)) return data; }
  } catch {}
  return [];
}
function loadCNs(): CNRef[] {
  try {
    const raw = localStorage.getItem(CN_STORAGE);
    if (raw) { const data = JSON.parse(raw); if (Array.isArray(data)) return data; }
  } catch {}
  return [];
}
function loadGITs(): GITRef[] {
  try {
    const raw = localStorage.getItem(GIT_STORAGE);
    if (raw) { const data = JSON.parse(raw); if (Array.isArray(data)) return data; }
  } catch {}
  return [];
}
function loadPOs(): PORef[] {
  try {
    const raw = localStorage.getItem(PO_STORAGE);
    if (raw) { const data = JSON.parse(raw); if (Array.isArray(data)) return data; }
  } catch {}
  return [];
}
function loadDispatches(): DispatchRef[] {
  try {
    const raw = localStorage.getItem(DISPATCH_STORAGE);
    if (raw) { const data = JSON.parse(raw); if (Array.isArray(data)) return data; }
  } catch {}
  return [];
}

function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

interface Row {
  id: string; nameEn: string; skuCode: string; baseUom: string; reorderLevel: number; stdCost: number;
  closingStock: number; inTransit: number; backOrder: number; total: number;
}

export default function StockPositionPage() {
  const [items] = useState<StockItemRef[]>(loadStockItemRefs);
  const [warehouses] = useState<WarehouseRef[]>(loadWarehouseRefs);
  const [grns] = useState<GRNRef[]>(loadGRNs);
  const [dns] = useState<DNRef[]>(loadDNs);
  const [cns] = useState<CNRef[]>(loadCNs);
  const [gits] = useState<GITRef[]>(loadGITs);
  const [pos] = useState<PORef[]>(loadPOs);
  const [dispatches] = useState<DispatchRef[]>(loadDispatches);
  const rejectedDnIds = useMemo(() => new Set(dispatches.filter(d => d.status === 'Rejected').map(d => d.dnId)), [dispatches]);
  const [search, setSearch] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('All warehouses');
  const [backOrderOnly, setBackOrderOnly] = useState(false);

  const warehouseIdByName = useMemo(() => {
    const m = new Map<string, string>();
    warehouses.forEach(w => m.set(w.id, w.nameEn));
    return m;
  }, [warehouses]);

  const selectedWhNorm = warehouseFilter === 'All warehouses' ? null : normalizeWh(warehouseFilter);

  const rows: Row[] = useMemo(() => {
    return items.map(it => {
      const opening = it.godowns
        .filter(g => !selectedWhNorm || normalizeWh(g.warehouse) === selectedWhNorm)
        .reduce((s, g) => s + g.qty, 0);
      const received = grns
        .filter(g => COUNTED_GRN_STATUSES.includes(g.status))
        .filter(g => !selectedWhNorm || normalizeWh(warehouseIdByName.get(g.warehouseId) || '') === selectedWhNorm)
        .reduce((s, g) => s + g.lines.filter(l => l.itemId === it.id).reduce((ls, l) => ls + (l.receivedQty || 0), 0), 0);
      const delivered = dns
        .filter(d => COUNTED_DN_STATUSES.includes(d.status) && !rejectedDnIds.has(d.id))
        .filter(d => !selectedWhNorm || normalizeWh(warehouseIdByName.get(d.warehouseId) || '') === selectedWhNorm)
        .reduce((s, d) => s + d.lines.filter(l => l.itemId === it.id).reduce((ls, l) => ls + (l.deliveredQty || 0), 0), 0);
      const returned = cns
        .filter(c => COUNTED_CN_STATUSES.includes(c.status))
        .filter(c => !selectedWhNorm || normalizeWh(warehouseIdByName.get(c.warehouseId) || '') === selectedWhNorm)
        .reduce((s, c) => s + c.lines.filter(l => l.itemId === it.id && l.restock).reduce((ls, l) => ls + (l.qty || 0), 0), 0);
      const closingStock = opening + received - delivered + returned;

      const inTransit = gits
        .filter(g => COUNTED_GIT_STATUSES.includes(g.status))
        .filter(g => !selectedWhNorm || normalizeWh(warehouseIdByName.get(g.warehouseId) || '') === selectedWhNorm)
        .reduce((s, g) => s + g.lines.filter(l => l.itemId === it.id).reduce((ls, l) => ls + (l.inTransitQty || 0), 0), 0);

      // Back order: PO quantity still owed once GRN receipts and any active (non-cancelled)
      // shipment against the same PO are both accounted for. If a shipment already covers
      // it, it's "In Transit", not "Back Order" — the two columns don't double-count.
      const backOrder = pos
        .filter(p => OUTSTANDING_PO_STATUSES.includes(p.status))
        .filter(p => !selectedWhNorm || normalizeWh(warehouseIdByName.get(p.warehouseId) || '') === selectedWhNorm)
        .reduce((sum, p) => {
          const orderedQty = p.lines.filter(l => l.itemId === it.id).reduce((s, l) => s + (l.qty || 0), 0);
          if (!orderedQty) return sum;
          const receivedForPO = grns
            .filter(g => g.status !== 'Cancelled' && g.status !== 'Rejected' && g.poId === p.id)
            .reduce((s, g) => s + g.lines.filter(l => l.itemId === it.id).reduce((ls, l) => ls + (l.receivedQty || 0), 0), 0);
          const shippedForPO = gits
            .filter(g => ACTIVE_GIT_STATUSES.includes(g.status))
            .reduce((s, g) => s + g.lines.filter(l => (l.poId || g.poId) === p.id && l.itemId === it.id).reduce((ls, l) => ls + (l.inTransitQty || 0), 0), 0);
          return sum + Math.max(0, orderedQty - receivedForPO - shippedForPO);
        }, 0);

      return {
        id: it.id, nameEn: it.nameEn, skuCode: it.skuCode, baseUom: it.baseUom,
        reorderLevel: it.reorderLevel, stdCost: it.stdCost,
        closingStock, inTransit, backOrder, total: closingStock + inTransit + backOrder,
      };
    });
  }, [items, grns, dns, cns, gits, pos, rejectedDnIds, selectedWhNorm, warehouseIdByName]);

  const filtered = rows.filter(r => {
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      if (!r.nameEn.toLowerCase().includes(q) && !r.skuCode.toLowerCase().includes(q)) return false;
    }
    if (backOrderOnly && !(r.backOrder > 0)) return false;
    return true;
  });

  const totalClosing = filtered.reduce((s, r) => s + r.closingStock, 0);
  const totalInTransit = filtered.reduce((s, r) => s + r.inTransit, 0);
  const totalBackOrder = filtered.reduce((s, r) => s + r.backOrder, 0);
  const totalValue = filtered.reduce((s, r) => s + r.closingStock * r.stdCost, 0);
  const backOrderCount = rows.filter(r => r.backOrder > 0).length;

  const warehouseOptions = ['All warehouses', ...warehouses.map(w => w.nameEn)];

  return (
    <div className="sps-page">
      <div className="sps-header">
        <div>
          <div className="sps-title">Stock Position</div>
          <div className="sps-subtitle">وضع المخزون · Closing Stock, In Transit and Back Order side by side, per item</div>
        </div>
      </div>

      <div className="sps-summary-row">
        <div className="sps-summary-card">
          <div className="sps-summary-label">Items shown</div>
          <div className="sps-summary-value">{filtered.length}</div>
        </div>
        <div className="sps-summary-card">
          <div className="sps-summary-label">Total closing stock</div>
          <div className="sps-summary-value">{money(totalClosing)}</div>
        </div>
        <div className="sps-summary-card">
          <div className="sps-summary-label">Total in transit</div>
          <div className="sps-summary-value">{money(totalInTransit)}</div>
        </div>
        <div className={`sps-summary-card ${totalBackOrder > 0 ? 'sps-summary-warning' : ''}`}>
          <div className="sps-summary-label">Total back order</div>
          <div className="sps-summary-value">{money(totalBackOrder)}</div>
        </div>
        <div className={`sps-summary-card ${backOrderCount > 0 ? 'sps-summary-warning' : ''}`}>
          <div className="sps-summary-label">Items on back order</div>
          <div className="sps-summary-value">{backOrderCount}</div>
        </div>
        <div className="sps-summary-card">
          <div className="sps-summary-label">Closing stock value (std. cost)</div>
          <div className="sps-summary-value">SAR {money(totalValue)}</div>
        </div>
      </div>

      <div className="minimal-card sps-card">
        <div className="sps-card-header">
          <i className="fa-solid fa-sliders" />
          <span>Filters</span>
          <span className="sps-card-header-hint">Back Order = approved PO qty not yet received and with no shipment moving on it</span>
        </div>

        <div className="sps-toolbar">
          <input
            className="sps-search"
            placeholder="Search by item name or code…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <Dropdown value={warehouseFilter} onChange={setWarehouseFilter} options={warehouseOptions} style={{ width: 220 }} />
          <label className="sps-checkbox">
            <input type="checkbox" checked={backOrderOnly} onChange={e => setBackOrderOnly(e.target.checked)} />
            Back order only
          </label>
        </div>

        <div className="sps-table-wrap">
          <table className="sps-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Code</th>
                <th>Unit</th>
                <th className="sps-num">Closing Stock</th>
                <th className="sps-num sps-intransit-col">In Transit</th>
                <th className="sps-num sps-backorder-col">Back Order</th>
                <th className="sps-num sps-total-col">Total</th>
                <th className="sps-num">Value (SAR)</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(r => {
                const hasBackOrder = r.backOrder > 0;
                return (
                  <tr key={r.id} className={hasBackOrder ? 'sps-row-backorder' : ''}>
                    <td>{r.nameEn}</td>
                    <td className="sps-mono">{r.skuCode}</td>
                    <td>{r.baseUom}</td>
                    <td className="sps-num sps-closing">{money(r.closingStock)}</td>
                    <td className="sps-num sps-intransit-col">{r.inTransit ? money(r.inTransit) : '—'}</td>
                    <td className="sps-num sps-backorder-col">
                      {r.backOrder ? money(r.backOrder) : '—'}
                      {hasBackOrder && <span className="sps-backorder-badge">Back order</span>}
                    </td>
                    <td className="sps-num sps-total-col">{money(r.total)}</td>
                    <td className="sps-num">{money(r.closingStock * r.stdCost)}</td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr><td colSpan={8} className="sps-empty-row">No stock items match this filter.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
