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
  importdata: { mod: 'Masters', title: 'Import Data', ar: 'استيراد البيانات', icon: 'fa-file-import', prefix: 'IMP-', impact: 'Master Setup', desc: 'Bulk-create Customers, Suppliers and Stock Items from a .csv or .xlsx file — create-only, never overwrites an existing record.', to: '/import-data' },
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
  orgchart:  { mod: 'People',  title: 'Organization Chart',  ar: 'الهيكل التنظيمي',         icon: 'fa-sitemap',   prefix: 'ORG-', impact: 'HR View',    desc: 'Full org chart — reporting hierarchy, department filter, zoom/pan canvas, and CSV export.', to: '/orgchart' },
  chat:      { mod: 'People',  title: 'Internal Chat',       ar: 'الدردشة الداخلية',        icon: 'fa-comments',  prefix: 'CHAT-', impact: 'Communication', desc: 'Message other people in the company directly, or post to the company-wide broadcast channel — live, backed by the database.', to: '/chat' },
  team:      { mod: 'Admin',   title: 'Team & Roles',        ar: 'الفريق والأدوار',          icon: 'fa-user-shield', prefix: 'TEAM-', impact: 'Admin', desc: 'Add team members by email and set their role — Admin, General Manager, Sales Manager, Salesman, Purchasing, Inventory, Accountant, Driver, or Viewer.', to: '/team' },
};

// ── Sidebar groups ─────────────────────────────────────────────────────────────
// A group is a top-level, collapsible sidebar section (Masters, Sales, …). Most
// groups are one flat list of screens (a single unlabeled section); a long
// group like Sales is split into a few labeled sub-sections so it doesn't read
// as one undifferentiated wall of links once expanded.
interface SbItem { key: string; title: string; icon: string }
interface SbSection { label?: string; items: SbItem[] }
interface SbGroup {
  key: string;
  label: string;
  icon: string;
  sections: SbSection[];
}

// Cleared again at the user's request — every page/route still works by
// direct URL; only the menu listing them is empty.
const GROUPS: SbGroup[] = [];
/* previous content (restorable from git history, commit 8afd889):
const _OLD_GROUPS: SbGroup[] = [
  {
    key: 'dashboard', label: 'Dashboard', icon: 'fa-gauge-high',
    sections: [{ items: [
      { key: 'dashboard', title: 'Dashboard', icon: 'fa-gauge-high' },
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
    key: 'purchasing', label: 'Purchasing', icon: 'fa-cart-shopping',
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
    key: 'dispatch', label: 'Dispatch', icon: 'fa-truck-fast',
    sections: [{ items: [
      { key: 'dispatchmanagement', title: 'Dispatch Management', icon: 'fa-truck-fast' },
    ] }],
  },
  {
    key: 'accounting', label: 'Accounting', icon: 'fa-percent',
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
      { key: 'orgchart', title: 'Organization Chart', icon: 'fa-sitemap' },
      { key: 'chat', title: 'Internal Chat', icon: 'fa-comments' },
    ] }],
  },
  {
    key: 'admin', label: 'Admin', icon: 'fa-user-shield',
    sections: [{ items: [
      { key: 'team', title: 'Team & Roles', icon: 'fa-user-shield' },
    ] }],
  },
  {
    key: 'masters', label: 'Masters', icon: 'fa-database',
    sections: [{ items: [
      { key: 'company',   title: 'Company Profile',   icon: 'fa-building'       },
      { key: 'businessmasters', title: 'Business Masters', icon: 'fa-address-book' },
      { key: 'importdata', title: 'Import Data', icon: 'fa-file-import' },
      { key: 'accounts',     title: 'Chart of Accounts',  icon: 'fa-book'           },
    ] }],
  },
];
*/

function todayStr() {
  const d = new Date();
  return `${String(d.getDate()).padStart(2,'0')}-${String(d.getMonth()+1).padStart(2,'0')}-${d.getFullYear()}`;
}

// ── Shell ──────────────────────────────────────────────────────────────────────
export function Shell() {
  const { session } = useAuth();
  const { company } = useCompany();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const myRole = company?.role ?? null;

  const [mini,       setMini]       = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ dashboard: true });
  const [accordion,  setAccordion]  = useState(true);
  const [filter,     setFilter]     = useState('');

  // Phone-width layout: sidebar becomes an overlay drawer behind a hamburger
  // toggle instead of the desktop fixed-width rail. Tracked via matchMedia
  // (not just CSS) so the JS rendering itself — not only the width — changes:
  // on a narrow screen the drawer always shows full labels, ignoring the
  // desktop-only "mini" icon-rail toggle, since a popped-open icon-only
  // drawer would be pointless.
  //
  // Second clause is a safety net for a phone whose browser is requesting the
  // "Desktop site" (Chrome/Safari then report a forced-wide viewport, e.g.
  // ~980px, even though it's still a touchscreen phone) — without it, such a
  // phone falls through to the desktop fixed-width sidebar squeezed into a
  // tiny column instead of the hamburger + drawer.
  // No upper width bound on the touch clause: some "Desktop site" modes force
  // a viewport well past 1024px (observed in practice), and a legitimate wide
  // touchscreen (a large tablet/convertible with no hover) getting the mobile
  // drawer is a far smaller cost than a phone getting the squeezed desktop rail.
  const NARROW_QUERY = '(max-width: 760px), ((pointer: coarse) and (hover: none))';
  const [isNarrow, setIsNarrow] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia(NARROW_QUERY).matches
  );
  // Mobile nav: a bottom tab bar (Dashboard/Sales/Purchasing/Inventory/More),
  // each tab either navigating straight to its one screen or — for a group
  // with several screens — opening a bottom sheet listing them. `sheetFor`
  // holds the open sheet's group key, or the literal 'more' for the sheet
  // listing every group not on the bar, or null when no sheet is open.
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  useEffect(() => {
    const mq = window.matchMedia(NARROW_QUERY);
    const onChange = () => setIsNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const effectiveMini = mini && !isNarrow;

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
    // Trigger a page-level reload of data by dispatching a custom event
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
  // otherwise navigating straight to a URL (or a page refresh) could land you
  // on a screen whose own group is collapsed in the sidebar.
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

  function openScreen(key: string) {
    const s = SCREENS[key];
    if (s?.to) navigate(s.to);
    setSheetFor(null); // close any open mobile sheet after picking a screen; harmless on desktop
  }

  const q = filter.toLowerCase();

  // Flat list of every visible screen, used by the narrow icon rail (mini
  // mode) where there's no room for group/section labels.
  const flatItems = visibleGroups.flatMap((g) => g.sections.flatMap((s) => s.items));

  // ── Mobile bottom tab bar ──────────────────────────────────────────────────
  // Four groups get their own tab; everything else lives under "More" —
  // modelled on a consumer app's bottom nav (Papa John's Home/Order/Deals/
  // Account) rather than the desktop's left-hand rail.
  const BOTTOM_TAB_KEYS = ['dashboard', 'sales', 'purchasing', 'inventory'];
  const bottomGroups = BOTTOM_TAB_KEYS
    .map((k) => visibleGroups.find((g) => g.key === k))
    .filter((g): g is SbGroup => !!g);
  const moreGroups = visibleGroups.filter((g) => !BOTTOM_TAB_KEYS.includes(g.key));

  const ownerGroupKey = currentScreenKey
    ? visibleGroups.find((g) => g.sections.some((s) => s.items.some((it) => it.key === currentScreenKey)))?.key
    : undefined;
  const activeBottomTab = ownerGroupKey
    ? (BOTTOM_TAB_KEYS.includes(ownerGroupKey) ? ownerGroupKey : 'more')
    : undefined;

  function handleBottomTabTap(groupKey: string) {
    const group = bottomGroups.find((g) => g.key === groupKey);
    if (!group) return;
    const items = group.sections.flatMap((s) => s.items);
    if (items.length === 1) {
      openScreen(items[0].key);
    } else {
      setSheetFor(groupKey);
    }
  }

  // ── Mobile floating action button ──────────────────────────────────────────
  // A single primary "create" shortcut that floats above the bottom tab bar,
  // contextual to whichever transaction screen is currently open (Vyapar-style
  // "Add New Sale" button) — hidden on screens with no single obvious "new"
  // action (Dashboard, reports, masters, read-only views).
  const FAB_TARGETS: Record<string, string> = {
    salesorder: 'New Sales Order',
    deliverynote: 'New Delivery Note',
    salesinvoice: 'New Sales Invoice',
    creditnote: 'New Credit Note',
    purchaseorder: 'New Purchase Order',
    grn: 'New GRN',
    purchaseinvoice: 'New Purchase Invoice',
  };
  const fabLabel = currentScreenKey ? FAB_TARGETS[currentScreenKey] : undefined;
  function handleFabTap() {
    if (!currentScreenKey) return;
    const s = SCREENS[currentScreenKey];
    if (s?.to) navigate(`${s.to}?new=1`);
  }

  // Shared footer block (role, email, sync) — shown at the bottom of the
  // desktop rail, and reused inside the mobile "More" sheet where it stands
  // in for an "Account" tab.
  const footerBlock = (
    <>
      <div className="sb-sync-row">
        <span className="sb-sync-label">
          <i className="fas fa-circle sb-sync-dot"></i>
          Last sync: {syncAge}
        </span>
        <button
          className={`sb-sync-btn${syncing ? ' spinning' : ''}`}
          onClick={handleSync}
          title="Sync now"
          disabled={syncing}
        >
          <i className="fas fa-rotate-right"></i>
        </button>
      </div>
      <div className="sb-role-box">
        <span className="sb-role-badge">{roleName}</span>
      </div>
      <div className="sb-meta-line">
        <span title={session?.user.email ?? ''}>{session?.user.email ?? ''}</span>
        <strong>{todayStr()}</strong>
      </div>
    </>
  );

  if (isNarrow) {
    const sheetGroup = sheetFor && sheetFor !== 'more' ? bottomGroups.find((g) => g.key === sheetFor) : undefined;

    return (
      <div className="erp-shell erp-shell-mobile">
        {/* ── Top brand bar ── */}
        <div className="sb-mobile-topbar">
          <div className="sb-mobile-brand">
            <i className="fas fa-layer-group"></i>
            <span>KSA ERP</span>
          </div>
        </div>

        {/* ── Main content ── */}
        <main className="sb-main sb-main-mobile">
          <Outlet />
        </main>

        {/* ── Bottom sheet: a bottom-tab group with several screens, or "More" ── */}
        {sheetFor && (
          <>
            <div className="sb-backdrop" onClick={() => setSheetFor(null)} />
            <div className="sb-sheet">
              <div className="sb-sheet-hdr">
                <span>{sheetFor === 'more' ? 'More' : sheetGroup?.label}</span>
                <button className="sb-sheet-close" onClick={() => setSheetFor(null)}>
                  <i className="fas fa-xmark"></i>
                </button>
              </div>
              <div className="sb-sheet-body">
                {sheetFor === 'more' ? (
                  <>
                    <div className="sb-search-box sb-sheet-search">
                      <i className="fas fa-search"></i>
                      <input
                        type="text"
                        placeholder="Search screen..."
                        value={filter}
                        onChange={e => setFilter(e.target.value)}
                      />
                    </div>
                    {moreGroups.map(group => {
                      const sections = group.sections
                        .map((s) => ({ ...s, items: s.items.filter((it) => !q || it.title.toLowerCase().includes(q)) }))
                        .filter((s) => s.items.length > 0);
                      if (q && sections.length === 0) return null;
                      return (
                        <div key={group.key} className="sb-sheet-group">
                          <div className="sb-sheet-group-hdr">
                            <i className={`fas ${group.icon}`}></i>
                            <span>{group.label}</span>
                          </div>
                          {sections.map((section, i) => (
                            <div key={section.label ?? i} className="sb-section">
                              {section.label && <div className="sb-section-hdr">{section.label}</div>}
                              <div className="sb-list">
                                {section.items.map(item => (
                                  <div
                                    key={item.key}
                                    className={`sb-link${currentScreenKey === item.key ? ' active' : ''}`}
                                    onClick={() => openScreen(item.key)}
                                  >
                                    <i className={`fas ${item.icon} sb-link-icon`}></i>
                                    <span>{item.title}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                    <div className="sb-sheet-footer">{footerBlock}</div>
                  </>
                ) : (
                  sheetGroup?.sections.map((section, i) => (
                    <div key={section.label ?? i} className="sb-section">
                      {section.label && <div className="sb-section-hdr">{section.label}</div>}
                      <div className="sb-list">
                        {section.items.map(item => (
                          <div
                            key={item.key}
                            className={`sb-link${currentScreenKey === item.key ? ' active' : ''}`}
                            onClick={() => openScreen(item.key)}
                          >
                            <i className={`fas ${item.icon} sb-link-icon`}></i>
                            <span>{item.title}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </>
        )}

        {/* ── Floating primary action button ── */}
        {fabLabel && !sheetFor && (
          <button className="sb-fab" onClick={handleFabTap}>
            <i className="fa-solid fa-plus"></i>
            <span>{fabLabel}</span>
          </button>
        )}

        {/* ── Bottom tab bar ── */}
        <nav className="sb-bottom-tabbar">
          {bottomGroups.map(group => (
            <button
              key={group.key}
              className={`sb-bottom-tab${activeBottomTab === group.key ? ' active' : ''}`}
              onClick={() => handleBottomTabTap(group.key)}
            >
              <i className={`fas ${group.icon}`}></i>
              <span>{group.label}</span>
            </button>
          ))}
          <button
            className={`sb-bottom-tab${activeBottomTab === 'more' ? ' active' : ''}`}
            onClick={() => setSheetFor('more')}
          >
            <i className="fas fa-ellipsis"></i>
            <span>More</span>
          </button>
        </nav>
      </div>
    );
  }

  return (
    <div className="erp-shell">
      {/* ── Sidebar (desktop rail) ── */}
      <aside className={`sb${effectiveMini ? ' mini' : ''}`} id="sb">
        <div>
          {/* Top bar */}
          <div className="sb-top">
            <div className="sb-brand">
              <i className="fas fa-layer-group"></i>
              <span>KSA ERP</span>
            </div>
            <div className="sb-top-actions">
              {!mini && (
                <button className="sb-btn" title="Collapse / Expand All" onClick={toggleAllGroups}>
                  <i className="fas fa-compress-alt"></i>
                </button>
              )}
              <button
                className="sb-btn"
                title={mini ? 'Expand Sidebar' : 'Hide Sidebar (Narrow Rail)'}
                onClick={() => setMini(m => !m)}
              >
                <i className={`fas ${mini ? 'fa-angles-right' : 'fa-angles-left'}`}></i>
              </button>
            </div>
          </div>

          {/* Search + accordion toggle */}
          {!effectiveMini && (
            <div className="sb-controls">
              <div className="sb-search-box">
                <i className="fas fa-search"></i>
                <input
                  ref={filterRef}
                  type="text"
                  placeholder="Search screen..."
                  value={filter}
                  onChange={e => setFilter(e.target.value)}
                />
              </div>
              <div className="sb-mode-row">
                <label>
                  <input
                    type="checkbox"
                    checked={accordion}
                    onChange={e => setAccordion(e.target.checked)}
                  />
                  Auto-collapse others
                </label>
              </div>
            </div>
          )}

          {/* Groups — mini mode collapses everything to a flat icon-only rail */}
          <nav className="sb-menu">
            {effectiveMini ? (
              flatItems.map(item => (
                <div
                  key={item.key}
                  className={`sb-link sb-link-mini${currentScreenKey === item.key ? ' active' : ''}`}
                  title={item.title}
                  onClick={() => openScreen(item.key)}
                >
                  <i className={`fas ${item.icon}`}></i>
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
                  <div key={group.key} className={`sb-group${isOpen ? ' open' : ''}`}>
                    <div className="sb-group-hdr" onClick={() => toggleGroup(group.key)}>
                      <i className={`fas ${group.icon} sb-group-icon`}></i>
                      <span>{group.label}</span>
                      <i className={`fas fa-chevron-${isOpen ? 'down' : 'right'} sb-group-caret`} />
                    </div>
                    {isOpen && (
                      <div className="sb-sections">
                        {sections.map((section, i) => (
                          <div key={section.label ?? i} className="sb-section">
                            {section.label && <div className="sb-section-hdr">{section.label}</div>}
                            <div className="sb-list">
                              {section.items.map(item => (
                                <div
                                  key={item.key}
                                  className={`sb-link${currentScreenKey === item.key ? ' active' : ''}`}
                                  onClick={() => openScreen(item.key)}
                                >
                                  <i className={`fas ${item.icon} sb-link-icon`}></i>
                                  <span>{item.title}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </nav>
        </div>

        {/* Footer: role + user + date */}
        {!effectiveMini && <div className="sb-foot">{footerBlock}</div>}
        {effectiveMini && (
          <div className="sb-foot sb-foot-mini" title={`${roleName} · ${session?.user.email ?? ''}`}>
            <button
              className={`sb-sync-btn${syncing ? ' spinning' : ''}`}
              onClick={handleSync}
              title="Sync now"
              disabled={syncing}
            >
              <i className="fas fa-rotate-right"></i>
            </button>
          </div>
        )}
      </aside>

      {/* ── Main content ── */}
      <main className="sb-main">
        <Outlet />
      </main>
    </div>
  );
}
