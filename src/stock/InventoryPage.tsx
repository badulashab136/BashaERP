import { useMemo, useState } from 'react';
import './InventoryPage.css';
import { useCompany } from '../company/CompanyContext';
import { canSeeScreen } from '../lib/permissions';
import StockOnHandPage from './StockOnHandPage';
import StockPositionPage from './StockPositionPage';
import StockAdjustmentPage from './StockAdjustmentPage';
import ItemStockLedgerPage from './ItemStockLedgerPage';
import StockTransferPage from './StockTransferPage';
import CycleCountPage from './CycleCountPage';
import BatchExpiryPage from './BatchExpiryPage';

/* ─── Inventory — one tabbed screen replacing several separate sidebar
   entries (Stock on Hand, Stock Position, Stock Adjustments, and the
   transfer/count/ledger/expiry views built on top of them). Each tab is
   still exactly the original page component, unchanged; this is purely a
   navigation wrapper. Stock Items used to be a tab here too; it now lives in
   the combined Business Masters screen (Customers/Suppliers/Stock Items)
   instead, alongside the other master-data screens. ─── */

// `permKey` is the screen key checked against the role's access list (see
// lib/permissions.ts); it defaults to `key` and is only set separately for a
// tab that doesn't have its own top-level screen entry, like the ledger
// below, which piggybacks on Stock on Hand's access.
const TABS = [
  { key: 'stockonhand', label: 'Stock on Hand', icon: 'fa-warehouse' },
  { key: 'itemledger', label: 'Item Stock Ledger', icon: 'fa-receipt', permKey: 'stockonhand' },
  { key: 'stockposition', label: 'Stock Position', icon: 'fa-chart-pie' },
  { key: 'stockadjustment', label: 'Stock Adjustments', icon: 'fa-sliders' },
  { key: 'stocktransfer', label: 'Stock Transfer', icon: 'fa-right-left', permKey: 'stockadjustment' },
  { key: 'cyclecount', label: 'Physical Stock Count', icon: 'fa-clipboard-check', permKey: 'stockadjustment' },
  { key: 'batchexpiry', label: 'Batch & Expiry', icon: 'fa-calendar-xmark', permKey: 'stockonhand' },
] as const;

export default function InventoryPage() {
  const { company } = useCompany();
  const myRole = company?.role ?? null;

  const visibleTabs = useMemo(() => TABS.filter(t => canSeeScreen(myRole, 'permKey' in t ? t.permKey : t.key)), [myRole]);
  const [activeTab, setActiveTab] = useState<string>(visibleTabs[0]?.key ?? '');

  const current = visibleTabs.find(t => t.key === activeTab) ? activeTab : visibleTabs[0]?.key;

  if (!current) {
    return <div className="inv-page"><div className="inv-empty">No inventory screens available for your role.</div></div>;
  }

  return (
    <div className="inv-page">
      <div className="inv-tabbar">
        {visibleTabs.map(t => (
          <button
            key={t.key}
            className={`inv-tab${current === t.key ? ' active' : ''}`}
            onClick={() => setActiveTab(t.key)}
          >
            <i className={`fa-solid ${t.icon}`} />
            {t.label}
          </button>
        ))}
      </div>

      <div className="inv-tab-content">
        {current === 'stockonhand' && <StockOnHandPage />}
        {current === 'itemledger' && <ItemStockLedgerPage />}
        {current === 'stockposition' && <StockPositionPage />}
        {current === 'stockadjustment' && <StockAdjustmentPage />}
        {current === 'stocktransfer' && <StockTransferPage />}
        {current === 'cyclecount' && <CycleCountPage />}
        {current === 'batchexpiry' && <BatchExpiryPage />}
      </div>
    </div>
  );
}
