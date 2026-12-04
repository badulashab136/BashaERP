import { useMemo, useState } from 'react';
import './DispatchManagementPage.css';
import { useCompany } from '../company/CompanyContext';
import { canSeeScreen } from '../lib/permissions';
import DispatchPage from './DispatchPage';
import DriverPerformancePage from './DriverPerformancePage';
import DriverAppPage from './DriverAppPage';
import DriverMasterPage from '../driver/DriverMasterPage';

// Combined tabbed screen for Dispatch & Drivers, pulled out of the Sales
// menu into its own top-level sidebar entry — same pattern as Purchasing
// and Business Masters: one sidebar item, tab bar at top, each tab renders
// the existing page component unchanged.
const TABS = [
  { key: 'dispatch', label: 'Dispatch Report', icon: 'fa-truck-fast' },
  { key: 'driverperformance', label: 'Driver Performance', icon: 'fa-chart-line' },
  { key: 'driverapp', label: 'Driver App', icon: 'fa-mobile-screen' },
  { key: 'driver', label: 'Drivers', icon: 'fa-id-card' },
] as const;

export default function DispatchManagementPage() {
  const { company } = useCompany();
  const myRole = company?.role ?? null;
  const visibleTabs = useMemo(() => TABS.filter(t => canSeeScreen(myRole, t.key)), [myRole]);
  const [activeTab, setActiveTab] = useState<string>(visibleTabs[0]?.key ?? '');
  const current = visibleTabs.find(t => t.key === activeTab) ? activeTab : visibleTabs[0]?.key;

  if (!current) {
    return <div className="dmgt-page"><div className="dmgt-empty">No dispatch screens available for your role.</div></div>;
  }

  return (
    <div className="dmgt-page">
      <div className="dmgt-tabbar">
        {visibleTabs.map(t => (
          <button
            key={t.key}
            className={`dmgt-tab${current === t.key ? ' active' : ''}`}
            onClick={() => setActiveTab(t.key)}
          >
            <i className={`fa-solid ${t.icon}`} />{t.label}
          </button>
        ))}
      </div>
      <div className="dmgt-tab-content">
        {current === 'dispatch' && <DispatchPage />}
        {current === 'driverperformance' && <DriverPerformancePage />}
        {current === 'driverapp' && <DriverAppPage />}
        {current === 'driver' && <DriverMasterPage />}
      </div>
    </div>
  );
}
