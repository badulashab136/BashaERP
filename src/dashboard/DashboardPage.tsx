import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import './DashboardPage.css';
import { useCompany } from '../company/CompanyContext';
import { canSeeScreen, roleLabel } from '../lib/permissions';
import { fetchSalesDocuments } from '../lib/salesDocuments';
import { fetchPurchaseDocuments } from '../lib/purchaseDocuments';
import { fetchDispatches } from '../lib/dispatches';
import { fetchMasterRows } from '../lib/masterRows';

/* ── Dashboard — a read-only landing page summarizing what needs attention
   across modules, computed directly from the same tables each module's own
   page already reads (sales_documents, purchase_documents, dispatches,
   master_rows). No new tables, no caching — just a handful of parallel
   fetches on load. Cards are filtered to what the signed-in role can already
   see, same as the sidebar, so nobody is shown a KPI they can't click into. */

interface StockItemLite {
  nameEn: string;
  reorderLevel?: number;
  godowns?: { qty: number }[];
}

interface Counts {
  soPending: number;
  poPending: number;
  piPending: number;
  dispatchInProgress: number;
  goodsInTransit: number;
  lowStock: number;
  totalItems: number;
  totalCustomers: number;
  totalSuppliers: number;
}

const BLANK: Counts = {
  soPending: 0, poPending: 0, piPending: 0,
  dispatchInProgress: 0, goodsInTransit: 0,
  lowStock: 0, totalItems: 0, totalCustomers: 0, totalSuppliers: 0,
};

export default function DashboardPage() {
  const { company } = useCompany();
  const navigate = useNavigate();
  const myRole = company?.role ?? null;
  const companyId = company?.companyId ?? null;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [counts, setCounts] = useState<Counts>(BLANK);

  useEffect(() => {
    if (!companyId) { setLoading(false); return; }
    let active = true;
    setLoading(true);
    setLoadError(null);
    (async () => {
      try {
        const [so, po, pi, git, dispatches, items, customers, suppliers] = await Promise.all([
          fetchSalesDocuments(companyId, 'sales_order'),
          fetchPurchaseDocuments(companyId, 'purchase_order'),
          fetchPurchaseDocuments(companyId, 'purchase_invoice'),
          fetchPurchaseDocuments(companyId, 'goods_in_transit'),
          fetchDispatches(companyId),
          fetchMasterRows<StockItemLite>(companyId, 'stockItems'),
          fetchMasterRows<unknown>(companyId, 'customers'),
          fetchMasterRows<unknown>(companyId, 'suppliers'),
        ]);
        if (!active) return;
        const lowStock = items.rows.filter(r => {
          const d = r.data;
          const total = (d.godowns || []).reduce((s, g) => s + (g.qty || 0), 0);
          return (d.reorderLevel || 0) > 0 && total <= (d.reorderLevel || 0);
        }).length;
        setCounts({
          soPending: so.filter(d => d.status === 'Pending Approval').length,
          poPending: po.filter(d => d.status === 'Pending Approval').length,
          piPending: pi.filter(d => d.status === 'Pending Approval').length,
          dispatchInProgress: dispatches.filter(d => ['Assigned', 'Loaded', 'On the Way'].includes(d.status)).length,
          goodsInTransit: git.filter(d => ['Order Confirmed', 'Loaded', 'In Transit'].includes(d.status)).length,
          lowStock,
          totalItems: items.rows.length,
          totalCustomers: customers.rows.length,
          totalSuppliers: suppliers.rows.length,
        });
      } catch (err) {
        if (active) setLoadError(err instanceof Error ? err.message : 'Could not load dashboard data.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [companyId]);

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
    <div className="dash-page">
      <div className="dash-header">
        <div>
          <div className="dash-title">Dashboard</div>
          <div className="dash-subtitle">
            {company?.name ? `${company.name} · ` : ''}{roleLabel(myRole)}
          </div>
        </div>
      </div>

      {loadError && <div className="dash-error">{loadError}</div>}

      {loading ? (
        <div className="dash-loading">Loading…</div>
      ) : (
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
      )}
    </div>
  );
}
