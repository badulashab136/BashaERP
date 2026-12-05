import { useEffect, useState } from 'react';
import './ItemHistoryPopup.css';
import {
  fetchItemStockByWarehouse, loadSalesHistory, loadPurchaseHistory,
  type WarehouseStockRow, type SalesHistoryRow, type PurchaseHistoryRow,
} from '../lib/itemHistory';

interface ItemHistoryPopupProps {
  itemId: string;
  itemName: string;
  itemCode: string;
  itemUnit: string;
  companyId: string | null;
  onClose: () => void;
}

function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function fmtDate(d: string) {
  if (!d) return '—';
  const dt = new Date(d);
  return isNaN(dt.getTime()) ? d : dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}

type Tab = 'stock' | 'sales' | 'purchase';

/** A small popup — opened from the item cell of a Sales Invoice (or any
 *  other) line — showing where this item currently stands: how much is on
 *  hand per warehouse, and its last few sales and purchases. Read-only. */
export default function ItemHistoryPopup({ itemId, itemName, itemCode, itemUnit, companyId, onClose }: ItemHistoryPopupProps) {
  const [tab, setTab] = useState<Tab>('stock');
  const [stockRows, setStockRows] = useState<WarehouseStockRow[]>([]);
  const [stockTotal, setStockTotal] = useState(0);
  const [reorderLevel, setReorderLevel] = useState(0);
  const [loadingStock, setLoadingStock] = useState(true);
  const [salesHistory, setSalesHistory] = useState<{ rows: SalesHistoryRow[]; totalCount: number }>({ rows: [], totalCount: 0 });
  const [purchaseHistory, setPurchaseHistory] = useState<{ rows: PurchaseHistoryRow[]; totalCount: number }>({ rows: [], totalCount: 0 });

  useEffect(() => {
    setSalesHistory(loadSalesHistory(itemId, 10));
    setPurchaseHistory(loadPurchaseHistory(itemId, 10));
    let active = true;
    setLoadingStock(true);
    fetchItemStockByWarehouse(companyId, itemId).then(res => {
      if (!active) return;
      setStockRows(res.rows);
      setStockTotal(res.total);
      setReorderLevel(res.reorderLevel);
      setLoadingStock(false);
    });
    return () => { active = false; };
  }, [itemId, companyId]);

  return (
    <div className="ihp-overlay" onClick={onClose}>
      <div className="ihp-box" onClick={e => e.stopPropagation()}>
        <div className="ihp-header">
          <div>
            <div className="ihp-item-name">{itemName}</div>
            <div className="ihp-item-code">{itemCode}{itemUnit ? ` · ${itemUnit}` : ''}</div>
          </div>
          <button className="ihp-close" onClick={onClose} aria-label="Close"><i className="fa-solid fa-xmark" /></button>
        </div>

        <div className="ihp-tabs">
          <button className={`ihp-tab${tab === 'stock' ? ' active' : ''}`} onClick={() => setTab('stock')}>By warehouse</button>
          <button className={`ihp-tab${tab === 'sales' ? ' active' : ''}`} onClick={() => setTab('sales')}>Sales history</button>
          <button className={`ihp-tab${tab === 'purchase' ? ' active' : ''}`} onClick={() => setTab('purchase')}>Purchase history</button>
        </div>

        {tab === 'stock' && (
          <div className="ihp-panel">
            {loadingStock ? (
              <div className="ihp-empty">Loading…</div>
            ) : stockRows.length === 0 ? (
              <div className="ihp-empty">No stock recorded for this item yet.</div>
            ) : (
              <table className="ihp-table">
                <tbody>
                  {stockRows.map(r => (
                    <tr key={r.warehouseName}>
                      <td className="ihp-muted">{r.warehouseName}</td>
                      <td className="ihp-num">{money(r.qty)} {itemUnit}</td>
                    </tr>
                  ))}
                  <tr className="ihp-total-row">
                    <td>Total</td>
                    <td className="ihp-num">{money(stockTotal)} {itemUnit}</td>
                  </tr>
                  {reorderLevel > 0 && (
                    <tr>
                      <td className="ihp-muted">Reorder level</td>
                      <td className="ihp-num ihp-muted">{money(reorderLevel)} {itemUnit}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'sales' && (
          <div className="ihp-panel">
            {salesHistory.rows.length === 0 ? (
              <div className="ihp-empty">No sales recorded for this item yet.</div>
            ) : (
              <table className="ihp-table ihp-history-table">
                <thead>
                  <tr><th>Date</th><th>Customer</th><th className="ihp-num">Qty</th><th className="ihp-num">Rate</th></tr>
                </thead>
                <tbody>
                  {salesHistory.rows.map((r, i) => (
                    <tr key={i}>
                      <td className="ihp-muted">{fmtDate(r.date)}</td>
                      <td>{r.customerName || '—'}</td>
                      <td className="ihp-num">{money(r.qty)}</td>
                      <td className="ihp-num">{money(r.price)}</td>
                    </tr>
                  ))}
                  {salesHistory.totalCount > salesHistory.rows.length && (
                    <tr><td colSpan={4} className="ihp-more-row">+ {salesHistory.totalCount - salesHistory.rows.length} more</td></tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'purchase' && (
          <div className="ihp-panel">
            {purchaseHistory.rows.length === 0 ? (
              <div className="ihp-empty">No purchases recorded for this item yet.</div>
            ) : (
              <table className="ihp-table ihp-history-table">
                <thead>
                  <tr><th>Date</th><th>Supplier</th><th className="ihp-num">Qty</th><th className="ihp-num">Cost</th></tr>
                </thead>
                <tbody>
                  {purchaseHistory.rows.map((r, i) => (
                    <tr key={i}>
                      <td className="ihp-muted">{fmtDate(r.date)}</td>
                      <td>{r.supplierName || '—'}</td>
                      <td className="ihp-num">{money(r.qty)}</td>
                      <td className="ihp-num">{money(r.price)}</td>
                    </tr>
                  ))}
                  {purchaseHistory.totalCount > purchaseHistory.rows.length && (
                    <tr><td colSpan={4} className="ihp-more-row">+ {purchaseHistory.totalCount - purchaseHistory.rows.length} more</td></tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
