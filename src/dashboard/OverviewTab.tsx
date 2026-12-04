import { useNavigate } from 'react-router-dom';
import { canSeeScreen } from '../lib/permissions';
import type { Counts } from './DashboardPage';

export default function OverviewTab({ counts, myRole }: { counts: Counts; myRole: string | null }) {
  const navigate = useNavigate();

  const attentionCards = [
    { key: 'salesorder', label: 'Sales Orders — Pending Approval', value: counts.soPending, to: '/sales-order', icon: 'fa-file-signature' },
    { key: 'purchasing', label: 'Purchase Orders — Pending Approval', value: counts.poPending, to: '/purchasing', icon: 'fa-cart-shopping' },
    { key: 'purchasing', label: 'Purchase Invoices — Pending Approval', value: counts.piPending, to: '/purchasing', icon: 'fa-file-invoice-dollar' },
    { key: 'purchasing', label: 'Goods In Transit', value: counts.goodsInTransit, to: '/purchasing', icon: 'fa-ship' },
    { key: 'dispatchmanagement', label: 'Dispatches In Progress', value: counts.dispatchInProgress, to: '/dispatch-management', icon: 'fa-truck-fast' },
    { key: 'inventory', label: 'Low Stock Items', value: counts.lowStock, to: '/inventory', icon: 'fa-triangle-exclamation' },
  ].filter(c => canSeeScreen(myRole, c.key));

  const glanceCards = [
    { key: 'businessmasters', label: 'Stock Items', value: counts.totalItems, to: '/masters', icon: 'fa-boxes' },
    { key: 'businessmasters', label: 'Customers', value: counts.totalCustomers, to: '/masters', icon: 'fa-users' },
    { key: 'businessmasters', label: 'Suppliers', value: counts.totalSuppliers, to: '/masters', icon: 'fa-industry' },
  ].filter(c => canSeeScreen(myRole, c.key));

  return (
    <>
      {attentionCards.length > 0 && (
        <>
          <div className="dash-section-label">Needs attention</div>
          <div className="dash-grid">
            {attentionCards.map((c, i) => (
              <button
                key={c.label + i}
                className={`dash-card${c.value > 0 ? ' dash-card-alert' : ''}`}
                onClick={() => navigate(c.to)}
              >
                <i className={`fa-solid ${c.icon} dash-card-icon`} />
                <div className="dash-card-value">{c.value}</div>
                <div className="dash-card-label">{c.label}</div>
              </button>
            ))}
          </div>
        </>
      )}

      {glanceCards.length > 0 && (
        <>
          <div className="dash-section-label">At a glance</div>
          <div className="dash-grid">
            {glanceCards.map((c, i) => (
              <button key={c.label + i} className="dash-card" onClick={() => navigate(c.to)}>
                <i className={`fa-solid ${c.icon} dash-card-icon`} />
                <div className="dash-card-value">{c.value}</div>
                <div className="dash-card-label">{c.label}</div>
              </button>
            ))}
          </div>
        </>
      )}

      {attentionCards.length === 0 && glanceCards.length === 0 && (
        <div className="dash-empty">No summary available for your role yet.</div>
      )}
    </>
  );
}
