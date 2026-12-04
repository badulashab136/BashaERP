import { useEffect, useMemo, useState } from 'react';
import './CycleCountPage.css';
import Dropdown from '../components/Dropdown';
import { useCompany } from '../company/CompanyContext';
import { loadApprovalRulesCache } from '../company/CompanyProfilePage';
import { fetchMasterRows, appendToMasterRowArray } from '../lib/masterRows';
import { fetchStockMovements, type StockMovementRow } from '../lib/stockMovements';
import { nextDocumentNumber } from '../lib/numbering';
import type { StockLedgerEntry } from './StockItemPage';
import { ErrorBanner } from '../shared/ui';

/* ─── Physical Stock Count / Cycle Count — pick one warehouse, enter the
   counted qty against each item, see the variance against the system qty for
   that warehouse, then post every non-zero variance in one action. Each
   variance is posted as an ordinary 'adjustment' entry inside the item's own
   stockLedgerEntries array (same jsonb-array pattern Stock Adjustments and
   Stock Transfer use — no schema change), tagged with a shared countId/
   docNumber so the whole session shows as one row in history below, and
   immediately reflected in Stock on Hand since that screen reads the same
   array. ─── */

interface GodownRef { warehouse: string; qty: number; }
interface StockItemRef {
  id: string; nameEn: string; skuCode: string; baseUom: string;
  godowns: GodownRef[]; stockLedgerEntries: StockLedgerEntry[];
}
interface WarehouseRef { id: string; nameEn: string; active: boolean; }

const ITEM_STORAGE = 'tallyprime_ksa_stock_items_v2';
const WH_STORAGE = 'ksa_erp_warehouses_v1';

function loadItemRefs(): StockItemRef[] {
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
function saveItemsToCache(update: (list: any[]) => any[]) {
  try {
    const raw = localStorage.getItem(ITEM_STORAGE);
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return;
    localStorage.setItem(ITEM_STORAGE, JSON.stringify(update(list)));
  } catch {}
}
function loadWarehouseRefs(): WarehouseRef[] {
  try {
    const raw = localStorage.getItem(WH_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return data.filter((w: any) => w.active !== false);
    }
  } catch {}
  return [];
}
function loadApproverNames(): string[] {
  return loadApprovalRulesCache().approvers;
}
function normalizeWh(s: string): string {
  return (s || '').toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
}
function uid() { return crypto.randomUUID(); }
function today() { return new Date().toISOString().slice(0, 10); }
function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 }); }

interface CountRow {
  id: string; nameEn: string; skuCode: string; baseUom: string; systemQty: number;
}
interface HistorySession {
  countId: string; docNumber: string; date: string; approverName: string; warehouseId: string;
  itemCount: number; netQty: number; createdAt: string;
}

export default function CycleCountPage() {
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;
  const [items, setItems] = useState<StockItemRef[]>(loadItemRefs);
  const [warehouses] = useState<WarehouseRef[]>(loadWarehouseRefs);
  const [approverNames] = useState<string[]>(loadApproverNames);
  const [movements, setMovements] = useState<StockMovementRow[]>([]);
  const [dbIds, setDbIds] = useState<Record<string, string>>({});
  const [toast, setToast] = useState('');

  const [warehouseId, setWarehouseId] = useState('');
  const [search, setSearch] = useState('');
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [approverName, setApproverName] = useState('');
  const [date, setDate] = useState(today);
  const [saving, setSaving] = useState(false);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const { rows, error } = await fetchMasterRows<{ id: string }>(companyId, 'stockItems');
      if (!active) return;
      if (error) { setLoadError(`Could not refresh stock items from the server — showing your last saved data. (${error})`); return; }
      setLoadError(null);
      if (rows.length === 0) return;
      setDbIds(Object.fromEntries(rows.map(r => [r.code || r.data.id, r.id])));
    })();
    fetchStockMovements(companyId).then(m => { if (active) setMovements(m); });
    return () => { active = false; };
  }, [companyId, reloadKey]);

  const warehouseNameById = useMemo(() => {
    const m = new Map<string, string>();
    warehouses.forEach(w => m.set(w.id, w.nameEn));
    return m;
  }, [warehouses]);

  const selectedWhNorm = warehouseId ? normalizeWh(warehouseNameById.get(warehouseId) || '') : null;

  // Same system-qty formula as Stock on Hand (opening + GRN receipts − DN
  // deliveries + CN returns + prior adjustments/transfers), scoped to the one
  // warehouse being counted.
  const rows: CountRow[] = useMemo(() => {
    if (!warehouseId || !selectedWhNorm) return [];
    return items
      .map(it => {
        const opening = it.godowns.filter(g => normalizeWh(g.warehouse) === selectedWhNorm).reduce((s, g) => s + g.qty, 0);
        const itemMovements = movements.filter(m => m.item_id === it.id && normalizeWh(warehouseNameById.get(m.warehouse_id || '') || '') === selectedWhNorm);
        const received = itemMovements.filter(m => m.movement_type === 'purchase_receipt').reduce((s, m) => s + m.qty, 0);
        const delivered = itemMovements.filter(m => m.movement_type === 'sales_delivery').reduce((s, m) => s - m.qty, 0);
        const returned = itemMovements.filter(m => m.movement_type === 'sales_return').reduce((s, m) => s + m.qty, 0);
        const adjusted = it.stockLedgerEntries
          .filter(e => normalizeWh(warehouseNameById.get(e.warehouseId) || '') === selectedWhNorm)
          .reduce((s, e) => s + e.qtyDelta, 0);
        return { id: it.id, nameEn: it.nameEn, skuCode: it.skuCode, baseUom: it.baseUom, systemQty: opening + received - delivered + returned + adjusted };
      })
      .filter(r => {
        if (!search.trim()) return true;
        const q = search.trim().toLowerCase();
        return r.nameEn.toLowerCase().includes(q) || r.skuCode.toLowerCase().includes(q);
      });
  }, [items, movements, warehouseId, selectedWhNorm, warehouseNameById, search]);

  const entered = rows.filter(r => (counts[r.id] ?? '').trim() !== '');
  const variances = entered
    .map(r => ({ ...r, countedQty: parseFloat(counts[r.id]) || 0, variance: (parseFloat(counts[r.id]) || 0) - r.systemQty }))
    .filter(r => r.variance !== 0);
  const netVariance = variances.reduce((s, r) => s + r.variance, 0);

  const history: HistorySession[] = useMemo(() => {
    const byCount = new Map<string, HistorySession>();
    items.forEach(it => it.stockLedgerEntries
      .filter(e => e.type === 'adjustment' && e.countId)
      .forEach(e => {
        const key = e.countId!;
        const existing = byCount.get(key);
        if (existing) {
          existing.itemCount += 1;
          existing.netQty += e.qtyDelta;
        } else {
          byCount.set(key, {
            countId: key, docNumber: e.docNumber || key.slice(0, 8), date: e.date,
            approverName: e.approverName, warehouseId: e.warehouseId,
            itemCount: 1, netQty: e.qtyDelta, createdAt: e.createdAt,
          });
        }
      }));
    return Array.from(byCount.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [items]);

  function showToast(msg: string) { setToast(msg); setTimeout(() => setToast(''), 2800); }

  function setCount(itemId: string, value: string) {
    setCounts(c => ({ ...c, [itemId]: value }));
  }

  async function postVariances() {
    if (!warehouseId) { showToast('Pick a warehouse to count first'); return; }
    if (!approverName) { showToast('Pick an approver'); return; }
    if (variances.length === 0) { showToast('No variance to post — counted quantities match the system quantity'); return; }

    setSaving(true);
    const countId = uid();
    const createdAt = new Date().toISOString();
    const docNumber = (companyId && await nextDocumentNumber(companyId, 'stock_count', 'CNT-')) || `CNT-${String(history.length + 1).padStart(4, '0')}`;

    for (const v of variances) {
      const item = items.find(i => i.id === v.id);
      if (!item) continue;
      const entry: StockLedgerEntry = {
        id: uid(), type: 'adjustment', warehouseId, qtyDelta: v.variance,
        reason: `Physical stock count ${docNumber}`, approverName, date, createdAt, countId, docNumber,
      };
      const dbId = dbIds[item.id];
      if (companyId && dbId) {
        const err = await appendToMasterRowArray(companyId, 'stockItems', dbId, 'stockLedgerEntries', entry);
        if (err) { showToast(`Saved locally, but could not sync item ${item.skuCode}: ${err}`); }
      }
      saveItemsToCache(list => list.map((it: any) => it.id === item.id
        ? { ...it, stockLedgerEntries: [entry, ...(Array.isArray(it.stockLedgerEntries) ? it.stockLedgerEntries : [])] }
        : it));
    }
    setItems(loadItemRefs());
    setSaving(false);
    showToast(`${docNumber} posted — ${variances.length} item${variances.length === 1 ? '' : 's'} adjusted`);
    setCounts({});
  }

  const warehouseOptions = warehouses.map(w => w.nameEn);

  return (
    <div className="cyc-page">
      {toast && <div className="cyc-toast">{toast}</div>}
      <div className="cyc-header">
        <div>
          <div className="cyc-title">Physical Stock Count</div>
          <div className="cyc-subtitle">الجرد الفعلي · Pick a warehouse, enter counted qty per item, and post the variance as a stock adjustment</div>
        </div>
      </div>

      {loadError && <ErrorBanner message={loadError} onRetry={() => setReloadKey(k => k + 1)} />}

      <div className="minimal-card cyc-card">
        <div className="cyc-card-header">
          <i className="fa-solid fa-clipboard-check" />
          <span>New count</span>
        </div>
        <div className="cyc-toolbar">
          <div className="cyc-field">
            <label className="cyc-label">Warehouse *</label>
            <Dropdown options={warehouseOptions} value={warehouseNameById.get(warehouseId) || ''}
              onChange={v => { setWarehouseId(warehouses.find(w => w.nameEn === v)?.id || ''); setCounts({}); }}
              placeholder="Select warehouse to count" style={{ width: 240 }} />
          </div>
          <div className="cyc-field">
            <label className="cyc-label">Date</label>
            <input className="line-input" type="date" value={date} onChange={e => setDate(e.target.value)} />
          </div>
          <div className="cyc-field">
            <label className="cyc-label">Approver *</label>
            <Dropdown options={approverNames} value={approverName} onChange={setApproverName} placeholder="Select approver" style={{ width: 200 }} />
          </div>
          <input className="cyc-search" placeholder="Search by item name or code…" value={search} onChange={e => setSearch(e.target.value)} />
        </div>

        {!warehouseId ? (
          <div className="cyc-empty">Select a warehouse above to start counting its items.</div>
        ) : (
          <>
            <div className="cyc-summary-row">
              <div className="cyc-summary-card">
                <div className="cyc-summary-label">Items counted</div>
                <div className="cyc-summary-value">{entered.length} / {rows.length}</div>
              </div>
              <div className="cyc-summary-card">
                <div className="cyc-summary-label">Items with variance</div>
                <div className="cyc-summary-value">{variances.length}</div>
              </div>
              <div className={`cyc-summary-card ${netVariance !== 0 ? 'cyc-summary-warning' : ''}`}>
                <div className="cyc-summary-label">Net variance qty</div>
                <div className="cyc-summary-value">{netVariance > 0 ? '+' : ''}{money(netVariance)}</div>
              </div>
            </div>

            <div className="cyc-table-wrap">
              <table className="cyc-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Stock item</th>
                    <th className="cyc-num">System qty</th>
                    <th className="cyc-num">Counted qty</th>
                    <th className="cyc-num">Variance</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => {
                    const raw = counts[r.id] ?? '';
                    const countedNum = raw.trim() === '' ? null : (parseFloat(raw) || 0);
                    const variance = countedNum === null ? null : countedNum - r.systemQty;
                    return (
                      <tr key={r.id} className={variance ? 'cyc-row-variance' : ''}>
                        <td className="cyc-mono">{r.skuCode}</td>
                        <td>{r.nameEn}</td>
                        <td className="cyc-num cyc-cell-muted">{money(r.systemQty)} {r.baseUom}</td>
                        <td className="cyc-num">
                          <input className="line-input cyc-count-input" type="number" value={raw}
                            onChange={e => setCount(r.id, e.target.value)} placeholder="—" />
                        </td>
                        <td className={`cyc-num${variance ? (variance > 0 ? ' cyc-pos' : ' cyc-neg') : ''}`}>
                          {variance === null ? '—' : `${variance > 0 ? '+' : ''}${money(variance)}`}
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && (
                    <tr><td colSpan={5} className="cyc-empty-row">No stock items match this filter.</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="cyc-form-footer">
              <button className="cyc-btn-primary" disabled={saving || variances.length === 0} onClick={postVariances}>
                <i className="fa-solid fa-check" /> Post {variances.length > 0 ? `${variances.length} ` : ''}Variance{variances.length === 1 ? '' : 's'}
              </button>
            </div>
          </>
        )}
      </div>

      <div className="minimal-card cyc-card">
        <div className="cyc-card-header">
          <i className="fa-solid fa-clock-rotate-left" />
          <span>History</span>
        </div>
        <div className="cyc-table-wrap">
          <table className="cyc-table">
            <thead>
              <tr>
                <th>Doc No.</th>
                <th>Date</th>
                <th>Warehouse</th>
                <th className="cyc-num">Items adjusted</th>
                <th className="cyc-num">Net qty</th>
                <th>Approver</th>
              </tr>
            </thead>
            <tbody>
              {history.map(h => (
                <tr key={h.countId}>
                  <td className="cyc-mono">{h.docNumber}</td>
                  <td className="cyc-cell-muted">{h.date}</td>
                  <td>{warehouseNameById.get(h.warehouseId) || '—'}</td>
                  <td className="cyc-num">{h.itemCount}</td>
                  <td className={`cyc-num${h.netQty < 0 ? ' cyc-neg' : h.netQty > 0 ? ' cyc-pos' : ''}`}>{h.netQty > 0 ? '+' : ''}{money(h.netQty)}</td>
                  <td className="cyc-cell-muted">{h.approverName}</td>
                </tr>
              ))}
              {history.length === 0 && (
                <tr><td colSpan={6} className="cyc-empty-row">No physical counts posted yet</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
