import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import './GRNPage.css';
import '../shared/printDocument.css';
import Dropdown from '../components/Dropdown';
import { loadCompanyHeader, loadApprovalRulesCache } from '../company/CompanyProfilePage';
import { useCompany } from '../company/CompanyContext';
import { useAuth } from '../auth/AuthProvider';
import { resolvePreparedBy, printDateToday } from '../shared/printHelpers';
import { fetchPurchaseDocuments, upsertPurchaseDocument, deletePurchaseDocument, type PurchaseDocRow } from '../lib/purchaseDocuments';
import { nextDocumentNumber } from '../lib/numbering';
import ItemHistoryPopup from '../components/ItemHistoryPopup';

/* ─── Types ─── */
interface GRNLine {
  id: string;
  itemId: string;
  description: string;
  code: string;
  unit: string;
  orderedQty: number;
  previouslyReceived: number;
  receivedQty: number;
  price: number;
  remarks: string;
}

type GRNStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Rejected' | 'Cancelled';

interface GRN {
  id: string;
  grnNumber: string;
  status: GRNStatus;

  /* Source PO */
  poId: string;
  poNumber: string;

  /* Source Goods In Transit shipment, if this GRN was raised from one (optional — a GRN can still be raised directly off the PO) */
  gitId: string;
  gitNumber: string;

  /* Supplier details (copied from the PO) */
  supplierName: string;
  supplierId: string | null;
  supplierGroup: string;
  supplierVat: string;
  supplierCr: string;
  supplierAddress: string;
  supplierContact: string;
  supplierPhone: string;
  supplierEmail: string;

  /* GRN info */
  grnDate: string;
  warehouseId: string;
  receivedBy: string;

  lines: GRNLine[];
  notes: string;

  /* Approval */
  approverName: string;
  approvedOn: string;
}

/* ─── Shared-store reference data this module reads (read-only) ─── */
interface WarehouseRef { id: string; code: string; nameEn: string; active: boolean; city?: string; address?: string; }
interface POLineRef { id: string; itemId: string; description: string; code: string; unit: string; qty: number; price: number; }
interface PORef {
  id: string; poNumber: string; status: string;
  supplierName: string; supplierId: string | null; supplierGroup: string; supplierVat: string; supplierCr: string; supplierAddress: string;
  supplierContact: string; supplierPhone: string; supplierEmail: string;
  warehouseId: string;
  lines: POLineRef[];
}

interface GITLineRef { itemId: string; inTransitQty: number; poId?: string; }
// poId is optional here: newer shipments carry their order reference per line
// (since one shipment can now consolidate several orders) instead of on the
// shipment header. Older shipments saved before that still have it below.
interface GITRef { id: string; gitNumber: string; poId?: string; status: string; warehouseId: string; lines: GITLineRef[]; }

const GRN_STORAGE = 'ksa_erp_grns_v1';
const PO_STORAGE = 'ksa_erp_purchase_orders_v1';
const WH_STORAGE = 'ksa_erp_warehouses_v1';
const GIT_STORAGE = 'ksa_erp_goods_in_transit_v1';
const STATUSES: GRNStatus[] = ['Draft', 'Pending Approval', 'Approved', 'Rejected', 'Cancelled'];
// POs a GRN can be raised against — approved, or already partially received
const ELIGIBLE_PO_STATUSES = ['Approved', 'Received'];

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

/** Look up a single Goods In Transit shipment by id (read-only — GRN never writes to it). */
function loadGIT(id: string): GITRef | undefined {
  try {
    const raw = localStorage.getItem(GIT_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return data.find((g: any) => g.id === id);
    }
  } catch {}
  return undefined;
}

/** The up-to-3-name approver pool from Company Profile's Approvals tab. */
function loadApproverNames(): string[] {
  return loadApprovalRulesCache().approvers;
}
/** The approver assigned to GRN in Company Profile's Approvals tab, if any. */
function loadDefaultGRNApprover(): string {
  return loadApprovalRulesCache().byGRN;
}

function loadGRNs(): GRN[] {
  try {
    const d = localStorage.getItem(GRN_STORAGE);
    if (d) return JSON.parse(d);
  } catch {}
  return [];
}
function saveGRNs(list: GRN[]) {
  try { localStorage.setItem(GRN_STORAGE, JSON.stringify(list)); } catch {}
}

function uid() { return crypto.randomUUID(); }
function lineUid() { return 'gln-' + Math.random().toString(36).slice(2, 9); }

function nextGrnNumber(list: GRN[]) {
  const nums = list.map(g => parseInt(g.grnNumber.replace(/[^0-9]/g, ''), 10)).filter(n => !isNaN(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `GRN-${String(next).padStart(4, '0')}`;
}

/** How much of a PO line has already been received by other (non-cancelled, non-rejected) GRNs. */
function previouslyReceivedFor(poId: string, itemId: string, excludeGrnId: string | undefined, allGrns: GRN[]): number {
  return allGrns
    .filter(g => g.poId === poId && g.id !== excludeGrnId && g.status !== 'Cancelled' && g.status !== 'Rejected')
    .reduce((sum, g) => sum + g.lines.filter(l => l.itemId === itemId).reduce((s, l) => s + (l.receivedQty || 0), 0), 0);
}

function buildLinesFromPO(po: PORef, excludeGrnId: string | undefined, allGrns: GRN[]): GRNLine[] {
  return po.lines.filter(l => l.description.trim()).map(l => {
    const prev = previouslyReceivedFor(po.id, l.itemId, excludeGrnId, allGrns);
    const balance = Math.max(0, l.qty - prev);
    return {
      id: lineUid(), itemId: l.itemId, description: l.description, code: l.code, unit: l.unit,
      orderedQty: l.qty, previouslyReceived: prev, receivedQty: balance, price: l.price, remarks: '',
    };
  });
}

/** Same as buildLinesFromPO, but the "received now" quantity defaults to what the
 *  Goods In Transit shipment actually tracked for each item (capped at the PO's
 *  remaining balance) rather than the full outstanding PO balance — so a GRN raised
 *  from a partial shipment doesn't default to receiving everything still owed. */
function buildLinesFromGIT(po: PORef, git: GITRef, excludeGrnId: string | undefined, allGrns: GRN[]): GRNLine[] {
  return po.lines.filter(l => l.description.trim()).map(l => {
    const prev = previouslyReceivedFor(po.id, l.itemId, excludeGrnId, allGrns);
    const balance = Math.max(0, l.qty - prev);
    const shipped = git.lines.filter(gl => gl.itemId === l.itemId).reduce((s, gl) => s + (gl.inTransitQty || 0), 0);
    return {
      id: lineUid(), itemId: l.itemId, description: l.description, code: l.code, unit: l.unit,
      orderedQty: l.qty, previouslyReceived: prev, receivedQty: Math.min(balance, shipped), price: l.price, remarks: '',
    };
  });
}

function blankGRN(list: GRN[]): GRN {
  return {
    id: uid(),
    grnNumber: nextGrnNumber(list),
    status: 'Draft',
    poId: '', poNumber: '',
    gitId: '', gitNumber: '',
    supplierName: '', supplierId: null, supplierGroup: '', supplierVat: '', supplierCr: '', supplierAddress: '',
    supplierContact: '', supplierPhone: '', supplierEmail: '',
    grnDate: new Date().toISOString().slice(0, 10),
    warehouseId: '',
    receivedBy: '',
    lines: [],
    notes: '',
    approverName: loadDefaultGRNApprover(),
    approvedOn: '',
  };
}

/* ─── Mapping to/from the shared `purchase_documents` table ─── */
function grnToRow(grn: GRN, companyId: string): PurchaseDocRow & { company_id: string } {
  return {
    id: grn.id,
    company_id: companyId,
    doc_type: 'grn',
    doc_number: grn.grnNumber,
    status: grn.status,
    original_id: grn.poId || null, original_number: grn.poNumber || null,
    secondary_id: grn.gitId || null, secondary_number: grn.gitNumber || null,
    supplier_name: grn.supplierName,
    supplier_id: grn.supplierId || null,
    supplier_group: grn.supplierGroup || null,
    supplier_vat: grn.supplierVat || null,
    supplier_cr: grn.supplierCr || null,
    supplier_address: grn.supplierAddress || null,
    supplier_contact: grn.supplierContact || null,
    supplier_phone: grn.supplierPhone || null,
    supplier_email: grn.supplierEmail || null,
    payment_terms: null,
    doc_date: grn.grnDate,
    due_date: null,
    warehouse_id: grn.warehouseId || null,
    buyer_name: null,
    received_by: grn.receivedBy || null,
    delivery_date: null, delivery_address: null, shipping_terms: null, currency: null, exchange_rate: null, reference: null,
    supplier_invoice_no: null, supplier_invoice_date: null,
    order_confirmation_date: null, order_confirmation_ref: null,
    loading_date: null, shipped_date: null, carrier: null, tracking_no: null,
    expected_arrival_date: null, actual_arrival_date: null,
    lines: grn.lines,
    notes: grn.notes || null,
    approver_name: grn.approverName || null,
    approved_on: grn.approvedOn || null,
    posted_amount: 0,
    created_at: '', updated_at: '',
  };
}

function rowToGrn(r: PurchaseDocRow): GRN {
  return {
    id: r.id,
    grnNumber: r.doc_number,
    status: (r.status as GRNStatus) || 'Draft',
    poId: r.original_id || '',
    poNumber: r.original_number || '',
    gitId: r.secondary_id || '',
    gitNumber: r.secondary_number || '',
    supplierName: r.supplier_name || '',
    supplierId: r.supplier_id || null,
    supplierGroup: r.supplier_group || '',
    supplierVat: r.supplier_vat || '',
    supplierCr: r.supplier_cr || '',
    supplierAddress: r.supplier_address || '',
    supplierContact: r.supplier_contact || '',
    supplierPhone: r.supplier_phone || '',
    supplierEmail: r.supplier_email || '',
    grnDate: r.doc_date,
    warehouseId: r.warehouse_id || '',
    receivedBy: r.received_by || '',
    lines: (r.lines as unknown as GRNLine[]) || [],
    notes: r.notes || '',
    approverName: r.approver_name || '',
    approvedOn: r.approved_on || '',
  };
}

function lineValue(l: GRNLine) { return (l.receivedQty || 0) * (l.price || 0); }
function grnTotal(lines: GRNLine[]) { return lines.reduce((s, l) => s + lineValue(l), 0); }
function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

interface Toast { id: number; msg: string; }

/* ═══════════════════════════════════════════════════════════
   GRNPage — Goods Receipt Note, received against an Approved PO
═══════════════════════════════════════════════════════════ */
export default function GRNPage() {
  const { company: activeCompany } = useCompany();
  const { session } = useAuth();
  const preparedBy = resolvePreparedBy(session?.user?.email);
  const companyId = activeCompany?.companyId ?? null;
  const [grns, setGrns] = useState<GRN[]>(loadGRNs);
  const [eligiblePOs, setEligiblePOs] = useState<PORef[]>(loadEligiblePOs);
  const [warehouses, setWarehouses] = useState<WarehouseRef[]>(loadWarehouseRefs);
  const [approverNames, setApproverNames] = useState<string[]>(loadApproverNames);
  const [company] = useState(() => loadCompanyHeader());
  const [view, setView] = useState<'list' | 'form'>('list');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<GRN>(() => blankGRN([]));
  const [historyLine, setHistoryLine] = useState<GRNLine | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastRef = useRef(0);
  const [searchParams, setSearchParams] = useSearchParams();
  const appliedPoParam = useRef(false);
  const appliedGitParam = useRef(false);

  useEffect(() => {
    setEligiblePOs(loadEligiblePOs());
    setWarehouses(loadWarehouseRefs());
    setApproverNames(loadApproverNames());
  }, [view]);

  // Real data lives in `purchase_documents` (doc_type='grn'), scoped to the
  // open company. The localStorage copy above is just the first paint / offline fallback.
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const rows = await fetchPurchaseDocuments(companyId, 'grn');
      if (!active || rows.length === 0) return;
      const list = rows.map(rowToGrn);
      setGrns(list);
      saveGRNs(list);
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
    setForm(f => ({
      ...blankGRN(grns),
      poId: po.id, poNumber: po.poNumber,
      supplierName: po.supplierName, supplierId: po.supplierId, supplierGroup: po.supplierGroup, supplierVat: po.supplierVat,
      supplierCr: po.supplierCr, supplierAddress: po.supplierAddress, supplierContact: po.supplierContact,
      supplierPhone: po.supplierPhone, supplierEmail: po.supplierEmail,
      warehouseId: po.warehouseId || f.warehouseId,
      lines: buildLinesFromPO(po, undefined, grns),
    }));
    setEditing(false);
    setView('form');
    setSearchParams(params => { params.delete('po'); return params; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  /* Raised from an "Arrived" Goods In Transit shipment — pre-fills from the
     shipment's own tracked quantities instead of the PO's full balance, and
     records the gitId/gitNumber for traceability. Never touches the GIT record. */
  useEffect(() => {
    const gitId = searchParams.get('git');
    if (!gitId || appliedGitParam.current) return;
    const git = loadGIT(gitId);
    if (!git) return;
    const pos = loadEligiblePOs();
    // Prefer the shipment's own header poId (older shipments); fall back to
    // the first line's order reference (shipments saved under the newer,
    // per-line order model — "Create GRN" there only appears for a shipment
    // whose lines all share one order, so the first line's is every line's).
    const sourcePoId = git.poId || git.lines.find(l => l.poId)?.poId;
    const po = pos.find(p => p.id === sourcePoId);
    if (!po) return;
    appliedGitParam.current = true;
    setEligiblePOs(pos);
    setForm(f => ({
      ...blankGRN(grns),
      poId: po.id, poNumber: po.poNumber,
      gitId: git.id, gitNumber: git.gitNumber,
      supplierName: po.supplierName, supplierId: po.supplierId, supplierGroup: po.supplierGroup, supplierVat: po.supplierVat,
      supplierCr: po.supplierCr, supplierAddress: po.supplierAddress, supplierContact: po.supplierContact,
      supplierPhone: po.supplierPhone, supplierEmail: po.supplierEmail,
      warehouseId: git.warehouseId || po.warehouseId || f.warehouseId,
      lines: buildLinesFromGIT(po, git, undefined, grns),
    }));
    setEditing(false);
    setView('form');
    setSearchParams(params => { params.delete('git'); return params; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  /* Opened via the mobile floating "New GRN" button (?new=1). */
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
    setForm(blankGRN(grns));
    setEditing(false);
    setView('form');
  }
  function openEdit(g: GRN) {
    setForm({ ...g, lines: g.lines.map(l => ({ ...l })) });
    setEditing(true);
    setView('form');
  }

  function selectPO(poNumber: string) {
    const po = eligiblePOs.find(p => p.poNumber === poNumber);
    if (!po) return;
    setForm(f => ({
      ...f,
      poId: po.id, poNumber: po.poNumber,
      supplierName: po.supplierName, supplierId: po.supplierId, supplierGroup: po.supplierGroup, supplierVat: po.supplierVat,
      supplierCr: po.supplierCr, supplierAddress: po.supplierAddress, supplierContact: po.supplierContact,
      supplierPhone: po.supplierPhone, supplierEmail: po.supplierEmail,
      warehouseId: po.warehouseId || f.warehouseId,
      lines: buildLinesFromPO(po, editing ? f.id : undefined, grns),
    }));
  }

  function setLineField(lineId: string, field: 'receivedQty' | 'remarks', value: number | string) {
    setForm(f => ({ ...f, lines: f.lines.map(l => l.id === lineId ? { ...l, [field]: value } : l) }));
  }

  function submitForApproval() {
    setForm(f => ({ ...f, status: 'Pending Approval' }));
  }
  async function syncGRN(grn: GRN) {
    if (!companyId) return;
    const err = await upsertPurchaseDocument(grnToRow(grn, companyId));
    if (err) toast('Could not sync GRN to server');
  }

  function setApproval(status: 'Approved' | 'Rejected') {
    const updatedForm: GRN = { ...form, status, approvedOn: new Date().toISOString().slice(0, 10) };
    setForm(updatedForm);
    setGrns(prev => {
      const updated = prev.some(g => g.id === updatedForm.id) ? prev.map(g => g.id === updatedForm.id ? updatedForm : g) : [...prev, updatedForm];
      saveGRNs(updated);
      return updated;
    });
    syncGRN(updatedForm);
  }

  async function saveForm() {
    if (!form.poId) return;
    const grnNumber = (!editing && companyId && await nextDocumentNumber(companyId, 'grn', 'GRN-')) || form.grnNumber;
    const finalForm: GRN = { ...form, grnNumber };
    setGrns(prev => {
      const updated = editing ? prev.map(g => g.id === finalForm.id ? finalForm : g) : [...prev, finalForm];
      saveGRNs(updated);
      return updated;
    });
    setView('list');
    toast(editing ? 'GRN updated' : 'GRN created');
    syncGRN(finalForm);
  }

  async function confirmGRN() {
    if (!form.poId) return;
    const grnNumber = (!editing && companyId && await nextDocumentNumber(companyId, 'grn', 'GRN-')) || form.grnNumber;
    const updatedForm: GRN = { ...form, grnNumber, status: 'Pending Approval' };
    setForm(updatedForm);
    setGrns(prev => {
      const updated = editing ? prev.map(g => g.id === updatedForm.id ? updatedForm : g) : [...prev, updatedForm];
      saveGRNs(updated);
      return updated;
    });
    setView('list');
    toast('GRN confirmed and sent for approval');
    syncGRN(updatedForm);
  }

  function confirmDelete(id: string) { setConfirmId(id); }
  function doDelete() {
    if (!confirmId) return;
    const deletedId = confirmId;
    setGrns(prev => {
      const updated = prev.filter(g => g.id !== deletedId);
      saveGRNs(updated);
      return updated;
    });
    setConfirmId(null);
    toast('GRN deleted');
    deletePurchaseDocument(deletedId);
  }

  const filtered = grns.filter(g => {
    const q = search.toLowerCase();
    const matchQ = !q || g.grnNumber.toLowerCase().includes(q) || g.supplierName.toLowerCase().includes(q) || g.poNumber.toLowerCase().includes(q);
    const matchS = statusFilter === 'All' || g.status === statusFilter;
    return matchQ && matchS;
  });

  const totalValue = grnTotal(form.lines);

  /* ── List view ── */
  if (view === 'list') {
    return (
      <div className="grn-page">
        <div className="grn-header">
          <div>
            <div className="grn-title">Goods Receipt Notes</div>
            <div className="grn-subtitle">إشعارات استلام البضائع · Record goods received against approved purchase orders</div>
          </div>
          <button className="btn-primary" onClick={openNew}>
            <i className="fa-solid fa-plus" style={{ marginRight: 7 }} />New GRN
          </button>
        </div>

        <div className="grn-toolbar">
          <div className="grn-search-wrap">
            <i className="fa-solid fa-magnifying-glass grn-search-icon" />
            <input className="grn-search" placeholder="Search GRN number, PO number or supplier…" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Dropdown className="grn-status-filter" options={['All', ...STATUSES]} value={statusFilter} onChange={setStatusFilter} />
        </div>

        <div className="grn-table-wrap">
          <table className="grn-table">
            <thead>
              <tr>
                <th>GRN Number</th>
                <th>PO Number</th>
                <th>Supplier</th>
                <th>GRN Date</th>
                <th>Warehouse</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Value</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(g => (
                <tr key={g.id}>
                  <td className="grn-cell-strong">{g.grnNumber}</td>
                  <td>{g.poNumber || '—'}</td>
                  <td>{g.supplierName || '—'}</td>
                  <td>{g.grnDate}</td>
                  <td>{warehouseLabel(g.warehouseId)}</td>
                  <td><span className={`grn-status-badge grn-status-${g.status.toLowerCase().replace(' ', '-')}`}>{g.status}</span></td>
                  <td style={{ textAlign: 'right' }}>{money(grnTotal(g.lines))}</td>
                  <td className="grn-row-actions">
                    <button className="grn-action-btn" onClick={() => openEdit(g)} title="Edit"><i className="fa-solid fa-pen" /></button>
                    <button className="grn-action-btn danger" onClick={() => confirmDelete(g.id)} title="Delete"><i className="fa-solid fa-trash" /></button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={8} className="grn-empty-row">No GRNs yet — click "New GRN"</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {confirmId && (
          <div className="grn-confirm-overlay">
            <div className="grn-confirm-box">
              <div className="grn-confirm-title">Delete GRN?</div>
              <div className="grn-confirm-body">This cannot be undone.</div>
              <div className="grn-confirm-actions">
                <button className="btn-ghost" onClick={() => setConfirmId(null)}>Cancel</button>
                <button className="btn-danger" onClick={doDelete}>Delete</button>
              </div>
            </div>
          </div>
        )}

        {toasts.map(t => <div key={t.id} className="grn-toast">{t.msg}</div>)}
      </div>
    );
  }

  /* ── Form view ── */
  const approvalStep = form.status === 'Draft' ? 1 : form.status === 'Pending Approval' ? 2 : 3;
  const rejected = form.status === 'Rejected';

  return (
    <div className="grn-page">
    <div className="grn-edit-view">
      <div className="grn-header">
        <div>
          <div className="grn-title">{editing ? `Edit ${form.grnNumber}` : 'New GRN'}</div>
          <div className="grn-subtitle">إشعار استلام · {form.grnNumber}</div>
        </div>
        <div className="grn-header-actions">
          <span className={`grn-status-badge grn-status-${form.status.toLowerCase().replace(' ', '-')}`}>{form.status}</span>
          <button className="grn-link-cancel" onClick={() => setView('list')}>Cancel</button>
          <button className="grn-pill-btn grn-pill-outline" onClick={saveForm}>
            <i className="fa-solid fa-floppy-disk" />Draft
          </button>
          <button className="grn-pill-btn grn-pill-outline" onClick={() => window.print()}>
            <i className="fa-solid fa-print" />Print
          </button>
          <button className="grn-pill-btn grn-pill-confirm" onClick={confirmGRN}>
            <i className="fa-solid fa-check" />Confirm GRN
          </button>
        </div>
      </div>

      <div className="grn-split-layout">
      <div className="grn-split-left">
      {/* Supplier details */}
      <div className="minimal-card grn-card-colored" style={{ flex: 1 }}>
        <div className="grn-card-header">
          <i className="fa-solid fa-truck" />
          <span>Supplier details</span>
          <span className="grn-card-header-hint">Auto-fills from the selected PO</span>
        </div>
        <div className="grn-card-body grn-inline-rows">
          <div className="grn-inline-row">
            <label className="grn-inline-label">Supplier</label>
            <div className="grn-inline-value">
              <input className="line-input" value={form.supplierName} disabled placeholder="— pick a PO —" />
            </div>
          </div>
          <div className="grn-inline-row">
            <label className="grn-inline-label">Group</label>
            <div className="grn-inline-value">
              <input className="line-input" value={form.supplierGroup} disabled placeholder="— set on Supplier Master —" />
            </div>
          </div>
          <div className="grn-inline-row">
            <label className="grn-inline-label">VAT No.</label>
            <div className="grn-inline-value">
              <input className="line-input" value={form.supplierVat} disabled placeholder="— set on Supplier Master —" />
            </div>
          </div>
          <div className="grn-inline-row">
            <label className="grn-inline-label">Address</label>
            <div className="grn-inline-value">
              <input className="line-input" value={form.supplierAddress} disabled placeholder="— set on Supplier Master —" />
            </div>
          </div>
          <div className="grn-inline-row">
            <label className="grn-inline-label">Contact person</label>
            <div className="grn-inline-value">
              <input className="line-input" value={form.supplierContact} disabled placeholder="— set on Supplier Master —" />
            </div>
          </div>
        </div>
      </div>
      </div>
      <div className="grn-split-right">
        {/* GRN info & receiving */}
        <div className="minimal-card grn-card-colored" style={{ flex: 1 }}>
          <div className="grn-card-header">
            <i className="fa-solid fa-file-lines" />
            <span>GRN information &amp; receiving</span>
          </div>
          <div className="grn-card-body grn-inline-rows">
            <div className="grn-inline-row">
              <label className="grn-inline-label">GRN number</label>
              <div className="grn-inline-value">
                <input className="line-input" value={form.grnNumber} onChange={e => setForm(f => ({ ...f, grnNumber: e.target.value }))} />
              </div>
            </div>
            <div className="grn-inline-row">
              <label className="grn-inline-label">GRN date</label>
              <div className="grn-inline-value">
                <input className="line-input" type="date" value={form.grnDate} onChange={e => setForm(f => ({ ...f, grnDate: e.target.value }))} />
              </div>
            </div>
            <div className="grn-inline-row">
              <label className="grn-inline-label">Against PO *</label>
              <div className="grn-inline-value">
                <Dropdown
                  options={eligiblePOs.map(p => p.poNumber)}
                  value={form.poNumber}
                  onChange={selectPO}
                  placeholder={eligiblePOs.length ? 'Select an approved PO' : 'No approved POs yet'}
                />
              </div>
            </div>
            {form.gitNumber && (
              <div className="grn-inline-row">
                <label className="grn-inline-label">From shipment</label>
                <div className="grn-inline-value">
                  <input className="line-input" value={form.gitNumber} disabled />
                </div>
              </div>
            )}
            <div className="grn-inline-row">
              <label className="grn-inline-label">Received at</label>
              <div className="grn-inline-value">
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
            <div className="grn-inline-row">
              <label className="grn-inline-label">Received by</label>
              <div className="grn-inline-value">
                <input className="line-input" value={form.receivedBy} onChange={e => setForm(f => ({ ...f, receivedBy: e.target.value }))} placeholder="Store keeper / receiver name" />
              </div>
            </div>
          </div>
        </div>
      </div>
      </div>

      {/* Line items */}
      <div className="minimal-card">
        <div className="section-heading">Items received</div>

        <div className="grn-lines-table-wrap">
          <table className="grn-lines-table">
            <thead>
              <tr>
                <th style={{ width: 28 }}>#</th>
                <th style={{ width: 90 }}>Code</th>
                <th>Description</th>
                <th style={{ width: 70 }}>Unit</th>
                <th style={{ width: 80 }}>Ordered</th>
                <th style={{ width: 90 }}>Previously Rcvd</th>
                <th style={{ width: 90 }}>Received Now</th>
                <th style={{ width: 80 }}>Balance</th>
                <th style={{ width: 100, textAlign: 'right' }}>Value</th>
                <th>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {form.lines.map((l, idx) => {
                const balance = Math.max(0, l.orderedQty - l.previouslyReceived - (l.receivedQty || 0));
                return (
                  <tr key={l.id}>
                    <td className="grn-cell-muted">{idx + 1}</td>
                    <td className="grn-cell-muted">{l.code || '—'}</td>
                    <td className="grn-cell-muted">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ flex: 1, minWidth: 0 }}>{l.description}</span>
                        {l.itemId && (
                          <button type="button" className="grn-action-btn" title="Item history" onClick={() => setHistoryLine(l)}>
                            <i className="fa-solid fa-clock-rotate-left" />
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="grn-cell-muted">{l.unit || '—'}</td>
                    <td className="grn-cell-muted">{l.orderedQty}</td>
                    <td className="grn-cell-muted">{l.previouslyReceived}</td>
                    <td><input className="grn-mini-input" type="number" min="0" value={l.receivedQty === 0 ? '' : l.receivedQty} onChange={e => setLineField(l.id, 'receivedQty', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                    <td className="grn-cell-muted">{balance}</td>
                    <td className="grn-cell-strong" style={{ textAlign: 'right' }}>{money(lineValue(l))}</td>
                    <td><input className="grn-mini-input" style={{ width: '100%' }} value={l.remarks} onChange={e => setLineField(l.id, 'remarks', e.target.value)} placeholder="Optional" /></td>
                  </tr>
                );
              })}
              {form.lines.length === 0 && (
                <tr><td colSpan={10} className="grn-empty-row">Pick a PO above to bring in its items</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grn-two-col">
        {/* Notes */}
        <div className="minimal-card">
          <div className="section-heading">Notes</div>
          <textarea className="grn-notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Condition of goods, shortages, damage, etc." />
        </div>

        {/* Summary */}
        <div className="minimal-card">
          <div className="section-heading">Receipt summary</div>
          <div className="grn-totals">
            <div className="grn-totals-row grn-totals-grand"><span>Total received value</span><span>{money(totalValue)}</span></div>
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

        <div className="grn-approval-track">
          <div className="grn-approval-step">
            <div className="grn-approval-dot done"><i className="fa-solid fa-check" /></div>
            <div className="grn-approval-label">Created</div>
            <div className="grn-approval-sub">{form.grnDate}</div>
          </div>
          <div className={`grn-approval-line${approvalStep >= 2 ? ' done' : ''}`} />
          <div className="grn-approval-step">
            <div className={`grn-approval-dot${approvalStep >= 2 ? (rejected ? ' rejected' : ' active') : ''}`}>{approvalStep >= 2 ? (rejected ? <i className="fa-solid fa-xmark" /> : '2') : '2'}</div>
            <div className="grn-approval-label">Pending approval</div>
            <div className="grn-approval-sub">{form.approverName || '—'}</div>
          </div>
          <div className={`grn-approval-line${approvalStep >= 3 && !rejected ? ' done' : ''}`} />
          <div className="grn-approval-step">
            <div className={`grn-approval-dot${approvalStep >= 3 && !rejected ? ' done' : ''}`}>{approvalStep >= 3 && !rejected ? <i className="fa-solid fa-check" /> : '3'}</div>
            <div className="grn-approval-label">{rejected ? 'Rejected' : 'Approved'}</div>
            <div className="grn-approval-sub">{form.approvedOn || '—'}</div>
          </div>
        </div>

        {form.status === 'Draft' && (
          <div className="grn-approval-actions">
            <button className="btn-primary" onClick={submitForApproval}>Submit for Approval</button>
          </div>
        )}
        {form.status === 'Pending Approval' && (
          <div className="grn-approval-actions">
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
          <span className="en-title">Goods Receipt Note</span>
          <span className="title-sep">·</span>
          <span className="ar-title">سند استلام بضاعة</span>
        </div>

        <div className="info-grid">
          <div className="info-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-truck" /> Supplier Details</span><span className="ar">تفاصيل المورد</span></div>
            </div>
            <div className="box-body">
              <div className="info-row"><span className="label">Supplier</span><span className="value">:  {form.supplierName || '—'}</span></div>
              <div className="info-row"><span className="label">VAT No</span><span className="value">:  {form.supplierVat || '—'}</span></div>
              <div className="info-row"><span className="label">Address</span><span className="value">:  {form.supplierAddress || '—'}</span></div>
              <div className="info-row"><span className="label">Contact</span><span className="value">:  {form.supplierContact || '—'}</span></div>
            </div>
          </div>

          <div className="info-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-clipboard-check" /> GRN &amp; Receipt Info</span><span className="ar">بيانات الاستلام</span></div>
            </div>
            <div className="box-body">
              <div className="info-row"><span className="label">GRN Number</span><span className="value">:  {form.grnNumber}</span></div>
              <div className="info-row"><span className="label">GRN Date</span><span className="value">:  {form.grnDate}</span></div>
              <div className="info-row"><span className="label">Against PO</span><span className="value">:  {form.poNumber || '—'}</span></div>
              {form.gitNumber && (
                <div className="info-row"><span className="label">From Shipment</span><span className="value">:  {form.gitNumber}</span></div>
              )}
              <div className="info-divider" />
              <div className="info-row"><span className="label">Received At</span><span className="value">:  {warehouseLabel(form.warehouseId)}</span></div>
              <div className="info-row"><span className="label">Received By</span><span className="value">:  {form.receivedBy || '—'}</span></div>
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
                <th>#</th>
                <th>Code</th>
                <th>Description</th>
                <th>Unit</th>
                <th>Ordered</th>
                <th>Prev. Rcvd</th>
                <th>Received</th>
                <th>Value</th>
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
                  <td className="num">{l.previouslyReceived}</td>
                  <td className="num">{l.receivedQty}</td>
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
              <div className="bilingual-title"><span><i className="fa-solid fa-circle-info" /> Inspection &amp; Receiving Remarks</span><span className="ar">ملاحظات الاستلام</span></div>
            </div>
            <div className="box-body">{form.notes || '—'}</div>
          </div>
          <div className="summary-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-calculator" /> Receipt Summary</span><span className="ar">ملخص الاستلام</span></div>
            </div>
            <div className="box-body">
              <div className="summary-row total"><span>Total Received Value:</span><span>{money(totalValue)}</span></div>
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
            <div className="sig-title">Received By <span className="sig-ar">(استلمت بواسطة)</span></div>
            <div className="sig-line">Storekeeper Signature &amp; Date</div>
          </div>
        </div>

        <div className="print-footer">
          <span><i className="fa-solid fa-location-dot" style={{ marginRight: 4 }} />{company.address || '—'}</span>
          <span>Printed on: {printDateToday()}</span>
        </div>
      </div>
    </div>

      {toasts.map(t => <div key={t.id} className="grn-toast">{t.msg}</div>)}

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
