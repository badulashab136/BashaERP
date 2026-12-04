import { useMemo, useState } from 'react';
import './BatchExpiryPage.css';

/* ─── Batch & Expiry — a read-only view over the batch no., mfg date and
   expiry date already captured per godown row on the Stock Item master's
   opening-stock table (for items with "Maintain Batches" switched on). No
   new storage: this reads the same `godowns` array Stock on Hand and Stock
   Adjustments already read, so no schema change and no risk to existing data.
   Batch-wise balance here reflects opening stock as entered on the item
   master; batch selection on GRN/Delivery Note lines (so a batch's balance
   also moves with receipts and dispatches) is a larger follow-on, not yet
   built — this view is the balance/expiry-alert half of that request. ─── */

interface GodownRow { warehouse: string; batchNo: string; mfgDate: string; expiryDate: string; qty: number; }
interface StockItemRef {
  id: string; nameEn: string; skuCode: string; baseUom: string;
  maintainBatches: boolean; trackMfgDate: boolean; useExpiryDate: boolean;
  godowns: GodownRow[];
}

const ITEM_STORAGE = 'tallyprime_ksa_stock_items_v2';

function loadItemRefs(): StockItemRef[] {
  try {
    const raw = localStorage.getItem(ITEM_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.map((it: any) => ({
          id: it.id, nameEn: it.nameEn, skuCode: it.skuCode, baseUom: it.baseUom,
          maintainBatches: !!it.maintainBatches, trackMfgDate: !!it.trackMfgDate, useExpiryDate: !!it.useExpiryDate,
          godowns: Array.isArray(it.godowns) ? it.godowns.map((g: any) => ({
            warehouse: g.warehouse || '', batchNo: g.batchNo || '', mfgDate: g.mfgDate || '', expiryDate: g.expiryDate || '', qty: Number(g.qty) || 0,
          })) : [],
        }));
      }
    }
  } catch {}
  return [];
}

function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 }); }
function daysUntil(dateStr: string): number | null {
  if (!dateStr) return null;
  const ms = new Date(dateStr + 'T00:00:00').getTime() - new Date(new Date().toDateString()).getTime();
  return Math.round(ms / 86400000);
}

interface BatchRow {
  key: string; itemId: string; itemName: string; skuCode: string; baseUom: string;
  warehouse: string; batchNo: string; mfgDate: string; expiryDate: string; qty: number;
  daysLeft: number | null;
}

export default function BatchExpiryPage() {
  const [items] = useState<StockItemRef[]>(loadItemRefs);
  const [search, setSearch] = useState('');
  const [alertDays, setAlertDays] = useState(30);
  const [alertOnly, setAlertOnly] = useState(false);

  const allRows: BatchRow[] = useMemo(() => {
    const rows: BatchRow[] = [];
    items.filter(it => it.maintainBatches).forEach(it => {
      it.godowns.filter(g => g.qty !== 0).forEach((g, i) => {
        rows.push({
          key: `${it.id}-${i}`, itemId: it.id, itemName: it.nameEn, skuCode: it.skuCode, baseUom: it.baseUom,
          warehouse: g.warehouse, batchNo: g.batchNo || '—', mfgDate: g.mfgDate, expiryDate: g.expiryDate, qty: g.qty,
          daysLeft: daysUntil(g.expiryDate),
        });
      });
    });
    return rows.sort((a, b) => {
      const da = a.daysLeft ?? Infinity, db = b.daysLeft ?? Infinity;
      return da - db;
    });
  }, [items]);

  const filtered = allRows.filter(r => {
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      if (!r.itemName.toLowerCase().includes(q) && !r.skuCode.toLowerCase().includes(q) && !r.batchNo.toLowerCase().includes(q)) return false;
    }
    if (alertOnly && !(r.daysLeft !== null && r.daysLeft <= alertDays)) return false;
    return true;
  });

  const expiredCount = allRows.filter(r => r.daysLeft !== null && r.daysLeft < 0).length;
  const expiringCount = allRows.filter(r => r.daysLeft !== null && r.daysLeft >= 0 && r.daysLeft <= alertDays).length;
  const trackedItemCount = new Set(items.filter(it => it.maintainBatches).map(it => it.id)).size;

  function statusOf(r: BatchRow): { label: string; cls: string } {
    if (r.daysLeft === null) return { label: 'No expiry set', cls: 'bex-status-none' };
    if (r.daysLeft < 0) return { label: `Expired ${Math.abs(r.daysLeft)}d ago`, cls: 'bex-status-expired' };
    if (r.daysLeft <= alertDays) return { label: `Expires in ${r.daysLeft}d`, cls: 'bex-status-soon' };
    return { label: 'OK', cls: 'bex-status-ok' };
  }

  return (
    <div className="bex-page">
      <div className="bex-header">
        <div>
          <div className="bex-title">Batch &amp; Expiry</div>
          <div className="bex-subtitle">الدفعات وتواريخ الانتهاء · Batch-wise balance and expiry alerts for items with batch tracking enabled</div>
        </div>
      </div>

      <div className="bex-summary-row">
        <div className="bex-summary-card">
          <div className="bex-summary-label">Items with batch tracking</div>
          <div className="bex-summary-value">{trackedItemCount}</div>
        </div>
        <div className="bex-summary-card">
          <div className="bex-summary-label">Batches on hand</div>
          <div className="bex-summary-value">{allRows.length}</div>
        </div>
        <div className={`bex-summary-card ${expiringCount > 0 ? 'bex-summary-warning' : ''}`}>
          <div className="bex-summary-label">Expiring within {alertDays}d</div>
          <div className="bex-summary-value">{expiringCount}</div>
        </div>
        <div className={`bex-summary-card ${expiredCount > 0 ? 'bex-summary-danger' : ''}`}>
          <div className="bex-summary-label">Already expired</div>
          <div className="bex-summary-value">{expiredCount}</div>
        </div>
      </div>

      <div className="minimal-card bex-card">
        <div className="bex-card-header">
          <i className="fa-solid fa-triangle-exclamation" />
          <span>Batches</span>
        </div>

        <div className="bex-toolbar">
          <input className="bex-search" placeholder="Search by item, code or batch no.…" value={search} onChange={e => setSearch(e.target.value)} />
          <label className="bex-alert-field">
            Alert within
            <input className="line-input bex-alert-input" type="number" min="0" value={alertDays} onChange={e => setAlertDays(parseInt(e.target.value, 10) || 0)} />
            days
          </label>
          <label className="bex-checkbox">
            <input type="checkbox" checked={alertOnly} onChange={e => setAlertOnly(e.target.checked)} />
            Alerts only
          </label>
        </div>

        <div className="bex-table-wrap">
          <table className="bex-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Stock item</th>
                <th>Batch No.</th>
                <th>Warehouse</th>
                <th>Mfg. Date</th>
                <th>Expiry Date</th>
                <th className="bex-num">Qty</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(r => {
                const s = statusOf(r);
                return (
                  <tr key={r.key} className={s.cls === 'bex-status-expired' ? 'bex-row-expired' : s.cls === 'bex-status-soon' ? 'bex-row-soon' : ''}>
                    <td className="bex-mono">{r.skuCode}</td>
                    <td>{r.itemName}</td>
                    <td className="bex-mono">{r.batchNo}</td>
                    <td>{r.warehouse || '—'}</td>
                    <td className="bex-cell-muted">{r.mfgDate || '—'}</td>
                    <td className="bex-cell-muted">{r.expiryDate || '—'}</td>
                    <td className="bex-num">{money(r.qty)} {r.baseUom}</td>
                    <td><span className={`bex-status-badge ${s.cls}`}>{s.label}</span></td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr><td colSpan={8} className="bex-empty-row">
                  {allRows.length === 0 ? 'No items have batch tracking with stock on hand yet.' : 'No batches match this filter.'}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
