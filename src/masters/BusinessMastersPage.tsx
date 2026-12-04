import { useMemo, useState } from 'react';
import './BusinessMastersPage.css';
import { useCompany } from '../company/CompanyContext';
import { canSeeScreen } from '../lib/permissions';
import CustomerMasterPage from '../customer/CustomerMasterPage';
import SupplierMasterPage from '../supplier/SupplierMasterPage';
import StockItemPage from '../stock/StockItemPage';

/* ─── Business Masters — one tabbed screen replacing three separate sidebar
   entries (Customers, Suppliers, Stock Items). Each tab is still exactly the
   original page component, unchanged; this is purely a navigation wrapper,
   the same pattern used for the Inventory screen. Tab keys match the
   existing screen keys in lib/permissions.ts exactly, so a role's access is
   unchanged — a Sales Manager still only sees Customers, Purchasing still
   only sees Suppliers + Stock Items, and so on. ─── */

const TABS = [
  { key: 'customer', label: 'Customers', icon: 'fa-users' },
  { key: 'supplier', label: 'Suppliers', icon: 'fa-industry' },
  { key: 'stockitem', label: 'Stock Items', icon: 'fa-boxes' },
] as const;

export default function BusinessMastersPage() {
  const { company } = useCompany();
  const myRole = company?.role ?? null;

  const visibleTabs = useMemo(() => TABS.filter(t => canSeeScreen(myRole, t.key)), [myRole]);
  const [activeTab, setActiveTab] = useState<string>(visibleTabs[0]?.key ?? '');

  const current = visibleTabs.find(t => t.key === activeTab) ? activeTab : visibleTabs[0]?.key;

  if (!current) {
    return <div className="bmst-page"><div className="bmst-empty">No master screens available for your role.</div></div>;
  }

  return (
    <div className="bmst-page">
      <div className="bmst-tabbar">
        {visibleTabs.map(t => (
          <button
            key={t.key}
            className={`bmst-tab${current === t.key ? ' active' : ''}`}
            onClick={() => setActiveTab(t.key)}
          >
            <i className={`fa-solid ${t.icon}`} />
            {t.label}
          </button>
        ))}
      </div>

      <div className="bmst-tab-content">
        {current === 'customer' && <CustomerMasterPage />}
        {current === 'supplier' && <SupplierMasterPage />}
        {current === 'stockitem' && <StockItemPage />}
      </div>
    </div>
  );
}
