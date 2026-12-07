import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import './SalesOrderPage.css';
import '../shared/printDocument.css';
import Dropdown from '../components/Dropdown';
import SearchableDropdown from '../components/SearchableDropdown';
import { loadCompanyHeader, loadApprovalRulesCache } from '../company/CompanyProfilePage';
import { useCompany } from '../company/CompanyContext';
import { useAuth } from '../auth/AuthProvider';
import { resolvePreparedBy, printDateToday } from '../shared/printHelpers';
import { fetchSalesDocuments, upsertSalesDocument, deleteSalesDocument, type SalesDocRow } from '../lib/salesDocuments';
import { nextDocumentNumber } from '../lib/numbering';
import { fetchUserProfile } from '../lib/userProfiles';
import { loadEmployees, type Employee } from '../orgchart/OrgChartPage';
import ItemHistoryPopup from '../components/ItemHistoryPopup';

/* ─── Types ─── */
interface SOLine {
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

type SOStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Rejected' | 'Cancelled';

interface SalesOrder {
  id: string;
  soNumber: string;
  status: SOStatus;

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
  customerCreditLimit: number;
  customerBalance: number;

  /* SO info */
  soDate: string;
  warehouseId: string;

  /* Delivery & terms */
  deliveryDate: string;
  deliveryAddress: string;
  shippingTerms: string;
  currency: string;
  reference: string;

  lines: SOLine[];
  notes: string;

  /* Approval */
  approverName: string;
  approvedOn: string;
}

/* ─── Shared-store reference data this module reads (read-only) ─── */
interface StockItemRef { id: string; nameEn: string; skuCode: string; baseUom: string; stdSellingPrice: number; wholesaleRate: number; vatRate: number; stockQty: number; }
interface WarehouseRef { id: string; code: string; nameEn: string; active: boolean; city?: string; address?: string; }

const SO_STORAGE = 'ksa_erp_sales_orders_v1';
const ITEM_STORAGE = 'tallyprime_ksa_stock_items_v2';
const WH_STORAGE = 'ksa_erp_warehouses_v1';
const CUSTOMER_STORAGE = 'ksa_erp_customers_v1';
const DEFAULT_VAT = 15;
const STATUSES: SOStatus[] = ['Draft', 'Pending Approval', 'Approved', 'Rejected', 'Cancelled'];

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

function loadWarehouseRefs(): WarehouseRef[] {
  try {
    const raw = localStorage.getItem(WH_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return data.filter((w: any) => w.active !== false);
    }
  } catch {}
  return [];
}

function loadDefaultPaymentTerms(): string {
  try { return localStorage.getItem('ksa_erp_company_defaults_v1_paymentTerms') || 'Net 30'; } catch { return 'Net 30'; }
}

/** The up-to-3-name approver pool from Company Profile's Approvals tab, for the SO's Approver dropdown. */
function loadApproverNames(): string[] {
  return loadApprovalRulesCache().approvers;
}
/** The approver assigned to Sales Order in Company Profile's Approvals tab, if any. */
function loadDefaultSOApprover(): string {
  return loadApprovalRulesCache().bySalesOrder;
}

/* ─── Customers — read from Customer Master's own storage, so the SO's
   customer picker is the real master list, not a separate directory ─── */
interface CustomerRef {
  id: string; nameEn: string; segment: string; vat: string; cr: string; address: string; paymentTerms: string;
  creditLimit: number; balance: number; salesman: string; manualStatus: string;
  city?: string;
  contacts: { name: string; phone: string; email: string; primary: boolean }[];
}
function composeAddress(c: any): string {
  const parts = [
    [c.bldgNo, c.street].filter(Boolean).join(' '),
    c.district, c.city, c.region, c.postal,
  ].filter((p: string) => p && p.trim());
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
          manualStatus: c.manualStatus || 'Active',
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

/* ─── Pending draft — when the user adds a new customer or stock item from
   this screen, we save the in-progress SO here, navigate to the real master
   to fill in full details, and resume + auto-fill when we come back. ─── */
interface PendingDraft {
  order: SalesOrder;
  wasEditing: boolean;
  pendingKind: 'customer' | 'item';
  pendingName: string;
  pendingLineId?: string;
}
const DRAFT_STORAGE = 'ksa_erp_so_pending_draft_v1';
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

function loadSOs(): SalesOrder[] {
  try {
    const d = localStorage.getItem(SO_STORAGE);
    if (d) return JSON.parse(d);
  } catch {}
  return [];
}
function saveSOs(list: SalesOrder[]) {
  try { localStorage.setItem(SO_STORAGE, JSON.stringify(list)); } catch {}
}

function uid() { return crypto.randomUUID(); }
function lineUid() { return 'ln-' + Math.random().toString(36).slice(2, 9); }

function blankLine(): SOLine {
  return { id: lineUid(), itemId: '', description: '', code: '', unit: '', qty: 0, price: 0, discPct: 0, vatPct: 0 };
}

function nextSoNumber(list: SalesOrder[]) {
  const nums = list.map(s => parseInt(s.soNumber.replace(/[^0-9]/g, ''), 10)).filter(n => !isNaN(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `SO-${String(next).padStart(4, '0')}`;
}

function blankSO(list: SalesOrder[]): SalesOrder {
  return {
    id: uid(),
    soNumber: nextSoNumber(list),
    status: 'Draft',
    customerName: '', customerId: null, customerSegment: '', customerVat: '', customerCr: '', customerAddress: '',
    customerContact: '', customerPhone: '', customerEmail: '',
    paymentTerms: loadDefaultPaymentTerms(),
    customerCreditLimit: 0, customerBalance: 0,
    soDate: new Date().toISOString().slice(0, 10),
    warehouseId: '',
    deliveryDate: '', deliveryAddress: '', shippingTerms: '',
    currency: 'SAR', reference: '',
    lines: [blankLine()],
    notes: '',
    approverName: loadDefaultSOApprover(),
    approvedOn: '',
  };
}

/* ─── Mapping to/from the shared `sales_documents` table ─── */
function soToRow(so: SalesOrder, companyId: string): SalesDocRow & { company_id: string } {
  return {
    id: so.id,
    company_id: companyId,
    doc_type: 'sales_order',
    doc_number: so.soNumber,
    status: so.status,
    original_id: null, original_number: null,
    secondary_id: null, secondary_number: null,
    customer_name: so.customerName,
    customer_id: so.customerId || null,
    customer_segment: so.customerSegment || null,
    customer_vat: so.customerVat || null,
    customer_cr: so.customerCr || null,
    customer_address: so.customerAddress || null,
    customer_contact: so.customerContact || null,
    customer_phone: so.customerPhone || null,
    customer_email: so.customerEmail || null,
    payment_terms: so.paymentTerms || null,
    customer_credit_limit: so.customerCreditLimit ?? null,
    customer_balance: so.customerBalance ?? null,
    doc_date: so.soDate,
    due_date: null,
    delivery_date: so.deliveryDate || null,
    delivery_address: so.deliveryAddress || null,
    shipping_terms: so.shippingTerms || null,
    currency: so.currency || null,
    reference: so.reference || null,
    warehouse_id: so.warehouseId || null,
    delivered_by: null,
    reason: null,
    lines: so.lines,
    notes: so.notes || null,
    approver_name: so.approverName || null,
    approved_on: so.approvedOn || null,
    posted_amount: 0,
    created_at: '', updated_at: '',
  };
}

function rowToSo(r: SalesDocRow): SalesOrder {
  return {
    id: r.id,
    soNumber: r.doc_number,
    status: (r.status as SOStatus) || 'Draft',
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
    customerCreditLimit: r.customer_credit_limit ?? 0,
    customerBalance: r.customer_balance ?? 0,
    soDate: r.doc_date,
    warehouseId: r.warehouse_id || '',
    deliveryDate: r.delivery_date || '',
    deliveryAddress: r.delivery_address || '',
    shippingTerms: r.shipping_terms || '',
    currency: r.currency || 'SAR',
    reference: r.reference || '',
    lines: (r.lines as unknown as SOLine[]) || [],
    notes: r.notes || '',
    approverName: r.approver_name || '',
    approvedOn: r.approved_on || '',
  };
}

/* ─── Line math ─── */
function lineGross(l: SOLine) { return (l.qty || 0) * (l.price || 0); }
function lineTaxable(l: SOLine) { return lineGross(l) * (1 - (l.discPct || 0) / 100); }
function lineDiscAmt(l: SOLine) { return lineGross(l) * ((l.discPct || 0) / 100); }
function lineVatAmt(l: SOLine) { return lineTaxable(l) * ((l.vatPct ?? DEFAULT_VAT) / 100); }
function lineTotal(l: SOLine) { return lineTaxable(l) + lineVatAmt(l); }

function soTotals(lines: SOLine[]) {
  const subtotal = lines.reduce((s, l) => s + lineGross(l), 0);
  const taxable = lines.reduce((s, l) => s + lineTaxable(l), 0);
  const discount = lines.reduce((s, l) => s + lineDiscAmt(l), 0);
  const vat = lines.reduce((s, l) => s + lineVatAmt(l), 0);
  return { subtotal, taxable, discount, vat, total: taxable + vat };
}

function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

interface Toast { id: number; msg: string; }

/* ─── Linked documents (Delivery Notes / Sales Invoices raised against this SO) ─── */
const DN_STORAGE = 'ksa_erp_delivery_notes_v1';
const SI_STORAGE = 'ksa_erp_sales_invoices_v1';
interface LinkedDoc { id: string; number: string; date: string; status: string; }
function loadLinkedDNs(soId: string): LinkedDoc[] {
  try {
    const raw = localStorage.getItem(DN_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.filter((d: any) => d.soId === soId)
          .map((d: any) => ({ id: d.id, number: d.dnNumber, date: d.dnDate, status: d.status }));
      }
    }
  } catch {}
  return [];
}
function loadLinkedInvoices(soId: string): LinkedDoc[] {
  try {
    const raw = localStorage.getItem(SI_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.filter((s: any) => s.soId === soId)
          .map((s: any) => ({ id: s.id, number: s.invoiceNumber, date: s.invoiceDate, status: s.status }));
      }
    }
  } catch {}
  return [];
}

/* ═══════════════════════════════════════════════════════════
   SalesOrderPage — mirrors Purchase Order's structure, against Customers
═══════════════════════════════════════════════════════════ */
export default function SalesOrderPage() {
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
  const [orders, setOrders] = useState<SalesOrder[]>(loadSOs);
  const [items, setItems] = useState<StockItemRef[]>(loadStockItemRefs);
  const [warehouses, setWarehouses] = useState<WarehouseRef[]>(loadWarehouseRefs);
  const [customers, setCustomers] = useState<CustomerRef[]>(loadCustomerRefs);
  const [employees, setEmployees] = useState<Employee[]>(loadEmployees);
  useEffect(() => {
    const onFocus = () => setEmployees(loadEmployees());
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);
  const scopedCustomers = isSalesman
    ? customers.filter(c => mySalesmanEmployeeId && c.salesman === mySalesmanEmployeeId)
    : customers;
  const [approverNames, setApproverNames] = useState<string[]>(loadApproverNames);
  const [company] = useState(() => loadCompanyHeader());
  const preparedBy = resolvePreparedBy(session?.user?.email);
  const [view, setView] = useState<'list' | 'form'>('list');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<SalesOrder>(() => blankSO([]));
  const [historyLine, setHistoryLine] = useState<SOLine | null>(null);
  const salesmanName = employees.find(e => e.id === customers.find(c => c.id === form.customerId)?.salesman)?.nameEn || '';
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastRef = useRef(0);
  const navigate = useNavigate();
  const [linkedDNs, setLinkedDNs] = useState<LinkedDoc[]>([]);
  const [linkedInvoices, setLinkedInvoices] = useState<LinkedDoc[]>([]);
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    setItems(loadStockItemRefs());
    setWarehouses(loadWarehouseRefs());
    setCustomers(loadCustomerRefs());
    setApproverNames(loadApproverNames());
  }, [view]);

  /* Opened via the mobile floating "New Sales Order" button (?new=1). */
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    openNew();
    setSearchParams(params => { params.delete('new'); return params; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    if (view === 'form' && form.id) {
      setLinkedDNs(loadLinkedDNs(form.id));
      setLinkedInvoices(loadLinkedInvoices(form.id));
    }
  }, [view, form.id]);

  // Real data lives in `sales_documents` (doc_type='sales_order'), scoped to the
  // open company. The localStorage copy above is just the first paint / offline fallback.
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const rows = await fetchSalesDocuments(companyId, 'sales_order');
      if (!active || rows.length === 0) return;
      const list = rows.map(rowToSo);
      setOrders(list);
      saveSOs(list);
    })();
    return () => { active = false; };
  }, [companyId]);

  // Resume a draft after creating a new Customer / Stock Item from this SO
  useEffect(() => {
    const draft = loadPendingDraft();
    if (!draft) return;
    clearPendingDraft();
    const freshItems = loadStockItemRefs();
    const freshCustomers = loadCustomerRefs();
    setItems(freshItems);
    setWarehouses(loadWarehouseRefs());
    setCustomers(freshCustomers);

    let resumed = draft.order;
    if (draft.pendingKind === 'customer') {
      const match = freshCustomers.find(c => c.nameEn.trim().toLowerCase() === draft.pendingName.trim().toLowerCase());
      if (match) {
        const c = customerPrimaryContact(match);
        resumed = {
          ...resumed,
          customerName: match.nameEn,
          customerId: match.id,
          customerSegment: match.segment,
          customerVat: match.vat,
          customerCr: match.cr,
          customerAddress: match.address,
          customerContact: c.name,
          customerPhone: c.phone,
          customerEmail: c.email,
          paymentTerms: match.paymentTerms || resumed.paymentTerms,
          customerCreditLimit: match.creditLimit,
          customerBalance: match.balance,
        };
      }
    } else if (draft.pendingKind === 'item' && draft.pendingLineId) {
      const match = freshItems.find(i => i.nameEn.trim().toLowerCase() === draft.pendingName.trim().toLowerCase());
      if (match) {
        resumed = {
          ...resumed,
          lines: resumed.lines.map(l => l.id === draft.pendingLineId ? {
            ...l, itemId: match.id, description: match.nameEn, code: match.skuCode, unit: match.baseUom,
          } : l),
        };
      }
    }
    setForm(resumed);
    setEditing(draft.wasEditing);
    setView('form');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toast(msg: string) {
    const id = ++toastRef.current;
    setToasts(t => [...t, { id, msg }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 2600);
  }

  function warehouseLabel(id: string) {
    const w = warehouses.find(x => x.id === id);
    return w ? w.nameEn : '—';
  }

  function openNew() {
    setForm(blankSO(orders));
    setEditing(false);
    setView('form');
  }
  function openEdit(so: SalesOrder) {
    setForm({ ...so, lines: so.lines.length ? so.lines.map(l => ({ ...l })) : [blankLine()] });
    setEditing(true);
    setView('form');
  }

  function removeLine(id: string) {
    setForm(f => {
      const remaining = f.lines.filter(l => l.id !== id);
      return { ...f, lines: remaining.length ? remaining : [blankLine()] };
    });
  }
  function setLineItem(lineId: string, description: string) {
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
  function setLineField(lineId: string, field: 'qty' | 'price' | 'discPct' | 'vatPct', value: number) {
    setForm(f => ({ ...f, lines: f.lines.map(l => l.id === lineId ? { ...l, [field]: value } : l) }));
  }

  function submitForApproval() {
    const blocked = blockedCustomerMessage(form.customerId, form.customerName);
    if (blocked) { toast(blocked); return; }
    setForm(f => ({ ...f, status: 'Pending Approval' }));
  }
  async function syncOrder(so: SalesOrder) {
    if (!companyId) return;
    const err = await upsertSalesDocument(soToRow(so, companyId));
    if (err) toast('Could not sync sales order to server');
  }

  function setApproval(status: 'Approved' | 'Rejected') {
    const updatedForm: SalesOrder = { ...form, status, approvedOn: new Date().toISOString().slice(0, 10) };
    setForm(updatedForm);
    setOrders(prev => {
      const updated = prev.some(p => p.id === updatedForm.id) ? prev.map(p => p.id === updatedForm.id ? updatedForm : p) : [...prev, updatedForm];
      saveSOs(updated);
      return updated;
    });
    syncOrder(updatedForm);
  }

  async function saveForm() {
    if (!form.customerName.trim()) return;
    const soNumber = (!editing && companyId && await nextDocumentNumber(companyId, 'sales_order', 'SO-')) || form.soNumber;
    const finalForm: SalesOrder = { ...form, soNumber };
    setOrders(prev => {
      const updated = editing ? prev.map(p => p.id === finalForm.id ? finalForm : p) : [...prev, finalForm];
      saveSOs(updated);
      return updated;
    });
    setView('list');
    toast(editing ? 'Sales order updated' : 'Sales order created');
    syncOrder(finalForm);
  }

  /* Hard stop — a customer put On Hold or made Inactive in Customer Master
     cannot have new Sales Orders, Delivery Notes or Sales Invoices raised
     against them at all, until someone changes that status there. This is
     separate from (and stricter than) the credit-limit/approval-flag checks,
     which still let the document through, just gated behind approval. */
  function blockedCustomerMessage(customerId: string | null, customerName: string): string | null {
    const match = customerId ? customers.find(c => c.id === customerId) : customers.find(c => c.nameEn === customerName);
    if (!match) return null;
    if (match.manualStatus === 'On Hold') return `${customerName || 'This customer'} is On Hold in Customer Master — update their status there before raising a new Sales Order.`;
    if (match.manualStatus === 'Inactive') return `${customerName || 'This customer'} is Inactive/Closed in Customer Master — update their status there before raising a new Sales Order.`;
    return null;
  }

  async function confirmSO() {
    if (!form.customerName.trim()) return;
    const blocked = blockedCustomerMessage(form.customerId, form.customerName);
    if (blocked) { toast(blocked); return; }
    const soNumber = (!editing && companyId && await nextDocumentNumber(companyId, 'sales_order', 'SO-')) || form.soNumber;
    const updatedForm: SalesOrder = { ...form, soNumber, status: 'Pending Approval' };
    setForm(updatedForm);
    setOrders(prev => {
      const updated = editing ? prev.map(p => p.id === updatedForm.id ? updatedForm : p) : [...prev, updatedForm];
      saveSOs(updated);
      return updated;
    });
    setView('list');
    toast('Sales order confirmed and sent for approval');
    syncOrder(updatedForm);
  }

  function confirmDelete(id: string) { setConfirmId(id); }
  function doDelete() {
    if (!confirmId) return;
    const deletedId = confirmId;
    setOrders(prev => {
      const updated = prev.filter(p => p.id !== deletedId);
      saveSOs(updated);
      return updated;
    });
    setConfirmId(null);
    toast('Sales order deleted');
    deleteSalesDocument(deletedId);
  }

  const filtered = orders.filter(p => {
    const q = search.toLowerCase();
    const matchQ = !q || p.soNumber.toLowerCase().includes(q) || p.customerName.toLowerCase().includes(q);
    const matchS = statusFilter === 'All' || p.status === statusFilter;
    return matchQ && matchS;
  });

  const totals = soTotals(form.lines);
  const overCreditLimit = form.customerCreditLimit > 0 && (form.customerBalance + totals.total) > form.customerCreditLimit;

  /* ── List view ── */
  if (view === 'list') {
    return (
      <div className="so-page">
        <div className="so-header">
          <div>
            <div className="so-title">Sales Orders</div>
            <div className="so-subtitle">أوامر البيع · Issue and track sales orders to customers</div>
          </div>
          <button className="btn-primary" onClick={openNew}>
            <i className="fa-solid fa-plus" style={{ marginRight: 7 }} />New Sales Order
          </button>
        </div>

        <div className="so-toolbar">
          <div className="so-search-wrap">
            <i className="fa-solid fa-magnifying-glass so-search-icon" />
            <input className="so-search" placeholder="Search SO number or customer…" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Dropdown className="so-status-filter" options={['All', ...STATUSES]} value={statusFilter} onChange={setStatusFilter} />
        </div>

        <div className="so-table-wrap">
          <table className="so-table">
            <thead>
              <tr>
                <th>SO Number</th>
                <th>Customer</th>
                <th>SO Date</th>
                <th>Warehouse</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Total</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(p => {
                const t = soTotals(p.lines);
                return (
                  <tr key={p.id}>
                    <td className="so-cell-strong">{p.soNumber}</td>
                    <td>{p.customerName || '—'}</td>
                    <td>{p.soDate}</td>
                    <td>{warehouseLabel(p.warehouseId)}</td>
                    <td><span className={`so-status-badge so-status-${p.status.toLowerCase().replace(' ', '-')}`}>{p.status}</span></td>
                    <td style={{ textAlign: 'right' }}>{p.currency || 'SAR'} {money(t.total)}</td>
                    <td className="so-row-actions">
                      {p.status === 'Approved' && (
                        <>
                          <button className="so-action-btn" onClick={() => navigate(`/delivery-note?so=${p.id}`)} title="Create Delivery Note"><i className="fa-solid fa-truck-ramp-box" /></button>
                          <button className="so-action-btn" onClick={() => navigate(`/sales-invoice?so=${p.id}`)} title="Create Sales Invoice"><i className="fa-solid fa-file-invoice-dollar" /></button>
                        </>
                      )}
                      <button className="so-action-btn" onClick={() => openEdit(p)} title="Edit"><i className="fa-solid fa-pen" /></button>
                      <button className="so-action-btn danger" onClick={() => confirmDelete(p.id)} title="Delete"><i className="fa-solid fa-trash" /></button>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr><td colSpan={7} className="so-empty-row">No sales orders yet — click "New Sales Order"</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {confirmId && (
          <div className="so-confirm-overlay">
            <div className="so-confirm-box">
              <div className="so-confirm-title">Delete Sales Order?</div>
              <div className="so-confirm-body">This cannot be undone.</div>
              <div className="so-confirm-actions">
                <button className="btn-ghost" onClick={() => setConfirmId(null)}>Cancel</button>
                <button className="btn-danger" onClick={doDelete}>Delete</button>
              </div>
            </div>
          </div>
        )}

        {toasts.map(t => <div key={t.id} className="so-toast">{t.msg}</div>)}
      </div>
    );
  }

  /* ── Form view ── */
  const approvalStep = form.status === 'Draft' ? 1 : form.status === 'Pending Approval' ? 2 : 3;
  const rejected = form.status === 'Rejected';

  return (
    <div className="so-page">
    <div className="so-edit-view">
      <div className="so-header">
        <div>
          <div className="so-title">{editing ? `Edit ${form.soNumber}` : 'New Sales Order'}</div>
          <div className="so-subtitle">أمر بيع · {form.soNumber}</div>
        </div>
        <div className="so-header-actions">
          <span className={`so-status-badge so-status-${form.status.toLowerCase().replace(' ', '-')}`}>{form.status}</span>
          {form.status === 'Approved' && (
            <>
              <button className="so-pill-btn so-pill-outline" onClick={() => navigate(`/delivery-note?so=${form.id}`)}>
                <i className="fa-solid fa-truck-ramp-box" />Create Delivery Note
              </button>
              <button className="so-pill-btn so-pill-outline" onClick={() => navigate(`/sales-invoice?so=${form.id}`)}>
                <i className="fa-solid fa-file-invoice-dollar" />Create Invoice
              </button>
            </>
          )}
          <button className="so-link-cancel" onClick={() => setView('list')}>Cancel</button>
          <button className="so-pill-btn so-pill-outline" onClick={saveForm}>
            <i className="fa-solid fa-floppy-disk" />Draft
          </button>
          <button className="so-pill-btn so-pill-outline" onClick={() => window.print()}>
            <i className="fa-solid fa-print" />Print
          </button>
          <button className="so-pill-btn so-pill-confirm" onClick={confirmSO}>
            <i className="fa-solid fa-check" />Confirm SO
          </button>
        </div>
      </div>

      {overCreditLimit && (
        <div className="so-warning-banner">
          <i className="fa-solid fa-triangle-exclamation" />
          <span>
            This order would put {form.customerName || 'the customer'} over their credit limit
            (balance {money(form.customerBalance)} + this order {money(totals.total)} &gt; limit {money(form.customerCreditLimit)} SAR).
            You can still continue, or route this to Company Profile → Approvals' Credit Limit approver.
          </span>
        </div>
      )}

      <div className="so-split-layout">
      <div className="so-split-left">
      {/* Customer details */}
      <div className="minimal-card so-card-colored" style={{ flex: 1 }}>
        <div className="so-card-header">
          <i className="fa-solid fa-user" />
          <span>Customer details</span>
          <span className="so-card-header-hint">Auto-fills from Customer Master</span>
        </div>
        <div className="so-card-body so-inline-rows">
          <div className="so-inline-row">
            <label className="so-inline-label">Customer *</label>
            <div className="so-inline-value">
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
                onChange={v => {
                  const match = scopedCustomers.find(c => c.nameEn === v);
                  if (match) {
                    const c = customerPrimaryContact(match);
                    setForm(f => ({
                      ...f,
                      customerName: match.nameEn,
                      customerId: match.id,
                      customerSegment: match.segment,
                      customerVat: match.vat,
                      customerCr: match.cr,
                      customerAddress: match.address,
                      customerContact: c.name,
                      customerPhone: c.phone,
                      customerEmail: c.email,
                      paymentTerms: match.paymentTerms || f.paymentTerms,
                      customerCreditLimit: match.creditLimit,
                      customerBalance: match.balance,
                    }));
                  } else {
                    setForm(f => ({ ...f, customerName: v, customerId: null }));
                  }
                }}
                placeholder="Search or add a customer"
                emptyLabel="No matching customer"
                onAddNew={v => {
                  savePendingDraft({ order: form, wasEditing: editing, pendingKind: 'customer', pendingName: v });
                  navigate(`/customer?quickAdd=${encodeURIComponent(v)}&returnTo=sales-order`);
                }}
              />
            </div>
          </div>
          <div className="so-inline-row">
            <label className="so-inline-label">Salesman</label>
            <div className="so-inline-value">
              <input className="line-input" value={salesmanName} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
          <div className="so-inline-row">
            <label className="so-inline-label">VAT No.</label>
            <div className="so-inline-value">
              <input className="line-input" value={form.customerVat} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
          <div className="so-inline-row">
            <label className="so-inline-label">Address</label>
            <div className="so-inline-value">
              <input className="line-input" value={form.customerAddress} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
        </div>
      </div>
      </div>
      <div className="so-split-right">
        {/* SO info + Delivery & terms, merged into one card */}
        <div className="minimal-card so-card-colored" style={{ flex: 1 }}>
          <div className="so-card-header">
            <i className="fa-solid fa-file-lines" />
            <span>SO information &amp; delivery</span>
          </div>
          <div className="so-card-body so-inline-rows">
            <div className="so-inline-row">
              <label className="so-inline-label">SO number</label>
              <div className="so-inline-value">
                <input className="line-input" value={form.soNumber} onChange={e => setForm(f => ({ ...f, soNumber: e.target.value }))} />
              </div>
            </div>
            <div className="so-inline-row">
              <label className="so-inline-label">SO date</label>
              <div className="so-inline-value">
                <input className="line-input" type="date" value={form.soDate} onChange={e => setForm(f => ({ ...f, soDate: e.target.value }))} />
              </div>
            </div>
            <div className="so-inline-row">
              <label className="so-inline-label">Ship from</label>
              <div className="so-inline-value">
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
            <div className="so-inline-row">
              <label className="so-inline-label">Payment terms</label>
              <div className="so-inline-value">
                <input className="line-input" value={form.paymentTerms} disabled placeholder="— set on Customer Master —" />
              </div>
            </div>
          </div>
        </div>
      </div>
      </div>

      {/* Line items */}
      <div className="minimal-card">
        <div className="section-heading">Line items</div>

        <div className="so-lines-table-wrap">
          <table className="so-lines-table">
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
                <th style={{ width: 32 }}></th>
              </tr>
            </thead>
            <tbody>
              {form.lines.map((l, idx) => (
                <tr key={l.id}>
                  <td className="so-cell-muted">{idx + 1}</td>
                  <td className="so-cell-muted">{l.code || '—'}</td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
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
                          onChange={v => setLineItem(l.id, v)}
                          placeholder={items.length ? 'Search or add item' : 'No stock items set up yet'}
                          allowFreeText={false}
                          emptyLabel="No matching stock item"
                          onAddNew={v => {
                            savePendingDraft({ order: form, wasEditing: editing, pendingKind: 'item', pendingName: v, pendingLineId: l.id });
                            navigate(`/stockitem?quickAdd=${encodeURIComponent(v)}&returnTo=sales-order`);
                          }}
                        />
                      </div>
                      {l.itemId && (
                        <button type="button" className="so-action-btn" title="Item history" onClick={() => setHistoryLine(l)}>
                          <i className="fa-solid fa-clock-rotate-left" />
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="so-cell-muted">{l.unit || '—'}</td>
                  <td><input className="so-mini-input" type="number" min="0" value={l.qty === 0 ? '' : l.qty} onChange={e => setLineField(l.id, 'qty', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td><input className="so-mini-input" type="number" min="0" step="0.01" value={l.price === 0 ? '' : l.price} onChange={e => setLineField(l.id, 'price', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td><input className="so-mini-input" type="number" min="0" max="100" step="0.1" value={l.discPct} onChange={e => setLineField(l.id, 'discPct', parseFloat(e.target.value) || 0)} /></td>
                  <td className="so-cell-strong" style={{ textAlign: 'right' }}>{money(lineTaxable(l))}</td>
                  <td><input className="so-mini-input" type="number" min="0" max="100" step="0.5" value={!l.itemId ? '' : l.vatPct} onChange={e => setLineField(l.id, 'vatPct', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td className="so-cell-muted" style={{ textAlign: 'right' }}>{money(lineVatAmt(l))}</td>
                  <td className="so-cell-strong" style={{ textAlign: 'right' }}>{money(lineTotal(l))}</td>
                  <td><button className="so-action-btn danger" onClick={() => removeLine(l.id)} title="Remove"><i className="fa-solid fa-xmark" /></button></td>
                </tr>
              ))}
              {form.lines.length === 0 && (
                <tr><td colSpan={12} className="so-empty-row">No lines yet</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="so-two-col">
        {/* Notes */}
        <div className="minimal-card">
          <div className="section-heading">Notes</div>
          <textarea className="so-notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Delivery instructions, special terms, etc." />
        </div>

        {/* Summary */}
        <div className="minimal-card">
          <div className="section-heading">Sales order summary</div>
          <div className="so-totals">
            <div className="so-totals-row"><span>Subtotal</span><span>{money(totals.subtotal)}</span></div>
            <div className="so-totals-row"><span>Total discount</span><span>{money(totals.discount)}</span></div>
            <div className="so-totals-row"><span>Taxable amount</span><span>{money(totals.taxable)}</span></div>
            <div className="so-totals-row"><span>Total VAT</span><span>{money(totals.vat)}</span></div>
            <div className="so-totals-row so-totals-grand"><span>Grand total</span><span>{form.currency} {money(totals.total)}</span></div>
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

        <div className="so-approval-track">
          <div className="so-approval-step">
            <div className="so-approval-dot done"><i className="fa-solid fa-check" /></div>
            <div className="so-approval-label">Created</div>
            <div className="so-approval-sub">{form.soDate}</div>
          </div>
          <div className={`so-approval-line${approvalStep >= 2 ? ' done' : ''}`} />
          <div className="so-approval-step">
            <div className={`so-approval-dot${approvalStep >= 2 ? (rejected ? ' rejected' : ' active') : ''}`}>{approvalStep >= 2 ? (rejected ? <i className="fa-solid fa-xmark" /> : '2') : '2'}</div>
            <div className="so-approval-label">Pending approval</div>
            <div className="so-approval-sub">{form.approverName || '—'}</div>
          </div>
          <div className={`so-approval-line${approvalStep >= 3 && !rejected ? ' done' : ''}`} />
          <div className="so-approval-step">
            <div className={`so-approval-dot${approvalStep >= 3 && !rejected ? ' done' : ''}`}>{approvalStep >= 3 && !rejected ? <i className="fa-solid fa-check" /> : '3'}</div>
            <div className="so-approval-label">{rejected ? 'Rejected' : 'Approved'}</div>
            <div className="so-approval-sub">{form.approvedOn || '—'}</div>
          </div>
        </div>

        {form.status === 'Draft' && (
          <div className="so-approval-actions">
            <button className="btn-primary" onClick={submitForApproval}>Submit for Approval</button>
          </div>
        )}
        {form.status === 'Pending Approval' && (
          <div className="so-approval-actions">
            <button className="btn-ghost" onClick={() => setApproval('Rejected')}>Reject</button>
            <button className="btn-primary" onClick={() => setApproval('Approved')}>Approve</button>
          </div>
        )}
      </div>

      {/* Linked documents — Delivery Notes and Sales Invoices raised against this SO */}
      {editing && (
        <div className="minimal-card">
          <div className="section-heading">Linked documents</div>
          <div className="so-linked-docs">
            <div>
              <div className="so-linked-col-title"><i className="fa-solid fa-truck-ramp-box" /> Delivery Notes</div>
              {linkedDNs.length === 0 && <div className="so-linked-empty">None yet</div>}
              {linkedDNs.map(doc => (
                <div key={doc.id} className="so-linked-row" onClick={() => navigate('/delivery-note')}>
                  <span className="so-linked-number">{doc.number}</span>
                  <span className="so-linked-date">{doc.date}</span>
                  <span className={`so-status-badge so-status-${doc.status.toLowerCase().replace(' ', '-')}`}>{doc.status}</span>
                </div>
              ))}
            </div>
            <div>
              <div className="so-linked-col-title"><i className="fa-solid fa-file-invoice-dollar" /> Sales Invoices</div>
              {linkedInvoices.length === 0 && <div className="so-linked-empty">None yet</div>}
              {linkedInvoices.map(doc => (
                <div key={doc.id} className="so-linked-row" onClick={() => navigate('/sales-invoice')}>
                  <span className="so-linked-number">{doc.number}</span>
                  <span className="so-linked-date">{doc.date}</span>
                  <span className={`so-status-badge so-status-${doc.status.toLowerCase().replace(' ', '-')}`}>{doc.status}</span>
                </div>
              ))}
            </div>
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
          <span className="en-title">Sales Order</span>
          <span className="title-sep">·</span>
          <span className="ar-title">أمر بيع</span>
        </div>

        <div className="info-grid">
          <div className="info-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-user" /> Customer Details</span><span className="ar">تفاصيل العميل</span></div>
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
              <div className="bilingual-title"><span><i className="fa-solid fa-file-lines" /> SO &amp; Terms</span><span className="ar">بيانات الطلب</span></div>
            </div>
            <div className="box-body">
              <div className="info-row"><span className="label">SO Number</span><span className="value">:  {form.soNumber}</span></div>
              <div className="info-row"><span className="label">SO Date</span><span className="value">:  {form.soDate}</span></div>
              <div className="info-divider" />
              <div className="info-row"><span className="label">Ship From</span><span className="value">:  {warehouseLabel(form.warehouseId)}</span></div>
              <div className="info-row"><span className="label">Payment Terms</span><span className="value">:  {form.paymentTerms || '—'}</span></div>
              <div className="info-row"><span className="label">Currency</span><span className="value">:  {form.currency}</span></div>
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
          <div className="notes-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-circle-info" /> Notes / Instructions</span><span className="ar">ملاحظات</span></div>
            </div>
            <div className="box-body">{form.notes || '—'}</div>
          </div>
          <div className="summary-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-calculator" /> Financial Summary</span><span className="ar">الملخص المالي</span></div>
            </div>
            <div className="box-body">
              <div className="summary-row"><span>Subtotal:</span><span>{form.currency} {money(totals.subtotal)}</span></div>
              <div className="summary-row"><span>Discount:</span><span>{form.currency} {money(totals.discount)}</span></div>
              <div className="summary-row"><span>Taxable Amount:</span><span>{form.currency} {money(totals.taxable)}</span></div>
              <div className="summary-row"><span>VAT:</span><span>{form.currency} {money(totals.vat)}</span></div>
              <div className="summary-row total"><span>SO Total:</span><span>{form.currency} {money(totals.total)}</span></div>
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
            <div className="sig-title">Customer Acknowledgement <span className="sig-ar">(إقرار العميل)</span></div>
            <div className="sig-line">Signature &amp; Date</div>
          </div>
        </div>

        <div className="print-footer">
          <span><i className="fa-solid fa-location-dot" style={{ marginRight: 4 }} />{company.address || '—'}</span>
          <span>Printed on: {printDateToday()}</span>
        </div>
      </div>
    </div>

      {toasts.map(t => <div key={t.id} className="so-toast">{t.msg}</div>)}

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
