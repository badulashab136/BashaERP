import { useEffect, useMemo, useState } from 'react';
import './DashboardPage.css';
import { useCompany } from '../company/CompanyContext';
import { canSeeScreen, roleLabel } from '../lib/permissions';
import { fetchSalesDocuments, type SalesDocRow } from '../lib/salesDocuments';
import { fetchPurchaseDocuments, type PurchaseDocRow } from '../lib/purchaseDocuments';
import { fetchDispatches, type DispatchRow } from '../lib/dispatches';
import { fetchMasterRows } from '../lib/masterRows';
import OverviewTab from './OverviewTab';
import AnalyticsTab from './AnalyticsTab';
import ApprovalsTab from './ApprovalsTab';
import RecentTransactionsTab from './RecentTransactionsTab';
import CashPositionTab from './CashPositionTab';
import QuickActionsTab from './QuickActionsTab';

/* ── Dashboard — a tabbed landing page summarizing what needs attention
   across modules, computed directly from the same tables each module's own
   page already reads (sales_documents, purchase_documents, dispatches,
   master_rows). No new tables, no caching — one round of parallel fetches
   on load, shared across every tab. Each tab filters what it shows to what
   the signed-in role can already see, same as the sidebar. */

interface StockItemLite {
  id: string;
  nameEn: string;
  reorderLevel?: number;
  godowns?: { qty: number }[];
}

export interface Counts {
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

const TABS = [
  { key: 'overview', label: 'Dashboard', icon: 'fa-gauge-high' },
  { key: 'analytics', label: 'Analytics', icon: 'fa-chart-line' },
  { key: 'approvals', label: 'Approvals', icon: 'fa-clipboard-check' },
  { key: 'recent', label: 'Recent Transactions', icon: 'fa-clock-rotate-left' },
  { key: 'cash', label: 'Cash Position', icon: 'fa-sack-dollar' },
  { key: 'quick', label: 'Quick Actions', icon: 'fa-bolt' },
] as const;

export default function DashboardPage() {
  const { company } = useCompany();
  const myRole = company?.role ?? null;
  const companyId = company?.companyId ?? null;

  const [activeTab, setActiveTab] = useState<string>('overview');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [so, setSo] = useState<SalesDocRow[]>([]);
  const [dn, setDn] = useState<SalesDocRow[]>([]);
  const [si, setSi] = useState<SalesDocRow[]>([]);
  const [cn, setCn] = useState<SalesDocRow[]>([]);
  const [po, setPo] = useState<PurchaseDocRow[]>([]);
  const [git, setGit] = useState<PurchaseDocRow[]>([]);
  const [grn, setGrn] = useState<PurchaseDocRow[]>([]);
  const [pi, setPi] = useState<PurchaseDocRow[]>([]);
  const [dispatches, setDispatches] = useState<DispatchRow[]>([]);
  const [items, setItems] = useState<StockItemLite[]>([]);
  const [customerCount, setCustomerCount] = useState(0);
  const [supplierCount, setSupplierCount] = useState(0);

  useEffect(() => {
    if (!companyId) { setLoading(false); return; }
    let active = true;
    setLoading(true);
    setLoadError(null);
    (async () => {
      try {
        const [soR, dnR, siR, cnR, poR, gitR, grnR, piR, dispR, itemsR, custR, supR] = await Promise.all([
          fetchSalesDocuments(companyId, 'sales_order'),
          fetchSalesDocuments(companyId, 'delivery_note'),
          fetchSalesDocuments(companyId, 'sales_invoice'),
          fetchSalesDocuments(companyId, 'credit_note'),
          fetchPurchaseDocuments(companyId, 'purchase_order'),
          fetchPurchaseDocuments(companyId, 'goods_in_transit'),
          fetchPurchaseDocuments(companyId, 'grn'),
          fetchPurchaseDocuments(companyId, 'purchase_invoice'),
          fetchDispatches(companyId),
          fetchMasterRows<StockItemLite>(companyId, 'stockItems'),
          fetchMasterRows<unknown>(companyId, 'customers'),
          fetchMasterRows<unknown>(companyId, 'suppliers'),
        ]);
        if (!active) return;
        setSo(soR); setDn(dnR); setSi(siR); setCn(cnR);
        setPo(poR); setGit(gitR); setGrn(grnR); setPi(piR);
        setDispatches(dispR);
        setItems(itemsR.rows.map(r => r.data));
        setCustomerCount(custR.rows.length);
        setSupplierCount(supR.rows.length);
      } catch (err) {
        if (active) setLoadError(err instanceof Error ? err.message : 'Could not load dashboard data.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [companyId]);

  const counts = useMemo<Counts>(() => ({
    soPending: so.filter(d => d.status === 'Pending Approval').length,
    poPending: po.filter(d => d.status === 'Pending Approval').length,
    piPending: pi.filter(d => d.status === 'Pending Approval').length,
    dispatchInProgress: dispatches.filter(d => ['Assigned', 'Loaded', 'On the Way'].includes(d.status)).length,
    goodsInTransit: git.filter(d => ['Order Confirmed', 'Loaded', 'In Transit'].includes(d.status)).length,
    lowStock: items.filter(it => {
      const total = (it.godowns || []).reduce((s, g) => s + (g.qty || 0), 0);
      return (it.reorderLevel || 0) > 0 && total <= (it.reorderLevel || 0);
    }).length,
    totalItems: items.length,
    totalCustomers: customerCount,
    totalSuppliers: supplierCount,
  }), [so, po, pi, dispatches, git, items, customerCount, supplierCount]);

  const itemNameById = useMemo(() => new Map(items.map(it => [it.id, it.nameEn])), [items]);

  const visibleTabs = TABS; // every tab self-filters its own content by role; the tab itself always shows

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

      <div className="dash-tabbar">
        {visibleTabs.map(t => (
          <button
            key={t.key}
            className={`dash-tab${activeTab === t.key ? ' active' : ''}`}
            onClick={() => setActiveTab(t.key)}
          >
            <i className={`fa-solid ${t.icon}`} />{t.label}
          </button>
        ))}
      </div>

      {loadError && <div className="dash-error">{loadError}</div>}

      {loading ? (
        <div className="dash-loading">Loading…</div>
      ) : (
        <div className="dash-tab-content">
          {activeTab === 'overview' && <OverviewTab counts={counts} myRole={myRole} />}
          {activeTab === 'analytics' && canSeeScreen(myRole, 'salesinvoice') && <AnalyticsTab si={si} pi={pi} itemNameById={itemNameById} />}
          {activeTab === 'analytics' && !canSeeScreen(myRole, 'salesinvoice') && <div className="dash-empty">Not available for your role.</div>}
          {activeTab === 'approvals' && <ApprovalsTab so={so} dn={dn} si={si} cn={cn} po={po} grn={grn} pi={pi} myRole={myRole} />}
          {activeTab === 'recent' && <RecentTransactionsTab so={so} dn={dn} si={si} cn={cn} po={po} git={git} grn={grn} pi={pi} dispatches={dispatches} myRole={myRole} />}
          {activeTab === 'cash' && canSeeScreen(myRole, 'arapaging') && <CashPositionTab si={si} pi={pi} />}
          {activeTab === 'cash' && !canSeeScreen(myRole, 'arapaging') && <div className="dash-empty">Not available for your role.</div>}
          {activeTab === 'quick' && <QuickActionsTab myRole={myRole} />}
        </div>
      )}
    </div>
  );
}
