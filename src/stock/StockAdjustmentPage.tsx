import { useEffect, useMemo, useState } from 'react';
import './StockAdjustmentPage.css';
import Dropdown from '../components/Dropdown';
import SearchableDropdown from '../components/SearchableDropdown';
import { useCompany } from '../company/CompanyContext';
import { loadApprovalRulesCache } from '../company/CompanyProfilePage';
import { fetchMasterRows, appendToMasterRowArray } from '../lib/masterRows';
import type { StockLedgerEntry } from './StockItemPage';
import { ErrorBanner } from '../shared/ui';

/* ─── Stock Adjustments & Transfers — manual quantity corrections and
   warehouse-to-warehouse moves. Posted as entries inside each stock item's
   own `stockLedgerEntries` array (master_rows, collection 'stockItems'), the
   same jsonb-array pattern used for Customer Master's credit-limit history —
   no new table and no change to the real `stock_movements` ledger's schema,
   which only has room for purchase/delivery/return movement types today. ─── */

interface StockItemRef { id: string; nameEn: string; skuCode: string; stockLedgerEntries: StockLedgerEntry[]; }
interface WarehouseRef { id: string; code: string; nameEn: string; active: boolean; }

const ITEM_STORAGE = 'tallyprime_ksa_stock_items_v2';
const WH_STORAGE = 'ksa_erp_warehouses_v1';

function loadItemRefs(): StockItemRef[] {
  try {
    const raw = localStorage.getItem(ITEM_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.map((it: any) => ({
          id: it.id, nameEn: it.nameEn, skuCode: it.skuCode,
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
function uid() { return crypto.randomUUID(); }
function today() { return new Date().toISOString().slice(0, 10); }

interface HistoryRow extends StockLedgerEntry { itemName: string; itemCode: string; }

export default function StockAdjustmentPage() {
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;
  const [items, setItems] = useState<StockItemRef[]>(loadItemRefs);
  const [warehouses] = useState<WarehouseRef[]>(loadWarehouseRefs);
  const [approverNames] = useState<string[]>(loadApproverNames);
  const [dbIds, setDbIds] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<'adjustment' | 'transfer'>('adjustment');
  const [toast, setToast] = useState('');

  const [itemName, setItemName] = useState('');
  const [direction, setDirection] = useState<'increase' | 'decrease'>('increase');
  const [warehouseId, setWarehouseId] = useState('');
  const [toWarehouseId, setToWarehouseId] = useState('');
  const [qty, setQty] = useState(0);
  const [reason, setReason] = useState('');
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
    return () => { active = false; };
  }, [companyId, reloadKey]);

  const warehouseNameById = useMemo(() => {
    const m = new Map<string, string>();
    warehouses.forEach(w => m.set(w.id, w.nameEn));
    return m;
  }, [warehouses]);

  const history: HistoryRow[] = useMemo(() => {
    const rows: HistoryRow[] = [];
    items.forEach(it => it.stockLedgerEntries.forEach(e => rows.push({ ...e, itemName: it.nameEn, itemCode: it.skuCode })));
    return rows.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [items]);

  function showToast(msg: string) { setToast(msg); setTimeout(() => setToast(''), 2600); }

  function resetForm() {
    setItemName(''); setDirection('increase'); setWarehouseId(''); setToWarehouseId('');
    setQty(0); setReason(''); setApproverName(''); setDate(today());
  }

  async function submit() {
    const item = items.find(i => i.nameEn === itemName);
    if (!item) { showToast('Pick a stock item first'); return; }
    if (!warehouseId) { showToast(mode === 'transfer' ? 'Pick a From warehouse' : 'Pick a warehouse'); return; }
    if (mode === 'transfer' && !toWarehouseId) { showToast('Pick a To warehouse'); return; }
    if (mode === 'transfer' && toWarehouseId === warehouseId) { showToast('From and To warehouses must differ'); return; }
    if (!qty || qty <= 0) { showToast('Enter a quantity greater than zero'); return; }
    if (!approverName) { showToast('Pick an approver'); return; }

    setSaving(true);
    const dbId = dbIds[item.id];
    const entries: StockLedgerEntry[] = mode === 'adjustment'
      ? [{ id: uid(), type: 'adjustment', warehouseId, qtyDelta: direction === 'increase' ? qty : -qty, reason, approverName, date, createdAt: new Date().toISOString() }]
      : (() => {
          const transferId = uid();
          return [
            { id: uid(), type: 'transfer_out' as const, warehouseId, qtyDelta: -qty, reason, approverName, date, createdAt: new Date().toISOString(), transferId },
            { id: uid(), type: 'transfer_in' as const, warehouseId: toWarehouseId, qtyDelta: qty, reason, approverName, date, createdAt: new Date().toISOString(), transferId },
          ];
        })();

    // Post to Supabase (sequentially — each call reads-modifies-writes the same array).
    if (companyId && dbId) {
      for (const entry of entries) {
        const err = await appendToMasterRowArray(companyId, 'stockItems', dbId, 'stockLedgerEntries', entry);
        if (err) { showToast(`Saved locally, but could not sync: ${err}`); break; }
      }
    }
    // Update the local cache immediately so Stock on Hand reflects this without a refetch.
    saveItemsToCache(list => list.map(it => it.id === item.id
      ? { ...it, stockLedgerEntries: [...entries, ...(Array.isArray(it.stockLedgerEntries) ? it.stockLedgerEntries : [])] }
      : it));
    setItems(loadItemRefs());
    setSaving(false);
    showToast(mode === 'adjustment' ? 'Adjustment posted' : 'Transfer posted');
    resetForm();
  }

  return (
    <div className="sadj-page">
      {toast && <div className="sadj-toast">{toast}</div>}
      <div className="sadj-header">
        <div>
          <div className="sadj-title">Stock Adjustments</div>
          <div className="sadj-subtitle">تسويات المخزون · Manual quantity corrections and warehouse-to-warehouse transfers</div>
        </div>
      </div>

      {loadError && <ErrorBanner message={loadError} onRetry={() => setReloadKey(k => k + 1)} />}

      <div className="sadj-mode-toggle">
        <button type="button" className={`sadj-mode-btn${mode === 'adjustment' ? ' active' : ''}`} onClick={() => { setMode('adjustment'); resetForm(); }}>
          <i className="fa-solid fa-sliders" /> Adjustment
        </button>
        <button type="button" className={`sadj-mode-btn${mode === 'transfer' ? ' active' : ''}`} onClick={() => { setMode('transfer'); resetForm(); }}>
          <i className="fa-solid fa-right-left" /> Transfer
        </button>
      </div>

      <div className="minimal-card sadj-card">
        <div className="sadj-card-header">
          <i className={`fa-solid ${mode === 'adjustment' ? 'fa-sliders' : 'fa-right-left'}`} />
          <span>{mode === 'adjustment' ? 'New adjustment' : 'New transfer'}</span>
        </div>
        <div className="sadj-form-body">
          <div className="sadj-field">
            <label className="sadj-label">Stock item *</label>
            <SearchableDropdown
              options={items.map(i => i.nameEn)}
              value={itemName}
              onChange={setItemName}
              placeholder="Search a stock item"
              emptyLabel="No matching stock item"
            />
          </div>

          {mode === 'adjustment' ? (
            <>
              <div className="sadj-row-2">
                <div className="sadj-field">
                  <label className="sadj-label">Warehouse *</label>
                  <Dropdown options={warehouses.map(w => w.nameEn)} value={warehouseNameById.get(warehouseId) || ''}
                    onChange={v => setWarehouseId(warehouses.find(w => w.nameEn === v)?.id || '')} placeholder="Select warehouse" />
                </div>
                <div className="sadj-field">
                  <label className="sadj-label">Direction *</label>
                  <div className="sadj-dir-toggle">
                    <button type="button" className={`sadj-dir-btn${direction === 'increase' ? ' active-up' : ''}`} onClick={() => setDirection('increase')}>
                      <i className="fa-solid fa-plus" /> Increase
                    </button>
                    <button type="button" className={`sadj-dir-btn${direction === 'decrease' ? ' active-down' : ''}`} onClick={() => setDirection('decrease')}>
                      <i className="fa-solid fa-minus" /> Decrease
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="sadj-row-2">
              <div className="sadj-field">
                <label className="sadj-label">From warehouse *</label>
                <Dropdown options={warehouses.map(w => w.nameEn)} value={warehouseNameById.get(warehouseId) || ''}
                  onChange={v => setWarehouseId(warehouses.find(w => w.nameEn === v)?.id || '')} placeholder="Select warehouse" />
              </div>
              <div className="sadj-field">
                <label className="sadj-label">To warehouse *</label>
                <Dropdown options={warehouses.map(w => w.nameEn)} value={warehouseNameById.get(toWarehouseId) || ''}
                  onChange={v => setToWarehouseId(warehouses.find(w => w.nameEn === v)?.id || '')} placeholder="Select warehouse" />
              </div>
            </div>
          )}

          <div className="sadj-row-2">
            <div className="sadj-field">
              <label className="sadj-label">Quantity *</label>
              <input className="line-input" type="number" min="0" value={qty === 0 ? '' : qty} onChange={e => setQty(e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} />
            </div>
            <div className="sadj-field">
              <label className="sadj-label">Date</label>
              <input className="line-input" type="date" value={date} onChange={e => setDate(e.target.value)} />
            </div>
          </div>

          <div className="sadj-row-2">
            <div className="sadj-field">
              <label className="sadj-label">Approver *</label>
              <Dropdown options={approverNames} value={approverName} onChange={setApproverName} placeholder="Select approver" />
            </div>
            <div className="sadj-field">
              <label className="sadj-label">Reason</label>
              <input className="line-input" value={reason} onChange={e => setReason(e.target.value)} placeholder={mode === 'adjustment' ? 'e.g. Damaged / cycle-count correction' : 'e.g. Rebalancing stock'} />
            </div>
          </div>

          <div className="sadj-form-footer">
            <button className="sadj-btn-primary" disabled={saving} onClick={submit}>
              <i className="fa-solid fa-check" /> Post {mode === 'adjustment' ? 'Adjustment' : 'Transfer'}
            </button>
          </div>
        </div>
      </div>

      <div className="minimal-card sadj-card">
        <div className="sadj-card-header">
          <i className="fa-solid fa-clock-rotate-left" />
          <span>History</span>
        </div>
        <div className="sadj-table-wrap">
          <table className="sadj-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Item</th>
                <th>Type</th>
                <th>Warehouse</th>
                <th className="sadj-num">Qty</th>
                <th>Reason</th>
                <th>Approver</th>
              </tr>
            </thead>
            <tbody>
              {history.map(h => (
                <tr key={h.id}>
                  <td className="sadj-cell-muted">{h.date}</td>
                  <td>{h.itemName} <span className="sadj-mono">({h.itemCode})</span></td>
                  <td>
                    <span className={`sadj-type-badge sadj-type-${h.type}`}>
                      {h.type === 'adjustment' ? 'Adjustment' : h.type === 'transfer_in' ? 'Transfer in' : 'Transfer out'}
                    </span>
                  </td>
                  <td>{warehouseNameById.get(h.warehouseId) || '—'}</td>
                  <td className={`sadj-num${h.qtyDelta < 0 ? ' sadj-neg' : ' sadj-pos'}`}>{h.qtyDelta > 0 ? '+' : ''}{h.qtyDelta}</td>
                  <td className="sadj-cell-muted">{h.reason || '—'}</td>
                  <td className="sadj-cell-muted">{h.approverName}</td>
                </tr>
              ))}
              {history.length === 0 && (
                <tr><td colSpan={7} className="sadj-empty-row">No adjustments or transfers posted yet</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
