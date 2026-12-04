import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import './PurchaseInvoicePage.css';
import Dropdown from '../components/Dropdown';
import { loadCompanyHeader, loadApprovalRulesCache } from '../company/CompanyProfilePage';
import { useCompany } from '../company/CompanyContext';
import { fetchPurchaseDocuments, upsertPurchaseDocument, deletePurchaseDocument, type PurchaseDocRow } from '../lib/purchaseDocuments';
import { nextDocumentNumber } from '../lib/numbering';

/* ─── Types ─── */
interface PILine {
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

type PIStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Rejected' | 'Paid' | 'Cancelled';

interface PurchaseInvoice {
  id: string;
  invoiceNumber: string;
  status: PIStatus;

  /* Source PO */
  poId: string;
  poNumber: string;

  /* Supplier details */
  supplierName: string;
  supplierId: string | null;
  supplierGroup: string;
  supplierVat: string;
  supplierCr: string;
  supplierAddress: string;
  supplierContact: string;
  supplierPhone: string;
  supplierEmail: string;
  paymentTerms: string;

  /* Invoice info */
  invoiceDate: string;
  supplierInvoiceNo: string;
  supplierInvoiceDate: string;
  dueDate: string;
  warehouseId: string;

  lines: PILine[];
  notes: string;

  /* Approval */
  approverName: string;
  approvedOn: string;
}

/* ─── Shared-store reference data this module reads (read-only) ─── */
interface POLineRef { id: string; itemId: string; description: string; code: string; unit: string; qty: number; price: number; discPct: number; vatPct: number; }
interface PORef {
  id: string; poNumber: string; status: string;
  supplierName: string; supplierId: string | null; supplierGroup: string; supplierVat: string; supplierCr: string; supplierAddress: string;
  supplierContact: string; supplierPhone: string; supplierEmail: string; paymentTerms: string;
  warehouseId: string;
  lines: POLineRef[];
}

const PI_STORAGE = 'ksa_erp_purchase_invoices_v1';
const PO_STORAGE = 'ksa_erp_purchase_orders_v1';
const DEFAULT_VAT = 15;
const STATUSES: PIStatus[] = ['Draft', 'Pending Approval', 'Approved', 'Rejected', 'Paid', 'Cancelled'];
// POs a bill can be raised against — approved, or already (partly) received
const ELIGIBLE_PO_STATUSES = ['Approved', 'Received'];

function loadEligiblePOs(): PORef[] {
  try {
    const raw = localStorage.getItem(PO_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return data.filter((p: any) => ELIGIBLE_PO_STATUSES.includes(p.status));
    }
  } catch {}
  return [];
}

/** The up-to-3-name approver pool from Company Profile's Approvals tab. */
function loadApproverNames(): string[] {
  return loadApprovalRulesCache().approvers;
}
/** The approver assigned to Purchase Invoice in Company Profile's Approvals tab, if any. */
function loadDefaultPIApprover(): string {
  return loadApprovalRulesCache().byPurchaseInvoice;
}

function loadInvoices(): PurchaseInvoice[] {
  try {
    const d = localStorage.getItem(PI_STORAGE);
    if (d) return JSON.parse(d);
  } catch {}
  return [];
}
function saveInvoices(list: PurchaseInvoice[]) {
  try { localStorage.setItem(PI_STORAGE, JSON.stringify(list)); } catch {}
}

function uid() { return crypto.randomUUID(); }
function lineUid() { return 'piln-' + Math.random().toString(36).slice(2, 9); }

function nextInvoiceNumber(list: PurchaseInvoice[]) {
  const nums = list.map(p => parseInt(p.invoiceNumber.replace(/[^0-9]/g, ''), 10)).filter(n => !isNaN(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `PINV-${String(next).padStart(4, '0')}`;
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

function blankInvoice(list: PurchaseInvoice[]): PurchaseInvoice {
  const invoiceDate = new Date().toISOString().slice(0, 10);
  const paymentTerms = '';
  return {
    id: uid(),
    invoiceNumber: nextInvoiceNumber(list),
    status: 'Draft',
    poId: '', poNumber: '',
    supplierName: '', supplierId: null, supplierGroup: '', supplierVat: '', supplierCr: '', supplierAddress: '',
    supplierContact: '', supplierPhone: '', supplierEmail: '', paymentTerms,
    invoiceDate, supplierInvoiceNo: '', supplierInvoiceDate: '', dueDate: dueDateFrom(invoiceDate, paymentTerms),
    warehouseId: '',
    lines: [],
    notes: '',
    approverName: loadDefaultPIApprover(),
    approvedOn: '',
  };
}

/* ─── Mapping to/from the shared `purchase_documents` table ─── */
function piToRow(pi: PurchaseInvoice, companyId: string): PurchaseDocRow & { company_id: string } {
  return {
    id: pi.id,
    company_id: companyId,
    doc_type: 'purchase_invoice',
    doc_number: pi.invoiceNumber,
    status: pi.status,
    original_id: pi.poId || null, original_number: pi.poNumber || null,
    secondary_id: null, secondary_number: null,
    supplier_name: pi.supplierName,
    supplier_id: pi.supplierId || null,
    supplier_group: pi.supplierGroup || null,
    supplier_vat: pi.supplierVat || null,
    supplier_cr: pi.supplierCr || null,
    supplier_address: pi.supplierAddress || null,
    supplier_contact: pi.supplierContact || null,
    supplier_phone: pi.supplierPhone || null,
    supplier_email: pi.supplierEmail || null,
    payment_terms: pi.paymentTerms || null,
    doc_date: pi.invoiceDate,
    due_date: pi.dueDate || null,
    warehouse_id: pi.warehouseId || null,
    buyer_name: null,
    received_by: null,
    delivery_date: null, delivery_address: null, shipping_terms: null, currency: null, reference: null,
    supplier_invoice_no: pi.supplierInvoiceNo || null,
    supplier_invoice_date: pi.supplierInvoiceDate || null,
    order_confirmation_date: null, order_confirmation_ref: null,
    loading_date: null, shipped_date: null, carrier: null, tracking_no: null,
    expected_arrival_date: null, actual_arrival_date: null,
    lines: pi.lines,
    notes: pi.notes || null,
    approver_name: pi.approverName || null,
    approved_on: pi.approvedOn || null,
    posted_amount: 0,
    created_at: '', updated_at: '',
  };
}

function rowToPi(r: PurchaseDocRow): PurchaseInvoice {
  return {
    id: r.id,
    invoiceNumber: r.doc_number,
    status: (r.status as PIStatus) || 'Draft',
    poId: r.original_id || '',
    poNumber: r.original_number || '',
    supplierName: r.supplier_name || '',
    supplierId: r.supplier_id || null,
    supplierGroup: r.supplier_group || '',
    supplierVat: r.supplier_vat || '',
    supplierCr: r.supplier_cr || '',
    supplierAddress: r.supplier_address || '',
    supplierContact: r.supplier_contact || '',
    supplierPhone: r.supplier_phone || '',
    supplierEmail: r.supplier_email || '',
    paymentTerms: r.payment_terms || '',
    invoiceDate: r.doc_date,
    supplierInvoiceNo: r.supplier_invoice_no || '',
    supplierInvoiceDate: r.supplier_invoice_date || '',
    dueDate: r.due_date || '',
    warehouseId: r.warehouse_id || '',
    lines: (r.lines as unknown as PILine[]) || [],
    notes: r.notes || '',
    approverName: r.approver_name || '',
    approvedOn: r.approved_on || '',
  };
}

function poLineToPI(l: POLineRef): PILine {
  return { id: lineUid(), itemId: l.itemId, description: l.description, code: l.code, unit: l.unit, qty: l.qty, price: l.price, discPct: l.discPct || 0, vatPct: l.vatPct ?? 0 };
}

/* ─── Line math ─── */
function lineGross(l: PILine) { return (l.qty || 0) * (l.price || 0); }
function lineTaxable(l: PILine) { return lineGross(l) * (1 - (l.discPct || 0) / 100); }
function lineDiscAmt(l: PILine) { return lineGross(l) * ((l.discPct || 0) / 100); }
function lineVatAmt(l: PILine) { return lineTaxable(l) * ((l.vatPct ?? DEFAULT_VAT) / 100); }
function lineTotal(l: PILine) { return lineTaxable(l) + lineVatAmt(l); }

function invTotals(lines: PILine[]) {
  const subtotal = lines.reduce((s, l) => s + lineGross(l), 0);
  const taxable = lines.reduce((s, l) => s + lineTaxable(l), 0);
  const discount = lines.reduce((s, l) => s + lineDiscAmt(l), 0);
  const vat = lines.reduce((s, l) => s + lineVatAmt(l), 0);
  return { subtotal, taxable, discount, vat, total: taxable + vat };
}

function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

interface Toast { id: number; msg: string; }

/* ═══════════════════════════════════════════════════════════
   PurchaseInvoicePage — supplier's bill, matched against an Approved PO
═══════════════════════════════════════════════════════════ */
export default function PurchaseInvoicePage() {
  const { company: activeCompany } = useCompany();
  const companyId = activeCompany?.companyId ?? null;
  const [invoices, setInvoices] = useState<PurchaseInvoice[]>(loadInvoices);
  const [eligiblePOs, setEligiblePOs] = useState<PORef[]>(loadEligiblePOs);
  const [approverNames, setApproverNames] = useState<string[]>(loadApproverNames);
  const [company] = useState(() => loadCompanyHeader());
  const [view, setView] = useState<'list' | 'form'>('list');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<PurchaseInvoice>(() => blankInvoice([]));
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastRef = useRef(0);
  const [searchParams, setSearchParams] = useSearchParams();
  const appliedPoParam = useRef(false);

  useEffect(() => {
    setEligiblePOs(loadEligiblePOs());
    setApproverNames(loadApproverNames());
  }, [view]);

  // Real data lives in `purchase_documents` (doc_type='purchase_invoice'),
  // scoped to the open company. The localStorage copy above is just the first paint / offline fallback.
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const rows = await fetchPurchaseDocuments(companyId, 'purchase_invoice');
      if (!active || rows.length === 0) return;
      const list = rows.map(rowToPi);
      setInvoices(list);
      saveInvoices(list);
    })();
    return () => { active = false; };
  }, [companyId]);

  useEffect(() => {
    const poId = searchParams.get('po');
    if (!poId || appliedPoParam.current) return;
    const pos = loadEligiblePOs();
    const po = pos.find(p => p.id === poId);
    if (!po) return;
    appliedPoParam.current = true;
    setEligiblePOs(pos);
    setForm(f => {
      const base = blankInvoice(invoices);
      const paymentTerms = po.paymentTerms || base.paymentTerms;
      return {
        ...base,
        poId: po.id, poNumber: po.poNumber,
        supplierName: po.supplierName, supplierId: po.supplierId, supplierGroup: po.supplierGroup, supplierVat: po.supplierVat,
        supplierCr: po.supplierCr, supplierAddress: po.supplierAddress, supplierContact: po.supplierContact,
        supplierPhone: po.supplierPhone, supplierEmail: po.supplierEmail, paymentTerms,
        warehouseId: po.warehouseId || f.warehouseId,
        lines: po.lines.filter(l => l.description.trim()).map(poLineToPI),
        dueDate: dueDateFrom(base.invoiceDate, paymentTerms),
      };
    });
    setEditing(false);
    setView('form');
    setSearchParams(params => { params.delete('po'); return params; }, { replace: true });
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
    setView('form');
  }
  function openEdit(p: PurchaseInvoice) {
    setForm({ ...p, lines: p.lines.map(l => ({ ...l })) });
    setEditing(true);
    setView('form');
  }

  function selectPO(poNumber: string) {
    const po = eligiblePOs.find(p => p.poNumber === poNumber);
    if (!po) return;
    setForm(f => {
      const paymentTerms = po.paymentTerms || f.paymentTerms;
      return {
        ...f,
        poId: po.id, poNumber: po.poNumber,
        supplierName: po.supplierName, supplierId: po.supplierId, supplierGroup: po.supplierGroup, supplierVat: po.supplierVat,
        supplierCr: po.supplierCr, supplierAddress: po.supplierAddress, supplierContact: po.supplierContact,
        supplierPhone: po.supplierPhone, supplierEmail: po.supplierEmail, paymentTerms,
        warehouseId: po.warehouseId || f.warehouseId,
        lines: po.lines.filter(l => l.description.trim()).map(poLineToPI),
        dueDate: dueDateFrom(f.invoiceDate, paymentTerms),
      };
    });
  }

  function setLineField(lineId: string, field: 'qty' | 'price' | 'discPct' | 'vatPct', value: number) {
    setForm(f => ({ ...f, lines: f.lines.map(l => l.id === lineId ? { ...l, [field]: value } : l) }));
  }

  function submitForApproval() {
    setForm(f => ({ ...f, status: 'Pending Approval' }));
  }
  async function syncPI(pi: PurchaseInvoice) {
    if (!companyId) return;
    const err = await upsertPurchaseDocument(piToRow(pi, companyId));
    if (err) toast('Could not sync purchase invoice to server');
  }

  function setApproval(status: 'Approved' | 'Rejected') {
    const updatedForm: PurchaseInvoice = { ...form, status, approvedOn: new Date().toISOString().slice(0, 10) };
    setForm(updatedForm);
    setInvoices(prev => {
      const updated = prev.some(p => p.id === updatedForm.id) ? prev.map(p => p.id === updatedForm.id ? updatedForm : p) : [...prev, updatedForm];
      saveInvoices(updated);
      return updated;
    });
    syncPI(updatedForm);
  }

  async function saveForm() {
    if (!form.supplierName.trim()) return;
    const invoiceNumber = (!editing && companyId && await nextDocumentNumber(companyId, 'purchase_invoice', 'PINV-')) || form.invoiceNumber;
    const finalForm: PurchaseInvoice = { ...form, invoiceNumber };
    setInvoices(prev => {
      const updated = editing ? prev.map(p => p.id === finalForm.id ? finalForm : p) : [...prev, finalForm];
      saveInvoices(updated);
      return updated;
    });
    setView('list');
    toast(editing ? 'Purchase invoice updated' : 'Purchase invoice created');
    syncPI(finalForm);
  }

  async function confirmInvoice() {
    if (!form.supplierName.trim()) return;
    const invoiceNumber = (!editing && companyId && await nextDocumentNumber(companyId, 'purchase_invoice', 'PINV-')) || form.invoiceNumber;
    const updatedForm: PurchaseInvoice = { ...form, invoiceNumber, status: 'Pending Approval' };
    setForm(updatedForm);
    setInvoices(prev => {
      const updated = editing ? prev.map(p => p.id === updatedForm.id ? updatedForm : p) : [...prev, updatedForm];
      saveInvoices(updated);
      return updated;
    });
    setView('list');
    toast('Purchase invoice confirmed and sent for approval');
    syncPI(updatedForm);
  }

  function confirmDelete(id: string) { setConfirmId(id); }
  function doDelete() {
    if (!confirmId) return;
    const deletedId = confirmId;
    setInvoices(prev => {
      const updated = prev.filter(p => p.id !== deletedId);
      saveInvoices(updated);
      return updated;
    });
    setConfirmId(null);
    toast('Purchase invoice deleted');
    deletePurchaseDocument(deletedId);
  }

  const filtered = invoices.filter(p => {
    const q = search.toLowerCase();
    const matchQ = !q || p.invoiceNumber.toLowerCase().includes(q) || p.supplierName.toLowerCase().includes(q) || p.poNumber.toLowerCase().includes(q);
    const matchS = statusFilter === 'All' || p.status === statusFilter;
    return matchQ && matchS;
  });

  const totals = invTotals(form.lines);

  /* ── List view ── */
  if (view === 'list') {
    return (
      <div className="pi-page">
        <div className="pi-header">
          <div>
            <div className="pi-title">Purchase Invoices</div>
            <div className="pi-subtitle">فواتير الشراء · Record and track supplier bills against purchase orders</div>
          </div>
          <button className="btn-primary" onClick={openNew}>
            <i className="fa-solid fa-plus" style={{ marginRight: 7 }} />New Purchase Invoice
          </button>
        </div>

        <div className="pi-toolbar">
          <div className="pi-search-wrap">
            <i className="fa-solid fa-magnifying-glass pi-search-icon" />
            <input className="pi-search" placeholder="Search invoice number, PO number or supplier…" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Dropdown className="pi-status-filter" options={['All', ...STATUSES]} value={statusFilter} onChange={setStatusFilter} />
        </div>

        <div className="pi-table-wrap">
          <table className="pi-table">
            <thead>
              <tr>
                <th>Invoice Number</th>
                <th>PO Number</th>
                <th>Supplier</th>
                <th>Invoice Date</th>
                <th>Due Date</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Total</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(p => {
                const t = invTotals(p.lines);
                return (
                  <tr key={p.id}>
                    <td className="pi-cell-strong">{p.invoiceNumber}</td>
                    <td>{p.poNumber || '—'}</td>
                    <td>{p.supplierName || '—'}</td>
                    <td>{p.invoiceDate}</td>
                    <td>{p.dueDate || '—'}</td>
                    <td><span className={`pi-status-badge pi-status-${p.status.toLowerCase().replace(' ', '-')}`}>{p.status}</span></td>
                    <td style={{ textAlign: 'right' }}>SAR {money(t.total)}</td>
                    <td className="pi-row-actions">
                      <button className="pi-action-btn" onClick={() => openEdit(p)} title="Edit"><i className="fa-solid fa-pen" /></button>
                      <button className="pi-action-btn danger" onClick={() => confirmDelete(p.id)} title="Delete"><i className="fa-solid fa-trash" /></button>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr><td colSpan={8} className="pi-empty-row">No purchase invoices yet — click "New Purchase Invoice"</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {confirmId && (
          <div className="pi-confirm-overlay">
            <div className="pi-confirm-box">
              <div className="pi-confirm-title">Delete Purchase Invoice?</div>
              <div className="pi-confirm-body">This cannot be undone.</div>
              <div className="pi-confirm-actions">
                <button className="btn-ghost" onClick={() => setConfirmId(null)}>Cancel</button>
                <button className="btn-danger" onClick={doDelete}>Delete</button>
              </div>
            </div>
          </div>
        )}

        {toasts.map(t => <div key={t.id} className="pi-toast">{t.msg}</div>)}
      </div>
    );
  }

  /* ── Form view ── */
  const approvalStep = form.status === 'Draft' ? 1 : form.status === 'Pending Approval' ? 2 : 3;
  const rejected = form.status === 'Rejected';
  const otherInvoicesForPO = form.poId
    ? invoices.filter(i => i.poId === form.poId && i.id !== form.id && i.status !== 'Cancelled' && i.status !== 'Rejected')
    : [];

  return (
    <div className="pi-page">
    <div className="pi-edit-view">
      <div className="pi-header">
        <div>
          <div className="pi-title">{editing ? `Edit ${form.invoiceNumber}` : 'New Purchase Invoice'}</div>
          <div className="pi-subtitle">فاتورة شراء · {form.invoiceNumber}</div>
        </div>
        <div className="pi-header-actions">
          <span className={`pi-status-badge pi-status-${form.status.toLowerCase().replace(' ', '-')}`}>{form.status}</span>
          <button className="pi-link-cancel" onClick={() => setView('list')}>Cancel</button>
          <button className="pi-pill-btn pi-pill-outline" onClick={saveForm}>
            <i className="fa-solid fa-floppy-disk" />Draft
          </button>
          <button className="pi-pill-btn pi-pill-outline" onClick={() => window.print()}>
            <i className="fa-solid fa-print" />Print
          </button>
          <button className="pi-pill-btn pi-pill-confirm" onClick={confirmInvoice}>
            <i className="fa-solid fa-check" />Confirm Invoice
          </button>
        </div>
      </div>

      {otherInvoicesForPO.length > 0 && (
        <div className="pi-warning-banner">
          <i className="fa-solid fa-triangle-exclamation" />
          <span>
            This PO already has {otherInvoicesForPO.length === 1 ? 'an invoice' : `${otherInvoicesForPO.length} invoices`} against it
            ({otherInvoicesForPO.map(i => i.invoiceNumber).join(', ')}). You can still continue if this is a partial or additional bill.
          </span>
        </div>
      )}

      <div className="pi-split-layout">
      <div className="pi-split-left">
      {/* Supplier details */}
      <div className="minimal-card pi-card-colored" style={{ flex: 1 }}>
        <div className="pi-card-header">
          <i className="fa-solid fa-truck" />
          <span>Supplier details</span>
          <span className="pi-card-header-hint">Auto-fills from the selected PO</span>
        </div>
        <div className="pi-card-body pi-inline-rows">
          <div className="pi-inline-row">
            <label className="pi-inline-label">Supplier</label>
            <div className="pi-inline-value">
              <input className="line-input" value={form.supplierName} disabled placeholder="— pick a PO —" />
            </div>
          </div>
          <div className="pi-inline-row">
            <label className="pi-inline-label">Group</label>
            <div className="pi-inline-value">
              <input className="line-input" value={form.supplierGroup} disabled placeholder="— set on Supplier Master —" />
            </div>
          </div>
          <div className="pi-inline-row">
            <label className="pi-inline-label">VAT No.</label>
            <div className="pi-inline-value">
              <input className="line-input" value={form.supplierVat} disabled placeholder="— set on Supplier Master —" />
            </div>
          </div>
          <div className="pi-inline-row">
            <label className="pi-inline-label">Address</label>
            <div className="pi-inline-value">
              <input className="line-input" value={form.supplierAddress} disabled placeholder="— set on Supplier Master —" />
            </div>
          </div>
          <div className="pi-inline-row">
            <label className="pi-inline-label">Contact person</label>
            <div className="pi-inline-value">
              <input className="line-input" value={form.supplierContact} disabled placeholder="— set on Supplier Master —" />
            </div>
          </div>
        </div>
      </div>
      </div>
      <div className="pi-split-right">
        {/* Invoice info & payment */}
        <div className="minimal-card pi-card-colored" style={{ flex: 1 }}>
          <div className="pi-card-header">
            <i className="fa-solid fa-file-invoice-dollar" />
            <span>Invoice information &amp; payment</span>
          </div>
          <div className="pi-card-body pi-inline-rows">
            <div className="pi-inline-row">
              <label className="pi-inline-label">Invoice number</label>
              <div className="pi-inline-value">
                <input className="line-input" value={form.invoiceNumber} onChange={e => setForm(f => ({ ...f, invoiceNumber: e.target.value }))} />
              </div>
            </div>
            <div className="pi-inline-row">
              <label className="pi-inline-label">Invoice date</label>
              <div className="pi-inline-value">
                <input className="line-input" type="date" value={form.invoiceDate} onChange={e => setForm(f => ({ ...f, invoiceDate: e.target.value, dueDate: dueDateFrom(e.target.value, f.paymentTerms) }))} />
              </div>
            </div>
            <div className="pi-inline-row">
              <label className="pi-inline-label">Against PO *</label>
              <div className="pi-inline-value">
                <Dropdown
                  options={eligiblePOs.map(p => p.poNumber)}
                  value={form.poNumber}
                  onChange={selectPO}
                  placeholder={eligiblePOs.length ? 'Select an approved PO' : 'No approved POs yet'}
                />
              </div>
            </div>
            <div className="pi-inline-row">
              <label className="pi-inline-label">Supplier invoice no.</label>
              <div className="pi-inline-value">
                <input className="line-input" value={form.supplierInvoiceNo} onChange={e => setForm(f => ({ ...f, supplierInvoiceNo: e.target.value }))} placeholder="Supplier's own invoice number" />
              </div>
            </div>
            <div className="pi-inline-row">
              <label className="pi-inline-label">Supplier invoice date</label>
              <div className="pi-inline-value">
                <input className="line-input" type="date" value={form.supplierInvoiceDate} onChange={e => setForm(f => ({ ...f, supplierInvoiceDate: e.target.value }))} />
              </div>
            </div>
            <div className="pi-inline-row">
              <label className="pi-inline-label">Payment terms</label>
              <div className="pi-inline-value">
                <input className="line-input" value={form.paymentTerms} disabled placeholder="— set on Supplier Master —" />
              </div>
            </div>
            <div className="pi-inline-row">
              <label className="pi-inline-label">Due date</label>
              <div className="pi-inline-value">
                <input className="line-input" type="date" value={form.dueDate} onChange={e => setForm(f => ({ ...f, dueDate: e.target.value }))} />
              </div>
            </div>
          </div>
        </div>
      </div>
      </div>

      {/* Line items */}
      <div className="minimal-card">
        <div className="section-heading">Line items</div>

        <div className="pi-lines-table-wrap">
          <table className="pi-lines-table">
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
              </tr>
            </thead>
            <tbody>
              {form.lines.map((l, idx) => (
                <tr key={l.id}>
                  <td className="pi-cell-muted">{idx + 1}</td>
                  <td className="pi-cell-muted">{l.code || '—'}</td>
                  <td className="pi-cell-muted">{l.description}</td>
                  <td className="pi-cell-muted">{l.unit || '—'}</td>
                  <td><input className="pi-mini-input" type="number" min="0" value={l.qty === 0 ? '' : l.qty} onChange={e => setLineField(l.id, 'qty', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td><input className="pi-mini-input" type="number" min="0" step="0.01" value={l.price === 0 ? '' : l.price} onChange={e => setLineField(l.id, 'price', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td><input className="pi-mini-input" type="number" min="0" max="100" step="0.1" value={l.discPct} onChange={e => setLineField(l.id, 'discPct', parseFloat(e.target.value) || 0)} /></td>
                  <td className="pi-cell-strong" style={{ textAlign: 'right' }}>{money(lineTaxable(l))}</td>
                  <td><input className="pi-mini-input" type="number" min="0" max="100" step="0.5" value={!l.itemId ? '' : l.vatPct} onChange={e => setLineField(l.id, 'vatPct', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td className="pi-cell-muted" style={{ textAlign: 'right' }}>{money(lineVatAmt(l))}</td>
                  <td className="pi-cell-strong" style={{ textAlign: 'right' }}>{money(lineTotal(l))}</td>
                </tr>
              ))}
              {form.lines.length === 0 && (
                <tr><td colSpan={11} className="pi-empty-row">Pick a PO above to bring in its items</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="pi-two-col">
        {/* Notes */}
        <div className="minimal-card">
          <div className="section-heading">Notes</div>
          <textarea className="pi-notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Payment instructions, discrepancies, etc." />
        </div>

        {/* Summary */}
        <div className="minimal-card">
          <div className="section-heading">Invoice summary</div>
          <div className="pi-totals">
            <div className="pi-totals-row"><span>Subtotal</span><span>{money(totals.subtotal)}</span></div>
            <div className="pi-totals-row"><span>Total discount</span><span>{money(totals.discount)}</span></div>
            <div className="pi-totals-row"><span>Taxable amount</span><span>{money(totals.taxable)}</span></div>
            <div className="pi-totals-row"><span>Total VAT</span><span>{money(totals.vat)}</span></div>
            <div className="pi-totals-row pi-totals-grand"><span>Grand total</span><span>SAR {money(totals.total)}</span></div>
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

        <div className="pi-approval-track">
          <div className="pi-approval-step">
            <div className="pi-approval-dot done"><i className="fa-solid fa-check" /></div>
            <div className="pi-approval-label">Created</div>
            <div className="pi-approval-sub">{form.invoiceDate}</div>
          </div>
          <div className={`pi-approval-line${approvalStep >= 2 ? ' done' : ''}`} />
          <div className="pi-approval-step">
            <div className={`pi-approval-dot${approvalStep >= 2 ? (rejected ? ' rejected' : ' active') : ''}`}>{approvalStep >= 2 ? (rejected ? <i className="fa-solid fa-xmark" /> : '2') : '2'}</div>
            <div className="pi-approval-label">Pending approval</div>
            <div className="pi-approval-sub">{form.approverName || '—'}</div>
          </div>
          <div className={`pi-approval-line${approvalStep >= 3 && !rejected ? ' done' : ''}`} />
          <div className="pi-approval-step">
            <div className={`pi-approval-dot${approvalStep >= 3 && !rejected ? ' done' : ''}`}>{approvalStep >= 3 && !rejected ? <i className="fa-solid fa-check" /> : '3'}</div>
            <div className="pi-approval-label">{rejected ? 'Rejected' : 'Approved'}</div>
            <div className="pi-approval-sub">{form.approvedOn || '—'}</div>
          </div>
        </div>

        {form.status === 'Draft' && (
          <div className="pi-approval-actions">
            <button className="btn-primary" onClick={submitForApproval}>Submit for Approval</button>
          </div>
        )}
        {form.status === 'Pending Approval' && (
          <div className="pi-approval-actions">
            <button className="btn-ghost" onClick={() => setApproval('Rejected')}>Reject</button>
            <button className="btn-primary" onClick={() => setApproval('Approved')}>Approve</button>
          </div>
        )}
      </div>
    </div>

    {/* ── Print view — shown only when printing (see @media print), built from the live form ── */}
    <div className="piprint-page">
      <div className="piprint-header">
        <div className="piprint-company">
          <h1>{company.nameEn || 'Your Company Name'}</h1>
          {company.address && <p>{company.address}</p>}
          <p>{[company.phone && `Phone: ${company.phone}`, company.email && `Email: ${company.email}`].filter(Boolean).join(' | ')}</p>
          {company.vat && <p className="piprint-vat">VAT No: {company.vat}</p>}
        </div>
        <div className="piprint-doctitle">
          <h2>Purchase Invoice</h2>
          <div className="piprint-ponumber">{form.invoiceNumber}</div>
          <div className="piprint-status-badge">{form.status.toUpperCase()}</div>
        </div>
      </div>

      <div className="piprint-info-grid">
        <div className="piprint-info-box piprint-supplier-box">
          <div className="piprint-box-header"><i className="fa-solid fa-truck" /> Supplier Details</div>
          <div className="piprint-box-body">
            <div className="piprint-info-row"><span className="piprint-label">Supplier:</span><span className="piprint-value">{form.supplierName || '—'}</span></div>
            <div className="piprint-info-row"><span className="piprint-label">Group:</span><span className="piprint-value">{form.supplierGroup || '—'}</span></div>
            <div className="piprint-info-row"><span className="piprint-label">VAT No:</span><span className="piprint-value">{form.supplierVat || '—'}</span></div>
            <div className="piprint-info-row"><span className="piprint-label">Address:</span><span className="piprint-value">{form.supplierAddress || '—'}</span></div>
            <div className="piprint-info-row"><span className="piprint-label">Contact:</span><span className="piprint-value">{form.supplierContact || '—'}</span></div>
          </div>
        </div>

        <div className="piprint-info-box piprint-poinfo-box">
          <div className="piprint-box-header"><i className="fa-solid fa-file-lines" /> Invoice Information</div>
          <div className="piprint-box-body">
            <div className="piprint-info-row"><span className="piprint-label">Invoice No:</span><span className="piprint-value">{form.invoiceNumber}</span></div>
            <div className="piprint-info-row"><span className="piprint-label">Invoice Date:</span><span className="piprint-value">{form.invoiceDate}</span></div>
            <div className="piprint-info-row"><span className="piprint-label">Against PO:</span><span className="piprint-value">{form.poNumber || '—'}</span></div>
            <div className="piprint-info-row"><span className="piprint-label">Supplier Inv. No:</span><span className="piprint-value">{form.supplierInvoiceNo || '—'}</span></div>
          </div>
        </div>

        <div className="piprint-info-box piprint-delivery-box">
          <div className="piprint-box-header"><i className="fa-solid fa-gear" /> Payment</div>
          <div className="piprint-box-body">
            <div className="piprint-info-row"><span className="piprint-label">Payment Terms:</span><span className="piprint-value">{form.paymentTerms || '—'}</span></div>
            <div className="piprint-info-row"><span className="piprint-label">Due Date:</span><span className="piprint-value">{form.dueDate || '—'}</span></div>
          </div>
        </div>
      </div>

      <div className="piprint-items-section">
        <div className="piprint-section-title"><i className="fa-solid fa-box" /> Invoice Items</div>
        <table className="piprint-table">
          <colgroup>
            <col style={{ width: '4%' }} /><col style={{ width: '10%' }} /><col style={{ width: '23%' }} />
            <col style={{ width: '7%' }} /><col style={{ width: '7%' }} /><col style={{ width: '9%' }} />
            <col style={{ width: '6%' }} /><col style={{ width: '9%' }} /><col style={{ width: '6%' }} />
            <col style={{ width: '9%' }} /><col style={{ width: '10%' }} />
          </colgroup>
          <thead>
            <tr>
              <th className="piprint-center">#</th>
              <th>Code</th>
              <th>Description</th>
              <th className="piprint-center">Unit</th>
              <th className="piprint-num">Qty</th>
              <th className="piprint-num">Price</th>
              <th className="piprint-num">Disc%</th>
              <th className="piprint-num">Taxable</th>
              <th className="piprint-center">VAT%</th>
              <th className="piprint-num">VAT Amt</th>
              <th className="piprint-num">Total</th>
            </tr>
          </thead>
          <tbody>
            {form.lines.filter(l => l.description.trim()).map((l, idx) => (
              <tr key={l.id}>
                <td className="piprint-center">{idx + 1}</td>
                <td>{l.code || '—'}</td>
                <td className="piprint-desc">{l.description}</td>
                <td className="piprint-center">{l.unit || '—'}</td>
                <td className="piprint-num">{l.qty}</td>
                <td className="piprint-num">{money(l.price)}</td>
                <td className="piprint-num">{l.discPct}</td>
                <td className="piprint-num">{money(lineTaxable(l))}</td>
                <td className="piprint-center">{l.itemId ? `${l.vatPct}%` : ''}</td>
                <td className="piprint-num">{money(lineVatAmt(l))}</td>
                <td className="piprint-num piprint-strong">{money(lineTotal(l))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="piprint-bottom-grid">
        <div className="piprint-notes-box">
          <div className="piprint-box-header"><i className="fa-solid fa-circle-info" /> Notes</div>
          <div className="piprint-box-body">{form.notes || '—'}</div>
        </div>
        <div className="piprint-summary-box">
          <div className="piprint-box-header"><i className="fa-solid fa-calculator" /> Financial Summary</div>
          <div className="piprint-box-body">
            <div className="piprint-summary-row"><span>Subtotal:</span><span>SAR {money(totals.subtotal)}</span></div>
            <div className="piprint-summary-row"><span>Discount:</span><span>SAR {money(totals.discount)}</span></div>
            <div className="piprint-summary-row"><span>Taxable Amount:</span><span>SAR {money(totals.taxable)}</span></div>
            <div className="piprint-summary-row"><span>VAT:</span><span>SAR {money(totals.vat)}</span></div>
            <div className="piprint-summary-row piprint-total"><span>Invoice Total:</span><span>SAR {money(totals.total)}</span></div>
          </div>
        </div>
      </div>

      <div className="piprint-signatures">
        <div className="piprint-sig-block"><div className="piprint-sig-title">Prepared By</div><div className="piprint-sig-line">Signature &amp; Date</div></div>
        <div className="piprint-sig-block"><div className="piprint-sig-title">Approved By</div><div className="piprint-sig-line">Signature &amp; Date</div></div>
        <div className="piprint-sig-block"><div className="piprint-sig-title">Accounts</div><div className="piprint-sig-line">Signature &amp; Date</div></div>
      </div>

      <div className="piprint-footer">
        <span>This purchase invoice is recorded against the referenced purchase order for payment processing.</span>
        <span>Printed on: {new Date().toLocaleDateString('en-GB')}</span>
      </div>
    </div>

      {toasts.map(t => <div key={t.id} className="pi-toast">{t.msg}</div>)}
    </div>
  );
}
