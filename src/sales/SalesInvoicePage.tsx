import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import './SalesInvoicePage.css';
import '../shared/printDocument.css';
import Dropdown from '../components/Dropdown';
import SearchableDropdown from '../components/SearchableDropdown';
import { loadCompanyHeader, loadApprovalRulesCache } from '../company/CompanyProfilePage';
import { useCompany } from '../company/CompanyContext';
import { useAuth } from '../auth/AuthProvider';
import { resolvePreparedBy, printDateToday } from '../shared/printHelpers';
import { buildZatcaQrDataUrl } from '../lib/zatcaQr';
import { fetchSalesDocuments, upsertSalesDocument, deleteSalesDocument, type SalesDocRow } from '../lib/salesDocuments';
import { nextDocumentNumber } from '../lib/numbering';
import { patchMasterRowData, appendToMasterRowArray, newRowId } from '../lib/masterRows';
import { fetchUserProfile } from '../lib/userProfiles';
import ItemHistoryPopup from '../components/ItemHistoryPopup';

/* ─── Types ─── */
interface SILine {
  id: string;
  itemId: string;
  description: string;
  code: string;
  unit: string;
  qty: number;
  price: number;
  discPct: number;
  vatPct: number;
}

type SIStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Rejected' | 'Paid' | 'Cancelled';

interface SalesInvoice {
  id: string;
  invoiceNumber: string;
  status: SIStatus;

  /* Source documents — always has an SO; optionally raised from a specific DN */
  soId: string;
  soNumber: string;
  dnId: string;
  dnNumber: string;

  /* Customer details */
  customerName: string;
  customerId: string | null;
  customerSegment: string;
  customerVat: string;
  customerCr: string;
  customerAddress: string;
  customerContact: string;
  customerPhone: string;
  customerEmail: string;
  paymentTerms: string;

  /* Invoice info */
  invoiceDate: string;
  dueDate: string;
  warehouseId: string;

  lines: SILine[];
  notes: string;

  /* Approval */
  approverName: string;
  approvedOn: string;

  /* The signed amount of this invoice currently reflected in the customer's
     balance on Customer Master (positive = outstanding debt posted). Lets
     saving the same invoice again — after an edit, an approval, or a status
     change — adjust the balance by only the difference, instead of double-
     counting or leaving stale amounts behind. */
  postedAmount: number;
}

/* ─── Shared-store reference data this module reads (read-only) ─── */
interface SOLineRef { id: string; itemId: string; description: string; code: string; unit: string; qty: number; price: number; discPct: number; vatPct: number; }
interface SORef {
  id: string; soNumber: string; status: string;
  customerName: string; customerId: string | null; customerSegment: string; customerVat: string; customerCr: string; customerAddress: string;
  customerContact: string; customerPhone: string; customerEmail: string; paymentTerms: string;
  warehouseId: string;
  lines: SOLineRef[];
}
interface DNLineRef { id: string; itemId: string; description: string; code: string; unit: string; deliveredQty: number; price: number; }
interface DNRef {
  id: string; dnNumber: string; status: string; soId: string; soNumber: string;
  customerName: string; customerId: string | null; customerSegment: string; customerVat: string; customerCr: string; customerAddress: string;
  customerContact: string; customerPhone: string; customerEmail: string;
  warehouseId: string;
  lines: DNLineRef[];
}

const SI_STORAGE = 'ksa_erp_sales_invoices_v1';
const SO_STORAGE = 'ksa_erp_sales_orders_v1';
const DN_STORAGE = 'ksa_erp_delivery_notes_v1';
const CUSTOMER_STORAGE = 'ksa_erp_customers_v1';
const WH_STORAGE = 'ksa_erp_warehouses_v1';

interface WarehouseRef { id: string; nameEn: string; active: boolean; }
function loadWarehouseRefs(): WarehouseRef[] {
  try {
    const raw = localStorage.getItem(WH_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return data.filter((w: any) => w.active !== false).map((w: any) => ({ id: w.id, nameEn: w.nameEn, active: true }));
    }
  } catch {}
  return [];
}
const DEFAULT_VAT = 15;
const STATUSES: SIStatus[] = ['Draft', 'Pending Approval', 'Approved', 'Rejected', 'Paid', 'Cancelled'];
// SOs an invoice can be raised against directly
const ELIGIBLE_SO_STATUSES = ['Approved'];
// DNs an invoice can be raised against — approved deliveries
const ELIGIBLE_DN_STATUSES = ['Approved'];

function loadEligibleSOs(): SORef[] {
  try {
    const raw = localStorage.getItem(SO_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return data.filter((s: any) => ELIGIBLE_SO_STATUSES.includes(s.status));
    }
  } catch {}
  return [];
}
function loadEligibleDNs(): DNRef[] {
  try {
    const raw = localStorage.getItem(DN_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return data.filter((d: any) => ELIGIBLE_DN_STATUSES.includes(d.status));
    }
  } catch {}
  return [];
}
function loadAnySO(soId: string): SORef | undefined {
  try {
    const raw = localStorage.getItem(SO_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return data.find((s: any) => s.id === soId);
    }
  } catch {}
  return undefined;
}

/* ─── Direct Invoice mode — customer and stock-item master lookups, shared
   with the same localStorage the Sales Order page reads, so a Direct
   Invoice's customer/item pickers are the real masters, not a copy. ─── */
const ITEM_STORAGE = 'tallyprime_ksa_stock_items_v2';
interface StockItemRef { id: string; nameEn: string; skuCode: string; baseUom: string; stdSellingPrice: number; wholesaleRate: number; vatRate: number; stockQty: number; }
interface CustomerRef {
  id: string; nameEn: string; segment: string; vat: string; cr: string; address: string; paymentTerms: string;
  creditLimit: number; balance: number; salesman: string; requiresApproval: boolean; manualStatus: string;
  city?: string;
  contacts: { name: string; phone: string; email: string; primary: boolean }[];
}
function composeAddress(c: any): string {
  const parts = [[c.bldgNo, c.street].filter(Boolean).join(' '), c.district, c.city, c.region, c.postal].filter((p: string) => p && p.trim());
  return parts.join(', ');
}
function loadCustomerRefs(): CustomerRef[] {
  try {
    const raw = localStorage.getItem(CUSTOMER_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.map((c: any) => ({
          id: c.id, nameEn: c.nameEn, segment: c.segment || '', vat: c.vat, cr: c.cr,
          address: composeAddress(c), paymentTerms: c.paymentTerms,
          creditLimit: c.creditLimit || 0, balance: c.balance || 0, salesman: c.salesman || '',
          requiresApproval: !!c.requiresApproval, manualStatus: c.manualStatus || 'Active',
          city: c.city || '',
          contacts: Array.isArray(c.contacts) ? c.contacts : [],
        }));
      }
    }
  } catch {}
  return [];
}
function customerPrimaryContact(c: CustomerRef): { name: string; phone: string; email: string } {
  const primary = c.contacts.find(x => x.primary) || c.contacts[0];
  return { name: primary?.name || '', phone: primary?.phone || '', email: primary?.email || '' };
}
function loadStockItemRefs(): StockItemRef[] {
  try {
    const raw = localStorage.getItem(ITEM_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.filter((it: any) => it.active !== false).map((it: any) => ({
          id: it.id, nameEn: it.nameEn, skuCode: it.skuCode, baseUom: it.baseUom,
          stdSellingPrice: it.stdSellingPrice || 0, wholesaleRate: it.wholesaleRate || 0,
          vatRate: typeof it.vatRate === 'number' ? it.vatRate : 0,
          stockQty: Array.isArray(it.godowns) ? it.godowns.reduce((s: number, g: any) => s + (Number(g.qty) || 0), 0) : 0,
        }));
      }
    }
  } catch {}
  return [];
}

/* ─── Pending draft — when adding a new customer or stock item from a Direct
   Invoice, save the in-progress invoice here, navigate to the real master to
   fill in full details, and resume + auto-fill when we come back. Separate
   storage key from Sales Order's own pending-draft, so the two don't clash
   if both happen to have an in-progress draft at once. ─── */
interface PendingDraft {
  invoice: SalesInvoice;
  wasEditing: boolean;
  pendingKind: 'customer' | 'item';
  pendingName: string;
  pendingLineId?: string;
}
const DRAFT_STORAGE = 'ksa_erp_si_pending_draft_v1';
function savePendingDraft(d: PendingDraft) {
  try { localStorage.setItem(DRAFT_STORAGE, JSON.stringify(d)); } catch {}
}
function loadPendingDraft(): PendingDraft | null {
  try { const raw = localStorage.getItem(DRAFT_STORAGE); if (raw) return JSON.parse(raw); } catch {}
  return null;
}
function clearPendingDraft() {
  try { localStorage.removeItem(DRAFT_STORAGE); } catch {}
}

/** The up-to-3-name approver pool from Company Profile's Approvals tab. */
function loadApproverNames(): string[] {
  return loadApprovalRulesCache().approvers;
}
/** The approver assigned to Sales Invoice in Company Profile's Approvals tab, if any. */
function loadDefaultSIApprover(): string {
  return loadApprovalRulesCache().bySalesInvoice;
}

function loadInvoices(): SalesInvoice[] {
  try {
    const d = localStorage.getItem(SI_STORAGE);
    if (d) return JSON.parse(d);
  } catch {}
  return [];
}
function saveInvoices(list: SalesInvoice[]) {
  try { localStorage.setItem(SI_STORAGE, JSON.stringify(list)); } catch {}
}

function uid() { return crypto.randomUUID(); }
function lineUid() { return 'siln-' + Math.random().toString(36).slice(2, 9); }
function blankLine(): SILine { return { id: lineUid(), itemId: '', description: '', code: '', unit: '', qty: 0, price: 0, discPct: 0, vatPct: 0 }; }

function nextInvoiceNumber(list: SalesInvoice[]) {
  const nums = list.map(s => parseInt(s.invoiceNumber.replace(/[^0-9]/g, ''), 10)).filter(n => !isNaN(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `SINV-${String(next).padStart(4, '0')}`;
}

/** Net 30 / Net 15 / COD, etc. — pulls the day count out of the payment-terms text (defaults to 30). */
function dueDateFrom(invoiceDate: string, paymentTerms: string): string {
  if (!invoiceDate) return '';
  const match = paymentTerms.match(/\d+/);
  const days = match ? parseInt(match[0], 10) : (/cod|cash/i.test(paymentTerms) ? 0 : 30);
  const d = new Date(invoiceDate);
  if (isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function blankInvoice(list: SalesInvoice[]): SalesInvoice {
  const invoiceDate = new Date().toISOString().slice(0, 10);
  const paymentTerms = '';
  return {
    id: uid(),
    invoiceNumber: nextInvoiceNumber(list),
    status: 'Draft',
    soId: '', soNumber: '', dnId: '', dnNumber: '',
    customerName: '', customerId: null, customerSegment: '', customerVat: '', customerCr: '', customerAddress: '',
    customerContact: '', customerPhone: '', customerEmail: '', paymentTerms,
    invoiceDate, dueDate: dueDateFrom(invoiceDate, paymentTerms),
    warehouseId: '',
    lines: [],
    notes: '',
    approverName: loadDefaultSIApprover(),
    approvedOn: '',
    postedAmount: 0,
  };
}

/* ─── Mapping to/from the shared `sales_documents` table ─── */
function siToRow(si: SalesInvoice, companyId: string): SalesDocRow & { company_id: string } {
  return {
    id: si.id,
    company_id: companyId,
    doc_type: 'sales_invoice',
    doc_number: si.invoiceNumber,
    status: si.status,
    original_id: si.soId || null, original_number: si.soNumber || null,
    secondary_id: si.dnId || null, secondary_number: si.dnNumber || null,
    customer_name: si.customerName,
    customer_id: si.customerId || null,
    customer_segment: si.customerSegment || null,
    customer_vat: si.customerVat || null,
    customer_cr: si.customerCr || null,
    customer_address: si.customerAddress || null,
    customer_contact: si.customerContact || null,
    customer_phone: si.customerPhone || null,
    customer_email: si.customerEmail || null,
    payment_terms: si.paymentTerms || null,
    customer_credit_limit: null,
    customer_balance: null,
    doc_date: si.invoiceDate,
    due_date: si.dueDate || null,
    delivery_date: null,
    delivery_address: null,
    shipping_terms: null,
    currency: null,
    reference: null,
    warehouse_id: si.warehouseId || null,
    delivered_by: null,
    reason: null,
    lines: si.lines,
    notes: si.notes || null,
    approver_name: si.approverName || null,
    approved_on: si.approvedOn || null,
    posted_amount: si.postedAmount || 0,
    created_at: '', updated_at: '',
  };
}

function rowToSi(r: SalesDocRow): SalesInvoice {
  return {
    id: r.id,
    invoiceNumber: r.doc_number,
    status: (r.status as SIStatus) || 'Draft',
    soId: r.original_id || '',
    soNumber: r.original_number || '',
    dnId: r.secondary_id || '',
    dnNumber: r.secondary_number || '',
    customerName: r.customer_name || '',
    customerId: r.customer_id || null,
    customerSegment: r.customer_segment || '',
    customerVat: r.customer_vat || '',
    customerCr: r.customer_cr || '',
    customerAddress: r.customer_address || '',
    customerContact: r.customer_contact || '',
    customerPhone: r.customer_phone || '',
    customerEmail: r.customer_email || '',
    paymentTerms: r.payment_terms || '',
    invoiceDate: r.doc_date,
    dueDate: r.due_date || '',
    warehouseId: r.warehouse_id || '',
    lines: (r.lines as unknown as SILine[]) || [],
    notes: r.notes || '',
    approverName: r.approver_name || '',
    approvedOn: r.approved_on || '',
    postedAmount: r.posted_amount || 0,
  };
}

function soLineToSI(l: SOLineRef): SILine {
  return { id: lineUid(), itemId: l.itemId, description: l.description, code: l.code, unit: l.unit, qty: l.qty, price: l.price, discPct: l.discPct || 0, vatPct: l.vatPct ?? 0 };
}
function dnLineToSI(l: DNLineRef): SILine {
  return { id: lineUid(), itemId: l.itemId, description: l.description, code: l.code, unit: l.unit, qty: l.deliveredQty, price: l.price, discPct: 0, vatPct: DEFAULT_VAT };
}

/* ─── Line math ─── */
function lineGross(l: SILine) { return (l.qty || 0) * (l.price || 0); }
function lineTaxable(l: SILine) { return lineGross(l) * (1 - (l.discPct || 0) / 100); }
function lineDiscAmt(l: SILine) { return lineGross(l) * ((l.discPct || 0) / 100); }
function lineVatAmt(l: SILine) { return lineTaxable(l) * ((l.vatPct ?? DEFAULT_VAT) / 100); }
function lineTotal(l: SILine) { return lineTaxable(l) + lineVatAmt(l); }

function invTotals(lines: SILine[]) {
  const subtotal = lines.reduce((s, l) => s + lineGross(l), 0);
  const taxable = lines.reduce((s, l) => s + lineTaxable(l), 0);
  const discount = lines.reduce((s, l) => s + lineDiscAmt(l), 0);
  const vat = lines.reduce((s, l) => s + lineVatAmt(l), 0);
  return { subtotal, taxable, discount, vat, total: taxable + vat };
}

function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

/** Adjusts a customer's balance on Customer Master by the given signed amount,
 *  matched by name (Sales Invoice doesn't carry a customer id). No-op if the
 *  customer can't be found — the invoice itself still saves either way. */
function adjustCustomerBalance(customerId: string | null, customerName: string, delta: number) {
  if ((!customerId && !customerName) || !delta) return;
  try {
    const raw = localStorage.getItem(CUSTOMER_STORAGE);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return;
    // Prefer matching by id (stable, survives renames); fall back to name for
    // older documents saved before customerId was captured.
    const idx = customerId ? data.findIndex((c: any) => c.id === customerId)
      : data.findIndex((c: any) => c.nameEn === customerName);
    if (idx === -1) return;
    data[idx] = { ...data[idx], balance: (data[idx].balance || 0) + delta };
    localStorage.setItem(CUSTOMER_STORAGE, JSON.stringify(data));
  } catch {}
}

/** Approved = outstanding debt on the customer's balance; Paid clears it (no
 *  separate payment/receipt ledger exists yet, so marking an invoice Paid is
 *  treated as settling it); every other status has no balance effect. Posts
 *  only the difference from what this invoice last posted, so re-saving after
 *  an edit or a status change adjusts the balance rather than double-counting. */
function applyPosting(form: SalesInvoice): SalesInvoice {
  const total = invTotals(form.lines).total;
  const targetEffect = form.status === 'Approved' ? total : 0;
  const delta = targetEffect - (form.postedAmount || 0);
  if (delta !== 0) adjustCustomerBalance(form.customerId, form.customerName, delta);
  return { ...form, postedAmount: targetEffect };
}

interface Toast { id: number; msg: string; }

/* ─── Linked Credit Notes (raised against this Sales Invoice) ─── */
const CN_STORAGE = 'ksa_erp_credit_notes_v1';
interface LinkedDoc { id: string; number: string; date: string; status: string; }
function loadLinkedCreditNotes(siId: string): LinkedDoc[] {
  try {
    const raw = localStorage.getItem(CN_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.filter((c: any) => c.siId === siId)
          .map((c: any) => ({ id: c.id, number: c.cnNumber, date: c.cnDate, status: c.status }));
      }
    }
  } catch {}
  return [];
}

/* ═══════════════════════════════════════════════════════════
   SalesInvoicePage — customer bill, raised directly from an Approved
   Sales Order, or from a confirmed Delivery Note (delivered qty only)
═══════════════════════════════════════════════════════════ */
export default function SalesInvoicePage() {
  const { company: activeCompany } = useCompany();
  const companyId = activeCompany?.companyId ?? null;
  const { session } = useAuth();
  const isSalesman = activeCompany?.role === 'sales';
  const [mySalesmanEmployeeId, setMySalesmanEmployeeId] = useState<string | null>(null);
  useEffect(() => {
    if (!companyId || !isSalesman || !session?.user.id) return;
    let active = true;
    (async () => {
      const profile = await fetchUserProfile(companyId, session.user.id);
      if (active) setMySalesmanEmployeeId(profile?.salesmanEmployeeId || null);
    })();
    return () => { active = false; };
  }, [companyId, isSalesman, session?.user.id]);
  const [invoices, setInvoices] = useState<SalesInvoice[]>(loadInvoices);
  const [eligibleSOs, setEligibleSOs] = useState<SORef[]>(loadEligibleSOs);
  const [approverNames, setApproverNames] = useState<string[]>(loadApproverNames);
  const [company] = useState(() => loadCompanyHeader());
  const preparedBy = resolvePreparedBy(session?.user?.email);
  const [zatcaQrUrl, setZatcaQrUrl] = useState('');
  const [view, setView] = useState<'list' | 'form'>('list');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<SalesInvoice>(() => blankInvoice([]));
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastRef = useRef(0);
  const [searchParams, setSearchParams] = useSearchParams();
  const appliedParam = useRef(false);
  const navigate = useNavigate();
  const [linkedCreditNotes, setLinkedCreditNotes] = useState<LinkedDoc[]>([]);
  const [showCreditOverride, setShowCreditOverride] = useState(false);
  const [overrideAction, setOverrideAction] = useState<'limit_change' | 'over_limit_approval'>('limit_change');
  const [overrideNewLimit, setOverrideNewLimit] = useState(0);
  const [overrideReason, setOverrideReason] = useState('');
  // 'so' = raised from an Approved Sales Order/Delivery Note (existing flow, unchanged).
  // 'direct' = Direct Invoice — customer and line items picked right here, no SO required.
  const [mode, setMode] = useState<'so' | 'direct'>('so');
  const [historyLine, setHistoryLine] = useState<SILine | null>(null);
  const [customers, setCustomers] = useState<CustomerRef[]>(loadCustomerRefs);
  // A Salesman only sees/creates invoices for customers linked to their own
  // salesman record (set by an admin on the Team & Roles page).
  const scopedCustomers = isSalesman
    ? customers.filter(c => mySalesmanEmployeeId && c.salesman === mySalesmanEmployeeId)
    : customers;
  const [items, setItems] = useState<StockItemRef[]>(loadStockItemRefs);
  const [warehouses, setWarehouses] = useState<WarehouseRef[]>(loadWarehouseRefs);

  useEffect(() => {
    if (view === 'form' && form.id) {
      setLinkedCreditNotes(loadLinkedCreditNotes(form.id));
    }
  }, [view, form.id]);

  useEffect(() => {
    setEligibleSOs(loadEligibleSOs());
    setApproverNames(loadApproverNames());
    setCustomers(loadCustomerRefs());
    setItems(loadStockItemRefs());
    setWarehouses(loadWarehouseRefs());
  }, [view]);

  // Resume a draft after creating a new Customer / Stock Item from a Direct Invoice
  useEffect(() => {
    const draft = loadPendingDraft();
    if (!draft) return;
    clearPendingDraft();
    const freshCustomers = loadCustomerRefs();
    const freshItems = loadStockItemRefs();
    setCustomers(freshCustomers);
    setItems(freshItems);

    let resumed = draft.invoice;
    if (draft.pendingKind === 'customer') {
      const match = freshCustomers.find(c => c.nameEn.trim().toLowerCase() === draft.pendingName.trim().toLowerCase());
      if (match) {
        const c = customerPrimaryContact(match);
        const paymentTerms = match.paymentTerms || resumed.paymentTerms;
        resumed = {
          ...resumed,
          customerName: match.nameEn, customerId: match.id, customerSegment: match.segment, customerVat: match.vat,
          customerCr: match.cr, customerAddress: match.address, customerContact: c.name, customerPhone: c.phone,
          customerEmail: c.email, paymentTerms,
          dueDate: dueDateFrom(resumed.invoiceDate, paymentTerms),
        };
      }
    } else if (draft.pendingKind === 'item' && draft.pendingLineId) {
      const match = freshItems.find(i => i.nameEn.trim().toLowerCase() === draft.pendingName.trim().toLowerCase());
      if (match) {
        resumed = {
          ...resumed,
          lines: resumed.lines.map(l => l.id === draft.pendingLineId ? {
            ...l, itemId: match.id, description: match.nameEn, code: match.skuCode, unit: match.baseUom,
            price: match.stdSellingPrice || match.wholesaleRate || l.price, vatPct: match.vatRate,
          } : l),
        };
      }
    }
    setForm(resumed);
    setEditing(draft.wasEditing);
    setMode('direct');
    setView('form');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Real data lives in `sales_documents` (doc_type='sales_invoice'), scoped to
  // the open company. The localStorage copy above is just the first paint / offline fallback.
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const rows = await fetchSalesDocuments(companyId, 'sales_invoice');
      if (!active || rows.length === 0) return;
      const list = rows.map(rowToSi);
      setInvoices(list);
      saveInvoices(list);
    })();
    return () => { active = false; };
  }, [companyId]);

  useEffect(() => {
    if (appliedParam.current) return;
    const soId = searchParams.get('so');
    const dnId = searchParams.get('dn');
    if (!soId && !dnId) return;

    if (dnId) {
      const dns = loadEligibleDNs();
      const dn = dns.find(d => d.id === dnId);
      if (!dn) return;
      const so = loadAnySO(dn.soId);
      appliedParam.current = true;
      setForm(f => {
        const base = blankInvoice(invoices);
        const paymentTerms = so?.paymentTerms || base.paymentTerms;
        return {
          ...base,
          soId: dn.soId, soNumber: dn.soNumber, dnId: dn.id, dnNumber: dn.dnNumber,
          customerName: dn.customerName, customerId: dn.customerId, customerSegment: dn.customerSegment, customerVat: dn.customerVat,
          customerCr: dn.customerCr, customerAddress: dn.customerAddress, customerContact: dn.customerContact,
          customerPhone: dn.customerPhone, customerEmail: dn.customerEmail, paymentTerms,
          warehouseId: dn.warehouseId || f.warehouseId,
          lines: dn.lines.filter(l => l.description.trim() && l.deliveredQty > 0).map(dnLineToSI),
          dueDate: dueDateFrom(base.invoiceDate, paymentTerms),
        };
      });
      setEditing(false);
      setView('form');
      setSearchParams(params => { params.delete('dn'); params.delete('so'); return params; }, { replace: true });
      return;
    }

    const sos = loadEligibleSOs();
    const so = sos.find(s => s.id === soId);
    if (!so) return;
    appliedParam.current = true;
    setEligibleSOs(sos);
    setForm(f => {
      const base = blankInvoice(invoices);
      const paymentTerms = so.paymentTerms || base.paymentTerms;
      return {
        ...base,
        soId: so.id, soNumber: so.soNumber, dnId: '', dnNumber: '',
        customerName: so.customerName, customerId: so.customerId, customerSegment: so.customerSegment, customerVat: so.customerVat,
        customerCr: so.customerCr, customerAddress: so.customerAddress, customerContact: so.customerContact,
        customerPhone: so.customerPhone, customerEmail: so.customerEmail, paymentTerms,
        warehouseId: so.warehouseId || f.warehouseId,
        lines: so.lines.filter(l => l.description.trim()).map(soLineToSI),
        dueDate: dueDateFrom(base.invoiceDate, paymentTerms),
      };
    });
    setEditing(false);
    setView('form');
    setSearchParams(params => { params.delete('so'); return params; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  /* Opened via the mobile floating "New Sales Invoice" button (?new=1). */
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    openNew();
    setSearchParams(params => { params.delete('new'); return params; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  function toast(msg: string) {
    const id = ++toastRef.current;
    setToasts(t => [...t, { id, msg }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 2600);
  }

  function openNew() {
    setForm(blankInvoice(invoices));
    setEditing(false);
    setMode('so');
    setView('form');
  }
  function openEdit(s: SalesInvoice) {
    setForm({ ...s, lines: s.lines.map(l => ({ ...l })) });
    setEditing(true);
    // A saved invoice with no SO/DN behind it was raised as a Direct Invoice.
    setMode(s.soId || s.dnId ? 'so' : 'direct');
    setView('form');
  }

  /** Switching mode clears whatever customer/lines came from the other mode —
   *  a Direct Invoice's customer/items aren't an SO's, and vice versa. */
  function switchMode(next: 'so' | 'direct') {
    if (next === mode) return;
    setMode(next);
    setForm(f => ({
      ...f,
      soId: '', soNumber: '', dnId: '', dnNumber: '',
      customerName: '', customerId: null, customerSegment: '', customerVat: '', customerCr: '', customerAddress: '',
      customerContact: '', customerPhone: '', customerEmail: '', paymentTerms: '',
      lines: next === 'direct' ? [blankLine()] : [],
    }));
  }

  function selectSO(soNumber: string) {
    const so = eligibleSOs.find(s => s.soNumber === soNumber);
    if (!so) return;
    setForm(f => {
      const paymentTerms = so.paymentTerms || f.paymentTerms;
      return {
        ...f,
        soId: so.id, soNumber: so.soNumber, dnId: '', dnNumber: '',
        customerName: so.customerName, customerId: so.customerId, customerSegment: so.customerSegment, customerVat: so.customerVat,
        customerCr: so.customerCr, customerAddress: so.customerAddress, customerContact: so.customerContact,
        customerPhone: so.customerPhone, customerEmail: so.customerEmail, paymentTerms,
        warehouseId: so.warehouseId || f.warehouseId,
        lines: so.lines.filter(l => l.description.trim()).map(soLineToSI),
        dueDate: dueDateFrom(f.invoiceDate, paymentTerms),
      };
    });
  }

  function setLineField(lineId: string, field: 'qty' | 'price' | 'discPct' | 'vatPct', value: number) {
    setForm(f => ({ ...f, lines: f.lines.map(l => l.id === lineId ? { ...l, [field]: value } : l) }));
  }

  /** Direct Invoice only — picking a customer directly (no SO behind it). */
  function selectCustomerDirect(name: string) {
    const match = scopedCustomers.find(c => c.nameEn === name);
    if (!match) {
      setForm(f => ({ ...f, customerName: name, customerId: null }));
      return;
    }
    const c = customerPrimaryContact(match);
    setForm(f => {
      const paymentTerms = match.paymentTerms || f.paymentTerms;
      return {
        ...f,
        customerName: match.nameEn, customerId: match.id, customerSegment: match.segment, customerVat: match.vat,
        customerCr: match.cr, customerAddress: match.address, customerContact: c.name, customerPhone: c.phone,
        customerEmail: c.email, paymentTerms,
        dueDate: dueDateFrom(f.invoiceDate, paymentTerms),
      };
    });
  }

  /** Direct Invoice only — picking a stock item directly on a line, with the
   *  same auto-fill + auto-append-blank-row behavior as Sales Order. */
  function setLineItemDirect(lineId: string, description: string) {
    const item = items.find(i => i.nameEn === description);
    setForm(f => {
      const isLastRow = f.lines[f.lines.length - 1]?.id === lineId;
      const nextLines = f.lines.map(l => l.id === lineId ? {
        ...l,
        itemId: item ? item.id : '',
        description,
        code: item ? item.skuCode : l.code,
        unit: item ? item.baseUom : l.unit,
        price: item ? (item.stdSellingPrice || item.wholesaleRate || l.price) : l.price,
        vatPct: item ? item.vatRate : 0,
      } : l);
      if (item && isLastRow) nextLines.push(blankLine());
      return { ...f, lines: nextLines };
    });
  }
  function removeLine(lineId: string) {
    setForm(f => {
      const remaining = f.lines.filter(l => l.id !== lineId);
      return { ...f, lines: remaining.length ? remaining : [blankLine()] };
    });
  }

  function submitForApproval() {
    const blocked = blockedCustomerMessage(form.customerId, form.customerName);
    if (blocked) { toast(blocked); return; }
    const needsApproval = customerRequiresApproval(form.customerId, form.customerName) || overLimitAmount > 0;
    setForm(f => needsApproval
      ? { ...f, status: 'Pending Approval' }
      : { ...f, status: 'Approved', approvedOn: new Date().toISOString().slice(0, 10) });
  }
  async function syncInvoice(si: SalesInvoice) {
    if (!companyId) return;
    const err = await upsertSalesDocument(siToRow(si, companyId));
    if (err) toast('Could not sync sales invoice to server');
  }

  function setApproval(status: 'Approved' | 'Rejected', baseForm: SalesInvoice = form) {
    const updatedForm = applyPosting({ ...baseForm, status, approvedOn: new Date().toISOString().slice(0, 10) });
    setForm(updatedForm);
    setInvoices(prev => {
      const updated = prev.some(s => s.id === updatedForm.id) ? prev.map(s => s.id === updatedForm.id ? updatedForm : s) : [...prev, updatedForm];
      saveInvoices(updated);
      return updated;
    });
    syncInvoice(updatedForm);
  }

  /* Mirrors adjustCustomerBalance's pattern: patches the local Customer Master
     cache immediately so Sales Order/other pages see the new limit right
     away, without waiting for a refetch from Supabase. */
  function patchCustomerCreditLimitLocal(customerId: string | null, customerName: string, newLimit: number) {
    if (!customerId && !customerName) return;
    try {
      const raw = localStorage.getItem(CUSTOMER_STORAGE);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!Array.isArray(data)) return;
      const idx = customerId ? data.findIndex((c: any) => c.id === customerId) : data.findIndex((c: any) => c.nameEn === customerName);
      if (idx === -1) return;
      data[idx] = { ...data[idx], creditLimit: newLimit };
      localStorage.setItem(CUSTOMER_STORAGE, JSON.stringify(data));
    } catch {}
  }

  /* Sales Invoice doesn't snapshot creditLimit/balance onto the document (only
     Sales Order does) — so this reads Customer Master's live numbers at
     approval time, which is also more accurate than a stale snapshot. */
  function getCustomerCreditInfo(customerId: string | null, customerName: string): { creditLimit: number; balance: number } | null {
    try {
      const raw = localStorage.getItem(CUSTOMER_STORAGE);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!Array.isArray(data)) return null;
      const match = customerId ? data.find((c: any) => c.id === customerId) : data.find((c: any) => c.nameEn === customerName);
      if (!match) return null;
      return { creditLimit: Number(match.creditLimit) || 0, balance: Number(match.balance) || 0 };
    } catch { return null; }
  }

  /* Normal customers (the default) skip the Pending Approval step entirely —
     only accounts explicitly flagged on Customer Master (e.g. known
     non-payment risk) need it. A credit-limit breach still forces approval
     either way, checked separately via overLimitAmount below. */
  function customerRequiresApproval(customerId: string | null, customerName: string): boolean {
    const match = customerId ? customers.find(c => c.id === customerId) : customers.find(c => c.nameEn === customerName);
    return !!match?.requiresApproval;
  }

  /* Hard stop — a customer put On Hold or made Inactive in Customer Master
     cannot have a new Sales Invoice raised against them at all, until someone
     changes that status there. Separate from (and stricter than) the
     credit-limit/approval-flag checks, which still let the document through,
     just gated behind approval. */
  function blockedCustomerMessage(customerId: string | null, customerName: string): string | null {
    const match = customerId ? customers.find(c => c.id === customerId) : customers.find(c => c.nameEn === customerName);
    if (!match) return null;
    if (match.manualStatus === 'On Hold') return `${customerName || 'This customer'} is On Hold in Customer Master — update their status there before raising a new Sales Invoice.`;
    if (match.manualStatus === 'Inactive') return `${customerName || 'This customer'} is Inactive/Closed in Customer Master — update their status there before raising a new Sales Invoice.`;
    return null;
  }

  const invoiceTotal = invTotals(form.lines).total;
  const customerCreditInfo = getCustomerCreditInfo(form.customerId, form.customerName);
  const overLimitAmount = customerCreditInfo && customerCreditInfo.creditLimit > 0
    ? Math.max(0, (customerCreditInfo.balance + invoiceTotal) - customerCreditInfo.creditLimit)
    : 0;

  function handleApproveClick() {
    if (overLimitAmount > 0) {
      setOverrideAction('limit_change');
      setOverrideNewLimit(Math.ceil((customerCreditInfo?.balance ?? 0) + invoiceTotal));
      setOverrideReason('');
      setShowCreditOverride(true);
    } else {
      setApproval('Approved');
    }
  }

  async function confirmCreditOverride() {
    if (!form.approverName) { toast('Select an approver first'); return; }
    if (!overrideReason.trim()) { toast('Enter a reason for the exception'); return; }
    if (!form.customerId) {
      toast('Re-pick the customer from the dropdown first (older invoices saved before id-tracking can\'t log this)');
      return;
    }
    const oldLimit = customerCreditInfo?.creditLimit ?? 0;
    const newLimit = overrideAction === 'limit_change' ? overrideNewLimit : oldLimit;
    const historyEntry = {
      id: newRowId(),
      action: overrideAction,
      oldLimit, newLimit,
      approverName: form.approverName,
      reason: overrideReason.trim(),
      docType: 'sales_invoice',
      docNumber: form.invoiceNumber,
      createdAt: new Date().toISOString(),
    };
    if (companyId) {
      const err = await appendToMasterRowArray(companyId, 'customers', form.customerId, 'creditLimitHistory', historyEntry);
      if (err) toast('Could not sync credit history to server');
      if (overrideAction === 'limit_change') {
        const err2 = await patchMasterRowData(companyId, 'customers', form.customerId, { creditLimit: newLimit });
        if (err2) toast('Could not sync credit limit to server');
      }
    }
    if (overrideAction === 'limit_change') {
      patchCustomerCreditLimitLocal(form.customerId, form.customerName, newLimit);
    }
    setShowCreditOverride(false);
    setApproval('Approved');
  }

  async function saveForm() {
    if (!form.customerName.trim()) return;
    const invoiceNumber = (!editing && companyId && await nextDocumentNumber(companyId, 'sales_invoice', 'SINV-')) || form.invoiceNumber;
    const updatedForm = applyPosting({ ...form, invoiceNumber });
    setInvoices(prev => {
      const updated = editing ? prev.map(s => s.id === updatedForm.id ? updatedForm : s) : [...prev, updatedForm];
      saveInvoices(updated);
      return updated;
    });
    setView('list');
    toast(editing ? 'Sales invoice updated' : 'Sales invoice created');
    syncInvoice(updatedForm);
  }

  async function confirmInvoice() {
    if (!form.customerName.trim()) return;
    const blocked = blockedCustomerMessage(form.customerId, form.customerName);
    if (blocked) { toast(blocked); return; }
    const invoiceNumber = (!editing && companyId && await nextDocumentNumber(companyId, 'sales_invoice', 'SINV-')) || form.invoiceNumber;
    /* Skip Pending Approval entirely for a normal (non-flagged) customer that's
       within their credit limit — only a customer explicitly flagged on
       Customer Master, or a credit-limit breach, needs a manual approval step. */
    const needsApproval = customerRequiresApproval(form.customerId, form.customerName) || overLimitAmount > 0;
    const updatedForm: SalesInvoice = applyPosting(needsApproval
      ? { ...form, invoiceNumber, status: 'Pending Approval' }
      : { ...form, invoiceNumber, status: 'Approved', approvedOn: new Date().toISOString().slice(0, 10) });
    setForm(updatedForm);
    setInvoices(prev => {
      const updated = editing ? prev.map(s => s.id === updatedForm.id ? updatedForm : s) : [...prev, updatedForm];
      saveInvoices(updated);
      return updated;
    });
    setView('list');
    toast(needsApproval ? 'Sales invoice confirmed and sent for approval' : 'Sales invoice confirmed and approved');
    syncInvoice(updatedForm);
  }

  function confirmDelete(id: string) { setConfirmId(id); }
  function doDelete() {
    if (!confirmId) return;
    const deletedId = confirmId;
    setInvoices(prev => {
      const target = prev.find(s => s.id === deletedId);
      if (target && target.postedAmount) adjustCustomerBalance(target.customerId, target.customerName, -target.postedAmount);
      const updated = prev.filter(s => s.id !== deletedId);
      saveInvoices(updated);
      return updated;
    });
    setConfirmId(null);
    toast('Sales invoice deleted');
    deleteSalesDocument(deletedId);
  }

  const filtered = invoices.filter(s => {
    const q = search.toLowerCase();
    const matchQ = !q || s.invoiceNumber.toLowerCase().includes(q) || s.customerName.toLowerCase().includes(q) || s.soNumber.toLowerCase().includes(q);
    const matchS = statusFilter === 'All' || s.status === statusFilter;
    return matchQ && matchS;
  });

  const totals = invTotals(form.lines);

  useEffect(() => {
    let cancelled = false;
    buildZatcaQrDataUrl({
      sellerName: company.nameEn || '',
      vatNumber: company.vat || '',
      timestamp: form.invoiceDate ? `${form.invoiceDate}T00:00:00+03:00` : new Date().toISOString(),
      totalWithVat: totals.total.toFixed(2),
      vatTotal: totals.vat.toFixed(2),
    }).then(url => { if (!cancelled) setZatcaQrUrl(url); }).catch(() => { if (!cancelled) setZatcaQrUrl(''); });
    return () => { cancelled = true; };
  }, [company.nameEn, company.vat, form.invoiceDate, totals.total, totals.vat]);

  /* ── List view ── */
  if (view === 'list') {
    return (
      <div className="si-page">
        <div className="si-header">
          <div>
            <div className="si-title">Sales Invoices</div>
            <div className="si-subtitle">فواتير المبيعات · Record and track customer bills against sales orders</div>
          </div>
          <button className="btn-primary" onClick={openNew}>
            <i className="fa-solid fa-plus" style={{ marginRight: 7 }} />New Sales Invoice
          </button>
        </div>

        <div className="si-toolbar">
          <div className="si-search-wrap">
            <i className="fa-solid fa-magnifying-glass si-search-icon" />
            <input className="si-search" placeholder="Search invoice number, SO number or customer…" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Dropdown className="si-status-filter" options={['All', ...STATUSES]} value={statusFilter} onChange={setStatusFilter} />
        </div>

        <div className="si-table-wrap">
          <table className="si-table">
            <thead>
              <tr>
                <th>Invoice Number</th>
                <th>SO Number</th>
                <th>DN Number</th>
                <th>Customer</th>
                <th>Invoice Date</th>
                <th>Due Date</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Total</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(s => {
                const t = invTotals(s.lines);
                return (
                  <tr key={s.id}>
                    <td className="si-cell-strong">{s.invoiceNumber}</td>
                    <td>{s.soNumber || '—'}</td>
                    <td>{s.dnNumber || '—'}</td>
                    <td>{s.customerName || '—'}</td>
                    <td>{s.invoiceDate}</td>
                    <td>{s.dueDate || '—'}</td>
                    <td><span className={`si-status-badge si-status-${s.status.toLowerCase().replace(' ', '-')}`}>{s.status}</span></td>
                    <td style={{ textAlign: 'right' }}>SAR {money(t.total)}</td>
                    <td className="si-row-actions">
                      {(s.status === 'Approved' || s.status === 'Paid') && (
                        <button className="si-action-btn" onClick={() => navigate(`/credit-note?si=${s.id}`)} title="Create Credit Note"><i className="fa-solid fa-rotate-left" /></button>
                      )}
                      <button className="si-action-btn" onClick={() => openEdit(s)} title="Edit"><i className="fa-solid fa-pen" /></button>
                      <button className="si-action-btn danger" onClick={() => confirmDelete(s.id)} title="Delete"><i className="fa-solid fa-trash" /></button>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr><td colSpan={9} className="si-empty-row">No sales invoices yet — click "New Sales Invoice"</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {confirmId && (
          <div className="si-confirm-overlay">
            <div className="si-confirm-box">
              <div className="si-confirm-title">Delete Sales Invoice?</div>
              <div className="si-confirm-body">This cannot be undone.</div>
              <div className="si-confirm-actions">
                <button className="btn-ghost" onClick={() => setConfirmId(null)}>Cancel</button>
                <button className="btn-danger" onClick={doDelete}>Delete</button>
              </div>
            </div>
          </div>
        )}

        {toasts.map(t => <div key={t.id} className="si-toast">{t.msg}</div>)}
      </div>
    );
  }

  /* ── Form view ── */
  const approvalStep = form.status === 'Draft' ? 1 : form.status === 'Pending Approval' ? 2 : 3;
  const rejected = form.status === 'Rejected';
  const otherInvoicesForSO = form.soId
    ? invoices.filter(i => i.soId === form.soId && i.id !== form.id && i.status !== 'Cancelled' && i.status !== 'Rejected')
    : [];

  return (
    <div className="si-page">
    <div className="si-edit-view">
      <div className="si-header">
        <div>
          <div className="si-title">{editing ? `Edit ${form.invoiceNumber}` : 'New Sales Invoice'}</div>
          <div className="si-subtitle">فاتورة مبيعات · {form.invoiceNumber}</div>
        </div>
        <div className="si-header-actions">
          <span className={`si-status-badge si-status-${form.status.toLowerCase().replace(' ', '-')}`}>{form.status}</span>
          {(form.status === 'Approved' || form.status === 'Paid') && (
            <button className="si-pill-btn si-pill-outline" onClick={() => navigate(`/credit-note?si=${form.id}`)}>
              <i className="fa-solid fa-rotate-left" />Create Credit Note
            </button>
          )}
          <button className="si-link-cancel" onClick={() => setView('list')}>Cancel</button>
          <button className="si-pill-btn si-pill-outline" onClick={saveForm}>
            <i className="fa-solid fa-floppy-disk" />Draft
          </button>
          <button className="si-pill-btn si-pill-outline" onClick={() => window.print()}>
            <i className="fa-solid fa-print" />Print
          </button>
          <button className="si-pill-btn si-pill-confirm" onClick={confirmInvoice}>
            <i className="fa-solid fa-check" />Confirm Invoice
          </button>
        </div>
      </div>

      {otherInvoicesForSO.length > 0 && (
        <div className="si-warning-banner">
          <i className="fa-solid fa-triangle-exclamation" />
          <span>
            This SO already has {otherInvoicesForSO.length === 1 ? 'an invoice' : `${otherInvoicesForSO.length} invoices`} against it
            ({otherInvoicesForSO.map(i => i.invoiceNumber).join(', ')}). You can still continue if this is a partial or additional bill.
          </span>
        </div>
      )}

      <div className="si-mode-toggle">
        <button type="button" className={`si-mode-btn${mode === 'so' ? ' active' : ''}`} onClick={() => switchMode('so')}>
          <i className="fa-solid fa-file-signature" /> From Sales Order
        </button>
        <button type="button" className={`si-mode-btn${mode === 'direct' ? ' active' : ''}`} onClick={() => switchMode('direct')}>
          <i className="fa-solid fa-bolt" /> Direct Invoice (no SO)
        </button>
      </div>

      <div className="si-split-layout">
      <div className="si-split-left">
      {/* Customer details */}
      <div className="minimal-card si-card-colored" style={{ flex: 1 }}>
        <div className="si-card-header">
          <i className="fa-solid fa-user" />
          <span>Customer details</span>
          <span className="si-card-header-hint">{mode === 'direct' ? 'Pick or add a customer directly' : 'Auto-fills from the selected SO or DN'}</span>
        </div>
        <div className="si-card-body si-inline-rows">
          <div className="si-inline-row">
            <label className="si-inline-label">Customer</label>
            <div className="si-inline-value">
              {mode === 'direct' ? (
                <SearchableDropdown
                  options={scopedCustomers.map(c => c.nameEn)}
                  getMeta={opt => {
                    const c = scopedCustomers.find(x => x.nameEn === opt);
                    if (!c) return undefined;
                    return {
                      badge: c.segment || undefined,
                      sublabel: [c.vat ? `VAT: ${c.vat}` : '', c.city].filter(Boolean).join(' · '),
                    };
                  }}
                  value={form.customerName}
                  onChange={selectCustomerDirect}
                  placeholder="Search or add a customer"
                  emptyLabel="No matching customer"
                  onAddNew={v => {
                    savePendingDraft({ invoice: form, wasEditing: editing, pendingKind: 'customer', pendingName: v });
                    navigate(`/customer?quickAdd=${encodeURIComponent(v)}&returnTo=sales-invoice`);
                  }}
                />
              ) : (
                <input className="line-input" value={form.customerName} disabled placeholder="— pick an SO —" />
              )}
            </div>
          </div>
          <div className="si-inline-row">
            <label className="si-inline-label">Segment</label>
            <div className="si-inline-value">
              <input className="line-input" value={form.customerSegment} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
          <div className="si-inline-row">
            <label className="si-inline-label">VAT No.</label>
            <div className="si-inline-value">
              <input className="line-input" value={form.customerVat} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
          <div className="si-inline-row">
            <label className="si-inline-label">CR No.</label>
            <div className="si-inline-value">
              <input className="line-input" value={form.customerCr} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
          <div className="si-inline-row">
            <label className="si-inline-label">Address</label>
            <div className="si-inline-value">
              <input className="line-input" value={form.customerAddress} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
          <div className="si-inline-row">
            <label className="si-inline-label">Contact person</label>
            <div className="si-inline-value">
              <input className="line-input" value={form.customerContact} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
          <div className="si-inline-row">
            <label className="si-inline-label">Phone</label>
            <div className="si-inline-value">
              <input className="line-input" value={form.customerPhone} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
          <div className="si-inline-row">
            <label className="si-inline-label">Email</label>
            <div className="si-inline-value">
              <input className="line-input" value={form.customerEmail} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
          <div className="si-inline-row">
            <label className="si-inline-label">Payment terms</label>
            <div className="si-inline-value">
              <input className="line-input" value={form.paymentTerms} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
          {customerCreditInfo && (
            <>
              <div className="si-inline-row">
                <label className="si-inline-label">Credit limit</label>
                <div className="si-inline-value si-credit-readout">
                  {customerCreditInfo.creditLimit > 0 ? money(customerCreditInfo.creditLimit) : <span className="si-credit-muted">No limit set</span>}
                </div>
              </div>
              <div className="si-inline-row">
                <label className="si-inline-label">Current balance</label>
                <div className="si-inline-value si-credit-readout">{money(customerCreditInfo.balance)}</div>
              </div>
              <div className="si-inline-row">
                <label className="si-inline-label">Available credit</label>
                <div className={`si-inline-value si-credit-readout${overLimitAmount > 0 ? ' si-credit-over' : ''}`}>
                  {customerCreditInfo.creditLimit > 0
                    ? money(customerCreditInfo.creditLimit - customerCreditInfo.balance - invoiceTotal)
                    : <span className="si-credit-muted">—</span>}
                  <span className="si-credit-hint"> (after this invoice)</span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      </div>
      <div className="si-split-right">
        {/* Invoice info & payment */}
        <div className="minimal-card si-card-colored" style={{ flex: 1 }}>
          <div className="si-card-header">
            <i className="fa-solid fa-file-invoice-dollar" />
            <span>Invoice information &amp; payment</span>
          </div>
          <div className="si-card-body si-inline-rows">
            <div className="si-inline-row">
              <label className="si-inline-label">Invoice number</label>
              <div className="si-inline-value">
                <input className="line-input" value={form.invoiceNumber} onChange={e => setForm(f => ({ ...f, invoiceNumber: e.target.value }))} />
              </div>
            </div>
            <div className="si-inline-row">
              <label className="si-inline-label">Invoice date</label>
              <div className="si-inline-value">
                <input className="line-input" type="date" value={form.invoiceDate} onChange={e => setForm(f => ({ ...f, invoiceDate: e.target.value, dueDate: dueDateFrom(e.target.value, f.paymentTerms) }))} />
              </div>
            </div>
            {mode === 'so' && (
              <div className="si-inline-row">
                <label className="si-inline-label">Against SO *</label>
                <div className="si-inline-value">
                  <Dropdown
                    options={eligibleSOs.map(s => s.soNumber)}
                    value={form.soNumber}
                    onChange={selectSO}
                    placeholder={eligibleSOs.length ? 'Select an approved SO' : 'No approved SOs yet'}
                  />
                </div>
              </div>
            )}
            {mode === 'so' && form.dnNumber && (
              <div className="si-inline-row">
                <label className="si-inline-label">From Delivery Note</label>
                <div className="si-inline-value">
                  <input className="line-input" value={form.dnNumber} disabled />
                </div>
              </div>
            )}
            <div className="si-inline-row">
              <label className="si-inline-label">Payment terms</label>
              <div className="si-inline-value">
                <input className="line-input" value={form.paymentTerms} disabled placeholder="— set on Customer Master —" />
              </div>
            </div>
            <div className="si-inline-row">
              <label className="si-inline-label">Due date</label>
              <div className="si-inline-value">
                <input className="line-input" type="date" value={form.dueDate} onChange={e => setForm(f => ({ ...f, dueDate: e.target.value }))} />
              </div>
            </div>
            <div className="si-inline-row">
              <label className="si-inline-label">Warehouse</label>
              <div className="si-inline-value">
                <Dropdown
                  options={warehouses.map(w => w.nameEn)}
                  value={warehouses.find(w => w.id === form.warehouseId)?.nameEn || ''}
                  onChange={v => {
                    const found = warehouses.find(w => w.nameEn === v);
                    setForm(f => ({ ...f, warehouseId: found ? found.id : '' }));
                  }}
                  placeholder={warehouses.length ? 'Select warehouse' : 'No warehouses set up yet'}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
      </div>

      {/* Line items */}
      <div className="minimal-card">
        <div className="section-heading">Line items</div>

        <div className="si-lines-table-wrap">
          <table className="si-lines-table">
            <thead>
              <tr>
                <th style={{ width: 28 }}>#</th>
                <th style={{ width: 90 }}>Code</th>
                <th>Description</th>
                <th style={{ width: 70 }}>Unit</th>
                <th style={{ width: 70 }}>Qty</th>
                <th style={{ width: 90 }}>Price</th>
                <th style={{ width: 70 }}>Disc %</th>
                <th style={{ width: 100, textAlign: 'right' }}>Taxable</th>
                <th style={{ width: 65 }}>VAT %</th>
                <th style={{ width: 90, textAlign: 'right' }}>VAT Amt</th>
                <th style={{ width: 100, textAlign: 'right' }}>Total</th>
                {mode === 'direct' && <th style={{ width: 32 }}></th>}
              </tr>
            </thead>
            <tbody>
              {form.lines.map((l, idx) => (
                <tr key={l.id}>
                  <td className="si-cell-muted">{idx + 1}</td>
                  <td className="si-cell-muted">{l.code || '—'}</td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        {mode === 'direct' ? (
                          <SearchableDropdown
                            options={items.map(i => i.nameEn)}
                            getMeta={opt => {
                              const it = items.find(x => x.nameEn === opt);
                              if (!it) return undefined;
                              const rate = it.stdSellingPrice || it.wholesaleRate || 0;
                              return {
                                badge: it.skuCode,
                                sublabel: `Unit: ${it.baseUom || '—'} · Rate: SAR ${rate.toFixed(2)} · Stock: ${it.stockQty.toLocaleString()} ${it.baseUom || ''}`.trim(),
                              };
                            }}
                            value={l.description}
                            onChange={v => setLineItemDirect(l.id, v)}
                            placeholder={items.length ? 'Search or add item' : 'No stock items set up yet'}
                            allowFreeText={false}
                            emptyLabel="No matching stock item"
                            onAddNew={v => {
                              savePendingDraft({ invoice: form, wasEditing: editing, pendingKind: 'item', pendingName: v, pendingLineId: l.id });
                              navigate(`/stockitem?quickAdd=${encodeURIComponent(v)}&returnTo=sales-invoice`);
                            }}
                          />
                        ) : (
                          <span className="si-cell-muted">{l.description}</span>
                        )}
                      </div>
                      {l.itemId && (
                        <button
                          type="button"
                          className="si-action-btn"
                          title="Item history"
                          onClick={() => setHistoryLine(l)}
                        >
                          <i className="fa-solid fa-clock-rotate-left" />
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="si-cell-muted">{l.unit || '—'}</td>
                  <td><input className="si-mini-input" type="number" min="0" value={l.qty === 0 ? '' : l.qty} onChange={e => setLineField(l.id, 'qty', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td><input className="si-mini-input" type="number" min="0" step="0.01" value={l.price === 0 ? '' : l.price} onChange={e => setLineField(l.id, 'price', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td><input className="si-mini-input" type="number" min="0" max="100" step="0.1" value={l.discPct} onChange={e => setLineField(l.id, 'discPct', parseFloat(e.target.value) || 0)} /></td>
                  <td className="si-cell-strong" style={{ textAlign: 'right' }}>{money(lineTaxable(l))}</td>
                  <td><input className="si-mini-input" type="number" min="0" max="100" step="0.5" value={!l.itemId ? '' : l.vatPct} onChange={e => setLineField(l.id, 'vatPct', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td className="si-cell-muted" style={{ textAlign: 'right' }}>{money(lineVatAmt(l))}</td>
                  <td className="si-cell-strong" style={{ textAlign: 'right' }}>{money(lineTotal(l))}</td>
                  {mode === 'direct' && (
                    <td><button type="button" className="si-action-btn danger" onClick={() => removeLine(l.id)} title="Remove"><i className="fa-solid fa-xmark" /></button></td>
                  )}
                </tr>
              ))}
              {form.lines.length === 0 && (
                <tr><td colSpan={mode === 'direct' ? 12 : 11} className="si-empty-row">{mode === 'direct' ? 'Add a line item above' : 'Pick an SO above to bring in its items'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="si-two-col">
        {/* Notes */}
        <div className="minimal-card">
          <div className="section-heading">Notes</div>
          <textarea className="si-notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Payment instructions, discrepancies, etc." />
        </div>

        {/* Summary */}
        <div className="minimal-card">
          <div className="section-heading">Invoice summary</div>
          <div className="si-totals">
            <div className="si-totals-row"><span>Subtotal</span><span>{money(totals.subtotal)}</span></div>
            <div className="si-totals-row"><span>Total discount</span><span>{money(totals.discount)}</span></div>
            <div className="si-totals-row"><span>Taxable amount</span><span>{money(totals.taxable)}</span></div>
            <div className="si-totals-row"><span>Total VAT</span><span>{money(totals.vat)}</span></div>
            <div className="si-totals-row si-totals-grand"><span>Grand total</span><span>SAR {money(totals.total)}</span></div>
          </div>
        </div>
      </div>

      {/* Approval status */}
      <div className="minimal-card">
        <div className="section-heading">Approval status</div>
        <div className="field-group cols-3" style={{ marginBottom: 18 }}>
          <div className="field-row">
            <label className="field-label">Approver</label>
            <Dropdown
              options={approverNames}
              value={form.approverName}
              onChange={v => setForm(f => ({ ...f, approverName: v }))}
              placeholder={approverNames.length ? 'Select approver' : 'Set approvers in Company Profile → Approvals'}
            />
          </div>
        </div>

        <div className="si-approval-track">
          <div className="si-approval-step">
            <div className="si-approval-dot done"><i className="fa-solid fa-check" /></div>
            <div className="si-approval-label">Created</div>
            <div className="si-approval-sub">{form.invoiceDate}</div>
          </div>
          <div className={`si-approval-line${approvalStep >= 2 ? ' done' : ''}`} />
          <div className="si-approval-step">
            <div className={`si-approval-dot${approvalStep >= 2 ? (rejected ? ' rejected' : ' active') : ''}`}>{approvalStep >= 2 ? (rejected ? <i className="fa-solid fa-xmark" /> : '2') : '2'}</div>
            <div className="si-approval-label">Pending approval</div>
            <div className="si-approval-sub">{form.approverName || '—'}</div>
          </div>
          <div className={`si-approval-line${approvalStep >= 3 && !rejected ? ' done' : ''}`} />
          <div className="si-approval-step">
            <div className={`si-approval-dot${approvalStep >= 3 && !rejected ? ' done' : ''}`}>{approvalStep >= 3 && !rejected ? <i className="fa-solid fa-check" /> : '3'}</div>
            <div className="si-approval-label">{rejected ? 'Rejected' : 'Approved'}</div>
            <div className="si-approval-sub">{form.approvedOn || '—'}</div>
          </div>
        </div>

        {form.status === 'Draft' && (
          <div className="si-approval-actions">
            <button className="btn-primary" onClick={submitForApproval}>Submit for Approval</button>
          </div>
        )}
        {form.status === 'Pending Approval' && overLimitAmount > 0 && !showCreditOverride && (
          <div className="si-warning-banner">
            <i className="fa-solid fa-triangle-exclamation" />
            <span>This invoice exceeds {form.customerName || 'the customer'}'s credit limit by SAR {money(overLimitAmount)}.</span>
          </div>
        )}
        {form.status === 'Pending Approval' && showCreditOverride && (
          <div className="si-warning-banner si-credit-override">
            <div className="field-group cols-2" style={{ width: '100%' }}>
              <div className="field-row">
                <label className="field-label">Action</label>
                <Dropdown
                  options={['Raise customer credit limit', 'Approve this invoice only (keep limit)']}
                  value={overrideAction === 'limit_change' ? 'Raise customer credit limit' : 'Approve this invoice only (keep limit)'}
                  onChange={v => setOverrideAction(v.startsWith('Raise') ? 'limit_change' : 'over_limit_approval')}
                />
              </div>
              {overrideAction === 'limit_change' && (
                <div className="field-row">
                  <label className="field-label">New credit limit (SAR)</label>
                  <input className="line-input" type="number" value={overrideNewLimit} onChange={e => setOverrideNewLimit(Number(e.target.value))} />
                </div>
              )}
              <div className="field-row" style={{ gridColumn: '1 / -1' }}>
                <label className="field-label">Reason</label>
                <input className="line-input" value={overrideReason} onChange={e => setOverrideReason(e.target.value)} placeholder="Why this exception is needed…" />
              </div>
            </div>
            <div className="si-approval-actions" style={{ marginTop: 10 }}>
              <button className="btn-ghost" onClick={() => setShowCreditOverride(false)}>Cancel</button>
              <button className="btn-primary" onClick={confirmCreditOverride}>Confirm &amp; Approve</button>
            </div>
          </div>
        )}
        {form.status === 'Pending Approval' && !showCreditOverride && (
          <div className="si-approval-actions">
            <button className="btn-ghost" onClick={() => setApproval('Rejected')}>Reject</button>
            <button className="btn-primary" onClick={handleApproveClick}>Approve</button>
          </div>
        )}
      </div>

      {/* Linked documents — Credit Notes raised against this Sales Invoice */}
      {editing && (
        <div className="minimal-card">
          <div className="section-heading">Linked documents</div>
          <div className="si-linked-docs">
            <div className="si-linked-col-title"><i className="fa-solid fa-rotate-left" /> Credit Notes</div>
            {linkedCreditNotes.length === 0 && <div className="si-linked-empty">None yet</div>}
            {linkedCreditNotes.map(doc => (
              <div key={doc.id} className="si-linked-row" onClick={() => navigate(`/credit-note?si=${form.id}`)}>
                <span className="si-linked-number">{doc.number}</span>
                <span className="si-linked-date">{doc.date}</span>
                <span className={`si-status-badge si-status-${doc.status.toLowerCase().replace(' ', '-')}`}>{doc.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>

    {/* ── Print view — shown only when printing (see @media print), built from the live form ── */}
    <div className="print-doc">
      <div className="page">
        <div className="header-top">
          <div className="company-info-block">
            <div className="company-name-lang">
              <span className="en">{company.nameEn || 'Your Company Name'}</span>
              {company.nameAr && <div className="divider" />}
              {company.nameAr && <span className="ar">{company.nameAr}</span>}
            </div>
            <div className="reg-badges">
              {company.cr && <div className="reg-badge">CR {company.cr}</div>}
              {company.cr && company.vat && <span className="reg-dot">·</span>}
              {company.vat && <div className="reg-badge">VAT {company.vat}</div>}
            </div>
            <div className="company-address">
              {[company.phone && `Phone: ${company.phone}`, company.email && `Email: ${company.email}`].filter(Boolean).join(' | ')}
            </div>
          </div>
          <div className="company-logo-box">
            {company.logoUrl
              ? <img src={company.logoUrl} alt="Company logo" className="company-logo-img" />
              : <div className="company-name-fallback">{company.nameEn || 'Your Company'}</div>}
          </div>
        </div>

        <div className="header-divider" />

        <div className="doc-title-center">
          <span className="en-title">Tax Invoice</span>
          <span className="title-sep">·</span>
          <span className="ar-title">فاتورة ضريبية</span>
        </div>

        <div className="info-grid">
          <div className="info-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-user-tie" /> Buyer / Customer Details</span><span className="ar">بيانات المشتري</span></div>
            </div>
            <div className="box-body">
              <div className="info-row"><span className="label">Customer</span><span className="value">:  {form.customerName || '—'}</span></div>
              <div className="info-row"><span className="label">Segment</span><span className="value">:  {form.customerSegment || '—'}</span></div>
              <div className="info-row"><span className="label">VAT No</span><span className="value">:  {form.customerVat || '—'}</span></div>
              <div className="info-row"><span className="label">Address</span><span className="value">:  {form.customerAddress || '—'}</span></div>
              <div className="info-row"><span className="label">Contact</span><span className="value">:  {form.customerContact || '—'}</span></div>
              <div className="info-row"><span className="label">Email</span><span className="value">:  {form.customerEmail || '—'}</span></div>
            </div>
          </div>

          <div className="info-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-file-invoice" /> Invoice &amp; Terms</span><span className="ar">بيانات الفاتورة</span></div>
            </div>
            <div className="box-body">
              <div className="info-row"><span className="label">Invoice No</span><span className="value">:  {form.invoiceNumber}</span></div>
              <div className="info-row"><span className="label">Issue Date</span><span className="value">:  {form.invoiceDate}</span></div>
              <div className="info-row"><span className="label">Against SO</span><span className="value">:  {form.soNumber || '—'}</span></div>
              {form.dnNumber && <div className="info-row"><span className="label">From DN</span><span className="value">:  {form.dnNumber}</span></div>}
              <div className="info-row"><span className="label">Warehouse</span><span className="value">:  {warehouses.find(w => w.id === form.warehouseId)?.nameEn || '—'}</span></div>
              <div className="info-divider" />
              <div className="info-row"><span className="label">Payment Terms</span><span className="value">:  {form.paymentTerms || '—'}</span></div>
              <div className="info-row"><span className="label">Due Date</span><span className="value">:  {form.dueDate || '—'}</span></div>
            </div>
          </div>
        </div>

        <div className="items-section">
          <table>
            <colgroup>
              <col style={{ width: '4%' }} /><col style={{ width: '10%' }} /><col style={{ width: '23%' }} />
              <col style={{ width: '7%' }} /><col style={{ width: '7%' }} /><col style={{ width: '9%' }} />
              <col style={{ width: '6%' }} /><col style={{ width: '9%' }} /><col style={{ width: '6%' }} />
              <col style={{ width: '9%' }} /><col style={{ width: '10%' }} />
            </colgroup>
            <thead>
              <tr>
                <th className="center">#</th>
                <th>Code</th>
                <th>Description</th>
                <th className="center">Unit</th>
                <th className="num">Qty</th>
                <th className="num">Price</th>
                <th className="num">Disc%</th>
                <th className="num">Taxable</th>
                <th className="center">VAT%</th>
                <th className="num">VAT Amt</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {form.lines.filter(l => l.description.trim()).map((l, idx) => (
                <tr key={l.id}>
                  <td className="center">{idx + 1}</td>
                  <td className="center">{l.code || '—'}</td>
                  <td className="desc">{l.description}</td>
                  <td className="center">{l.unit || '—'}</td>
                  <td className="num">{l.qty}</td>
                  <td className="num">{money(l.price)}</td>
                  <td className="num">{l.discPct}</td>
                  <td className="num">{money(lineTaxable(l))}</td>
                  <td className="center">{l.itemId ? `${l.vatPct}%` : ''}</td>
                  <td className="num">{money(lineVatAmt(l))}</td>
                  <td className="num" style={{ fontWeight: 600 }}>{money(lineTotal(l))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bottom-grid">
          <div className="notes-zatca-row">
            <div className="notes-box">
              <div className="box-header">
                <div className="bilingual-title"><span><i className="fa-solid fa-circle-info" /> Notes</span><span className="ar">ملاحظات</span></div>
              </div>
              <div className="box-body">{form.notes || '—'}</div>
            </div>

            <div className="zatca-badge-card" title="ZATCA E-Invoicing Compliant QR Badge">
              <div className="zatca-badge-header">
                <span>ZATCA QR</span>
                <span className="ar">فاتورة إلكترونية</span>
              </div>
              <div className="zatca-badge-body">
                {zatcaQrUrl
                  ? <img src={zatcaQrUrl} alt="ZATCA QR" className="zatca-qr-img" />
                  : <div className="zatca-qr-img" />}
                <span className="zatca-status-pill"><i className="fa-solid fa-check-circle" /> KSA E-Invoice</span>
              </div>
            </div>
          </div>

          <div className="summary-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-calculator" /> Invoice Summary</span><span className="ar">ملخص الفاتورة الضريبية</span></div>
            </div>
            <div className="box-body">
              <div className="summary-row"><span>Subtotal:</span><span>SAR {money(totals.subtotal)}</span></div>
              <div className="summary-row"><span>Discount:</span><span>SAR {money(totals.discount)}</span></div>
              <div className="summary-row"><span>Taxable Amount:</span><span>SAR {money(totals.taxable)}</span></div>
              <div className="summary-row"><span>VAT:</span><span>SAR {money(totals.vat)}</span></div>
              <div className="summary-row total"><span>Invoice Total:</span><span>SAR {money(totals.total)}</span></div>
            </div>
          </div>
        </div>

        <div className="signatures">
          <div className="sig-block">
            <div className="sig-title">Prepared By <span className="sig-ar">(أعدت بواسطة)</span></div>
            <div className="sig-line">Signature &amp; Date</div>
            <div className="sig-name">{preparedBy}</div>
          </div>
          <div className="sig-block">
            <div className="sig-title">Approved By <span className="sig-ar">(تمت الموافقة بواسطة)</span></div>
            <div className="sig-line">Signature &amp; Date</div>
            <div className="sig-name">{form.approverName || '—'}</div>
          </div>
          <div className="sig-block">
            <div className="sig-title">Accounts <span className="sig-ar">(الحسابات)</span></div>
            <div className="sig-line">Signature &amp; Date</div>
          </div>
        </div>

        <div className="print-footer">
          <span><i className="fa-solid fa-location-dot" style={{ marginRight: 4 }} />{company.address || '—'}</span>
          <span>Printed on: {printDateToday()}</span>
        </div>
      </div>
    </div>

      {toasts.map(t => <div key={t.id} className="si-toast">{t.msg}</div>)}

      {historyLine && (
        <ItemHistoryPopup
          itemId={historyLine.itemId}
          itemName={historyLine.description}
          itemCode={historyLine.code}
          itemUnit={historyLine.unit}
          companyId={companyId}
          onClose={() => setHistoryLine(null)}
        />
      )}
    </div>
  );
}
