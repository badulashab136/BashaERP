import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import './DeliveryNotePage.css';
import '../shared/printDocument.css';
import Dropdown from '../components/Dropdown';
import SearchableDropdown from '../components/SearchableDropdown';
import { loadCompanyHeader, loadApprovalRulesCache } from '../company/CompanyProfilePage';
import { useCompany } from '../company/CompanyContext';
import { useAuth } from '../auth/AuthProvider';
import { resolvePreparedBy, printDateToday } from '../shared/printHelpers';
import { fetchUserProfile } from '../lib/userProfiles';
import { loadEmployees, type Employee } from '../orgchart/OrgChartPage';
import ItemHistoryPopup from '../components/ItemHistoryPopup';
import { fetchSalesDocuments, upsertSalesDocument, deleteSalesDocument, type SalesDocRow } from '../lib/salesDocuments';
import { nextDocumentNumber } from '../lib/numbering';

/* ─── Types ─── */
interface DNLine {
  id: string;
  itemId: string;
  description: string;
  code: string;
  unit: string;
  orderedQty: number;
  previouslyDelivered: number;
  deliveredQty: number;
  price: number;
  remarks: string;
}

/* Company Profile's Approvals tab has no dedicated Delivery Note field, so the
   approver here is picked manually from the general up-to-3-name approver
   pool, rather than a pre-set default like GRN/PO/PI get. An explicit Cancel
   action is also offered (unlike GRN/PO) since the user asked for it directly. */
type DNStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Rejected' | 'Cancelled';

interface DeliveryNote {
  id: string;
  dnNumber: string;
  status: DNStatus;

  /* Source SO */
  soId: string;
  soNumber: string;

  /* Customer details (copied from the SO) */
  customerName: string;
  customerId: string | null;
  customerSegment: string;
  customerVat: string;
  customerCr: string;
  customerAddress: string;
  customerContact: string;
  customerPhone: string;
  customerEmail: string;

  /* DN info */
  dnDate: string;
  warehouseId: string;
  deliveredBy: string;

  lines: DNLine[];
  notes: string;

  /* Approval */
  approverName: string;
  approvedOn: string;
}

/* ─── Shared-store reference data this module reads (read-only) ─── */
interface WarehouseRef { id: string; code: string; nameEn: string; active: boolean; city?: string; address?: string; }
interface SOLineRef { id: string; itemId: string; description: string; code: string; unit: string; qty: number; price: number; }
interface SORef {
  id: string; soNumber: string; status: string;
  customerName: string; customerId: string | null; customerSegment: string; customerVat: string; customerCr: string; customerAddress: string;
  customerContact: string; customerPhone: string; customerEmail: string;
  warehouseId: string;
  lines: SOLineRef[];
}

const DN_STORAGE = 'ksa_erp_delivery_notes_v1';
const SO_STORAGE = 'ksa_erp_sales_orders_v1';
const WH_STORAGE = 'ksa_erp_warehouses_v1';
const CUSTOMER_STORAGE = 'ksa_erp_customers_v1';
const ITEM_STORAGE = 'tallyprime_ksa_stock_items_v2';
const STATUSES: DNStatus[] = ['Draft', 'Pending Approval', 'Approved', 'Rejected', 'Cancelled'];

/* ─── Direct Delivery Note (no SO behind it) — customer & item master refs ─── */
interface CustomerRef {
  id: string; nameEn: string; segment: string; vat: string; cr: string; address: string; salesman: string;
  creditLimit: number; balance: number; requiresApproval: boolean; manualStatus: string;
  city?: string;
  contacts: { name: string; phone: string; email: string; primary: boolean }[];
}
interface StockItemRef { id: string; nameEn: string; skuCode: string; baseUom: string; stdSellingPrice: number; wholesaleRate: number; stockQty: number; }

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
          address: composeAddress(c), salesman: c.salesman || '',
          creditLimit: c.creditLimit || 0, balance: c.balance || 0, requiresApproval: !!c.requiresApproval,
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
function loadStockItemRefs(): StockItemRef[] {
  try {
    const raw = localStorage.getItem(ITEM_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.filter((it: any) => it.active !== false).map((it: any) => ({
          id: it.id, nameEn: it.nameEn, skuCode: it.skuCode, baseUom: it.baseUom,
          stdSellingPrice: it.stdSellingPrice || 0, wholesaleRate: it.wholesaleRate || 0,
          stockQty: Array.isArray(it.godowns) ? it.godowns.reduce((s: number, g: any) => s + (Number(g.qty) || 0), 0) : 0,
        }));
      }
    }
  } catch {}
  return [];
}

/* Dispatch hand-off: a `dispatches` row is now created automatically, exactly
   once, by the `create_dispatch_from_delivery_note` Postgres trigger the
   moment this DN's status is synced to the server as 'Approved' — see
   soudal-erp Phase C. The client no longer seeds a local Dispatch record. */
// SOs a Delivery Note can be raised against — approved
const ELIGIBLE_SO_STATUSES = ['Approved'];

/** The up-to-3-name approver pool from Company Profile's Approvals tab. */
function loadApproverNames(): string[] {
  return loadApprovalRulesCache().approvers;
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

function loadDNs(): DeliveryNote[] {
  try {
    const d = localStorage.getItem(DN_STORAGE);
    if (d) return JSON.parse(d);
  } catch {}
  return [];
}
function saveDNs(list: DeliveryNote[]) {
  try { localStorage.setItem(DN_STORAGE, JSON.stringify(list)); } catch {}
}

function uid() { return crypto.randomUUID(); }
function lineUid() { return 'dln-' + Math.random().toString(36).slice(2, 9); }

function nextDnNumber(list: DeliveryNote[]) {
  const nums = list.map(d => parseInt(d.dnNumber.replace(/[^0-9]/g, ''), 10)).filter(n => !isNaN(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `DN-${String(next).padStart(4, '0')}`;
}

/** How much of an SO line has already been delivered by other (non-cancelled) Delivery Notes. */
function previouslyDeliveredFor(soId: string, itemId: string, excludeDnId: string | undefined, allDns: DeliveryNote[]): number {
  return allDns
    .filter(d => d.soId === soId && d.id !== excludeDnId && d.status !== 'Cancelled')
    .reduce((sum, d) => sum + d.lines.filter(l => l.itemId === itemId).reduce((s, l) => s + (l.deliveredQty || 0), 0), 0);
}

function buildLinesFromSO(so: SORef, excludeDnId: string | undefined, allDns: DeliveryNote[]): DNLine[] {
  return so.lines.filter(l => l.description.trim()).map(l => {
    const prev = previouslyDeliveredFor(so.id, l.itemId, excludeDnId, allDns);
    const balance = Math.max(0, l.qty - prev);
    return {
      id: lineUid(), itemId: l.itemId, description: l.description, code: l.code, unit: l.unit,
      orderedQty: l.qty, previouslyDelivered: prev, deliveredQty: balance, price: l.price, remarks: '',
    };
  });
}

/** A manually-added line for a Direct Delivery Note — no SO quantity to reconcile against. */
function blankDNLine(): DNLine {
  return { id: lineUid(), itemId: '', description: '', code: '', unit: '', orderedQty: 0, previouslyDelivered: 0, deliveredQty: 0, price: 0, remarks: '' };
}

function blankDN(list: DeliveryNote[]): DeliveryNote {
  return {
    id: uid(),
    dnNumber: nextDnNumber(list),
    status: 'Draft',
    soId: '', soNumber: '',
    customerName: '', customerId: null, customerSegment: '', customerVat: '', customerCr: '', customerAddress: '',
    customerContact: '', customerPhone: '', customerEmail: '',
    dnDate: new Date().toISOString().slice(0, 10),
    warehouseId: '',
    deliveredBy: '',
    lines: [],
    notes: '',
    approverName: '',
    approvedOn: '',
  };
}

/* ─── Mapping to/from the shared `sales_documents` table ─── */
function dnToRow(dn: DeliveryNote, companyId: string): SalesDocRow & { company_id: string } {
  return {
    id: dn.id,
    company_id: companyId,
    doc_type: 'delivery_note',
    doc_number: dn.dnNumber,
    status: dn.status,
    original_id: dn.soId || null, original_number: dn.soNumber || null,
    secondary_id: null, secondary_number: null,
    customer_name: dn.customerName,
    customer_id: dn.customerId || null,
    customer_segment: dn.customerSegment || null,
    customer_vat: dn.customerVat || null,
    customer_cr: dn.customerCr || null,
    customer_address: dn.customerAddress || null,
    customer_contact: dn.customerContact || null,
    customer_phone: dn.customerPhone || null,
    customer_email: dn.customerEmail || null,
    payment_terms: null,
    customer_credit_limit: null,
    customer_balance: null,
    doc_date: dn.dnDate,
    due_date: null,
    delivery_date: null,
    delivery_address: null,
    shipping_terms: null,
    currency: null,
    reference: null,
    warehouse_id: dn.warehouseId || null,
    delivered_by: dn.deliveredBy || null,
    reason: null,
    lines: dn.lines,
    notes: dn.notes || null,
    approver_name: dn.approverName || null,
    approved_on: dn.approvedOn || null,
    posted_amount: 0,
    created_at: '', updated_at: '',
  };
}

function rowToDn(r: SalesDocRow): DeliveryNote {
  return {
    id: r.id,
    dnNumber: r.doc_number,
    status: (r.status as DNStatus) || 'Draft',
    soId: r.original_id || '',
    soNumber: r.original_number || '',
    customerName: r.customer_name || '',
    customerId: r.customer_id || null,
    customerSegment: r.customer_segment || '',
    customerVat: r.customer_vat || '',
    customerCr: r.customer_cr || '',
    customerAddress: r.customer_address || '',
    customerContact: r.customer_contact || '',
    customerPhone: r.customer_phone || '',
    customerEmail: r.customer_email || '',
    dnDate: r.doc_date,
    warehouseId: r.warehouse_id || '',
    deliveredBy: r.delivered_by || '',
    lines: (r.lines as unknown as DNLine[]) || [],
    notes: r.notes || '',
    approverName: r.approver_name || '',
    approvedOn: r.approved_on || '',
  };
}

function lineValue(l: DNLine) { return (l.deliveredQty || 0) * (l.price || 0); }
function dnTotal(lines: DNLine[]) { return lines.reduce((s, l) => s + lineValue(l), 0); }
function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

interface Toast { id: number; msg: string; }

/* ─── Linked Sales Invoices (raised against this Delivery Note) ─── */
const SI_STORAGE = 'ksa_erp_sales_invoices_v1';
interface LinkedDoc { id: string; number: string; date: string; status: string; }
function loadLinkedInvoices(dnId: string): LinkedDoc[] {
  try {
    const raw = localStorage.getItem(SI_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.filter((s: any) => s.dnId === dnId)
          .map((s: any) => ({ id: s.id, number: s.invoiceNumber, date: s.invoiceDate, status: s.status }));
      }
    }
  } catch {}
  return [];
}

/* ═══════════════════════════════════════════════════════════
   DeliveryNotePage — goods issued against an Approved Sales Order
═══════════════════════════════════════════════════════════ */
export default function DeliveryNotePage() {
  const { company: activeCompany } = useCompany();
  const companyId = activeCompany?.companyId ?? null;
  const { session } = useAuth();
  const [dns, setDns] = useState<DeliveryNote[]>(loadDNs);
  const [eligibleSOs, setEligibleSOs] = useState<SORef[]>(loadEligibleSOs);
  const [warehouses, setWarehouses] = useState<WarehouseRef[]>(loadWarehouseRefs);
  const [approverNames, setApproverNames] = useState<string[]>(loadApproverNames);
  const [company] = useState(() => loadCompanyHeader());
  const preparedBy = resolvePreparedBy(session?.user?.email);
  const [view, setView] = useState<'list' | 'form'>('list');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<DeliveryNote>(() => blankDN([]));
  const [historyLine, setHistoryLine] = useState<DNLine | null>(null);
  // 'so' = raised against an Approved Sales Order (existing flow, unchanged).
  // 'direct' = Direct Delivery Note — customer and line items picked right here, no SO required.
  const [mode, setMode] = useState<'so' | 'direct'>('so');
  const [customers, setCustomers] = useState<CustomerRef[]>(loadCustomerRefs);
  const [items, setItems] = useState<StockItemRef[]>(loadStockItemRefs);
  const [employees, setEmployees] = useState<Employee[]>(loadEmployees);
  // A Salesman only sees/picks customers linked to their own salesman record
  // (set by an admin on the Team & Roles page) — same scoping as Sales Order/Invoice.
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
  const scopedCustomers = isSalesman
    ? customers.filter(c => mySalesmanEmployeeId && c.salesman === mySalesmanEmployeeId)
    : customers;
  const salesmanName = employees.find(e => e.id === customers.find(c => c.id === form.customerId)?.salesman)?.nameEn || '';
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastRef = useRef(0);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const appliedSoParam = useRef(false);
  const appliedViewParam = useRef(false);
  const [linkedInvoices, setLinkedInvoices] = useState<LinkedDoc[]>([]);

  useEffect(() => {
    setEligibleSOs(loadEligibleSOs());
    setWarehouses(loadWarehouseRefs());
    setApproverNames(loadApproverNames());
    setCustomers(loadCustomerRefs());
    setItems(loadStockItemRefs());
    setEmployees(loadEmployees());
  }, [view]);

  // Real data lives in `sales_documents` (doc_type='delivery_note'), scoped to the
  // open company. The localStorage copy above is just the first paint / offline fallback.
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const rows = await fetchSalesDocuments(companyId, 'delivery_note');
      if (!active || rows.length === 0) return;
      const list = rows.map(rowToDn);
      setDns(list);
      saveDNs(list);
    })();
    return () => { active = false; };
  }, [companyId]);

  useEffect(() => {
    if (view === 'form' && form.id) {
      setLinkedInvoices(loadLinkedInvoices(form.id));
    }
  }, [view, form.id]);

  useEffect(() => {
    const soId = searchParams.get('so');
    if (!soId || appliedSoParam.current) return;
    const sos = loadEligibleSOs();
    const so = sos.find(s => s.id === soId);
    if (!so) return;
    appliedSoParam.current = true;
    setEligibleSOs(sos);
    setForm(f => ({
      ...blankDN(dns),
      soId: so.id, soNumber: so.soNumber,
      customerName: so.customerName, customerId: so.customerId, customerSegment: so.customerSegment, customerVat: so.customerVat,
      customerCr: so.customerCr, customerAddress: so.customerAddress, customerContact: so.customerContact,
      customerPhone: so.customerPhone, customerEmail: so.customerEmail,
      warehouseId: so.warehouseId || f.warehouseId,
      lines: buildLinesFromSO(so, undefined, dns),
    }));
    setEditing(false);
    setView('form');
    setSearchParams(params => { params.delete('so'); return params; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  /* Open an existing DN directly by id — used by the Dispatch Report's "View DN" link. */
  useEffect(() => {
    const viewId = searchParams.get('view');
    if (!viewId || appliedViewParam.current) return;
    const dn = dns.find(d => d.id === viewId);
    if (!dn) return;
    appliedViewParam.current = true;
    openEdit(dn);
    setSearchParams(params => { params.delete('view'); return params; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  /* Opened via the mobile floating "New Delivery Note" button (?new=1). */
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

  function warehouseLabel(id: string) {
    const w = warehouses.find(x => x.id === id);
    return w ? w.nameEn : '—';
  }

  function openNew() {
    setForm(blankDN(dns));
    setEditing(false);
    setMode('so');
    setView('form');
  }
  function openEdit(d: DeliveryNote) {
    setForm({ ...d, lines: d.lines.map(l => ({ ...l })) });
    setEditing(true);
    setMode(d.soId ? 'so' : 'direct');
    setView('form');
  }

  function switchMode(next: 'so' | 'direct') {
    if (next === mode) return;
    setMode(next);
    setForm(f => ({
      ...f,
      soId: '', soNumber: '',
      customerName: '', customerId: null, customerSegment: '', customerVat: '', customerCr: '', customerAddress: '',
      customerContact: '', customerPhone: '', customerEmail: '',
      lines: next === 'direct' ? [blankDNLine()] : [],
    }));
  }

  function selectSO(soNumber: string) {
    const so = eligibleSOs.find(s => s.soNumber === soNumber);
    if (!so) return;
    setForm(f => ({
      ...f,
      soId: so.id, soNumber: so.soNumber,
      customerName: so.customerName, customerId: so.customerId, customerSegment: so.customerSegment, customerVat: so.customerVat,
      customerCr: so.customerCr, customerAddress: so.customerAddress, customerContact: so.customerContact,
      customerPhone: so.customerPhone, customerEmail: so.customerEmail,
      warehouseId: so.warehouseId || f.warehouseId,
      lines: buildLinesFromSO(so, editing ? f.id : undefined, dns),
    }));
  }

  /** Direct Delivery Note only — picking a customer directly (no SO behind it). */
  function selectCustomerDirect(name: string) {
    const match = scopedCustomers.find(c => c.nameEn === name);
    if (!match) {
      setForm(f => ({ ...f, customerName: name, customerId: null }));
      return;
    }
    const c = customerPrimaryContact(match);
    setForm(f => ({
      ...f,
      customerName: match.nameEn, customerId: match.id, customerSegment: match.segment, customerVat: match.vat,
      customerCr: match.cr, customerAddress: match.address, customerContact: c.name, customerPhone: c.phone, customerEmail: c.email,
    }));
  }

  /** Direct Delivery Note only — picking a stock item directly on a line, with the
   *  same auto-fill + auto-append-blank-row behavior as Sales Order/Invoice. */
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
      } : l);
      if (item && isLastRow) nextLines.push(blankDNLine());
      return { ...f, lines: nextLines };
    });
  }
  function removeDirectLine(lineId: string) {
    setForm(f => {
      const remaining = f.lines.filter(l => l.id !== lineId);
      return { ...f, lines: remaining.length ? remaining : [blankDNLine()] };
    });
  }

  function setLineField(lineId: string, field: 'deliveredQty' | 'price' | 'remarks', value: number | string) {
    setForm(f => ({ ...f, lines: f.lines.map(l => l.id === lineId ? { ...l, [field]: value } : l) }));
  }

  async function syncDN(dn: DeliveryNote) {
    if (!companyId) return;
    const err = await upsertSalesDocument(dnToRow(dn, companyId));
    if (err) toast('Could not sync delivery note to server');
  }

  async function saveForm() {
    if (mode === 'so' && !form.soId) return;
    if (mode === 'direct' && !form.customerName.trim()) return;
    const dnNumber = (!editing && companyId && await nextDocumentNumber(companyId, 'delivery_note', 'DN-')) || form.dnNumber;
    const finalForm: DeliveryNote = { ...form, dnNumber };
    setDns(prev => {
      const updated = editing ? prev.map(d => d.id === finalForm.id ? finalForm : d) : [...prev, finalForm];
      saveDNs(updated);
      return updated;
    });
    setView('list');
    toast(editing ? 'Delivery note updated' : 'Delivery note created');
    syncDN(finalForm);
  }

  async function confirmDeliveryAction() {
    if (mode === 'so' && !form.soId) return;
    if (mode === 'direct' && !form.customerName.trim()) return;
    const blocked = blockedCustomerMessage(form.customerId, form.customerName);
    if (blocked) { toast(blocked); return; }
    const dnNumber = (!editing && companyId && await nextDocumentNumber(companyId, 'delivery_note', 'DN-')) || form.dnNumber;
    /* Skip Pending Approval entirely for a normal (non-flagged) customer
       that's within their credit limit — only a customer explicitly flagged
       on Customer Master, or a credit-limit breach, needs a manual approval step. */
    const needsApproval = customerRequiresApproval(form.customerId, form.customerName) || overLimitAmount > 0;
    const updatedForm: DeliveryNote = needsApproval
      ? { ...form, dnNumber, status: 'Pending Approval' }
      : { ...form, dnNumber, status: 'Approved', approvedOn: new Date().toISOString().slice(0, 10) };
    setForm(updatedForm);
    setDns(prev => {
      const updated = editing ? prev.map(d => d.id === updatedForm.id ? updatedForm : d) : [...prev, updatedForm];
      saveDNs(updated);
      return updated;
    });
    setView('list');
    toast(needsApproval ? 'Delivery note confirmed and sent for approval' : 'Delivery note confirmed and approved');
    syncDN(updatedForm);
  }

  function submitForApproval() {
    const blocked = blockedCustomerMessage(form.customerId, form.customerName);
    if (blocked) { toast(blocked); return; }
    const needsApproval = customerRequiresApproval(form.customerId, form.customerName) || overLimitAmount > 0;
    setForm(f => needsApproval
      ? { ...f, status: 'Pending Approval' }
      : { ...f, status: 'Approved', approvedOn: new Date().toISOString().slice(0, 10) });
  }
  function setApproval(status: 'Approved' | 'Rejected') {
    const updatedForm: DeliveryNote = { ...form, status, approvedOn: new Date().toISOString().slice(0, 10) };
    setForm(updatedForm);
    setDns(prev => {
      const updated = prev.some(d => d.id === updatedForm.id) ? prev.map(d => d.id === updatedForm.id ? updatedForm : d) : [...prev, updatedForm];
      saveDNs(updated);
      return updated;
    });
    syncDN(updatedForm);
  }

  function askCancelDelivery() { setConfirmCancel(true); }
  function doCancelDelivery() {
    const updatedForm: DeliveryNote = { ...form, status: 'Cancelled' };
    setForm(updatedForm);
    setDns(prev => {
      const updated = prev.some(d => d.id === updatedForm.id) ? prev.map(d => d.id === updatedForm.id ? updatedForm : d) : [...prev, updatedForm];
      saveDNs(updated);
      return updated;
    });
    setConfirmCancel(false);
    setView('list');
    toast('Delivery note cancelled');
    syncDN(updatedForm);
  }

  function confirmDelete(id: string) { setConfirmId(id); }
  function doDelete() {
    if (!confirmId) return;
    const deletedId = confirmId;
    setDns(prev => {
      const updated = prev.filter(d => d.id !== deletedId);
      saveDNs(updated);
      return updated;
    });
    setConfirmId(null);
    toast('Delivery note deleted');
    deleteSalesDocument(deletedId);
  }

  const filtered = dns.filter(d => {
    const q = search.toLowerCase();
    const matchQ = !q || d.dnNumber.toLowerCase().includes(q) || d.customerName.toLowerCase().includes(q) || d.soNumber.toLowerCase().includes(q);
    const matchS = statusFilter === 'All' || d.status === statusFilter;
    return matchQ && matchS;
  });

  const totalValue = dnTotal(form.lines);

  /* Normal customers (the default) skip the Pending Approval step entirely —
     only accounts explicitly flagged on Customer Master (e.g. known
     non-payment risk) need it. A credit-limit breach still forces approval
     either way. */
  function customerRequiresApproval(customerId: string | null, customerName: string): boolean {
    const match = customerId ? customers.find(c => c.id === customerId) : customers.find(c => c.nameEn === customerName);
    return !!match?.requiresApproval;
  }

  /* Hard stop — a customer put On Hold or made Inactive in Customer Master
     cannot have a new Delivery Note raised against them at all, until someone
     changes that status there. Separate from (and stricter than) the
     credit-limit/approval-flag checks, which still let the document through,
     just gated behind approval. */
  function blockedCustomerMessage(customerId: string | null, customerName: string): string | null {
    const match = customerId ? customers.find(c => c.id === customerId) : customers.find(c => c.nameEn === customerName);
    if (!match) return null;
    if (match.manualStatus === 'On Hold') return `${customerName || 'This customer'} is On Hold in Customer Master — update their status there before raising a new Delivery Note.`;
    if (match.manualStatus === 'Inactive') return `${customerName || 'This customer'} is Inactive/Closed in Customer Master — update their status there before raising a new Delivery Note.`;
    return null;
  }
  const dnCustomerMatch = form.customerId ? customers.find(c => c.id === form.customerId) : customers.find(c => c.nameEn === form.customerName);
  const overLimitAmount = dnCustomerMatch && dnCustomerMatch.creditLimit > 0
    ? Math.max(0, (dnCustomerMatch.balance + totalValue) - dnCustomerMatch.creditLimit)
    : 0;

  /* ── List view ── */
  if (view === 'list') {
    return (
      <div className="dn-page">
        <div className="dn-header">
          <div>
            <div className="dn-title">Delivery Notes</div>
            <div className="dn-subtitle">إشعارات التسليم · Record goods delivered, against a sales order or direct</div>
          </div>
          <button className="btn-primary" onClick={openNew}>
            <i className="fa-solid fa-plus" style={{ marginRight: 7 }} />New Delivery Note
          </button>
        </div>

        <div className="dn-toolbar">
          <div className="dn-search-wrap">
            <i className="fa-solid fa-magnifying-glass dn-search-icon" />
            <input className="dn-search" placeholder="Search DN number, SO number or customer…" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Dropdown className="dn-status-filter" options={['All', ...STATUSES]} value={statusFilter} onChange={setStatusFilter} />
        </div>

        <div className="dn-table-wrap">
          <table className="dn-table">
            <thead>
              <tr>
                <th>DN Number</th>
                <th>SO Number</th>
                <th>Customer</th>
                <th>DN Date</th>
                <th>Warehouse</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Value</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(d => (
                <tr key={d.id}>
                  <td className="dn-cell-strong">{d.dnNumber}</td>
                  <td>{d.soNumber || '—'}</td>
                  <td>{d.customerName || '—'}</td>
                  <td>{d.dnDate}</td>
                  <td>{warehouseLabel(d.warehouseId)}</td>
                  <td><span className={`dn-status-badge dn-status-${d.status.toLowerCase().replace(' ', '-')}`}>{d.status}</span></td>
                  <td style={{ textAlign: 'right' }}>{money(dnTotal(d.lines))}</td>
                  <td className="dn-row-actions">
                    {d.status === 'Approved' && (
                      <>
                        <button className="dn-action-btn" onClick={() => navigate(`/dispatch?dn=${d.id}`)} title="View Dispatch"><i className="fa-solid fa-truck-fast" /></button>
                        <button className="dn-action-btn" onClick={() => navigate(`/sales-invoice?dn=${d.id}`)} title="Create Sales Invoice"><i className="fa-solid fa-file-invoice-dollar" /></button>
                      </>
                    )}
                    <button className="dn-action-btn" onClick={() => openEdit(d)} title="Edit"><i className="fa-solid fa-pen" /></button>
                    <button className="dn-action-btn danger" onClick={() => confirmDelete(d.id)} title="Delete"><i className="fa-solid fa-trash" /></button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={8} className="dn-empty-row">No delivery notes yet — click "New Delivery Note"</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {confirmId && (
          <div className="dn-confirm-overlay">
            <div className="dn-confirm-box">
              <div className="dn-confirm-title">Delete Delivery Note?</div>
              <div className="dn-confirm-body">This cannot be undone.</div>
              <div className="dn-confirm-actions">
                <button className="btn-ghost" onClick={() => setConfirmId(null)}>Cancel</button>
                <button className="btn-danger" onClick={doDelete}>Delete</button>
              </div>
            </div>
          </div>
        )}

        {toasts.map(t => <div key={t.id} className="dn-toast">{t.msg}</div>)}
      </div>
    );
  }

  /* ── Form view ── */
  const approvalStep = form.status === 'Draft' ? 1 : form.status === 'Pending Approval' ? 2 : 3;
  const rejected = form.status === 'Rejected';

  return (
    <div className="dn-page">
    <div className="dn-edit-view">
      <div className="dn-header">
        <div>
          <div className="dn-title">{editing ? `Edit ${form.dnNumber}` : 'New Delivery Note'}</div>
          <div className="dn-subtitle">إشعار تسليم · {form.dnNumber}</div>
        </div>
        <div className="dn-header-actions">
          <span className={`dn-status-badge dn-status-${form.status.toLowerCase().replace(' ', '-')}`}>{form.status}</span>
          {form.status === 'Approved' && (
            <>
              <button className="dn-pill-btn dn-pill-outline" onClick={() => navigate(`/dispatch?dn=${form.id}`)}>
                <i className="fa-solid fa-truck-fast" />View Dispatch
              </button>
              <button className="dn-pill-btn dn-pill-outline" onClick={() => navigate(`/sales-invoice?dn=${form.id}`)}>
                <i className="fa-solid fa-file-invoice-dollar" />Create Invoice
              </button>
            </>
          )}
          {form.status !== 'Cancelled' && (
            <button className="dn-pill-btn dn-pill-danger" onClick={askCancelDelivery}>
              <i className="fa-solid fa-ban" />Cancel Delivery
            </button>
          )}
          <button className="dn-link-cancel" onClick={() => setView('list')}>Close</button>
          <button className="dn-pill-btn dn-pill-outline" onClick={saveForm}>
            <i className="fa-solid fa-floppy-disk" />Draft
          </button>
          <button className="dn-pill-btn dn-pill-outline" onClick={() => window.print()}>
            <i className="fa-solid fa-print" />Print
          </button>
          {form.status === 'Draft' && (
            <button className="dn-pill-btn dn-pill-confirm" onClick={confirmDeliveryAction}>
              <i className="fa-solid fa-check" />Confirm Delivery
            </button>
          )}
        </div>
      </div>

      <div className="dn-mode-toggle">
        <button type="button" className={`dn-mode-btn${mode === 'so' ? ' active' : ''}`} onClick={() => switchMode('so')}>
          <i className="fa-solid fa-file-signature" /> From Sales Order
        </button>
        <button type="button" className={`dn-mode-btn${mode === 'direct' ? ' active' : ''}`} onClick={() => switchMode('direct')}>
          <i className="fa-solid fa-bolt" /> Direct Delivery (no SO)
        </button>
      </div>

      <div className="dn-split-layout">
      <div className="dn-split-left">
      {/* Customer details */}
      <div className="minimal-card dn-card-colored" style={{ flex: 1 }}>
        <div className="dn-card-header">
          <i className="fa-solid fa-user" />
          <span>Customer details</span>
          <span className="dn-card-header-hint">{mode === 'direct' ? 'Pick or add a customer directly' : 'Auto-fills from the selected SO'}</span>
        </div>
        <div className="dn-card-body dn-inline-rows">
          <div className="dn-inline-row">
            <label className="dn-inline-label">Customer</label>
            <div className="dn-inline-value">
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
                  onAddNew={v => navigate(`/customer?quickAdd=${encodeURIComponent(v)}&returnTo=delivery-note`)}
                />
              ) : (
                <input className="line-input" value={form.customerName} disabled placeholder="— pick an SO —" />
              )}
            </div>
          </div>
          <div className="dn-inline-row">
            <label className="dn-inline-label">Salesman</label>
            <div className="dn-inline-value">
              <input className="line-input" value={salesmanName} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
          <div className="dn-inline-row">
            <label className="dn-inline-label">VAT No.</label>
            <div className="dn-inline-value">
              <input className="line-input" value={form.customerVat} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
          <div className="dn-inline-row">
            <label className="dn-inline-label">Address</label>
            <div className="dn-inline-value">
              <input className="line-input" value={form.customerAddress} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
        </div>
      </div>
      </div>
      <div className="dn-split-right">
        {/* DN info & delivery */}
        <div className="minimal-card dn-card-colored" style={{ flex: 1 }}>
          <div className="dn-card-header">
            <i className="fa-solid fa-file-lines" />
            <span>DN information &amp; delivery</span>
          </div>
          <div className="dn-card-body dn-inline-rows">
            <div className="dn-inline-row">
              <label className="dn-inline-label">DN number</label>
              <div className="dn-inline-value">
                <input className="line-input" value={form.dnNumber} onChange={e => setForm(f => ({ ...f, dnNumber: e.target.value }))} />
              </div>
            </div>
            <div className="dn-inline-row">
              <label className="dn-inline-label">DN date</label>
              <div className="dn-inline-value">
                <input className="line-input" type="date" value={form.dnDate} onChange={e => setForm(f => ({ ...f, dnDate: e.target.value }))} />
              </div>
            </div>
            {mode === 'so' && (
              <div className="dn-inline-row">
                <label className="dn-inline-label">Against SO *</label>
                <div className="dn-inline-value">
                  <Dropdown
                    options={eligibleSOs.map(s => s.soNumber)}
                    value={form.soNumber}
                    onChange={selectSO}
                    placeholder={eligibleSOs.length ? 'Select an approved SO' : 'No approved SOs yet'}
                  />
                </div>
              </div>
            )}
            <div className="dn-inline-row">
              <label className="dn-inline-label">Delivered from</label>
              <div className="dn-inline-value">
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
            <div className="dn-inline-row">
              <label className="dn-inline-label">Delivered by</label>
              <div className="dn-inline-value">
                <input className="line-input" value={form.deliveredBy} onChange={e => setForm(f => ({ ...f, deliveredBy: e.target.value }))} placeholder="Driver / dispatcher name" />
              </div>
            </div>
          </div>
        </div>
      </div>
      </div>

      {/* Line items */}
      <div className="minimal-card">
        <div className="section-heading">Items delivered</div>

        <div className="dn-lines-table-wrap">
          <table className="dn-lines-table">
            <thead>
              {mode === 'so' ? (
                <tr>
                  <th style={{ width: 28 }}>#</th>
                  <th style={{ width: 90 }}>Code</th>
                  <th>Description</th>
                  <th style={{ width: 70 }}>Unit</th>
                  <th style={{ width: 80 }}>Ordered</th>
                  <th style={{ width: 90 }}>Prev. Delivered</th>
                  <th style={{ width: 90 }}>Delivered Now</th>
                  <th style={{ width: 80 }}>Balance</th>
                  <th style={{ width: 100, textAlign: 'right' }}>Value</th>
                  <th>Remarks</th>
                </tr>
              ) : (
                <tr>
                  <th style={{ width: 28 }}>#</th>
                  <th style={{ width: 90 }}>Code</th>
                  <th>Description</th>
                  <th style={{ width: 70 }}>Unit</th>
                  <th style={{ width: 90 }}>Qty</th>
                  <th style={{ width: 90 }}>Price</th>
                  <th style={{ width: 100, textAlign: 'right' }}>Value</th>
                  <th>Remarks</th>
                  <th style={{ width: 32 }}></th>
                </tr>
              )}
            </thead>
            <tbody>
              {mode === 'so' ? form.lines.map((l, idx) => {
                const balance = Math.max(0, l.orderedQty - l.previouslyDelivered - (l.deliveredQty || 0));
                return (
                  <tr key={l.id}>
                    <td className="dn-cell-muted">{idx + 1}</td>
                    <td className="dn-cell-muted">{l.code || '—'}</td>
                    <td className="dn-cell-muted">{l.description}</td>
                    <td className="dn-cell-muted">{l.unit || '—'}</td>
                    <td className="dn-cell-muted">{l.orderedQty}</td>
                    <td className="dn-cell-muted">{l.previouslyDelivered}</td>
                    <td><input className="dn-mini-input" type="number" min="0" value={l.deliveredQty === 0 ? '' : l.deliveredQty} onChange={e => setLineField(l.id, 'deliveredQty', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                    <td className="dn-cell-muted">{balance}</td>
                    <td className="dn-cell-strong" style={{ textAlign: 'right' }}>{money(lineValue(l))}</td>
                    <td><input className="dn-mini-input" style={{ width: '100%' }} value={l.remarks} onChange={e => setLineField(l.id, 'remarks', e.target.value)} placeholder="Optional" /></td>
                  </tr>
                );
              }) : form.lines.map((l, idx) => (
                <tr key={l.id}>
                  <td className="dn-cell-muted">{idx + 1}</td>
                  <td className="dn-cell-muted">{l.code || '—'}</td>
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
                          onChange={v => setLineItemDirect(l.id, v)}
                          placeholder={items.length ? 'Search or add item' : 'No stock items set up yet'}
                          allowFreeText={false}
                          emptyLabel="No matching stock item"
                          onAddNew={v => navigate(`/stockitem?quickAdd=${encodeURIComponent(v)}&returnTo=delivery-note`)}
                        />
                      </div>
                      {l.itemId && (
                        <button type="button" className="dn-action-btn" title="Item history" onClick={() => setHistoryLine(l)}>
                          <i className="fa-solid fa-clock-rotate-left" />
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="dn-cell-muted">{l.unit || '—'}</td>
                  <td><input className="dn-mini-input" type="number" min="0" value={l.deliveredQty === 0 ? '' : l.deliveredQty} onChange={e => setLineField(l.id, 'deliveredQty', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td><input className="dn-mini-input" type="number" min="0" step="0.01" value={l.price === 0 ? '' : l.price} onChange={e => setLineField(l.id, 'price', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td className="dn-cell-strong" style={{ textAlign: 'right' }}>{money(lineValue(l))}</td>
                  <td><input className="dn-mini-input" style={{ width: '100%' }} value={l.remarks} onChange={e => setLineField(l.id, 'remarks', e.target.value)} placeholder="Optional" /></td>
                  <td><button type="button" className="dn-action-btn danger" onClick={() => removeDirectLine(l.id)} title="Remove"><i className="fa-solid fa-xmark" /></button></td>
                </tr>
              ))}
              {form.lines.length === 0 && (
                <tr><td colSpan={mode === 'so' ? 10 : 9} className="dn-empty-row">{mode === 'so' ? 'Pick an SO above to bring in its items' : 'Add a line item above'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="dn-two-col">
        {/* Notes */}
        <div className="minimal-card">
          <div className="section-heading">Notes</div>
          <textarea className="dn-notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Delivery instructions, vehicle / driver details, etc." />
        </div>

        {/* Summary */}
        <div className="minimal-card">
          <div className="section-heading">Delivery summary</div>
          <div className="dn-totals">
            <div className="dn-totals-row dn-totals-grand"><span>Total delivered value</span><span>{money(totalValue)}</span></div>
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

        <div className="dn-approval-track">
          <div className="dn-approval-step">
            <div className="dn-approval-dot done"><i className="fa-solid fa-check" /></div>
            <div className="dn-approval-label">Created</div>
            <div className="dn-approval-sub">{form.dnDate}</div>
          </div>
          <div className={`dn-approval-line${approvalStep >= 2 ? ' done' : ''}`} />
          <div className="dn-approval-step">
            <div className={`dn-approval-dot${approvalStep >= 2 ? (rejected ? ' rejected' : ' active') : ''}`}>{approvalStep >= 2 ? (rejected ? <i className="fa-solid fa-xmark" /> : '2') : '2'}</div>
            <div className="dn-approval-label">Pending approval</div>
            <div className="dn-approval-sub">{form.approverName || '—'}</div>
          </div>
          <div className={`dn-approval-line${approvalStep >= 3 && !rejected ? ' done' : ''}`} />
          <div className="dn-approval-step">
            <div className={`dn-approval-dot${approvalStep >= 3 && !rejected ? ' done' : ''}`}>{approvalStep >= 3 && !rejected ? <i className="fa-solid fa-check" /> : '3'}</div>
            <div className="dn-approval-label">{rejected ? 'Rejected' : 'Approved'}</div>
            <div className="dn-approval-sub">{form.approvedOn || '—'}</div>
          </div>
        </div>

        {form.status === 'Draft' && (
          <div className="dn-approval-actions">
            <button className="btn-primary" onClick={submitForApproval}>Submit for Approval</button>
          </div>
        )}
        {form.status === 'Pending Approval' && (
          <div className="dn-approval-actions">
            <button className="btn-ghost" onClick={() => setApproval('Rejected')}>Reject</button>
            <button className="btn-primary" onClick={() => setApproval('Approved')}>Approve</button>
          </div>
        )}
      </div>

      {/* Linked documents — Sales Invoices raised against this Delivery Note */}
      {editing && (
        <div className="minimal-card">
          <div className="section-heading">Linked documents</div>
          <div className="dn-linked-docs">
            <div className="dn-linked-col-title"><i className="fa-solid fa-file-invoice-dollar" /> Sales Invoices</div>
            {linkedInvoices.length === 0 && <div className="dn-linked-empty">None yet</div>}
            {linkedInvoices.map(doc => (
              <div key={doc.id} className="dn-linked-row" onClick={() => navigate(`/sales-invoice?dn=${form.id}`)}>
                <span className="dn-linked-number">{doc.number}</span>
                <span className="dn-linked-date">{doc.date}</span>
                <span className={`dn-status-badge dn-status-${doc.status.toLowerCase().replace(' ', '-')}`}>{doc.status}</span>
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
          <span className="en-title">Delivery Note</span>
          <span className="title-sep">·</span>
          <span className="ar-title">إشعار تسليم</span>
        </div>

        <div className="info-grid">
          <div className="info-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-user" /> Customer Details</span><span className="ar">تفاصيل العميل</span></div>
            </div>
            <div className="box-body">
              <div className="info-row"><span className="label">Customer</span><span className="value">:  {form.customerName || '—'}</span></div>
              <div className="info-row"><span className="label">VAT No</span><span className="value">:  {form.customerVat || '—'}</span></div>
              <div className="info-row"><span className="label">Address</span><span className="value">:  {form.customerAddress || '—'}</span></div>
              <div className="info-row"><span className="label">Contact</span><span className="value">:  {form.customerContact || '—'}</span></div>
            </div>
          </div>

          <div className="info-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-file-lines" /> DN &amp; Dispatch Info</span><span className="ar">بيانات التسليم</span></div>
            </div>
            <div className="box-body">
              <div className="info-row"><span className="label">DN Number</span><span className="value">:  {form.dnNumber}</span></div>
              <div className="info-row"><span className="label">DN Date</span><span className="value">:  {form.dnDate}</span></div>
              <div className="info-row"><span className="label">Against SO</span><span className="value">:  {form.soNumber || '—'}</span></div>
              <div className="info-divider" />
              <div className="info-row"><span className="label">Delivered From</span><span className="value">:  {warehouseLabel(form.warehouseId)}</span></div>
              <div className="info-row"><span className="label">Delivered By</span><span className="value">:  {form.deliveredBy || '—'}</span></div>
            </div>
          </div>
        </div>

        <div className="items-section">
          <table>
            <colgroup>
              <col style={{ width: '4%' }} /><col style={{ width: '10%' }} /><col style={{ width: '27%' }} />
              <col style={{ width: '7%' }} /><col style={{ width: '10%' }} /><col style={{ width: '12%' }} />
              <col style={{ width: '10%' }} /><col style={{ width: '9%' }} /><col style={{ width: '11%' }} />
            </colgroup>
            <thead>
              <tr>
                <th className="center">#</th>
                <th>Code</th>
                <th>Description</th>
                <th className="center">Unit</th>
                <th className="num">Ordered</th>
                <th className="num">Prev. Delivered</th>
                <th className="num">Delivered</th>
                <th className="num">Value</th>
                <th>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {form.lines.map((l, idx) => (
                <tr key={l.id}>
                  <td className="center">{idx + 1}</td>
                  <td className="center">{l.code || '—'}</td>
                  <td className="desc">{l.description}</td>
                  <td className="center">{l.unit || '—'}</td>
                  <td className="num">{l.orderedQty}</td>
                  <td className="num">{l.previouslyDelivered}</td>
                  <td className="num">{l.deliveredQty}</td>
                  <td className="num">{money(lineValue(l))}</td>
                  <td className="desc">{l.remarks || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bottom-grid">
          <div className="notes-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-circle-info" /> Notes</span><span className="ar">ملاحظات</span></div>
            </div>
            <div className="box-body">{form.notes || '—'}</div>
          </div>
          <div className="summary-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-calculator" /> Delivery Summary</span><span className="ar">ملخص التسليم</span></div>
            </div>
            <div className="box-body">
              <div className="summary-row total"><span>Total Delivered Value:</span><span>{money(totalValue)}</span></div>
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
            <div className="sig-title">Dispatched By <span className="sig-ar">(تم الشحن بواسطة)</span></div>
            <div className="sig-line">Signature &amp; Date</div>
            <div className="sig-name">{form.approverName || '—'}</div>
          </div>
          <div className="sig-block">
            <div className="sig-title">Customer Stamp &amp; Signature <span className="sig-ar">(ختم وتوقيع العميل)</span></div>
            <div className="sig-line">Signature &amp; Date</div>
          </div>
        </div>

        <div className="print-footer">
          <span><i className="fa-solid fa-location-dot" style={{ marginRight: 4 }} />{company.address || '—'}</span>
          <span>Printed on: {printDateToday()}</span>
        </div>
      </div>
    </div>

      {confirmCancel && (
        <div className="dn-confirm-overlay">
          <div className="dn-confirm-box">
            <div className="dn-confirm-title">Cancel this delivery note?</div>
            <div className="dn-confirm-body">Quantities on this DN will no longer count as delivered against the SO. This cannot be undone.</div>
            <div className="dn-confirm-actions">
              <button className="btn-ghost" onClick={() => setConfirmCancel(false)}>Keep it</button>
              <button className="btn-danger" onClick={doCancelDelivery}>Cancel Delivery Note</button>
            </div>
          </div>
        </div>
      )}

      {toasts.map(t => <div key={t.id} className="dn-toast">{t.msg}</div>)}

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
