import { useEffect, useMemo, useState } from 'react';
import './StockTransferPage.css';
import Dropdown from '../components/Dropdown';
import SearchableDropdown from '../components/SearchableDropdown';
import { useCompany } from '../company/CompanyContext';
import { loadApprovalRulesCache } from '../company/CompanyProfilePage';
import { fetchMasterRows, appendToMasterRowArray } from '../lib/masterRows';
import { nextDocumentNumber } from '../lib/numbering';
import type { StockLedgerEntry } from './StockItemPage';
import { ErrorBanner } from '../shared/ui';

/* ─── Stock Transfer — warehouse-to-warehouse moves, split out of Stock
   Adjustments into its own screen with its own TRF-#### number series.
   Posted as a matched transfer_out / transfer_in pair inside the item's own
   stockLedgerEntries array (same storage Stock Adjustments already uses —
   no schema change), tagged with the same docNumber and transferId so the
   pair always displays as one row here. ─── */

interface StockItemRef { id: string; nameEn: string; skuCode: string; baseUom: string; stockQty: number; stockLedgerEntries: StockLedgerEntry[]; }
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
          id: it.id, nameEn: it.nameEn, skuCode: it.skuCode, baseUom: it.baseUom || '',
          stockQty: Array.isArray(it.godowns) ? it.godowns.reduce((s: number, g: any) => s + (Number(g.qty) || 0), 0) : 0,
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

interface TransferRow {
  transferId: string; docNumber: string; date: string; createdAt: string;
  itemName: string; itemCode: string; fromWarehouseId: string; toWarehouseId: string;
  qty: number; reason: string; approverName: string;
}

export default function StockTransferPage() {
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;
  const [items, setItems] = useState<StockItemRef[]>(loadItemRefs);
  const [warehouses] = useState<WarehouseRef[]>(loadWarehouseRefs);
  const [approverNames] = useState<string[]>(loadApproverNames);
  const [dbIds, setDbIds] = useState<Record<string, string>>({});
  const [toast, setToast] = useState('');

  const [itemName, setItemName] = useState('');
  const [fromWarehouseId, setFromWarehouseId] = useState('');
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

  const history: TransferRow[] = useMemo(() => {
    const byTransferId = new Map<string, TransferRow>();
    items.forEach(it => it.stockLedgerEntries
      .filter(e => (e.type === 'transfer_out' || e.type === 'transfer_in') && e.transferId)
      .forEach(e => {
        const row = byTransferId.get(e.transferId!) || {
          transferId: e.transferId!, docNumber: e.docNumber || '—', date: e.date, createdAt: e.createdAt,
          itemName: it.nameEn, itemCode: it.skuCode, fromWarehouseId: '', toWarehouseId: '',
          qty: 0, reason: e.reason, approverName: e.approverName,
        };
        if (e.type === 'transfer_out') { row.fromWarehouseId = e.warehouseId; row.qty = Math.abs(e.qtyDelta); }
        else { row.toWarehouseId = e.warehouseId; }
        byTransferId.set(e.transferId!, row);
      }));
    return Array.from(byTransferId.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [items]);

  function showToast(msg: string) { setToast(msg); setTimeout(() => setToast(''), 2600); }

  function resetForm() {
    setItemName(''); setFromWarehouseId(''); setToWarehouseId('');
    setQty(0); setReason(''); setApproverName(''); setDate(today());
  }

  async function submit() {
    const item = items.find(i => i.nameEn === itemName);
    if (!item) { showToast('Pick a stock item first'); return; }
    if (!fromWarehouseId) { showToast('Pick a From warehouse'); return; }
    if (!toWarehouseId) { showToast('Pick a To warehouse'); return; }
    if (toWarehouseId === fromWarehouseId) { showToast('From and To warehouses must differ'); return; }
    if (!qty || qty <= 0) { showToast('Enter a quantity greater than zero'); return; }
    if (!approverName) { showToast('Pick an approver'); return; }

    setSaving(true);
    const docNumber = (companyId && await nextDocumentNumber(companyId, 'stock_transfer', 'TRF-'))
      || `TRF-${String(history.length + 1).padStart(4, '0')}`;
    const transferId = uid();
    const createdAt = new Date().toISOString();
    const entries: StockLedgerEntry[] = [
      { id: uid(), type: 'transfer_out', warehouseId: fromWarehouseId, qtyDelta: -qty, reason, approverName, date, createdAt, transferId, docNumber },
      { id: uid(), type: 'transfer_in', warehouseId: toWarehouseId, qtyDelta: qty, reason, approverName, date, createdAt, transferId, docNumber },
    ];

    const dbId = dbIds[item.id];
    if (companyId && dbId) {
      for (const entry of entries) {
        const err = await appendToMasterRowArray(companyId, 'stockItems', dbId, 'stockLedgerEntries', entry);
        if (err) { showToast(`Saved locally, but could not sync: ${err}`); break; }
      }
    }
    saveItemsToCache(list => list.map(it => it.id === item.id
      ? { ...it, stockLedgerEntries: [...entries, ...(Array.isArray(it.stockLedgerEntries) ? it.stockLedgerEntries : [])] }
      : it));
    setItems(loadItemRefs());
    setSaving(false);
    showToast(`Transfer ${docNumber} posted`);
    resetForm();
  }

  return (
    <div className="strf-page">
      {toast && <div className="strf-toast">{toast}</div>}
      <div className="strf-header">
        <div>
          <div className="strf-title">Stock Transfer</div>
          <div className="strf-subtitle">نقل المخزون · Warehouse-to-warehouse moves, each with its own TRF number and approver</div>
        </div>
      </div>

      {loadError && <ErrorBanner message={loadError} onRetry={() => setReloadKey(k => k + 1)} />}

      <div className="minimal-card strf-card">
        <div className="strf-card-header">
          <i className="fa-solid fa-right-left" />
          <span>New transfer</span>
        </div>
        <div className="strf-form-body">
          <div className="strf-field">
            <label className="strf-label">Stock item *</label>
            <SearchableDropdown
              options={items.map(i => i.nameEn)}
              getMeta={opt => {
                const it = items.find(x => x.nameEn === opt);
                if (!it) return undefined;
                return {
                  badge: it.skuCode,
                  sublabel: `Unit: ${it.baseUom || '—'} · Stock: ${it.stockQty.toLocaleString()} ${it.baseUom || ''}`.trim(),
                };
              }}
              value={itemName}
              onChange={setItemName}
              placeholder="Search a stock item"
              emptyLabel="No matching stock item"
            />
          </div>

          <div className="strf-row-2">
            <div className="strf-field">
              <label className="strf-label">From warehouse *</label>
              <Dropdown options={warehouses.map(w => w.nameEn)} value={warehouseNameById.get(fromWarehouseId) || ''}
                onChange={v => setFromWarehouseId(warehouses.find(w => w.nameEn === v)?.id || '')} placeholder="Select warehouse" />
            </div>
            <div className="strf-field">
              <label className="strf-label">To warehouse *</label>
              <Dropdown options={warehouses.map(w => w.nameEn)} value={warehouseNameById.get(toWarehouseId) || ''}
                onChange={v => setToWarehouseId(warehouses.find(w => w.nameEn === v)?.id || '')} placeholder="Select warehouse" />
            </div>
          </div>

          <div className="strf-row-2">
            <div className="strf-field">
              <label className="strf-label">Quantity *</label>
              <input className="line-input" type="number" min="0" value={qty === 0 ? '' : qty} onChange={e => setQty(e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} />
            </div>
            <div className="strf-field">
              <label className="strf-label">Date</label>
              <input className="line-input" type="date" value={date} onChange={e => setDate(e.target.value)} />
            </div>
          </div>

          <div className="strf-row-2">
            <div className="strf-field">
              <label className="strf-label">Approver *</label>
              <Dropdown options={approverNames} value={approverName} onChange={setApproverName} placeholder="Select approver" />
            </div>
            <div className="strf-field">
              <label className="strf-label">Reason</label>
              <input className="line-input" value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. Rebalancing stock" />
            </div>
          </div>

          <div className="strf-form-footer">
            <button className="strf-btn-primary" disabled={saving} onClick={submit}>
              <i className="fa-solid fa-check" /> Post Transfer
            </button>
          </div>
        </div>
      </div>

      <div className="minimal-card strf-card">
        <div className="strf-card-header">
          <i className="fa-solid fa-clock-rotate-left" />
          <span>History</span>
        </div>
        <div className="strf-table-wrap">
          <table className="strf-table">
            <thead>
              <tr>
                <th>Doc No.</th>
                <th>Date</th>
                <th>Item</th>
                <th>From</th>
                <th>To</th>
                <th className="strf-num">Qty</th>
                <th>Reason</th>
                <th>Approver</th>
              </tr>
            </thead>
            <tbody>
              {history.map(h => (
                <tr key={h.transferId}>
                  <td className="strf-mono">{h.docNumber}</td>
                  <td className="strf-cell-muted">{h.date}</td>
                  <td>{h.itemName} <span className="strf-mono">({h.itemCode})</span></td>
                  <td>{warehouseNameById.get(h.fromWarehouseId) || '—'}</td>
                  <td>{warehouseNameById.get(h.toWarehouseId) || '—'}</td>
                  <td className="strf-num">{h.qty}</td>
                  <td className="strf-cell-muted">{h.reason || '—'}</td>
                  <td className="strf-cell-muted">{h.approverName}</td>
                </tr>
              ))}
              {history.length === 0 && (
                <tr><td colSpan={8} className="strf-empty-row">No transfers posted yet</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
