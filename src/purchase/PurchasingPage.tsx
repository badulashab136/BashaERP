import { useMemo, useState } from 'react';
import './PurchasingPage.css';
import { useCompany } from '../company/CompanyContext';
import { canSeeScreen } from '../lib/permissions';
import PurchaseOrderPage from './PurchaseOrderPage';
import GoodsInTransitPage from './GoodsInTransitPage';
import GRNPage from './GRNPage';
import PurchaseInvoicePage from './PurchaseInvoicePage';

// Combined tabbed screen for the Purchasing module, same pattern as
// BusinessMastersPage and the Inventory tabs: one sidebar entry, tab bar
// at top, each tab renders the existing page component unchanged.
const TABS = [
  { key: 'purchaseorder', label: 'Purchase Orders', icon: 'fa-cart-shopping' },
  { key: 'goodsintransit', label: 'Goods In Transit', icon: 'fa-ship' },
  { key: 'grn', label: 'Goods Receipt Notes', icon: 'fa-dolly' },
  { key: 'purchaseinvoice', label: 'Purchase Invoices', icon: 'fa-file-invoice-dollar' },
] as const;

export default function PurchasingPage() {
  const { company } = useCompany();
  const myRole = company?.role ?? null;
  const visibleTabs = useMemo(() => TABS.filter(t => canSeeScreen(myRole, t.key)), [myRole]);
  const [activeTab, setActiveTab] = useState<string>(visibleTabs[0]?.key ?? '');
  const current = visibleTabs.find(t => t.key === activeTab) ? activeTab : visibleTabs[0]?.key;

  if (!current) {
    return <div className="prch-page"><div className="prch-empty">No purchasing screens available for your role.</div></div>;
  }

  return (
    <div className="prch-page">
      <div className="prch-tabbar">
        {visibleTabs.map(t => (
          <button
            key={t.key}
            className={`prch-tab${current === t.key ? ' active' : ''}`}
            onClick={() => setActiveTab(t.key)}
          >
            <i className={`fa-solid ${t.icon}`} />{t.label}
          </button>
        ))}
      </div>
      <div className="prch-tab-content">
        {current === 'purchaseorder' && <PurchaseOrderPage />}
        {current === 'goodsintransit' && <GoodsInTransitPage />}
        {current === 'grn' && <GRNPage />}
        {current === 'purchaseinvoice' && <PurchaseInvoicePage />}
      </div>
    </div>
  );
}
