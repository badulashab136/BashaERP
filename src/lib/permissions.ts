/**
 * permissions.ts — role-based navigation/screen access, UI-only (no database
 * enforcement). The roles themselves match the vocabulary already built into
 * the `invite_company_member` database function, so a role picked here lines
 * up with what the backend will actually accept.
 *
 * This governs which screens show in the sidebar and are reachable at all —
 * it does not yet lock individual fields or buttons within a screen a role
 * can open (e.g. a Viewer can still see Save/Delete controls on a page they
 * have access to). That's a reasonable next step, not covered here.
 */

export type Role =
  | 'admin'
  | 'generalManager'
  | 'salesManager'
  | 'sales'
  | 'purchasing'
  | 'inventory'
  | 'accountant'
  | 'driver'
  | 'viewer';

export const ALL_ROLES: Role[] = [
  'admin', 'generalManager', 'salesManager', 'sales', 'purchasing', 'inventory', 'accountant', 'driver', 'viewer',
];

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  generalManager: 'General Manager',
  salesManager: 'Sales Manager',
  sales: 'Salesman (Sales — Data Entry)',
  purchasing: 'Purchasing (Data Entry)',
  inventory: 'Inventory (Data Entry)',
  accountant: 'Accountant',
  driver: 'Driver',
  viewer: 'Viewer (Read-only)',
};

export function roleLabel(role: string | null | undefined): string {
  if (role && role in ROLE_LABELS) return ROLE_LABELS[role as Role];
  return role || 'Member';
}

// Screen keys match Shell.tsx's SCREENS registry, plus 'team' for the new
// Team & Roles admin page.
//
// A plain Salesman ('sales') gets a deliberately narrow set — just enough to
// work their own customers day to day — rather than the full Sales module a
// Sales Manager gets:
// 'inventory' is the single tabbed Inventory screen (Stock on Hand / Stock
// Position / Stock Adjustments / Stock Transfer / Cycle Count / Batch &
// Expiry). It's granted alongside the old per-screen keys below, which
// InventoryPage still checks individually to decide which tabs a role
// actually sees inside that one screen. Likewise 'businessmasters' is the
// single tabbed Customers / Suppliers / Stock Items screen — granted
// alongside 'customer' / 'supplier' / 'stockitem', which BusinessMastersPage
// checks individually per tab, same pattern as Inventory. Purchasing doesn't
// get 'inventory' — Stock Items (its only tab there before) now lives under
// 'businessmasters' instead, and Purchasing has no access to the other
// Inventory tabs, so the Inventory screen would otherwise show empty for it.
// Same pattern again for 'purchasing' — the single tabbed Purchase Orders /
// Goods In Transit / GRN / Purchase Invoices screen — granted alongside the
// four old per-screen keys, which PurchasingPage checks individually per tab.
// And again for 'dispatchmanagement' — Dispatch Report / Driver Performance /
// Driver App / Drivers, pulled out of the Sales menu into its own top-level
// sidebar entry — granted alongside the four old per-screen keys, which
// DispatchManagementPage checks individually per tab.
const SALES_SCREENS = ['salesorder', 'stockonhand', 'inventory', 'customerstatement', 'pricelist', 'dispatch', 'dispatchmanagement'];
const SALES_MANAGER_SCREENS = [
  'customer', 'businessmasters', 'importdata', 'salesorder', 'deliverynote', 'salesinvoice', 'creditnote', 'stockonhand', 'inventory',
  'customerstatement', 'pricelist', 'costofsales', 'dispatch', 'driverperformance', 'driver', 'dispatchmanagement',
];
const PURCHASING_SCREENS = ['purchasing', 'purchaseorder', 'goodsintransit', 'grn', 'purchaseinvoice', 'supplier', 'stockitem', 'businessmasters', 'importdata'];
const INVENTORY_SCREENS = ['stockonhand', 'stockposition', 'stockadjustment', 'stockitem', 'inventory', 'businessmasters', 'importdata'];
const ACCOUNTANT_SCREENS = ['accounts', 'vatreturn', 'arapaging', 'receiptvoucher', 'paymentvoucher', 'company', 'customerstatement', 'costofsales'];
const VIEWER_SCREENS = [
  'customer', 'supplier', 'stockitem', 'businessmasters', 'stockonhand', 'stockposition', 'inventory',
  'purchasing', 'purchaseorder', 'goodsintransit', 'grn', 'purchaseinvoice',
  'salesorder', 'deliverynote', 'salesinvoice', 'creditnote', 'dispatch', 'driverperformance', 'dispatchmanagement',
  'customerstatement', 'pricelist', 'costofsales', 'receiptvoucher', 'paymentvoucher',
];
const COMMON_SCREENS = ['dashboard', 'orgchart', 'chat', 'styleguide']; // not business-sensitive; visible to every non-driver role

const SCREEN_ACCESS: Record<Role, string[] | 'all'> = {
  admin: 'all',
  generalManager: 'all', // everything except Team — handled as a special case below
  salesManager: [...SALES_MANAGER_SCREENS, ...COMMON_SCREENS],
  sales: [...SALES_SCREENS, ...COMMON_SCREENS],
  purchasing: [...PURCHASING_SCREENS, ...COMMON_SCREENS],
  inventory: [...INVENTORY_SCREENS, ...COMMON_SCREENS],
  accountant: [...ACCOUNTANT_SCREENS, ...COMMON_SCREENS],
  viewer: [...VIEWER_SCREENS, ...COMMON_SCREENS],
  driver: [], // drivers use their own /driver/deliveries route, handled separately in Shell
};

// The Team & Roles page is deliberately admin-only (not even General Manager),
// per the explicit choice made when this was scoped.
export function canManageTeam(role: string | null | undefined): boolean {
  return role === 'admin';
}

export function canSeeScreen(role: string | null | undefined, screenKey: string): boolean {
  if (screenKey === 'team') return canManageTeam(role);
  const r = (role ?? 'viewer') as Role;
  const access = SCREEN_ACCESS[r];
  if (access === undefined) return false; // unknown role string -> no access, safest default
  if (access === 'all') return true;
  return access.includes(screenKey);
}

// A plain Salesman sees quantities on Stock on Hand, never cost or value —
// those stay with Inventory/Admin/Manager roles.
export function canSeeStockCost(role: string | null | undefined): boolean {
  return role !== 'sales';
}

// A plain Salesman's Dispatch view is read-only and scoped to their own
// customers (applied by the page itself); a Sales Manager keeps full control.
export function canManageDispatch(role: string | null | undefined): boolean {
  return role !== 'sales';
}
