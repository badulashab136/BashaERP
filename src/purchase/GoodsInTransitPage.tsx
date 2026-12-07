import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import './GoodsInTransitPage.css';
import Dropdown from '../components/Dropdown';
import { loadCompanyHeader } from '../company/CompanyProfilePage';
import { useCompany } from '../company/CompanyContext';
import { fetchPurchaseDocuments, upsertPurchaseDocument, deletePurchaseDocument, type PurchaseDocRow } from '../lib/purchaseDocuments';
import { nextDocumentNumber } from '../lib/numbering';

/* ─── Types ─── */
interface GITLine {
  id: string;
  /** Which order this specific item is being drawn from — a shipment can now
   * consolidate partial quantities from several different orders placed with
   * the same supplier, so the order reference lives per line, not on the
   * shipment header. */
  poId: string;
  poNumber: string;
  itemId: string;
  description: string;
  code: string;
  unit: string;
  orderedQty: number;
  previouslyTracked: number;
  inTransitQty: number;
  price: number;
  remarks: string;
}

/* This is a logistics/visibility tracker only — it never touches Stock on
   Hand. Stock still moves only when a GRN is raised. The status is a simple
   forward progression rather than an approval workflow, since nothing here
   needs sign-off: it's just where the shipment physically is. */
type GITStatus = 'Order Confirmed' | 'Loaded' | 'In Transit' | 'Arrived' | 'Cancelled';

interface GoodsInTransit {
  id: string;
  gitNumber: string;
  status: GITStatus;

  /* Supplier — chosen directly; every order picked per line below must
   * belong to this one supplier. */
  supplierName: string;
  supplierId: string | null;
  supplierGroup: string;
  supplierVat: string;
  supplierCr: string;
  supplierAddress: string;
  supplierContact: string;
  supplierPhone: string;
  supplierEmail: string;

  /* Shipment tracking — order confirmation itself lives on the Purchase
   * Order now (its own Confirm Ref/Confirm Date); this is logistics only. */
  loadingDate: string;
  shippedDate: string;
  carrier: string;
  trackingNo: string;
  expectedArrivalDate: string;
  actualArrivalDate: string;
  warehouseId: string;

  lines: GITLine[];
  notes: string;
}

/* ─── Shared-store reference data this module reads (read-only) ─── */
interface WarehouseRef { id: string; code: string; nameEn: string; active: boolean; }
interface POLineRef { id: string; itemId: string; description: string; code: string; unit: string; qty: number; price: number; }
interface PORef {
  id: string; poNumber: string; status: string;
  supplierName: string; supplierId: string | null; supplierGroup: string; supplierVat: string; supplierCr: string; supplierAddress: string;
  supplierContact: string; supplierPhone: string; supplierEmail: string;
  warehouseId: string;
  lines: POLineRef[];
}
interface SupplierRef {
  id: string; nameEn: string; vendorGroup: string; vat: string; cr: string; address: string;
  contacts: { name: string; phone: string; email: string; primary: boolean }[];
}

const GIT_STORAGE = 'ksa_erp_goods_in_transit_v1';
const PO_STORAGE = 'ksa_erp_purchase_orders_v1';
const WH_STORAGE = 'ksa_erp_warehouses_v1';
const SUPPLIER_STORAGE = 'ksa_erp_suppliers_v1';
const STATUSES: GITStatus[] = ['Order Confirmed', 'Loaded', 'In Transit', 'Arrived', 'Cancelled'];
// POs a shipment can be tracked against — approved, or already partially received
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

function composeAddress(s: any): string {
  const parts = [
    [s.bldgNo, s.street].filter(Boolean).join(' '),
    s.district, s.city, s.region, s.postal,
  ].filter((p: string) => p && p.trim());
  return parts.join(', ');
}
function loadSupplierRefs(): SupplierRef[] {
  try {
    const raw = localStorage.getItem(SUPPLIER_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.map((s: any) => ({
          id: s.id, nameEn: s.nameEn, vendorGroup: s.vendorGroup || '', vat: s.vat, cr: s.cr,
          address: composeAddress(s),
          contacts: Array.isArray(s.contacts) ? s.contacts : [],
        }));
      }
    }
  } catch {}
  return [];
}
function supplierPrimaryContact(s: SupplierRef): { name: string; phone: string; email: string } {
  const primary = s.contacts.find(c => c.primary) || s.contacts[0];
  return { name: primary?.name || '', phone: primary?.phone || '', email: primary?.email || '' };
}

function loadGITs(): GoodsInTransit[] {
  try {
    const d = localStorage.getItem(GIT_STORAGE);
    if (d) return JSON.parse(d);
  } catch {}
  return [];
}
function saveGITs(list: GoodsInTransit[]) {
  try { localStorage.setItem(GIT_STORAGE, JSON.stringify(list)); } catch {}
}

function uid() { return crypto.randomUUID(); }
function lineUid() { return 'gitln-' + Math.random().toString(36).slice(2, 9); }

function nextGitNumber(list: GoodsInTransit[]) {
  const nums = list.map(g => parseInt(g.gitNumber.replace(/[^0-9]/g, ''), 10)).filter(n => !isNaN(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `GIT-${String(next).padStart(4, '0')}`;
}

/** How much of a specific PO's line is already tracked by other (non-cancelled)
 *  shipments — so an order shipped in several batches, possibly alongside other
 *  orders in the same or different shipments, still shows the right remaining
 *  balance per batch. Matched by line-level order reference, not a shipment header. */
function previouslyTrackedFor(poId: string, itemId: string, excludeId: string | undefined, allGits: GoodsInTransit[]): number {
  return allGits
    .filter(g => g.id !== excludeId && g.status !== 'Cancelled')
    .reduce((sum, g) => sum + g.lines.filter(l => l.poId === poId && l.itemId === itemId).reduce((s, l) => s + (l.inTransitQty || 0), 0), 0);
}

function blankLine(): GITLine {
  return { id: lineUid(), poId: '', poNumber: '', itemId: '', description: '', code: '', unit: '', orderedQty: 0, previouslyTracked: 0, inTransitQty: 0, price: 0, remarks: '' };
}

function blankGIT(list: GoodsInTransit[]): GoodsInTransit {
  return {
    id: uid(),
    gitNumber: nextGitNumber(list),
    status: 'Order Confirmed',
    supplierName: '', supplierId: null, supplierGroup: '', supplierVat: '', supplierCr: '', supplierAddress: '',
    supplierContact: '', supplierPhone: '', supplierEmail: '',
    loadingDate: '', shippedDate: '',
    carrier: '', trackingNo: '',
    expectedArrivalDate: '', actualArrivalDate: '',
    warehouseId: '',
    lines: [],
    notes: '',
  };
}

/* ─── Mapping to/from the shared `purchase_documents` table ─── */
function gitToRow(git: GoodsInTransit, companyId: string): PurchaseDocRow & { company_id: string } {
  return {
    id: git.id,
    company_id: companyId,
    doc_type: 'goods_in_transit',
    doc_number: git.gitNumber,
    status: git.status,
    // No single header PO anymore — each line carries its own order reference
    // (see gitLinePoIds below for the Linked Documents view on the PO page).
    original_id: null, original_number: null,
    secondary_id: null, secondary_number: null,
    supplier_name: git.supplierName,
    supplier_id: git.supplierId || null,
    supplier_group: git.supplierGroup || null,
    supplier_vat: git.supplierVat || null,
    supplier_cr: git.supplierCr || null,
    supplier_address: git.supplierAddress || null,
    supplier_contact: git.supplierContact || null,
    supplier_phone: git.supplierPhone || null,
    supplier_email: git.supplierEmail || null,
    payment_terms: null,
    doc_date: git.loadingDate || git.shippedDate || git.expectedArrivalDate || new Date().toISOString().slice(0, 10),
    due_date: null,
    warehouse_id: git.warehouseId || null,
    buyer_name: null,
    received_by: null,
    delivery_date: null, delivery_address: null, shipping_terms: null, currency: null, exchange_rate: null, reference: null,
    supplier_invoice_no: null, supplier_invoice_date: null,
    order_confirmation_date: null, order_confirmation_ref: null,
    loading_date: git.loadingDate || null,
    shipped_date: git.shippedDate || null,
    carrier: git.carrier || null,
    tracking_no: git.trackingNo || null,
    expected_arrival_date: git.expectedArrivalDate || null,
    actual_arrival_date: git.actualArrivalDate || null,
    lines: git.lines,
    notes: git.notes || null,
    approver_name: null,
    approved_on: null,
    posted_amount: 0,
    created_at: '', updated_at: '',
  };
}

function rowToGit(r: PurchaseDocRow): GoodsInTransit {
  // A shipment saved before the per-line order reference existed carried a single
  // PO at the header (original_id/original_number) and its lines had no poId of
  // their own — backfill each such line from that header value so old shipments
  // keep working under the new per-line model.
  const legacyPoId = r.original_id || '';
  const legacyPoNumber = r.original_number || '';
  const lines = ((r.lines as unknown as GITLine[]) || []).map(l => ({
    ...l,
    poId: l.poId || legacyPoId,
    poNumber: l.poNumber || legacyPoNumber,
  }));
  return {
    id: r.id,
    gitNumber: r.doc_number,
    status: (r.status as GITStatus) || 'Order Confirmed',
    supplierName: r.supplier_name || '',
    supplierId: r.supplier_id || null,
    supplierGroup: r.supplier_group || '',
    supplierVat: r.supplier_vat || '',
    supplierCr: r.supplier_cr || '',
    supplierAddress: r.supplier_address || '',
    supplierContact: r.supplier_contact || '',
    supplierPhone: r.supplier_phone || '',
    supplierEmail: r.supplier_email || '',
    loadingDate: r.loading_date || '',
    shippedDate: r.shipped_date || '',
    carrier: r.carrier || '',
    trackingNo: r.tracking_no || '',
    expectedArrivalDate: r.expected_arrival_date || '',
    actualArrivalDate: r.actual_arrival_date || '',
    warehouseId: r.warehouse_id || '',
    lines,
    notes: r.notes || '',
  };
}

/** Every remaining-balance line of one PO, each tagged with that PO's own
 * reference — used only for the "Create Goods In Transit" deep-link from a
 * specific Purchase Order, as a quick starting point the user can still edit. */
function linesForPO(po: PORef, excludeId: string | undefined, allGits: GoodsInTransit[]): GITLine[] {
  return po.lines.filter(l => l.description.trim()).map(l => {
    const prev = previouslyTrackedFor(po.id, l.itemId, excludeId, allGits);
    const balance = Math.max(0, l.qty - prev);
    return {
      id: lineUid(), poId: po.id, poNumber: po.poNumber, itemId: l.itemId, description: l.description, code: l.code, unit: l.unit,
      orderedQty: l.qty, previouslyTracked: prev, inTransitQty: balance, price: l.price, remarks: '',
    };
  });
}

function lineValue(l: GITLine) { return (l.inTransitQty || 0) * (l.price || 0); }
function gitTotal(lines: GITLine[]) { return lines.reduce((s, l) => s + lineValue(l), 0); }
function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function today() { return new Date().toISOString().slice(0, 10); }

interface Toast { id: number; msg: string; }

/* ═══════════════════════════════════════════════════════════
   GoodsInTransitPage — logistics tracker for shipments between an
   Approved PO and the GRN that eventually receives them. Visibility
   only: never adjusts Stock on Hand.
═══════════════════════════════════════════════════════════ */
export default function GoodsInTransitPage() {
  const { company: activeCompany } = useCompany();
  const companyId = activeCompany?.companyId ?? null;
  const [gits, setGits] = useState<GoodsInTransit[]>(loadGITs);
  const [eligiblePOs, setEligiblePOs] = useState<PORef[]>(loadEligiblePOs);
  const [suppliers, setSuppliers] = useState<SupplierRef[]>(loadSupplierRefs);
  const [warehouses, setWarehouses] = useState<WarehouseRef[]>(loadWarehouseRefs);
  const [company] = useState(() => loadCompanyHeader());
  const [view, setView] = useState<'list' | 'form'>('list');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<GoodsInTransit>(() => blankGIT([]));
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastRef = useRef(0);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const appliedPoParam = useRef(false);

  useEffect(() => {
    setEligiblePOs(loadEligiblePOs());
    setSuppliers(loadSupplierRefs());
    setWarehouses(loadWarehouseRefs());
  }, [view]);

  // Real data lives in `purchase_documents` (doc_type='goods_in_transit'),
  // scoped to the open company. The localStorage copy above is just the first paint / offline fallback.
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const rows = await fetchPurchaseDocuments(companyId, 'goods_in_transit');
      if (!active || rows.length === 0) return;
      const list = rows.map(rowToGit);
      setGits(list);
      saveGITs(list);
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
      ...blankGIT(gits),
      supplierName: po.supplierName, supplierId: po.supplierId, supplierGroup: po.supplierGroup, supplierVat: po.supplierVat,
      supplierCr: po.supplierCr, supplierAddress: po.supplierAddress, supplierContact: po.supplierContact,
      supplierPhone: po.supplierPhone, supplierEmail: po.supplierEmail,
      warehouseId: po.warehouseId || f.warehouseId,
      lines: [...linesForPO(po, undefined, gits), blankLine()],
    }));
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

  function warehouseLabel(id: string) {
    const w = warehouses.find(x => x.id === id);
    return w ? w.nameEn : '—';
  }

  function openNew() {
    setForm({ ...blankGIT(gits), lines: [blankLine()] });
    setEditing(false);
    setView('form');
  }
  function openEdit(g: GoodsInTransit) {
    setForm({ ...g, lines: g.lines.length ? g.lines.map(l => ({ ...l })) : [blankLine()] });
    setEditing(true);
    setView('form');
  }

  /** Picking the supplier determines which open orders are selectable per
   * line below — switching it clears any lines already picked against the
   * previous supplier's orders, since those references would no longer apply. */
  function setSupplier(supplierId: string) {
    const s = suppliers.find(x => x.id === supplierId);
    if (!s) {
      setForm(f => ({ ...f, supplierId: null, supplierName: '', supplierGroup: '', supplierVat: '', supplierCr: '', supplierAddress: '', supplierContact: '', supplierPhone: '', supplierEmail: '', lines: [blankLine()] }));
      return;
    }
    const c = supplierPrimaryContact(s);
    setForm(f => ({
      ...f,
      supplierId: s.id, supplierName: s.nameEn, supplierGroup: s.vendorGroup, supplierVat: s.vat, supplierCr: s.cr,
      supplierAddress: s.address, supplierContact: c.name, supplierPhone: c.phone, supplierEmail: c.email,
      lines: [blankLine()],
    }));
  }

  /** Step 1 of adding a line: pick which open order this item is coming from. */
  function setLineOrder(lineId: string, poNumber: string) {
    const po = eligiblePOs.find(p => p.poNumber === poNumber);
    setForm(f => ({
      ...f,
      lines: f.lines.map(l => l.id === lineId ? {
        ...l, poId: po ? po.id : '', poNumber: po ? po.poNumber : '',
        itemId: '', description: '', code: '', unit: '', orderedQty: 0, previouslyTracked: 0, inTransitQty: 0, price: 0,
      } : l),
    }));
  }
  /** Step 2: pick the item from that order — qty defaults to what's left unshipped on it. */
  function setLineItem(lineId: string, description: string) {
    setForm(f => {
      const current = f.lines.find(l => l.id === lineId);
      const po = eligiblePOs.find(p => p.id === current?.poId);
      const poLine = po?.lines.find(pl => pl.description === description);
      const prev = po && poLine ? previouslyTrackedFor(po.id, poLine.itemId, editing ? f.id : undefined, gits) : 0;
      const balance = poLine ? Math.max(0, poLine.qty - prev) : 0;
      const isLastRow = f.lines[f.lines.length - 1]?.id === lineId;
      const nextLines = f.lines.map(l => l.id === lineId ? {
        ...l,
        itemId: poLine ? poLine.itemId : '',
        description,
        code: poLine ? poLine.code : l.code,
        unit: poLine ? poLine.unit : l.unit,
        orderedQty: poLine ? poLine.qty : 0,
        previouslyTracked: prev,
        inTransitQty: balance,
        price: poLine ? poLine.price : 0,
      } : l);
      // auto-insert a fresh blank row once the last row gets an item, so the grid always has a ready row to type into
      if (poLine && isLastRow) nextLines.push(blankLine());
      return { ...f, lines: nextLines };
    });
  }

  function setLineField(lineId: string, field: 'inTransitQty' | 'remarks', value: number | string) {
    setForm(f => ({ ...f, lines: f.lines.map(l => l.id === lineId ? { ...l, [field]: value } : l) }));
  }
  function removeLine(id: string) {
    setForm(f => {
      const remaining = f.lines.filter(l => l.id !== id);
      return { ...f, lines: remaining.length ? remaining : [blankLine()] };
    });
  }

  function persist(updatedForm: GoodsInTransit) {
    setForm(updatedForm);
    setGits(prev => {
      const updated = prev.some(g => g.id === updatedForm.id) ? prev.map(g => g.id === updatedForm.id ? updatedForm : g) : [...prev, updatedForm];
      saveGITs(updated);
      return updated;
    });
    if (companyId) {
      upsertPurchaseDocument(gitToRow(updatedForm, companyId)).then(err => { if (err) toast('Could not sync shipment to server'); });
    }
  }

  async function saveForm() {
    if (!form.supplierId || !form.lines.some(l => l.itemId)) return;
    const gitNumber = (!editing && companyId && await nextDocumentNumber(companyId, 'goods_in_transit', 'GIT-')) || form.gitNumber;
    persist({ ...form, gitNumber });
    setView('list');
    toast(editing ? 'Shipment updated' : 'Shipment created');
  }

  function advanceTo(status: GITStatus) {
    const updated: GoodsInTransit = { ...form, status };
    if (status === 'Loaded' && !updated.loadingDate) updated.loadingDate = today();
    if (status === 'In Transit' && !updated.shippedDate) updated.shippedDate = today();
    if (status === 'Arrived' && !updated.actualArrivalDate) updated.actualArrivalDate = today();
    persist(updated);
    toast(`Marked as ${status}`);
  }

  function askCancelShipment() { setConfirmCancel(true); }
  function doCancelShipment() {
    persist({ ...form, status: 'Cancelled' });
    setConfirmCancel(false);
    setView('list');
    toast('Shipment cancelled');
  }

  function confirmDelete(id: string) { setConfirmId(id); }
  function doDelete() {
    if (!confirmId) return;
    const deletedId = confirmId;
    setGits(prev => {
      const updated = prev.filter(g => g.id !== deletedId);
      saveGITs(updated);
      return updated;
    });
    setConfirmId(null);
    toast('Shipment deleted');
    deletePurchaseDocument(deletedId);
  }

  /** The distinct orders a shipment's lines reference — usually one, but a
   * shipment can now consolidate several orders from the same supplier. */
  function orderNumbersOf(g: GoodsInTransit): string[] {
    return [...new Set(g.lines.map(l => l.poNumber).filter(Boolean))];
  }

  const filtered = gits.filter(g => {
    const q = search.toLowerCase();
    const orderNos = orderNumbersOf(g);
    const matchQ = !q || g.gitNumber.toLowerCase().includes(q) || g.supplierName.toLowerCase().includes(q) || orderNos.some(n => n.toLowerCase().includes(q));
    const matchS = statusFilter === 'All' || g.status === statusFilter;
    return matchQ && matchS;
  });

  const totalValue = gitTotal(form.lines);
  const formOrderIds = [...new Set(form.lines.map(l => l.poId).filter(Boolean))];
  /** "Create GRN" assumes a shipment belongs to one order — until it's
   * extended for multi-order shipments, only offer it when every line here
   * still traces back to the same single order. */
  const canCreateGrn = form.status === 'Arrived' && formOrderIds.length === 1;

  /* ── List view ── */
  if (view === 'list') {
    return (
      <div className="git-page">
        <div className="git-header">
          <div>
            <div className="git-title">Goods In Transit</div>
            <div className="git-subtitle">البضائع قيد النقل · Track shipments from supplier confirmation to arrival — visibility only, stock moves at GRN</div>
          </div>
          <button className="btn-primary" onClick={openNew}>
            <i className="fa-solid fa-plus" style={{ marginRight: 7 }} />New Shipment
          </button>
        </div>

        <div className="git-toolbar">
          <div className="git-search-wrap">
            <i className="fa-solid fa-magnifying-glass git-search-icon" />
            <input className="git-search" placeholder="Search shipment number, PO number or supplier…" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Dropdown className="git-status-filter" options={['All', ...STATUSES]} value={statusFilter} onChange={setStatusFilter} />
        </div>

        <div className="git-table-wrap">
          <table className="git-table">
            <thead>
              <tr>
                <th>Shipment</th>
                <th>Order(s)</th>
                <th>Supplier</th>
                <th>Carrier / Tracking</th>
                <th>Expected Arrival</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Value</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(g => {
                const orderNos = orderNumbersOf(g);
                const singleOrder = orderNos.length === 1;
                return (
                  <tr key={g.id}>
                    <td className="git-cell-strong">{g.gitNumber}</td>
                    <td>{orderNos.length ? orderNos.join(', ') : '—'}</td>
                    <td>{g.supplierName || '—'}</td>
                    <td>{[g.carrier, g.trackingNo].filter(Boolean).join(' · ') || '—'}</td>
                    <td>{g.expectedArrivalDate || '—'}</td>
                    <td><span className={`git-status-badge git-status-${g.status.toLowerCase().replace(' ', '-')}`}>{g.status}</span></td>
                    <td style={{ textAlign: 'right' }}>{money(gitTotal(g.lines))}</td>
                    <td className="git-row-actions">
                      {g.status === 'Arrived' && singleOrder && (
                        <button className="git-action-btn" onClick={() => navigate(`/grn?git=${g.id}`)} title="Create GRN"><i className="fa-solid fa-dolly" /></button>
                      )}
                      {g.status === 'Arrived' && !singleOrder && (
                        <span className="git-action-btn disabled" title="Multi-order shipments: create a GRN against each order separately for now"><i className="fa-solid fa-dolly" /></span>
                      )}
                      <button className="git-action-btn" onClick={() => openEdit(g)} title="Edit"><i className="fa-solid fa-pen" /></button>
                      <button className="git-action-btn danger" onClick={() => confirmDelete(g.id)} title="Delete"><i className="fa-solid fa-trash" /></button>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr><td colSpan={8} className="git-empty-row">No shipments yet — click "New Shipment"</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {confirmId && (
          <div className="git-confirm-overlay">
            <div className="git-confirm-box">
              <div className="git-confirm-title">Delete Shipment?</div>
              <div className="git-confirm-body">This cannot be undone.</div>
              <div className="git-confirm-actions">
                <button className="btn-ghost" onClick={() => setConfirmId(null)}>Cancel</button>
                <button className="btn-danger" onClick={doDelete}>Delete</button>
              </div>
            </div>
          </div>
        )}

        {toasts.map(t => <div key={t.id} className="git-toast">{t.msg}</div>)}
      </div>
    );
  }

  /* ── Form view ── */
  const nextStage: GITStatus | null =
    form.status === 'Order Confirmed' ? 'Loaded' :
    form.status === 'Loaded' ? 'In Transit' :
    form.status === 'In Transit' ? 'Arrived' : null;

  return (
    <div className="git-page">
    <div className="git-edit-view">
      <div className="git-header">
        <div>
          <div className="git-title">{editing ? `Edit ${form.gitNumber}` : 'New Shipment'}</div>
          <div className="git-subtitle">شحنة قيد النقل · {form.gitNumber}</div>
        </div>
        <div className="git-header-actions">
          <span className={`git-status-badge git-status-${form.status.toLowerCase().replace(' ', '-')}`}>{form.status}</span>
          {canCreateGrn && (
            <button className="git-pill-btn git-pill-outline" onClick={() => navigate(`/grn?git=${form.id}`)}>
              <i className="fa-solid fa-dolly" />Create GRN
            </button>
          )}
          {form.status === 'Arrived' && !canCreateGrn && (
            <span className="git-multi-order-note" title="Receive each order separately for now">
              <i className="fa-solid fa-circle-info" /> Multi-order shipment — create a GRN per order
            </span>
          )}
          {form.status !== 'Cancelled' && (
            <button className="git-pill-btn git-pill-danger" onClick={askCancelShipment}>
              <i className="fa-solid fa-ban" />Cancel Shipment
            </button>
          )}
          <button className="git-link-cancel" onClick={() => setView('list')}>Close</button>
          <button className="git-pill-btn git-pill-outline" onClick={saveForm}>
            <i className="fa-solid fa-floppy-disk" />Save
          </button>
          <button className="git-pill-btn git-pill-outline" onClick={() => window.print()}>
            <i className="fa-solid fa-print" />Print
          </button>
          {nextStage && (
            <button className="git-pill-btn git-pill-confirm" onClick={() => advanceTo(nextStage)}>
              <i className="fa-solid fa-check" />Mark as {nextStage}
            </button>
          )}
        </div>
      </div>

      <div className="git-stage-track">
        {STATUSES.filter(s => s !== 'Cancelled').map((s, idx) => {
          const stageOrder = ['Order Confirmed', 'Loaded', 'In Transit', 'Arrived'];
          const curIdx = stageOrder.indexOf(form.status === 'Cancelled' ? 'Order Confirmed' : form.status);
          const done = idx <= curIdx && form.status !== 'Cancelled';
          const active = idx === curIdx && form.status !== 'Cancelled';
          return (
            <div className="git-stage-step" key={s}>
              <div className={`git-stage-dot${done ? ' done' : ''}${active ? ' active' : ''}`}>{done && idx < curIdx ? <i className="fa-solid fa-check" /> : idx + 1}</div>
              <div className="git-stage-label">{s}</div>
              {idx < stageOrder.length - 1 && <div className={`git-stage-line${idx < curIdx ? ' done' : ''}`} />}
            </div>
          );
        })}
      </div>

      <div className="git-split-layout">
      <div className="git-split-left">
      {/* Supplier details */}
      <div className="minimal-card git-card-colored" style={{ flex: 1 }}>
        <div className="git-card-header">
          <i className="fa-solid fa-truck" />
          <span>Supplier details</span>
          <span className="git-card-header-hint">Every order picked below must be this supplier's</span>
        </div>
        <div className="git-card-body git-inline-rows">
          <div className="git-inline-row">
            <label className="git-inline-label">Supplier</label>
            <div className="git-inline-value">
              <Dropdown
                options={suppliers.map(s => s.nameEn)}
                value={form.supplierName}
                onChange={v => { const s = suppliers.find(x => x.nameEn === v); setSupplier(s ? s.id : ''); }}
                placeholder={suppliers.length ? 'Select supplier' : 'No suppliers set up yet'}
              />
            </div>
          </div>
          <div className="git-inline-row">
            <label className="git-inline-label">VAT No.</label>
            <div className="git-inline-value">
              <input className="line-input" value={form.supplierVat} disabled placeholder="— set on Supplier Master —" />
            </div>
          </div>
          <div className="git-inline-row">
            <label className="git-inline-label">Address</label>
            <div className="git-inline-value">
              <input className="line-input" value={form.supplierAddress} disabled placeholder="— set on Supplier Master —" />
            </div>
          </div>
          <div className="git-inline-row">
            <label className="git-inline-label">Contact person</label>
            <div className="git-inline-value">
              <input className="line-input" value={form.supplierContact} disabled placeholder="— set on Supplier Master —" />
            </div>
          </div>
        </div>
      </div>
      </div>
      <div className="git-split-right">
        {/* Shipment info */}
        <div className="minimal-card git-card-colored" style={{ flex: 1 }}>
          <div className="git-card-header">
            <i className="fa-solid fa-ship" />
            <span>Shipment information</span>
          </div>
          <div className="git-card-body git-inline-rows">
            <div className="git-inline-row">
              <label className="git-inline-label">Shipment no.</label>
              <div className="git-inline-value">
                <input className="line-input" value={form.gitNumber} onChange={e => setForm(f => ({ ...f, gitNumber: e.target.value }))} />
              </div>
            </div>
            <div className="git-inline-row">
              <label className="git-inline-label">Loading date</label>
              <div className="git-inline-value">
                <input className="line-input" type="date" value={form.loadingDate} onChange={e => setForm(f => ({ ...f, loadingDate: e.target.value }))} />
              </div>
            </div>
            <div className="git-inline-row">
              <label className="git-inline-label">Shipped / departed on</label>
              <div className="git-inline-value">
                <input className="line-input" type="date" value={form.shippedDate} onChange={e => setForm(f => ({ ...f, shippedDate: e.target.value }))} />
              </div>
            </div>
            <div className="git-inline-row">
              <label className="git-inline-label">Carrier</label>
              <div className="git-inline-value">
                <input className="line-input" value={form.carrier} onChange={e => setForm(f => ({ ...f, carrier: e.target.value }))} placeholder="Shipping line, trucking co., courier" />
              </div>
            </div>
            <div className="git-inline-row">
              <label className="git-inline-label">Tracking / BL no.</label>
              <div className="git-inline-value">
                <input className="line-input" value={form.trackingNo} onChange={e => setForm(f => ({ ...f, trackingNo: e.target.value }))} />
              </div>
            </div>
            <div className="git-inline-row">
              <label className="git-inline-label">Expected arrival</label>
              <div className="git-inline-value">
                <input className="line-input" type="date" value={form.expectedArrivalDate} onChange={e => setForm(f => ({ ...f, expectedArrivalDate: e.target.value }))} />
              </div>
            </div>
            <div className="git-inline-row">
              <label className="git-inline-label">Actual arrival</label>
              <div className="git-inline-value">
                <input className="line-input" type="date" value={form.actualArrivalDate} onChange={e => setForm(f => ({ ...f, actualArrivalDate: e.target.value }))} />
              </div>
            </div>
            <div className="git-inline-row">
              <label className="git-inline-label">Destination warehouse</label>
              <div className="git-inline-value">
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
        <div className="section-heading">Items in this shipment</div>

        <div className="git-lines-table-wrap">
          <table className="git-lines-table">
            <thead>
              <tr>
                <th style={{ width: 28 }}>#</th>
                <th style={{ width: 110 }}>Order No</th>
                <th style={{ width: 90 }}>Code</th>
                <th>Item</th>
                <th style={{ width: 70 }}>Unit</th>
                <th style={{ width: 80 }}>Ordered</th>
                <th style={{ width: 90 }}>Prev. Tracked</th>
                <th style={{ width: 90 }}>In This Shipment</th>
                <th style={{ width: 80 }}>Balance</th>
                <th style={{ width: 100, textAlign: 'right' }}>Value</th>
                <th>Remarks</th>
                <th style={{ width: 32 }}></th>
              </tr>
            </thead>
            <tbody>
              {form.lines.map((l, idx) => {
                const balance = Math.max(0, l.orderedQty - l.previouslyTracked - (l.inTransitQty || 0));
                const supplierPOs = eligiblePOs.filter(p => p.supplierId === form.supplierId);
                const linePO = eligiblePOs.find(p => p.id === l.poId);
                const itemOptions = linePO
                  ? linePO.lines.filter(pl => pl.description.trim() && !form.lines.some(fl => fl.id !== l.id && fl.poId === linePO.id && fl.itemId === pl.itemId))
                  : [];
                return (
                  <tr key={l.id}>
                    <td className="git-cell-muted">{idx + 1}</td>
                    <td>
                      <Dropdown
                        options={supplierPOs.map(p => p.poNumber)}
                        value={l.poNumber}
                        onChange={v => setLineOrder(l.id, v)}
                        placeholder={form.supplierId ? (supplierPOs.length ? 'Select order' : 'No open orders') : 'Pick supplier first'}
                      />
                    </td>
                    <td className="git-cell-muted">{l.code || '—'}</td>
                    <td>
                      <Dropdown
                        options={itemOptions.map(pl => pl.description)}
                        value={l.description}
                        onChange={v => setLineItem(l.id, v)}
                        placeholder={l.poId ? (itemOptions.length ? 'Select item' : 'No items left on this order') : 'Pick an order first'}
                      />
                    </td>
                    <td className="git-cell-muted">{l.unit || '—'}</td>
                    <td className="git-cell-muted">{l.orderedQty}</td>
                    <td className="git-cell-muted">{l.previouslyTracked}</td>
                    <td><input className="git-mini-input" type="number" min="0" value={l.inTransitQty === 0 ? '' : l.inTransitQty} onChange={e => setLineField(l.id, 'inTransitQty', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                    <td className="git-cell-muted">{balance}</td>
                    <td className="git-cell-strong" style={{ textAlign: 'right' }}>{money(lineValue(l))}</td>
                    <td><input className="git-mini-input" style={{ width: '100%' }} value={l.remarks} onChange={e => setLineField(l.id, 'remarks', e.target.value)} placeholder="Optional" /></td>
                    <td><button className="git-action-btn danger" onClick={() => removeLine(l.id)} title="Remove"><i className="fa-solid fa-xmark" /></button></td>
                  </tr>
                );
              })}
              {form.lines.length === 0 && (
                <tr><td colSpan={12} className="git-empty-row">Pick a supplier above, then add items from their open orders</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="git-two-col">
        {/* Notes */}
        <div className="minimal-card">
          <div className="section-heading">Notes</div>
          <textarea className="git-notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Customs, documentation, special handling, etc." />
        </div>

        {/* Summary */}
        <div className="minimal-card">
          <div className="section-heading">Shipment summary</div>
          <div className="git-totals">
            <div className="git-totals-row git-totals-grand"><span>Total in-transit value</span><span>{money(totalValue)}</span></div>
          </div>
          <div className="git-not-stock-note">
            <i className="fa-solid fa-circle-info" />
            <span>This value does not appear in Stock on Hand until a GRN is raised against it.</span>
          </div>
        </div>
      </div>
    </div>

    {/* ── Print view — shown only when printing (see @media print), built from the live form ── */}
    <div className="gitprint-page">
      <div className="gitprint-header">
        <div className="gitprint-company">
          <h1>{company.nameEn || 'Your Company Name'}</h1>
          {company.address && <p>{company.address}</p>}
          <p>{[company.phone && `Phone: ${company.phone}`, company.email && `Email: ${company.email}`].filter(Boolean).join(' | ')}</p>
          {company.vat && <p className="gitprint-vat">VAT No: {company.vat}</p>}
        </div>
        <div className="gitprint-doctitle">
          <h2>Goods In Transit</h2>
          <div className="gitprint-ponumber">{form.gitNumber}</div>
          <div className="gitprint-status-badge">{form.status.toUpperCase()}</div>
        </div>
      </div>

      <div className="gitprint-info-grid">
        <div className="gitprint-info-box gitprint-supplier-box">
          <div className="gitprint-box-header"><i className="fa-solid fa-truck" /> Supplier Details</div>
          <div className="gitprint-box-body">
            <div className="gitprint-info-row"><span className="gitprint-label">Supplier:</span><span className="gitprint-value">{form.supplierName || '—'}</span></div>
            <div className="gitprint-info-row"><span className="gitprint-label">VAT No:</span><span className="gitprint-value">{form.supplierVat || '—'}</span></div>
            <div className="gitprint-info-row"><span className="gitprint-label">Address:</span><span className="gitprint-value">{form.supplierAddress || '—'}</span></div>
          </div>
        </div>

        <div className="gitprint-info-box gitprint-poinfo-box">
          <div className="gitprint-box-header"><i className="fa-solid fa-file-lines" /> Shipment Information</div>
          <div className="gitprint-box-body">
            <div className="gitprint-info-row"><span className="gitprint-label">Shipment No:</span><span className="gitprint-value">{form.gitNumber}</span></div>
            <div className="gitprint-info-row"><span className="gitprint-label">Order(s):</span><span className="gitprint-value">{[...new Set(form.lines.map(l => l.poNumber).filter(Boolean))].join(', ') || '—'}</span></div>
          </div>
        </div>

        <div className="gitprint-info-box gitprint-delivery-box">
          <div className="gitprint-box-header"><i className="fa-solid fa-gear" /> Transit</div>
          <div className="gitprint-box-body">
            <div className="gitprint-info-row"><span className="gitprint-label">Carrier:</span><span className="gitprint-value">{form.carrier || '—'}</span></div>
            <div className="gitprint-info-row"><span className="gitprint-label">Tracking/BL No:</span><span className="gitprint-value">{form.trackingNo || '—'}</span></div>
            <div className="gitprint-info-row"><span className="gitprint-label">Expected Arrival:</span><span className="gitprint-value">{form.expectedArrivalDate || '—'}</span></div>
            <div className="gitprint-info-row"><span className="gitprint-label">Destination:</span><span className="gitprint-value">{warehouseLabel(form.warehouseId)}</span></div>
          </div>
        </div>
      </div>

      <div className="gitprint-items-section">
        <div className="gitprint-section-title"><i className="fa-solid fa-box" /> Items In This Shipment</div>
        <table className="gitprint-table">
          <colgroup>
            <col style={{ width: '4%' }} /><col style={{ width: '9%' }} /><col style={{ width: '9%' }} /><col style={{ width: '22%' }} />
            <col style={{ width: '6%' }} /><col style={{ width: '8%' }} /><col style={{ width: '10%' }} />
            <col style={{ width: '9%' }} /><col style={{ width: '9%' }} /><col style={{ width: '14%' }} />
          </colgroup>
          <thead>
            <tr>
              <th className="gitprint-center">#</th>
              <th>Order No</th>
              <th>Code</th>
              <th>Description</th>
              <th className="gitprint-center">Unit</th>
              <th className="gitprint-num">Ordered</th>
              <th className="gitprint-num">Prev. Tracked</th>
              <th className="gitprint-num">This Shipment</th>
              <th className="gitprint-num">Value</th>
              <th>Remarks</th>
            </tr>
          </thead>
          <tbody>
            {form.lines.filter(l => l.description.trim()).map((l, idx) => (
              <tr key={l.id}>
                <td className="gitprint-center">{idx + 1}</td>
                <td>{l.poNumber || '—'}</td>
                <td>{l.code || '—'}</td>
                <td className="gitprint-desc">{l.description}</td>
                <td className="gitprint-center">{l.unit || '—'}</td>
                <td className="gitprint-num">{l.orderedQty}</td>
                <td className="gitprint-num">{l.previouslyTracked}</td>
                <td className="gitprint-num">{l.inTransitQty}</td>
                <td className="gitprint-num">{money(lineValue(l))}</td>
                <td>{l.remarks || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="gitprint-bottom-grid">
        <div className="gitprint-notes-box">
          <div className="gitprint-box-header"><i className="fa-solid fa-circle-info" /> Notes</div>
          <div className="gitprint-box-body">{form.notes || '—'}</div>
        </div>
        <div className="gitprint-summary-box">
          <div className="gitprint-box-header"><i className="fa-solid fa-calculator" /> Shipment Summary</div>
          <div className="gitprint-box-body">
            <div className="gitprint-summary-row gitprint-total"><span>Total In-Transit Value:</span><span>{money(totalValue)}</span></div>
          </div>
        </div>
      </div>

      <div className="gitprint-footer">
        <span>This document tracks a shipment in transit against the referenced purchase order. It is not a goods receipt.</span>
        <span>Printed on: {new Date().toLocaleDateString('en-GB')}</span>
      </div>
    </div>

      {confirmCancel && (
        <div className="git-confirm-overlay">
          <div className="git-confirm-box">
            <div className="git-confirm-title">Cancel this shipment?</div>
            <div className="git-confirm-body">These quantities will no longer count as in transit against the PO. This cannot be undone.</div>
            <div className="git-confirm-actions">
              <button className="btn-ghost" onClick={() => setConfirmCancel(false)}>Keep it</button>
              <button className="btn-danger" onClick={doCancelShipment}>Cancel Shipment</button>
            </div>
          </div>
        </div>
      )}

      {toasts.map(t => <div key={t.id} className="git-toast">{t.msg}</div>)}
    </div>
  );
}
