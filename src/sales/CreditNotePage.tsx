import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import './CreditNotePage.css';
import '../shared/printDocument.css';
import Dropdown from '../components/Dropdown';
import { loadCompanyHeader, loadApprovalRulesCache } from '../company/CompanyProfilePage';
import { useCompany } from '../company/CompanyContext';
import { useAuth } from '../auth/AuthProvider';
import { resolvePreparedBy, printDateToday } from '../shared/printHelpers';
import { buildZatcaQrDataUrl } from '../lib/zatcaQr';
import { fetchSalesDocuments, upsertSalesDocument, deleteSalesDocument, type SalesDocRow } from '../lib/salesDocuments';
import { nextDocumentNumber } from '../lib/numbering';

/* ─── Types ─── */
interface CNLine {
  id: string;
  itemId: string;
  description: string;
  code: string;
  unit: string;
  invoicedQty: number;
  previouslyCredited: number;
  qty: number;
  price: number;
  discPct: number;
  vatPct: number;
  restock: boolean;
}

type CNStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Rejected' | 'Cancelled';

interface CreditNote {
  id: string;
  cnNumber: string;
  status: CNStatus;

  /* Source Sales Invoice */
  siId: string;
  siNumber: string;

  /* Customer details (copied from the SI) */
  customerName: string;
  customerId: string | null;
  customerSegment: string;
  customerVat: string;
  customerCr: string;
  customerAddress: string;
  customerContact: string;
  customerPhone: string;
  customerEmail: string;

  /* CN info */
  cnDate: string;
  reason: string;
  warehouseId: string;

  lines: CNLine[];
  notes: string;

  /* Approval */
  approverName: string;
  approvedOn: string;

  /* The signed amount of this credit note currently reflected in the
     customer's balance on Customer Master (negative = debt reduced). See
     SalesInvoicePage's postedAmount for why this is tracked per-document. */
  postedAmount: number;
}

/* ─── Shared-store reference data this module reads (read-only) ─── */
interface WarehouseRef { id: string; code: string; nameEn: string; active: boolean; }
interface SILineRef { id: string; itemId: string; description: string; code: string; unit: string; qty: number; price: number; discPct: number; vatPct: number; }
interface SIRef {
  id: string; invoiceNumber: string; status: string; warehouseId: string;
  customerName: string; customerId: string | null; customerSegment: string; customerVat: string; customerCr: string; customerAddress: string;
  customerContact: string; customerPhone: string; customerEmail: string;
  lines: SILineRef[];
}

const CN_STORAGE = 'ksa_erp_credit_notes_v1';
const SI_STORAGE = 'ksa_erp_sales_invoices_v1';
const WH_STORAGE = 'ksa_erp_warehouses_v1';
const CUSTOMER_STORAGE = 'ksa_erp_customers_v1';
const DEFAULT_VAT = 15;
const STATUSES: CNStatus[] = ['Draft', 'Pending Approval', 'Approved', 'Rejected', 'Cancelled'];
// Sales Invoices a Credit Note can be raised against — approved or already paid
const ELIGIBLE_SI_STATUSES = ['Approved', 'Paid'];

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

function loadEligibleSIs(): SIRef[] {
  try {
    const raw = localStorage.getItem(SI_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return data.filter((s: any) => ELIGIBLE_SI_STATUSES.includes(s.status));
    }
  } catch {}
  return [];
}

/** The up-to-3-name approver pool from Company Profile's Approvals tab. */
function loadApproverNames(): string[] {
  return loadApprovalRulesCache().approvers;
}
/** The approver assigned to Credit Note in Company Profile's Approvals tab, if any. */
function loadDefaultCNApprover(): string {
  return loadApprovalRulesCache().byCreditNote;
}

function loadCNs(): CreditNote[] {
  try {
    const d = localStorage.getItem(CN_STORAGE);
    if (d) return JSON.parse(d);
  } catch {}
  return [];
}
function saveCNs(list: CreditNote[]) {
  try { localStorage.setItem(CN_STORAGE, JSON.stringify(list)); } catch {}
}

function uid() { return crypto.randomUUID(); }
function lineUid() { return 'cnln-' + Math.random().toString(36).slice(2, 9); }

function nextCnNumber(list: CreditNote[]) {
  const nums = list.map(c => parseInt(c.cnNumber.replace(/[^0-9]/g, ''), 10)).filter(n => !isNaN(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `CN-${String(next).padStart(4, '0')}`;
}

/** How much of an SI line has already been credited by other (non-cancelled/non-rejected) Credit Notes. */
function previouslyCreditedFor(siId: string, itemId: string, excludeCnId: string | undefined, allCns: CreditNote[]): number {
  return allCns
    .filter(c => c.siId === siId && c.id !== excludeCnId && c.status !== 'Cancelled' && c.status !== 'Rejected')
    .reduce((sum, c) => sum + c.lines.filter(l => l.itemId === itemId).reduce((s, l) => s + (l.qty || 0), 0), 0);
}

function buildLinesFromSI(si: SIRef, excludeCnId: string | undefined, allCns: CreditNote[]): CNLine[] {
  return si.lines.filter(l => l.description.trim()).map(l => {
    const prev = previouslyCreditedFor(si.id, l.itemId, excludeCnId, allCns);
    const balance = Math.max(0, l.qty - prev);
    return {
      id: lineUid(), itemId: l.itemId, description: l.description, code: l.code, unit: l.unit,
      invoicedQty: l.qty, previouslyCredited: prev, qty: balance, price: l.price,
      discPct: l.discPct || 0, vatPct: l.vatPct ?? 0, restock: true,
    };
  });
}

function blankCN(list: CreditNote[]): CreditNote {
  return {
    id: uid(),
    cnNumber: nextCnNumber(list),
    status: 'Draft',
    siId: '', siNumber: '',
    customerName: '', customerId: null, customerSegment: '', customerVat: '', customerCr: '', customerAddress: '',
    customerContact: '', customerPhone: '', customerEmail: '',
    cnDate: new Date().toISOString().slice(0, 10),
    reason: '',
    warehouseId: '',
    lines: [],
    notes: '',
    approverName: loadDefaultCNApprover(),
    approvedOn: '',
    postedAmount: 0,
  };
}

/* ─── Mapping to/from the shared `sales_documents` table ─── */
function cnToRow(cn: CreditNote, companyId: string): SalesDocRow & { company_id: string } {
  return {
    id: cn.id,
    company_id: companyId,
    doc_type: 'credit_note',
    doc_number: cn.cnNumber,
    status: cn.status,
    original_id: cn.siId || null, original_number: cn.siNumber || null,
    secondary_id: null, secondary_number: null,
    customer_name: cn.customerName,
    customer_id: cn.customerId || null,
    customer_segment: cn.customerSegment || null,
    customer_vat: cn.customerVat || null,
    customer_cr: cn.customerCr || null,
    customer_address: cn.customerAddress || null,
    customer_contact: cn.customerContact || null,
    customer_phone: cn.customerPhone || null,
    customer_email: cn.customerEmail || null,
    payment_terms: null,
    customer_credit_limit: null,
    customer_balance: null,
    doc_date: cn.cnDate,
    due_date: null,
    delivery_date: null,
    delivery_address: null,
    shipping_terms: null,
    currency: null,
    reference: null,
    warehouse_id: cn.warehouseId || null,
    delivered_by: null,
    reason: cn.reason || null,
    lines: cn.lines,
    notes: cn.notes || null,
    approver_name: cn.approverName || null,
    approved_on: cn.approvedOn || null,
    posted_amount: cn.postedAmount || 0,
    created_at: '', updated_at: '',
  };
}

function rowToCn(r: SalesDocRow): CreditNote {
  return {
    id: r.id,
    cnNumber: r.doc_number,
    status: (r.status as CNStatus) || 'Draft',
    siId: r.original_id || '',
    siNumber: r.original_number || '',
    customerName: r.customer_name || '',
    customerId: r.customer_id || null,
    customerSegment: r.customer_segment || '',
    customerVat: r.customer_vat || '',
    customerCr: r.customer_cr || '',
    customerAddress: r.customer_address || '',
    customerContact: r.customer_contact || '',
    customerPhone: r.customer_phone || '',
    customerEmail: r.customer_email || '',
    cnDate: r.doc_date,
    reason: r.reason || '',
    warehouseId: r.warehouse_id || '',
    lines: (r.lines as unknown as CNLine[]) || [],
    notes: r.notes || '',
    approverName: r.approver_name || '',
    approvedOn: r.approved_on || '',
    postedAmount: r.posted_amount || 0,
  };
}

/* ─── Line math ─── */
function lineGross(l: CNLine) { return (l.qty || 0) * (l.price || 0); }
function lineTaxable(l: CNLine) { return lineGross(l) * (1 - (l.discPct || 0) / 100); }
function lineDiscAmt(l: CNLine) { return lineGross(l) * ((l.discPct || 0) / 100); }
function lineVatAmt(l: CNLine) { return lineTaxable(l) * ((l.vatPct ?? DEFAULT_VAT) / 100); }
function lineTotal(l: CNLine) { return lineTaxable(l) + lineVatAmt(l); }

function cnTotals(lines: CNLine[]) {
  const subtotal = lines.reduce((s, l) => s + lineGross(l), 0);
  const taxable = lines.reduce((s, l) => s + lineTaxable(l), 0);
  const discount = lines.reduce((s, l) => s + lineDiscAmt(l), 0);
  const vat = lines.reduce((s, l) => s + lineVatAmt(l), 0);
  return { subtotal, taxable, discount, vat, total: taxable + vat };
}

function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

/** Adjusts a customer's balance on Customer Master by the given signed amount.
 *  Matched by id when available (stable, survives renames); falls back to
 *  name for older credit notes saved before customerId was captured. No-op if
 *  the customer can't be found — the credit note itself still saves either way. */
function adjustCustomerBalance(customerId: string | null, customerName: string, delta: number) {
  if ((!customerId && !customerName) || !delta) return;
  try {
    const raw = localStorage.getItem(CUSTOMER_STORAGE);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return;
    const idx = customerId ? data.findIndex((c: any) => c.id === customerId)
      : data.findIndex((c: any) => c.nameEn === customerName);
    if (idx === -1) return;
    data[idx] = { ...data[idx], balance: (data[idx].balance || 0) + delta };
    localStorage.setItem(CUSTOMER_STORAGE, JSON.stringify(data));
  } catch {}
}

/** Approved reduces the customer's outstanding balance by the credited total;
 *  every other status has no balance effect. Posts only the difference from
 *  what this credit note last posted, so re-saving after an edit or a status
 *  change adjusts the balance rather than double-counting. */
function applyPosting(form: CreditNote): CreditNote {
  const total = cnTotals(form.lines).total;
  const targetEffect = form.status === 'Approved' ? -total : 0;
  const delta = targetEffect - (form.postedAmount || 0);
  if (delta !== 0) adjustCustomerBalance(form.customerId, form.customerName, delta);
  return { ...form, postedAmount: targetEffect };
}

interface Toast { id: number; msg: string; }

/* ═══════════════════════════════════════════════════════════
   CreditNotePage — credits a customer against an Approved/Paid Sales Invoice,
   with an optional per-line restock back to inventory
═══════════════════════════════════════════════════════════ */
export default function CreditNotePage() {
  const { company: activeCompany } = useCompany();
  const companyId = activeCompany?.companyId ?? null;
  const [cns, setCns] = useState<CreditNote[]>(loadCNs);
  const [eligibleSIs, setEligibleSIs] = useState<SIRef[]>(loadEligibleSIs);
  const [warehouses, setWarehouses] = useState<WarehouseRef[]>(loadWarehouseRefs);
  const [approverNames, setApproverNames] = useState<string[]>(loadApproverNames);
  const [company] = useState(() => loadCompanyHeader());
  const { session } = useAuth();
  const preparedBy = resolvePreparedBy(session?.user?.email);
  const [zatcaQrUrl, setZatcaQrUrl] = useState('');
  const [view, setView] = useState<'list' | 'form'>('list');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<CreditNote>(() => blankCN([]));
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastRef = useRef(0);
  const [searchParams, setSearchParams] = useSearchParams();
  const appliedSiParam = useRef(false);

  useEffect(() => {
    setEligibleSIs(loadEligibleSIs());
    setWarehouses(loadWarehouseRefs());
    setApproverNames(loadApproverNames());
  }, [view]);

  // Real data lives in `sales_documents` (doc_type='credit_note'), scoped to
  // the open company. The localStorage copy above is just the first paint / offline fallback.
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const rows = await fetchSalesDocuments(companyId, 'credit_note');
      if (!active || rows.length === 0) return;
      const list = rows.map(rowToCn);
      setCns(list);
      saveCNs(list);
    })();
    return () => { active = false; };
  }, [companyId]);

  useEffect(() => {
    const siId = searchParams.get('si');
    if (!siId || appliedSiParam.current) return;
    const sis = loadEligibleSIs();
    const si = sis.find(s => s.id === siId);
    if (!si) return;
    appliedSiParam.current = true;
    setEligibleSIs(sis);
    setForm(f => ({
      ...blankCN(cns),
      siId: si.id, siNumber: si.invoiceNumber,
      customerName: si.customerName, customerId: si.customerId, customerSegment: si.customerSegment, customerVat: si.customerVat,
      customerCr: si.customerCr, customerAddress: si.customerAddress, customerContact: si.customerContact,
      customerPhone: si.customerPhone, customerEmail: si.customerEmail,
      warehouseId: si.warehouseId || f.warehouseId,
      lines: buildLinesFromSI(si, undefined, cns),
    }));
    setEditing(false);
    setView('form');
    setSearchParams(params => { params.delete('si'); return params; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  /* Opened via the mobile floating "New Credit Note" button (?new=1). */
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
    setForm(blankCN(cns));
    setEditing(false);
    setView('form');
  }
  function openEdit(c: CreditNote) {
    setForm({ ...c, lines: c.lines.map(l => ({ ...l })) });
    setEditing(true);
    setView('form');
  }

  function selectSI(invoiceNumber: string) {
    const si = eligibleSIs.find(s => s.invoiceNumber === invoiceNumber);
    if (!si) return;
    setForm(f => ({
      ...f,
      siId: si.id, siNumber: si.invoiceNumber,
      customerName: si.customerName, customerId: si.customerId, customerSegment: si.customerSegment, customerVat: si.customerVat,
      customerCr: si.customerCr, customerAddress: si.customerAddress, customerContact: si.customerContact,
      customerPhone: si.customerPhone, customerEmail: si.customerEmail,
      warehouseId: si.warehouseId || f.warehouseId,
      lines: buildLinesFromSI(si, editing ? f.id : undefined, cns),
    }));
  }

  function setLineField(lineId: string, field: 'qty' | 'restock', value: number | boolean) {
    setForm(f => ({ ...f, lines: f.lines.map(l => l.id === lineId ? { ...l, [field]: value } : l) }));
  }

  function submitForApproval() {
    setForm(f => ({ ...f, status: 'Pending Approval' }));
  }
  async function syncCN(cn: CreditNote) {
    if (!companyId) return;
    const err = await upsertSalesDocument(cnToRow(cn, companyId));
    if (err) toast('Could not sync credit note to server');
  }

  function setApproval(status: 'Approved' | 'Rejected') {
    const updatedForm = applyPosting({ ...form, status, approvedOn: new Date().toISOString().slice(0, 10) });
    setForm(updatedForm);
    setCns(prev => {
      const updated = prev.some(c => c.id === updatedForm.id) ? prev.map(c => c.id === updatedForm.id ? updatedForm : c) : [...prev, updatedForm];
      saveCNs(updated);
      return updated;
    });
    syncCN(updatedForm);
  }

  async function saveForm() {
    if (!form.siId) return;
    const cnNumber = (!editing && companyId && await nextDocumentNumber(companyId, 'credit_note', 'CN-')) || form.cnNumber;
    const updatedForm = applyPosting({ ...form, cnNumber });
    setCns(prev => {
      const updated = editing ? prev.map(c => c.id === updatedForm.id ? updatedForm : c) : [...prev, updatedForm];
      saveCNs(updated);
      return updated;
    });
    setView('list');
    toast(editing ? 'Credit note updated' : 'Credit note created');
    syncCN(updatedForm);
  }

  async function confirmCN() {
    if (!form.siId) return;
    const cnNumber = (!editing && companyId && await nextDocumentNumber(companyId, 'credit_note', 'CN-')) || form.cnNumber;
    const updatedForm: CreditNote = applyPosting({ ...form, cnNumber, status: 'Pending Approval' });
    setForm(updatedForm);
    setCns(prev => {
      const updated = editing ? prev.map(c => c.id === updatedForm.id ? updatedForm : c) : [...prev, updatedForm];
      saveCNs(updated);
      return updated;
    });
    setView('list');
    toast('Credit note confirmed and sent for approval');
    syncCN(updatedForm);
  }

  function confirmDelete(id: string) { setConfirmId(id); }
  function doDelete() {
    if (!confirmId) return;
    const deletedId = confirmId;
    setCns(prev => {
      const target = prev.find(c => c.id === deletedId);
      if (target && target.postedAmount) adjustCustomerBalance(target.customerId, target.customerName, -target.postedAmount);
      const updated = prev.filter(c => c.id !== deletedId);
      saveCNs(updated);
      return updated;
    });
    setConfirmId(null);
    toast('Credit note deleted');
    deleteSalesDocument(deletedId);
  }

  const filtered = cns.filter(c => {
    const q = search.toLowerCase();
    const matchQ = !q || c.cnNumber.toLowerCase().includes(q) || c.customerName.toLowerCase().includes(q) || c.siNumber.toLowerCase().includes(q);
    const matchS = statusFilter === 'All' || c.status === statusFilter;
    return matchQ && matchS;
  });

  const totals = cnTotals(form.lines);

  useEffect(() => {
    let cancelled = false;
    buildZatcaQrDataUrl({
      sellerName: company.nameEn || '',
      vatNumber: company.vat || '',
      timestamp: form.cnDate ? `${form.cnDate}T00:00:00+03:00` : new Date().toISOString(),
      totalWithVat: totals.total.toFixed(2),
      vatTotal: totals.vat.toFixed(2),
    }).then(url => { if (!cancelled) setZatcaQrUrl(url); }).catch(() => { if (!cancelled) setZatcaQrUrl(''); });
    return () => { cancelled = true; };
  }, [company.nameEn, company.vat, form.cnDate, totals.total, totals.vat]);

  /* ── List view ── */
  if (view === 'list') {
    return (
      <div className="cn-page">
        <div className="cn-header">
          <div>
            <div className="cn-title">Credit Notes</div>
            <div className="cn-subtitle">إشعارات دائنة · Credit customers against sales invoices for returns and adjustments</div>
          </div>
          <button className="btn-primary" onClick={openNew}>
            <i className="fa-solid fa-plus" style={{ marginRight: 7 }} />New Credit Note
          </button>
        </div>

        <div className="cn-toolbar">
          <div className="cn-search-wrap">
            <i className="fa-solid fa-magnifying-glass cn-search-icon" />
            <input className="cn-search" placeholder="Search CN number, invoice number or customer…" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Dropdown className="cn-status-filter" options={['All', ...STATUSES]} value={statusFilter} onChange={setStatusFilter} />
        </div>

        <div className="cn-table-wrap">
          <table className="cn-table">
            <thead>
              <tr>
                <th>CN Number</th>
                <th>Invoice Number</th>
                <th>Customer</th>
                <th>CN Date</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Total</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(c => {
                const t = cnTotals(c.lines);
                return (
                  <tr key={c.id}>
                    <td className="cn-cell-strong">{c.cnNumber}</td>
                    <td>{c.siNumber || '—'}</td>
                    <td>{c.customerName || '—'}</td>
                    <td>{c.cnDate}</td>
                    <td><span className={`cn-status-badge cn-status-${c.status.toLowerCase().replace(' ', '-')}`}>{c.status}</span></td>
                    <td style={{ textAlign: 'right' }}>SAR {money(t.total)}</td>
                    <td className="cn-row-actions">
                      <button className="cn-action-btn" onClick={() => openEdit(c)} title="Edit"><i className="fa-solid fa-pen" /></button>
                      <button className="cn-action-btn danger" onClick={() => confirmDelete(c.id)} title="Delete"><i className="fa-solid fa-trash" /></button>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr><td colSpan={7} className="cn-empty-row">No credit notes yet — click "New Credit Note"</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {confirmId && (
          <div className="cn-confirm-overlay">
            <div className="cn-confirm-box">
              <div className="cn-confirm-title">Delete Credit Note?</div>
              <div className="cn-confirm-body">This cannot be undone.</div>
              <div className="cn-confirm-actions">
                <button className="btn-ghost" onClick={() => setConfirmId(null)}>Cancel</button>
                <button className="btn-danger" onClick={doDelete}>Delete</button>
              </div>
            </div>
          </div>
        )}

        {toasts.map(t => <div key={t.id} className="cn-toast">{t.msg}</div>)}
      </div>
    );
  }

  /* ── Form view ── */
  const approvalStep = form.status === 'Draft' ? 1 : form.status === 'Pending Approval' ? 2 : 3;
  const rejected = form.status === 'Rejected';

  return (
    <div className="cn-page">
    <div className="cn-edit-view">
      <div className="cn-header">
        <div>
          <div className="cn-title">{editing ? `Edit ${form.cnNumber}` : 'New Credit Note'}</div>
          <div className="cn-subtitle">إشعار دائن · {form.cnNumber}</div>
        </div>
        <div className="cn-header-actions">
          <span className={`cn-status-badge cn-status-${form.status.toLowerCase().replace(' ', '-')}`}>{form.status}</span>
          <button className="cn-link-cancel" onClick={() => setView('list')}>Cancel</button>
          <button className="cn-pill-btn cn-pill-outline" onClick={saveForm}>
            <i className="fa-solid fa-floppy-disk" />Draft
          </button>
          <button className="cn-pill-btn cn-pill-outline" onClick={() => window.print()}>
            <i className="fa-solid fa-print" />Print
          </button>
          <button className="cn-pill-btn cn-pill-confirm" onClick={confirmCN}>
            <i className="fa-solid fa-check" />Confirm Credit Note
          </button>
        </div>
      </div>

      <div className="cn-split-layout">
      <div className="cn-split-left">
      {/* Customer details */}
      <div className="minimal-card cn-card-colored" style={{ flex: 1 }}>
        <div className="cn-card-header">
          <i className="fa-solid fa-user" />
          <span>Customer details</span>
          <span className="cn-card-header-hint">Auto-fills from the selected invoice</span>
        </div>
        <div className="cn-card-body cn-inline-rows">
          <div className="cn-inline-row">
            <label className="cn-inline-label">Customer</label>
            <div className="cn-inline-value">
              <input className="line-input" value={form.customerName} disabled placeholder="— pick an invoice —" />
            </div>
          </div>
          <div className="cn-inline-row">
            <label className="cn-inline-label">VAT No.</label>
            <div className="cn-inline-value">
              <input className="line-input" value={form.customerVat} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
          <div className="cn-inline-row">
            <label className="cn-inline-label">Address</label>
            <div className="cn-inline-value">
              <input className="line-input" value={form.customerAddress} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
          <div className="cn-inline-row">
            <label className="cn-inline-label">Contact person</label>
            <div className="cn-inline-value">
              <input className="line-input" value={form.customerContact} disabled placeholder="— set on Customer Master —" />
            </div>
          </div>
        </div>
      </div>
      </div>
      <div className="cn-split-right">
        {/* CN info */}
        <div className="minimal-card cn-card-colored" style={{ flex: 1 }}>
          <div className="cn-card-header">
            <i className="fa-solid fa-file-lines" />
            <span>Credit note information</span>
          </div>
          <div className="cn-card-body cn-inline-rows">
            <div className="cn-inline-row">
              <label className="cn-inline-label">CN number</label>
              <div className="cn-inline-value">
                <input className="line-input" value={form.cnNumber} onChange={e => setForm(f => ({ ...f, cnNumber: e.target.value }))} />
              </div>
            </div>
            <div className="cn-inline-row">
              <label className="cn-inline-label">CN date</label>
              <div className="cn-inline-value">
                <input className="line-input" type="date" value={form.cnDate} onChange={e => setForm(f => ({ ...f, cnDate: e.target.value }))} />
              </div>
            </div>
            <div className="cn-inline-row">
              <label className="cn-inline-label">Against invoice *</label>
              <div className="cn-inline-value">
                <Dropdown
                  options={eligibleSIs.map(s => s.invoiceNumber)}
                  value={form.siNumber}
                  onChange={selectSI}
                  placeholder={eligibleSIs.length ? 'Select an invoice' : 'No approved/paid invoices yet'}
                />
              </div>
            </div>
            <div className="cn-inline-row">
              <label className="cn-inline-label">Reason</label>
              <div className="cn-inline-value">
                <input className="line-input" value={form.reason} onChange={e => setForm(f => ({ ...f, reason: e.target.value }))} placeholder="Return, damaged goods, pricing error, etc." />
              </div>
            </div>
            <div className="cn-inline-row">
              <label className="cn-inline-label">Restock to</label>
              <div className="cn-inline-value">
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
        <div className="section-heading">Items credited</div>

        <div className="cn-lines-table-wrap">
          <table className="cn-lines-table">
            <thead>
              <tr>
                <th style={{ width: 28 }}>#</th>
                <th style={{ width: 90 }}>Code</th>
                <th>Description</th>
                <th style={{ width: 70 }}>Unit</th>
                <th style={{ width: 70 }}>Invoiced</th>
                <th style={{ width: 90 }}>Prev. Credited</th>
                <th style={{ width: 80 }}>Credit Qty</th>
                <th style={{ width: 100, textAlign: 'right' }}>Total</th>
                <th style={{ width: 64 }}>Restock</th>
              </tr>
            </thead>
            <tbody>
              {form.lines.map((l, idx) => (
                <tr key={l.id}>
                  <td className="cn-cell-muted">{idx + 1}</td>
                  <td className="cn-cell-muted">{l.code || '—'}</td>
                  <td className="cn-cell-muted">{l.description}</td>
                  <td className="cn-cell-muted">{l.unit || '—'}</td>
                  <td className="cn-cell-muted">{l.invoicedQty}</td>
                  <td className="cn-cell-muted">{l.previouslyCredited}</td>
                  <td><input className="cn-mini-input" type="number" min="0" value={l.qty === 0 ? '' : l.qty} onChange={e => setLineField(l.id, 'qty', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td className="cn-cell-strong" style={{ textAlign: 'right' }}>{money(lineTotal(l))}</td>
                  <td style={{ textAlign: 'center' }}><input type="checkbox" checked={l.restock} onChange={e => setLineField(l.id, 'restock', e.target.checked)} /></td>
                </tr>
              ))}
              {form.lines.length === 0 && (
                <tr><td colSpan={9} className="cn-empty-row">Pick an invoice above to bring in its items</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="cn-two-col">
        {/* Notes */}
        <div className="minimal-card">
          <div className="section-heading">Notes</div>
          <textarea className="cn-notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Additional detail on the return or adjustment…" />
        </div>

        {/* Summary */}
        <div className="minimal-card">
          <div className="section-heading">Credit summary</div>
          <div className="cn-totals">
            <div className="cn-totals-row"><span>Subtotal</span><span>{money(totals.subtotal)}</span></div>
            <div className="cn-totals-row"><span>Total discount</span><span>{money(totals.discount)}</span></div>
            <div className="cn-totals-row"><span>Taxable amount</span><span>{money(totals.taxable)}</span></div>
            <div className="cn-totals-row"><span>Total VAT</span><span>{money(totals.vat)}</span></div>
            <div className="cn-totals-row cn-totals-grand"><span>Total credit</span><span>SAR {money(totals.total)}</span></div>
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

        <div className="cn-approval-track">
          <div className="cn-approval-step">
            <div className="cn-approval-dot done"><i className="fa-solid fa-check" /></div>
            <div className="cn-approval-label">Created</div>
            <div className="cn-approval-sub">{form.cnDate}</div>
          </div>
          <div className={`cn-approval-line${approvalStep >= 2 ? ' done' : ''}`} />
          <div className="cn-approval-step">
            <div className={`cn-approval-dot${approvalStep >= 2 ? (rejected ? ' rejected' : ' active') : ''}`}>{approvalStep >= 2 ? (rejected ? <i className="fa-solid fa-xmark" /> : '2') : '2'}</div>
            <div className="cn-approval-label">Pending approval</div>
            <div className="cn-approval-sub">{form.approverName || '—'}</div>
          </div>
          <div className={`cn-approval-line${approvalStep >= 3 && !rejected ? ' done' : ''}`} />
          <div className="cn-approval-step">
            <div className={`cn-approval-dot${approvalStep >= 3 && !rejected ? ' done' : ''}`}>{approvalStep >= 3 && !rejected ? <i className="fa-solid fa-check" /> : '3'}</div>
            <div className="cn-approval-label">{rejected ? 'Rejected' : 'Approved'}</div>
            <div className="cn-approval-sub">{form.approvedOn || '—'}</div>
          </div>
        </div>

        {form.status === 'Draft' && (
          <div className="cn-approval-actions">
            <button className="btn-primary" onClick={submitForApproval}>Submit for Approval</button>
          </div>
        )}
        {form.status === 'Pending Approval' && (
          <div className="cn-approval-actions">
            <button className="btn-ghost" onClick={() => setApproval('Rejected')}>Reject</button>
            <button className="btn-primary" onClick={() => setApproval('Approved')}>Approve</button>
          </div>
        )}
      </div>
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
          <span className="en-title">Credit Note</span>
          <span className="title-sep">·</span>
          <span className="ar-title">إشعار دائن</span>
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
              <div className="bilingual-title"><span><i className="fa-solid fa-file-invoice" /> Credit Note &amp; Ref</span><span className="ar">بيانات الإشعار</span></div>
            </div>
            <div className="box-body">
              <div className="info-row"><span className="label">CN Number</span><span className="value">:  {form.cnNumber}</span></div>
              <div className="info-row"><span className="label">CN Date</span><span className="value">:  {form.cnDate}</span></div>
              <div className="info-row"><span className="label">Against Invoice</span><span className="value">:  {form.siNumber || '—'}</span></div>
              <div className="info-divider" />
              <div className="info-row"><span className="label">Reason</span><span className="value">:  {form.reason || '—'}</span></div>
              <div className="info-row"><span className="label">Restock To</span><span className="value">:  {warehouseLabel(form.warehouseId)}</span></div>
            </div>
          </div>
        </div>

        <div className="items-section">
          <table>
            <colgroup>
              <col style={{ width: '4%' }} /><col style={{ width: '10%' }} /><col style={{ width: '30%' }} />
              <col style={{ width: '8%' }} /><col style={{ width: '10%' }} /><col style={{ width: '12%' }} />
              <col style={{ width: '13%' }} /><col style={{ width: '13%' }} />
            </colgroup>
            <thead>
              <tr>
                <th className="center">#</th>
                <th>Code</th>
                <th>Description</th>
                <th className="center">Unit</th>
                <th className="num">Invoiced</th>
                <th className="num">Prev. Credited</th>
                <th className="num">Credit Qty</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {form.lines.map((l, idx) => (
                <tr key={l.id}>
                  <td className="center">{idx + 1}</td>
                  <td className="center">{l.code || '—'}</td>
                  <td className="desc">{l.description}</td>
                  <td className="center">{l.unit || '—'}</td>
                  <td className="num">{l.invoicedQty}</td>
                  <td className="num">{l.previouslyCredited}</td>
                  <td className="num">{l.qty}</td>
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
              <div className="bilingual-title"><span><i className="fa-solid fa-calculator" /> Financial Summary</span><span className="ar">الملخص المالي</span></div>
            </div>
            <div className="box-body">
              <div className="summary-row"><span>Subtotal:</span><span>SAR {money(totals.subtotal)}</span></div>
              <div className="summary-row"><span>Discount:</span><span>SAR {money(totals.discount)}</span></div>
              <div className="summary-row"><span>Taxable Amount:</span><span>SAR {money(totals.taxable)}</span></div>
              <div className="summary-row"><span>VAT:</span><span>SAR {money(totals.vat)}</span></div>
              <div className="summary-row total"><span>Total Credit:</span><span>SAR {money(totals.total)}</span></div>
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

      {toasts.map(t => <div key={t.id} className="cn-toast">{t.msg}</div>)}
    </div>
  );
}
