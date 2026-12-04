import { useNavigate } from 'react-router-dom';
import { canSeeScreen } from '../lib/permissions';

export default function QuickActionsTab({ myRole }: { myRole: string | null }) {
  const navigate = useNavigate();

  const actions = [
    { key: 'salesorder', label: 'Sales Order', icon: 'fa-file-signature', to: '/sales-order' },
    { key: 'deliverynote', label: 'Delivery Note', icon: 'fa-truck-ramp-box', to: '/delivery-note' },
    { key: 'salesinvoice', label: 'Sales Invoice', icon: 'fa-file-invoice-dollar', to: '/sales-invoice' },
    { key: 'creditnote', label: 'Credit Note', icon: 'fa-rotate-left', to: '/credit-note' },
    { key: 'purchasing', label: 'Purchase Order', icon: 'fa-cart-shopping', to: '/purchasing' },
    { key: 'dispatchmanagement', label: 'Dispatch', icon: 'fa-truck-fast', to: '/dispatch-management' },
    { key: 'businessmasters', label: 'Stock Item', icon: 'fa-boxes', to: '/masters' },
    { key: 'businessmasters', label: 'Customer', icon: 'fa-users', to: '/masters' },
  ].filter(a => canSeeScreen(myRole, a.key));

  if (actions.length === 0) {
    return <div className="dash-empty">No quick actions available for your role.</div>;
  }

  return (
    <>
      <div className="dash-section-label">Jump straight to a new entry</div>
      <div className="dash-grid">
        {actions.map((a, i) => (
          <button key={a.label + i} className="dash-card dash-quick-action" onClick={() => navigate(a.to)}>
            <i className={`fa-solid ${a.icon} dash-card-icon`} />
            <div className="dash-card-label" style={{ fontSize: 13.5, fontWeight: 600, color: '#111827' }}>+ New {a.label}</div>
          </button>
        ))}
      </div>
      <p className="dash-quick-note">
        Opens that module's screen — use its own "New" button there to start the entry.
      </p>
    </>
  );
}
