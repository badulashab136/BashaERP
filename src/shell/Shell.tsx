import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useCompany } from '../company/CompanyContext';
import { canSeeScreen, roleLabel } from '../lib/permissions';
import './sidebar.css';

// ── Screen registry ────────────────────────────────────────────────────────────
interface ScreenMeta {
  mod: string;
  title: string;
  ar: string;
  icon: string;
  prefix: string;
  impact: string;
  desc: string;
  to?: string; // route to push when clicked
}

const SCREENS: Record<string, ScreenMeta> = {
  dashboard: { mod: 'Dashboard', title: 'Dashboard', ar: 'لوحة التحكم', icon: 'fa-gauge-high', prefix: 'DASH-', impact: 'Overview', desc: 'Landing summary — pending approvals, low stock, dispatches in progress and goods in transit, filtered to what your role can see.', to: '/dashboard' },
  company:   { mod: 'Masters', title: 'Company Profile',    ar: 'بيانات المنشأة',  icon: 'fa-building',      prefix: 'CMP-', impact: 'Master Setup', desc: 'Configure legal entity name (EN/AR), 15-digit VAT, CR, branches, bank IBANs, numbering series, and A4 letterhead.', to: '/company' },
  customer:  { mod: 'Masters', title: 'Customers',          ar: 'العملاء',          icon: 'fa-users',         prefix: 'CUS-', impact: 'Master Setup', desc: 'Manage customer profiles, ZATCA fields, credit control, insurance, delivery addresses, and documents.',           to: '/customer' },
  supplier:  { mod: 'Masters', title: 'Suppliers',           ar: 'الموردون',         icon: 'fa-industry',      prefix: 'SUP-', impact: 'Master Setup', desc: 'Manage supplier profiles, VAT/CR, payment terms, bank IBANs, procurement controls, and vendor group lookups.', to: '/supplier' },
  stockitem:    { mod: 'Masters', title: 'Stock Items',        ar: 'الأصناف',          icon: 'fa-boxes',         prefix: 'ITM-', impact: 'Master Setup', desc: 'Manage stock items with ZATCA VAT classification, batch tracking, costing methods, pricing tiers, and godown-wise opening stock.', to: '/stockitem' },
  businessmasters: { mod: 'Masters', title: 'Business Masters', ar: 'بيانات الأعمال', icon: 'fa-address-book', prefix: 'BM-', impact: 'Module', desc: 'Customers, Suppliers and Stock Items together in one tabbed screen.', to: '/masters' },
  importdata: { mod: 'Masters', title: 'Import Data', ar: 'استيراد البيانات', icon: 'fa-file-import', prefix: 'IMP-', impact: 'Master Setup', desc: 'Bulk-create Ledgers, Stock Items and Employees from a .csv or .xlsx file — create-only, never overwrites an existing record.', to: '/import-data' },
  accounts:  { mod: 'Masters', title: 'Chart of Accounts',  ar: 'دليل الحسابات',   icon: 'fa-book',          prefix: 'COA-', impact: 'Master Setup', desc: 'Ledger master — name, group, account type, parent hierarchy, opening balance.', to: '/accounts' },
  vatreturn: { mod: 'Accounting', title: 'VAT Return', ar: 'إقرار ضريبة القيمة المضافة', icon: 'fa-percent', prefix: 'VAT-', impact: 'Report', desc: 'Output VAT from Approved/Paid Sales Invoices and Credit Notes, Input VAT from Approved/Paid Purchase Invoices, grouped by rate for a chosen period.', to: '/vat-return' },
  arapaging: { mod: 'Accounting', title: 'AR/AP Aging', ar: 'أعمار الذمم', icon: 'fa-hourglass-half', prefix: 'AGE-', impact: 'Report', desc: 'Outstanding Approved Sales/Purchase Invoices per customer/supplier, bucketed by days overdue against the due date.', to: '/ar-ap-aging' },
  receiptvoucher: { mod: 'Accounting', title: 'Receipt Voucher', ar: 'سند قبض', icon: 'fa-hand-holding-dollar', prefix: 'RV-', impact: 'Transaction', desc: 'Record money received from a customer, supplier or other ledger, in Single or Multiple mode, with bill-wise allocation against Approved invoices.', to: '/receipt-voucher' },
  paymentvoucher: { mod: 'Accounting', title: 'Payment Voucher', ar: 'سند صرف', icon: 'fa-money-bill-transfer', prefix: 'PV-', impact: 'Transaction', desc: 'Record money paid to a supplier, customer or other ledger, in Single or Multiple mode, with bill-wise allocation against Approved invoices.', to: '/payment-voucher' },
  purchaseorder: { mod: 'Purchasing', title: 'Purchase Orders', ar: 'أوامر الشراء', icon: 'fa-cart-shopping', prefix: 'PO-', impact: 'Transaction', desc: 'Issue purchase orders to suppliers with line items from Stock Items, linked to a receiving warehouse, with VAT totals.', to: '/purchase-order' },
  goodsintransit: { mod: 'Purchasing', title: 'Goods In Transit', ar: 'البضائع قيد النقل', icon: 'fa-ship', prefix: 'GIT-', impact: 'Transaction', desc: 'Track a shipment from supplier order confirmation through loading and transit to arrival, against an Approved purchase order — visibility only, never affects Stock on Hand until a GRN is raised.', to: '/goods-in-transit' },
  grn:           { mod: 'Purchasing', title: 'Goods Receipt Notes', ar: 'إشعارات استلام البضائع', icon: 'fa-dolly', prefix: 'GRN-', impact: 'Transaction', desc: 'Record goods received against an Approved purchase order, tracking ordered vs received quantities per line.', to: '/grn' },
  purchaseinvoice: { mod: 'Purchasing', title: 'Purchase Invoices', ar: 'فواتير الشراء', icon: 'fa-file-invoice-dollar', prefix: 'PINV-', impact: 'Transaction', desc: "Record the supplier's bill against a purchase order, with VAT totals, due date, and approval.", to: '/purchase-invoice' },
  purchasing: { mod: 'Purchasing', title: 'Purchasing', ar: 'المشتريات', icon: 'fa-cart-shopping', prefix: 'PUR-', impact: 'Module', desc: 'Purchase Orders, Goods In Transit, GRN and Purchase Invoices together in one tabbed screen.', to: '/purchasing' },
  stockonhand: { mod: 'Inventory', title: 'Stock on Hand', ar: 'المخزون المتاح', icon: 'fa-warehouse', prefix: 'SOH-', impact: 'Inventory View', desc: 'Opening stock plus everything received via GRN, per item — with low-stock flags against each item\'s reorder level.', to: '/stock-on-hand' },
  stockposition: { mod: 'Inventory', title: 'Stock Position', ar: 'وضع المخزون', icon: 'fa-chart-pie', prefix: 'SPS-', impact: 'Inventory View', desc: 'Closing Stock, In Transit and Back Order side by side per item, with a simple total of the three.', to: '/stock-position' },
  stockadjustment: { mod: 'Inventory', title: 'Stock Adjustments', ar: 'تسويات المخزون', icon: 'fa-sliders', prefix: 'SADJ-', impact: 'Transaction', desc: 'Manual quantity corrections and warehouse-to-warehouse transfers, with approver and reason, feeding into Stock on Hand.', to: '/stock-adjustment' },
  inventory: { mod: 'Inventory', title: 'Inventory', ar: 'المخزون', icon: 'fa-warehouse', prefix: 'INV-', impact: 'Module', desc: 'Stock on Hand, Stock Position, Stock Adjustments and Stock Items together in one tabbed screen.', to: '/inventory' },
  salesorder: { mod: 'Sales', title: 'Sales Orders', ar: 'أوامر البيع', icon: 'fa-file-signature', prefix: 'SO-', impact: 'Transaction', desc: 'Issue sales orders to customers with line items from Stock Items, a credit-limit check against the customer, and approval.', to: '/sales-order' },
  deliverynote: { mod: 'Sales', title: 'Delivery Notes', ar: 'إشعارات التسليم', icon: 'fa-truck-ramp-box', prefix: 'DN-', impact: 'Transaction', desc: 'Record goods delivered against an Approved sales order, tracking ordered vs delivered quantities per line, with approval and cancellation.', to: '/delivery-note' },
  salesinvoice: { mod: 'Sales', title: 'Sales Invoices', ar: 'فواتير المبيعات', icon: 'fa-file-invoice-dollar', prefix: 'SINV-', impact: 'Transaction', desc: "Bill the customer directly from a sales order or from a specific delivery note's delivered quantities, with VAT totals, due date, and approval.", to: '/sales-invoice' },
  creditnote: { mod: 'Sales', title: 'Credit Notes', ar: 'إشعارات دائنة', icon: 'fa-rotate-left', prefix: 'CN-', impact: 'Transaction', desc: 'Credit a customer against an approved or paid sales invoice for returns, damaged goods, or pricing adjustments, with optional per-line restock and approval.', to: '/credit-note' },
  dispatch: { mod: 'Sales', title: 'Dispatch Report', ar: 'تقرير التوزيع', icon: 'fa-truck-fast', prefix: 'DISP-', impact: 'Transaction', desc: 'Created automatically when a Delivery Note is Approved. Warehouse manager assigns a driver; driver updates Loaded, On the Way, Delivered or Rejected — forward-only, with a timestamped notes log.', to: '/dispatch' },
  driverperformance: { mod: 'Sales', title: 'Driver Performance', ar: 'أداء السائقين', icon: 'fa-chart-line', prefix: 'DPF-', impact: 'Report', desc: 'Per-driver metrics derived from Dispatch records — delivered/rejected counts, rejection rate, average assigned-to-delivered time, and late count.', to: '/driver-performance' },
  driverapp: { mod: 'Sales', title: 'Driver App', ar: 'تطبيق السائق', icon: 'fa-mobile-screen', prefix: 'DAPP-', impact: 'Mobile View', desc: "A driver's own phone-friendly view of their assigned dispatches, with one-tap status updates — no separate login, just a remembered name.", to: '/driver-app' },
  driver: { mod: 'Sales', title: 'Drivers', ar: 'السائقون', icon: 'fa-id-card', prefix: 'DRV-', impact: 'Master', desc: 'Driver master used when assigning a Dispatch.', to: '/driver' },
  dispatchmanagement: { mod: 'Dispatch', title: 'Dispatch Management', ar: 'إدارة التوزيع', icon: 'fa-truck-fast', prefix: 'DM-', impact: 'Module', desc: 'Dispatch Report, Driver Performance, Driver App and Drivers together in one tabbed screen, pulled out of Sales into its own menu.', to: '/dispatch-management' },
  customerstatement: { mod: 'Sales', title: 'Customer Statement', ar: 'كشف حساب العميل', icon: 'fa-file-lines', prefix: 'STMT-', impact: 'Report', desc: 'One customer’s Approved Sales Invoices and Credit Notes in date order, with a running balance.', to: '/customer-statement' },
  pricelist: { mod: 'Sales', title: 'Price List', ar: 'قائمة الأسعار', icon: 'fa-tags', prefix: 'PL-', impact: 'Report', desc: 'Every stock item’s Retail, Wholesale and VIP selling prices, side by side — no cost shown.', to: '/price-list' },
  costofsales: { mod: 'Sales', title: 'Cost of Sales', ar: 'تكلفة المبيعات', icon: 'fa-coins', prefix: 'COS-', impact: 'Report', desc: 'Revenue, cost of sales and gross profit per item for a date range, from Approved/Paid Sales Invoices at current weighted-average cost.', to: '/cost-of-sales' },
  employees: { mod: 'People', title: 'Employees', ar: 'الموظفون', icon: 'fa-id-badge', prefix: 'EMP-', impact: 'HR Master', desc: 'Employee directory — Emp ID, department, phone/email, Active/On Leave status, with CSV export.', to: '/employees' },
  orgchart:  { mod: 'People',  title: 'Organization Chart',  ar: 'الهيكل التنظيمي',         icon: 'fa-sitemap',   prefix: 'ORG-', impact: 'HR View',    desc: 'Full org chart — reporting hierarchy, department filter, zoom/pan canvas, and CSV export.', to: '/orgchart' },
  chat:      { mod: 'People',  title: 'Internal Chat',       ar: 'الدردشة الداخلية',        icon: 'fa-comments',  prefix: 'CHAT-', impact: 'Communication', desc: 'Message other people in the company directly, or post to the company-wide broadcast channel — live, backed by the database.', to: '/chat' },
  team:      { mod: 'Admin',   title: 'Team & Roles',        ar: 'الفريق والأدوار',          icon: 'fa-user-shield', prefix: 'TEAM-', impact: 'Admin', desc: 'Add team members by email and set their role — Admin, General Manager, Sales Manager, Salesman, Purchasing, Inventory, Accountant, Driver, or Viewer.', to: '/team' },
  styleguide: { mod: 'Admin',  title: 'Style Guide',          ar: 'دليل التصميم',             icon: 'fa-palette',     prefix: 'SG-',   impact: 'Reference', desc: 'Visual conventions the app follows — underline inputs, the one canonical dropdown style, modal sizing, and table column widths — check here before building something new.', to: '/style-guide' },
};

// ── Sidebar groups ─────────────────────────────────────────────────────────────
// A group is a top-level, collapsible sidebar section. Most groups are one flat
// list of screens (a single unlabeled section); a long group like Sales is
// split into a few labeled sub-sections so it doesn't read as one
// undifferentiated wall of links once expanded.
interface SbItem { key: string; title: string; icon: string }
interface SbSection { label?: string; items: SbItem[] }
interface SbGroup {
  key: string;
  label: string;
  icon: string;
  sections: SbSection[];
}

// New header + collapsible-sidebar look, per the uploaded design — same group
// keys/screens as the previous menu, relabelled and reordered to match it
// (Purchasing → Purchase, Dispatch → Despatch, Accounting → Transections,
// Admin → Settings). "People" has no equivalent in the uploaded design and is
// kept as an extra group so Org Chart / Internal Chat stay reachable from the
// menu. Items are intentionally NOT wired to navigation yet (see openScreen
// below) — this is the visual layout only, to review before it's linked up.
const GROUPS: SbGroup[] = [
  {
    key: 'dashboard', label: 'Dashboard', icon: 'fa-gauge-high',
    sections: [{ items: [
      { key: 'dashboard', title: 'Dashboard', icon: 'fa-gauge-high' },
    ] }],
  },
  {
    key: 'masters', label: 'Masters', icon: 'fa-database',
    sections: [{ items: [
      { key: 'company', title: 'Company Profile', icon: 'fa-building' },
      { key: 'businessmasters', title: 'Business Masters', icon: 'fa-address-book' },
      { key: 'importdata', title: 'Import Data', icon: 'fa-file-import' },
      { key: 'accounts', title: 'Chart of Accounts', icon: 'fa-book' },
    ] }],
  },
  {
    key: 'sales', label: 'Sales', icon: 'fa-file-signature',
    sections: [
      { label: 'Transactions', items: [
        { key: 'salesorder', title: 'Sales Orders', icon: 'fa-file-signature' },
        { key: 'deliverynote', title: 'Delivery Notes', icon: 'fa-truck-ramp-box' },
        { key: 'salesinvoice', title: 'Sales Invoices', icon: 'fa-file-invoice-dollar' },
        { key: 'creditnote', title: 'Credit Notes', icon: 'fa-rotate-left' },
      ] },
      { label: 'Reports', items: [
        { key: 'customerstatement', title: 'Customer Statement', icon: 'fa-file-lines' },
        { key: 'pricelist', title: 'Price List', icon: 'fa-tags' },
        { key: 'costofsales', title: 'Cost of Sales', icon: 'fa-coins' },
      ] },
    ],
  },
  {
    key: 'purchase', label: 'Purchase', icon: 'fa-cart-shopping',
    sections: [{ items: [
      { key: 'purchasing', title: 'Purchasing', icon: 'fa-cart-shopping' },
    ] }],
  },
  {
    key: 'inventory', label: 'Inventory', icon: 'fa-warehouse',
    sections: [{ items: [
      { key: 'inventory', title: 'Inventory', icon: 'fa-warehouse' },
    ] }],
  },
  {
    key: 'despatch', label: 'Despatch', icon: 'fa-truck-fast',
    sections: [{ items: [
      { key: 'dispatchmanagement', title: 'Dispatch Management', icon: 'fa-truck-fast' },
    ] }],
  },
  {
    key: 'transections', label: 'Transections', icon: 'fa-percent',
    sections: [{ items: [
      { key: 'vatreturn', title: 'VAT Return', icon: 'fa-percent' },
      { key: 'arapaging', title: 'AR/AP Aging', icon: 'fa-hourglass-half' },
      { key: 'receiptvoucher', title: 'Receipt Voucher', icon: 'fa-hand-holding-dollar' },
      { key: 'paymentvoucher', title: 'Payment Voucher', icon: 'fa-money-bill-transfer' },
    ] }],
  },
  {
    key: 'people', label: 'People', icon: 'fa-users',
    sections: [{ items: [
      { key: 'employees', title: 'Employees', icon: 'fa-id-badge' },
      { key: 'orgchart', title: 'Organization Chart', icon: 'fa-sitemap' },
      { key: 'chat', title: 'Internal Chat', icon: 'fa-comments' },
    ] }],
  },
  {
    key: 'settings', label: 'Settings', icon: 'fa-user-shield',
    sections: [{ items: [
      { key: 'team', title: 'Team & Roles', icon: 'fa-user-shield' },
      { key: 'styleguide', title: 'Style Guide', icon: 'fa-palette' },
    ] }],
  },
];

function todayStr() {
  const d = new Date();
  return `${String(d.getDate()).padStart(2,'0')}-${String(d.getMonth()+1).padStart(2,'0')}-${d.getFullYear()}`;
}

// Sample notification feed — placeholder content only (no real alerts wired up
// yet), kept here so the bell/popover has something to show while the menu
// itself is still just a visual preview.
const SAMPLE_NOTIFICATIONS = [
  { title: 'Low Stock Alert · Safety Gloves', detail: '180 BOX left (Reorder level: 250 BOX)' },
  { title: 'PO Approval Pending · PO-2026-0088', detail: 'Global Supplies LLC · SAR 16,445.00' },
  { title: 'ZATCA Batch Synced', detail: 'All recent tax invoices cleared' },
];

// ── Shell ──────────────────────────────────────────────────────────────────────
export function Shell() {
  const { session } = useAuth();
  const { company } = useCompany();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const myRole = company?.role ?? null;

  const [mini,       setMini]       = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ dashboard: true });
  const [accordion,  setAccordion]  = useState(true);
  const [filter,     setFilter]     = useState('');
  const [notifOpen,  setNotifOpen]  = useState(false);
  const [notifDot,   setNotifDot]   = useState(true);

  // Auto-collapse to the icon-only rail on a phone-width / touch screen, so
  // the fixed-width sidebar doesn't get squeezed. Tracked via matchMedia (not
  // just CSS) for the same "Desktop site" reasons worked out earlier this
  // session: some phone browsers report a forced-wide viewport even though
  // they're still a touchscreen phone, so the touch clause has no upper width
  // bound.
  const NARROW_QUERY = '(max-width: 760px), ((pointer: coarse) and (hover: none))';
  useEffect(() => {
    const mq = window.matchMedia(NARROW_QUERY);
    const onChange = (e: MediaQueryListEvent | MediaQueryList) => {
      if (e.matches) setMini(true);
    };
    onChange(mq);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const effectiveMini = mini;

  // Nav groups filtered to what this role may see — a section with no visible
  // items is dropped, and a group left with no sections is dropped entirely.
  const visibleGroups = GROUPS
    .map((g) => ({
      ...g,
      sections: g.sections
        .map((s) => ({ ...s, items: s.items.filter((it) => canSeeScreen(myRole, it.key)) }))
        .filter((s) => s.items.length > 0),
    }))
    .filter((g) => g.sections.length > 0);

  // Last sync
  const [lastSync, setLastSync]   = useState<Date>(new Date());
  const [syncing,  setSyncing]    = useState(false);
  const [syncAge,  setSyncAge]    = useState('just now');

  const refreshSyncAge = useCallback(() => {
    const diff = Math.floor((Date.now() - lastSync.getTime()) / 1000);
    if (diff < 60)       setSyncAge('just now');
    else if (diff < 3600) setSyncAge(`${Math.floor(diff / 60)}m ago`);
    else                  setSyncAge(`${Math.floor(diff / 3600)}h ago`);
  }, [lastSync]);

  useEffect(() => {
    refreshSyncAge();
    const t = setInterval(refreshSyncAge, 30_000);
    return () => clearInterval(t);
  }, [refreshSyncAge]);

  async function handleSync() {
    setSyncing(true);
    window.dispatchEvent(new CustomEvent('erp:sync'));
    await new Promise(r => setTimeout(r, 800));
    setLastSync(new Date());
    setSyncing(false);
  }
  const filterRef = useRef<HTMLInputElement>(null);

  // expose current role name on <body> so child pages can read it
  const roleName = roleLabel(myRole);
  document.body.dataset.erpRole = myRole ?? '';

  // keep drivers on their screen
  if (myRole === 'driver' && !pathname.startsWith('/driver')) {
    return <Navigate to="/driver/deliveries" replace />;
  }

  // Block direct navigation to a screen this role isn't allowed to see —
  // the nav already hides it, but the route itself must refuse it too.
  const currentScreenKey = Object.keys(SCREENS).find((k) => SCREENS[k].to === pathname);
  if (myRole !== 'driver' && currentScreenKey && !canSeeScreen(myRole, currentScreenKey)) {
    const firstAllowed = visibleGroups[0]?.sections[0]?.items[0]?.key;
    const fallbackTo = firstAllowed ? SCREENS[firstAllowed]?.to : undefined;
    return <Navigate to={fallbackTo ?? '/company'} replace />;
  }

  // Whichever group holds the screen we're currently on should always be open —
  // otherwise landing on a URL (or a page refresh) could land you on a screen
  // whose own group is collapsed in the sidebar.
  useEffect(() => {
    if (!currentScreenKey) return;
    const owner = visibleGroups.find((g) => g.sections.some((s) => s.items.some((it) => it.key === currentScreenKey)));
    if (owner && !openGroups[owner.key]) {
      setOpenGroups((prev) => (accordion ? { [owner.key]: true } : { ...prev, [owner.key]: true }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentScreenKey]);

  function toggleGroup(key: string) {
    setOpenGroups((prev) => {
      const nowOpen = !prev[key];
      if (accordion && nowOpen) return { [key]: true }; // opening one closes the rest
      return { ...prev, [key]: nowOpen };
    });
  }

  function toggleAllGroups() {
    const anyOpen = visibleGroups.some(g => openGroups[g.key]);
    const next: Record<string, boolean> = {};
    visibleGroups.forEach(g => { next[g.key] = !anyOpen; });
    setOpenGroups(next);
  }

  // Most menu items are NOT wired to navigation yet, on purpose — this pass is
  // the visual layout only ("keep as text first, we'll build later"). Clicking
  // one just opens/highlights it in the sidebar; it does not change the page.
  // "Company Profile" is the one screen that's actually been built so far, so
  // it's wired for real — to /company, mounted inside this Shell so the
  // sidebar stays visible. (A separate standalone copy also lives at
  // /company-profile, outside the Shell, for no-login access.)
  function selectScreen(key: string) {
    const owner = visibleGroups.find((g) => g.sections.some((s) => s.items.some((it) => it.key === key)));
    if (owner) {
      setOpenGroups((prev) => (accordion ? { [owner.key]: true } : { ...prev, [owner.key]: true }));
    }
    if (key === 'company') {
      navigate('/company');
    }
    if (key === 'accounts') {
      navigate('/accounts');
    }
    if (key === 'businessmasters') {
      navigate('/masters');
    }
    if (key === 'employees') {
      navigate('/employees');
    }
    if (key === 'importdata') {
      navigate('/import-data');
    }
    if (key === 'purchasing') {
      navigate('/purchasing');
    }
  }

  const q = filter.toLowerCase();

  // Flat list of every visible screen, used by the icon-only rail (mini mode)
  // where there's no room for group/section labels.
  const flatItems = visibleGroups.flatMap((g) => g.sections.flatMap((s) => s.items));

  const currentMeta = currentScreenKey ? SCREENS[currentScreenKey] : undefined;

  return (
    <div className="erp-app-root">
      {/* ── Top header bar ── */}
      <header className="app-topbar">
        <div className="app-title-group">
          <button type="button" className="sidebar-toggle-btn" onClick={() => setMini(m => !m)} title="Toggle Sidebar">
            <i className="fas fa-bars"></i>
          </button>
          <div className="icon-badge"><i className={`fas ${currentMeta?.icon ?? 'fa-gauge-high'}`}></i></div>
          <span className="app-title-en">{currentMeta?.title ?? 'Overview'}</span>
          <span className="app-title-dot">·</span>
          <span className="app-title-ar">{currentMeta?.ar ?? 'نظرة عامة'}</span>
          <span className="breadcrumb-tag">{currentMeta?.mod ?? 'Dashboard'}</span>
        </div>

        {company?.name && (
          <div className="header-center-company" title="Active Company">
            <i className="fas fa-building"></i>
            <span className="header-company-en">{company.name}</span>
          </div>
        )}

        <div className="header-right-cluster">
          <div className="header-meta-chip" title="Current Date">
            <i className="far fa-calendar-alt"></i>
            <span>{todayStr()}</span>
          </div>
          <div className="header-meta-chip" title={session?.user.email ?? ''}>
            <i className="far fa-id-badge"></i>
            <span>{roleName}</span>
          </div>
          <div className="header-meta-chip" title="Last synced">
            <i className="fas fa-circle" style={{ fontSize: 6, color: '#059669' }}></i>
            <span>{syncAge}</span>
          </div>
          <button
            className={`sb-sync-btn${syncing ? ' spinning' : ''}`}
            onClick={handleSync}
            title="Sync now"
            disabled={syncing}
          >
            <i className="fas fa-rotate-right"></i>
          </button>
          <div className="notif-btn-wrap">
            <button
              type="button"
              className="notif-icon-btn"
              onClick={(e) => { e.stopPropagation(); setNotifOpen(o => !o); }}
              title="Notifications"
            >
              <i className="far fa-bell"></i>
              {notifDot && <span className="notif-badge-dot"></span>}
            </button>
            {notifOpen && (
              <div className="notif-popover open">
                <div className="notif-pop-head">
                  <span>Notifications</span>
                  <button type="button" onClick={() => setNotifDot(false)}>Clear dot</button>
                </div>
                {SAMPLE_NOTIFICATIONS.map((n) => (
                  <div className="notif-pop-item" key={n.title}>
                    <strong>{n.title}</strong>
                    <span>{n.detail}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="erp-shell">
        {/* ── Sidebar ── */}
        <aside className={`erp-sidebar${effectiveMini ? ' collapsed' : ''}`}>
          <div className="sidebar-top-strip">
            <span className="nav-group-title">ERP Menus · القوائم</span>
            {!effectiveMini && (
              <button className="sidebar-toggle-btn" title="Collapse / Expand All" onClick={toggleAllGroups}>
                <i className="fas fa-compress-alt"></i>
              </button>
            )}
            <button className="sidebar-toggle-btn" title={mini ? 'Expand Sidebar' : 'Collapse Sidebar'} onClick={() => setMini(m => !m)}>
              <i className={`fas ${mini ? 'fa-chevron-right' : 'fa-chevron-left'}`}></i>
            </button>
          </div>

          {!effectiveMini && (
            <div className="sidebar-search-box">
              <input
                ref={filterRef}
                type="text"
                className="sidebar-search-input"
                placeholder="Filter menus..."
                value={filter}
                onChange={e => setFilter(e.target.value)}
              />
              <label className="sb-mode-row">
                <input
                  type="checkbox"
                  checked={accordion}
                  onChange={e => setAccordion(e.target.checked)}
                />
                Auto-collapse others
              </label>
            </div>
          )}

          <nav className="sidebar-scroll">
            {effectiveMini ? (
              flatItems.map(item => (
                <div
                  key={item.key}
                  className={`nav-item${currentScreenKey === item.key ? ' active' : ''}`}
                  data-tip={item.title}
                  onClick={() => selectScreen(item.key)}
                >
                  <i className={`fas ${item.icon} nav-icon`}></i>
                </div>
              ))
            ) : (
              visibleGroups.map(group => {
                // While searching, a group auto-expands to show only its matches,
                // regardless of its collapsed/expanded state.
                const sections = group.sections
                  .map((s) => ({ ...s, items: s.items.filter((it) => !q || it.title.toLowerCase().includes(q)) }))
                  .filter((s) => s.items.length > 0);
                if (q && sections.length === 0) return null;
                const isOpen = q ? true : !!openGroups[group.key];
                return (
                  <div key={group.key} className={`nav-group${isOpen ? '' : ' folded'}`} data-group={group.label}>
                    <div className="nav-group-header" onClick={() => toggleGroup(group.key)}>
                      <span className="nav-group-title"><i className={`fas ${group.icon}`} style={{ marginRight: 7 }}></i>{group.label}</span>
                      <i className="fas fa-chevron-down nav-group-chevron"></i>
                    </div>
                    <div className="nav-group-items">
                      {sections.map((section, i) => (
                        <div key={section.label ?? i} className="sb-section">
                          {section.label && <div className="sb-section-hdr">{section.label}</div>}
                          {section.items.map(item => (
                            <div
                              key={item.key}
                              className={`nav-item${currentScreenKey === item.key ? ' active' : ''}`}
                              data-tip={item.title}
                              onClick={() => selectScreen(item.key)}
                            >
                              <i className={`fas ${item.icon} nav-icon`}></i>
                              <div className="nav-label-wrap"><span className="nav-en">{item.title}</span></div>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </nav>

          <div className="sidebar-footer">
            <span className="sidebar-foot-text">KSA 15% VAT</span>
            <span className="vat-pill">ZATCA</span>
          </div>
        </aside>

        {/* ── Main content ── */}
        <main className="erp-content-area">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
