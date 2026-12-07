import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import './PurchaseOrderPage.css';
import '../shared/printDocument.css';
import './PurchaseOrderPrint.css';
import Dropdown from '../components/Dropdown';
import SearchableDropdown from '../components/SearchableDropdown';
import { loadCompanyHeader, loadApprovalRulesCache } from '../company/CompanyProfilePage';
import { useCompany } from '../company/CompanyContext';
import { useAuth } from '../auth/AuthProvider';
import { resolvePreparedBy, printDateToday } from '../shared/printHelpers';
import { fetchPurchaseDocuments, upsertPurchaseDocument, deletePurchaseDocument, type PurchaseDocRow } from '../lib/purchaseDocuments';
import { nextDocumentNumber } from '../lib/numbering';
import ItemHistoryPopup from '../components/ItemHistoryPopup';

/* ─── Types ─── */
interface POLine {
  id: string;
  itemId: string;
  description: string;
  code: string;
  unit: string;
  qty: number;
  price: number;
  discPct: number;
  vatPct: number;
  /** Supplier-confirmed expected delivery date for this specific line — only
   * meaningful once the PO's pricing stage is 'Confirmed' (see pricingStageOf).
   * Replaces the old single document-level ETA field. */
  eta: string;
}

type POStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Rejected' | 'Received' | 'Cancelled';

interface PurchaseOrder {
  id: string;
  poNumber: string;
  status: POStatus;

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

  /* PO info */
  poDate: string;
  warehouseId: string;
  buyerName: string;

  /* Delivery & terms */
  deliveryDate: string;
  deliveryAddress: string;
  shippingTerms: string;
  currency: string;
  /** USD→SAR (or <currency>→SAR) rate entered once the supplier confirms the
   * order; 0 means not yet set. Used to show a SAR-equivalent total and to
   * carry a SAR value through to the Purchase Invoice for the same order. */
  exchangeRate: number;
  reference: string;
  /** Supplier's confirmation reference/date for a foreign-currency PO's pricing
   * stage (see pricingStageOf) — reuses the shared table's order_confirmation_*
   * columns, which until now only Goods In Transit wrote to (on its own rows).
   * Each line's own ETA lives on the line itself (POLine.eta) instead of one
   * document-level date. */
  supplierConfirmationRef: string;
  supplierConfirmationDate: string;

  lines: POLine[];
  notes: string;

  /* Approval */
  approverName: string;
  approvedOn: string;
}

/* ─── Shared-store reference data this module reads (read-only) ─── */
interface StockItemRef { id: string; nameEn: string; skuCode: string; baseUom: string; wholesaleRate: number; stdCost: number; vatRate: number; stockQty: number; }
interface WarehouseRef { id: string; code: string; nameEn: string; active: boolean; city?: string; address?: string; }

const PO_STORAGE = 'ksa_erp_purchase_orders_v1';
const ITEM_STORAGE = 'tallyprime_ksa_stock_items_v2';
const WH_STORAGE = 'ksa_erp_warehouses_v1';
const SUPPLIER_STORAGE = 'ksa_erp_suppliers_v1';
const DEFAULT_VAT = 15;
const STATUSES: POStatus[] = ['Draft', 'Pending Approval', 'Approved', 'Rejected', 'Received', 'Cancelled'];

function loadStockItemRefs(): StockItemRef[] {
  try {
    const raw = localStorage.getItem(ITEM_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.filter((it: any) => it.active !== false).map((it: any) => ({
          id: it.id, nameEn: it.nameEn, skuCode: it.skuCode,
          baseUom: it.baseUom, wholesaleRate: it.wholesaleRate || 0, stdCost: it.stdCost || 0,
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

/** The up-to-3-name approver pool from Company Profile's Approvals tab, for the PO's Approver dropdown. */
function loadApproverNames(): string[] {
  return loadApprovalRulesCache().approvers;
}

/** The approver assigned to Purchase Order in Company Profile's Approvals tab, if any. */
function loadDefaultPOApprover(): string {
  return loadApprovalRulesCache().byPurchaseOrder;
}

/* ─── Suppliers — read from Supplier Master's own storage, so the PO's
   supplier picker is the real master list, not a separate directory ─── */
interface SupplierRef {
  id: string; nameEn: string; vendorGroup: string; vat: string; cr: string; address: string; priceList: string; country: string;
  city?: string;
  supplierType?: 'Local' | 'Import';
  contacts: { name: string; phone: string; email: string; primary: boolean }[];
}
/** An Import supplier — every line locks at 0% VAT (import VAT is
 * self-assessed separately, not charged on the purchase document). Falls
 * back to the old country-based guess for a supplier saved before the
 * Supplier Type field existed. */
function isForeignSupplierRef(s: SupplierRef | undefined): boolean {
  if (!s) return false;
  if (s.supplierType) return s.supplierType === 'Import';
  return s.country.trim() !== '' && s.country.trim().toLowerCase() !== 'saudi arabia';
}

/** Only a foreign-currency PO goes through the Unpriced → Supplier Confirmed
 * staging workflow; a local SAR order is priced immediately as before. */
function isForeignCurrencyPO(po: { currency: string }): boolean {
  return (po.currency || 'SAR') !== 'SAR';
}
/** 'Unpriced' until the supplier's price/ETA confirmation is recorded; a
 * local-currency PO is always treated as already Confirmed. */
function pricingStageOf(po: PurchaseOrder): 'Unpriced' | 'Confirmed' {
  if (!isForeignCurrencyPO(po)) return 'Confirmed';
  return po.supplierConfirmationDate ? 'Confirmed' : 'Unpriced';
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
          address: composeAddress(s), priceList: s.priceList, country: s.country || 'Saudi Arabia',
          city: s.city || '',
          supplierType: s.supplierType,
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

/* ─── Pending draft — when the user adds a new supplier or stock item from
   this screen, we save the in-progress PO here, navigate to the real master
   to fill in full details, and resume + auto-fill when we come back. ─── */
interface PendingDraft {
  order: PurchaseOrder;
  wasEditing: boolean;
  pendingKind: 'supplier' | 'item';
  pendingName: string;
  pendingLineId?: string;
}
const DRAFT_STORAGE = 'ksa_erp_po_pending_draft_v1';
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

function loadPOs(): PurchaseOrder[] {
  try {
    const d = localStorage.getItem(PO_STORAGE);
    if (d) return JSON.parse(d);
  } catch {}
  return [];
}

function savePOs(list: PurchaseOrder[]) {
  try { localStorage.setItem(PO_STORAGE, JSON.stringify(list)); } catch {}
}

/* ─── Linked documents (GRNs, Goods In Transit shipments, and Purchase Invoices raised against this PO) ─── */
const GRN_STORAGE = 'ksa_erp_grns_v1';
const PI_STORAGE = 'ksa_erp_purchase_invoices_v1';
const GIT_STORAGE = 'ksa_erp_goods_in_transit_v1';
interface LinkedDoc { id: string; number: string; date: string; status: string; }

function loadLinkedGRNs(poId: string): LinkedDoc[] {
  try {
    const raw = localStorage.getItem(GRN_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.filter((g: any) => g.poId === poId)
          .map((g: any) => ({ id: g.id, number: g.grnNumber, date: g.grnDate, status: g.status }));
      }
    }
  } catch {}
  return [];
}
function loadLinkedShipments(poId: string): LinkedDoc[] {
  try {
    const raw = localStorage.getItem(GIT_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        // A shipment can now consolidate several orders, so the order reference
        // lives per line (g.lines[].poId) rather than on the shipment itself —
        // fall back to the old header-level g.poId for shipments saved before that.
        return data.filter((g: any) => g.poId === poId || (Array.isArray(g.lines) && g.lines.some((l: any) => l.poId === poId)))
          .map((g: any) => ({ id: g.id, number: g.gitNumber, date: g.expectedArrivalDate || g.loadingDate, status: g.status }));
      }
    }
  } catch {}
  return [];
}
function loadLinkedInvoices(poId: string): LinkedDoc[] {
  try {
    const raw = localStorage.getItem(PI_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.filter((p: any) => p.poId === poId)
          .map((p: any) => ({ id: p.id, number: p.invoiceNumber, date: p.invoiceDate, status: p.status }));
      }
    }
  } catch {}
  return [];
}

function uid() { return crypto.randomUUID(); }
function lineUid() { return 'ln-' + Math.random().toString(36).slice(2, 9); }

function blankLine(): POLine {
  return { id: lineUid(), itemId: '', description: '', code: '', unit: '', qty: 0, price: 0, discPct: 0, vatPct: 0, eta: '' };
}

function nextPoNumber(list: PurchaseOrder[]) {
  const nums = list.map(p => parseInt(p.poNumber.replace(/[^0-9]/g, ''), 10)).filter(n => !isNaN(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `PO-${String(next).padStart(4, '0')}`;
}

function blankPO(list: PurchaseOrder[]): PurchaseOrder {
  return {
    id: uid(),
    poNumber: nextPoNumber(list),
    status: 'Draft',
    supplierName: '', supplierId: null, supplierGroup: '', supplierVat: '', supplierCr: '', supplierAddress: '',
    supplierContact: '', supplierPhone: '', supplierEmail: '',
    paymentTerms: loadDefaultPaymentTerms(),
    poDate: new Date().toISOString().slice(0, 10),
    warehouseId: '',
    buyerName: '',
    deliveryDate: '', deliveryAddress: '', shippingTerms: '',
    currency: 'SAR', exchangeRate: 0, reference: '',
    supplierConfirmationRef: '', supplierConfirmationDate: '',
    lines: [blankLine()],
    notes: '',
    approverName: loadDefaultPOApprover(),
    approvedOn: '',
  };
}

/* ─── Mapping to/from the shared `purchase_documents` table ─── */
function poToRow(po: PurchaseOrder, companyId: string): PurchaseDocRow & { company_id: string } {
  return {
    id: po.id,
    company_id: companyId,
    doc_type: 'purchase_order',
    doc_number: po.poNumber,
    status: po.status,
    original_id: null, original_number: null,
    secondary_id: null, secondary_number: null,
    supplier_name: po.supplierName,
    supplier_id: po.supplierId || null,
    supplier_group: po.supplierGroup || null,
    supplier_vat: po.supplierVat || null,
    supplier_cr: po.supplierCr || null,
    supplier_address: po.supplierAddress || null,
    supplier_contact: po.supplierContact || null,
    supplier_phone: po.supplierPhone || null,
    supplier_email: po.supplierEmail || null,
    payment_terms: po.paymentTerms || null,
    doc_date: po.poDate,
    due_date: null,
    warehouse_id: po.warehouseId || null,
    buyer_name: po.buyerName || null,
    received_by: null,
    delivery_date: po.deliveryDate || null,
    delivery_address: po.deliveryAddress || null,
    shipping_terms: po.shippingTerms || null,
    currency: po.currency || null,
    exchange_rate: po.exchangeRate || null,
    reference: po.reference || null,
    supplier_invoice_no: null,
    supplier_invoice_date: null,
    order_confirmation_date: po.supplierConfirmationDate || null, order_confirmation_ref: po.supplierConfirmationRef || null,
    loading_date: null, shipped_date: null, carrier: null, tracking_no: null,
    expected_arrival_date: null, actual_arrival_date: null,
    lines: po.lines,
    notes: po.notes || null,
    approver_name: po.approverName || null,
    approved_on: po.approvedOn || null,
    posted_amount: 0,
    created_at: '', updated_at: '',
  };
}

function rowToPo(r: PurchaseDocRow): PurchaseOrder {
  const po: PurchaseOrder = {
    id: r.id,
    poNumber: r.doc_number,
    status: (r.status as POStatus) || 'Draft',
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
    poDate: r.doc_date,
    warehouseId: r.warehouse_id || '',
    buyerName: r.buyer_name || '',
    deliveryDate: r.delivery_date || '',
    deliveryAddress: r.delivery_address || '',
    shippingTerms: r.shipping_terms || '',
    currency: r.currency || 'SAR',
    exchangeRate: r.exchange_rate ?? 0,
    reference: r.reference || '',
    supplierConfirmationRef: r.order_confirmation_ref || '',
    supplierConfirmationDate: r.order_confirmation_date || '',
    lines: ((r.lines as unknown as POLine[]) || []).map(l => ({ ...l, eta: l.eta || '' })),
    notes: r.notes || '',
    approverName: r.approver_name || '',
    approvedOn: r.approved_on || '',
  };
  // Self-heal: an older foreign-currency PO saved before this staging workflow
  // existed already has real prices but no confirmation date recorded — treat
  // it as already Confirmed rather than showing it as freshly Unpriced.
  if (isForeignCurrencyPO(po) && !po.supplierConfirmationDate && po.lines.some(l => (l.price || 0) > 0)) {
    po.supplierConfirmationDate = po.poDate;
  }
  return po;
}

/* ─── Line math ─── */
function lineGross(l: POLine) { return (l.qty || 0) * (l.price || 0); }
function lineTaxable(l: POLine) { return lineGross(l) * (1 - (l.discPct || 0) / 100); }
function lineDiscAmt(l: POLine) { return lineGross(l) * ((l.discPct || 0) / 100); }
function lineVatAmt(l: POLine) { return lineTaxable(l) * ((l.vatPct ?? DEFAULT_VAT) / 100); }
function lineTotal(l: POLine) { return lineTaxable(l) + lineVatAmt(l); }

function poTotals(lines: POLine[]) {
  const subtotal = lines.reduce((s, l) => s + lineGross(l), 0);
  const taxable = lines.reduce((s, l) => s + lineTaxable(l), 0);
  const discount = lines.reduce((s, l) => s + lineDiscAmt(l), 0);
  const vat = lines.reduce((s, l) => s + lineVatAmt(l), 0);
  return { subtotal, taxable, discount, vat, total: taxable + vat };
}

function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

interface Toast { id: number; msg: string; }

/* ═══════════════════════════════════════════════════════════
   PurchaseOrderPage
═══════════════════════════════════════════════════════════ */
export default function PurchaseOrderPage() {
  const { company: activeCompany } = useCompany();
  const companyId = activeCompany?.companyId ?? null;
  const { session } = useAuth();
  const preparedBy = resolvePreparedBy(session?.user?.email);
  const [orders, setOrders] = useState<PurchaseOrder[]>(loadPOs);
  const [items, setItems] = useState<StockItemRef[]>(loadStockItemRefs);
  const [warehouses, setWarehouses] = useState<WarehouseRef[]>(loadWarehouseRefs);
  const [suppliers, setSuppliers] = useState<SupplierRef[]>(loadSupplierRefs);
  const [approverNames, setApproverNames] = useState<string[]>(loadApproverNames);
  const [company] = useState(() => loadCompanyHeader());
  const [view, setView] = useState<'list' | 'form'>('list');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<PurchaseOrder>(() => blankPO([]));
  const [historyLine, setHistoryLine] = useState<POLine | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastRef = useRef(0);
  const navigate = useNavigate();
  const [linkedGrns, setLinkedGrns] = useState<LinkedDoc[]>([]);
  const [linkedShipments, setLinkedShipments] = useState<LinkedDoc[]>([]);
  const [linkedInvoices, setLinkedInvoices] = useState<LinkedDoc[]>([]);
  const [searchParams, setSearchParams] = useSearchParams();

  /* Opened via the mobile floating "New Purchase Order" button (?new=1). */
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    openNew();
    setSearchParams(params => { params.delete('new'); return params; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    setItems(loadStockItemRefs());
    setWarehouses(loadWarehouseRefs());
    setSuppliers(loadSupplierRefs());
    setApproverNames(loadApproverNames());
  }, [view]);

  useEffect(() => {
    if (view === 'form' && form.id) {
      setLinkedGrns(loadLinkedGRNs(form.id));
      setLinkedShipments(loadLinkedShipments(form.id));
      setLinkedInvoices(loadLinkedInvoices(form.id));
    }
  }, [view, form.id]);

  // Real data lives in `purchase_documents` (doc_type='purchase_order'), scoped
  // to the open company. The localStorage copy above is just the first paint / offline fallback.
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const rows = await fetchPurchaseDocuments(companyId, 'purchase_order');
      if (!active || rows.length === 0) return;
      const list = rows.map(rowToPo);
      setOrders(list);
      savePOs(list);
    })();
    return () => { active = false; };
  }, [companyId]);

  // Resume a draft after creating a new Supplier / Stock Item from this PO
  useEffect(() => {
    const draft = loadPendingDraft();
    if (!draft) return;
    clearPendingDraft();
    const freshItems = loadStockItemRefs();
    const freshSuppliers = loadSupplierRefs();
    setItems(freshItems);
    setWarehouses(loadWarehouseRefs());
    setSuppliers(freshSuppliers);

    let resumed = draft.order;
    if (draft.pendingKind === 'supplier') {
      const match = freshSuppliers.find(s => s.nameEn.trim().toLowerCase() === draft.pendingName.trim().toLowerCase());
      if (match) {
        const c = supplierPrimaryContact(match);
        resumed = {
          ...resumed,
          supplierName: match.nameEn,
          supplierId: match.id,
          supplierGroup: match.vendorGroup,
          supplierVat: match.vat,
          supplierCr: match.cr,
          supplierAddress: match.address,
          supplierContact: c.name,
          supplierPhone: c.phone,
          supplierEmail: c.email,
          paymentTerms: match.priceList || resumed.paymentTerms,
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

  function warehouseAddress(w: WarehouseRef): string {
    return [w.address, w.city].filter(Boolean).join(', ');
  }

  function openNew() {
    setForm(blankPO(orders));
    setEditing(false);
    setView('form');
  }
  function openEdit(po: PurchaseOrder) {
    setForm({ ...po, lines: po.lines.length ? po.lines.map(l => ({ ...l })) : [blankLine()] });
    setEditing(true);
    setView('form');
  }

  function removeLine(id: string) {
    setForm(f => {
      const remaining = f.lines.filter(l => l.id !== id);
      // always leave at least one row so the table never disappears entirely
      return { ...f, lines: remaining.length ? remaining : [blankLine()] };
    });
  }
  function setLineItem(lineId: string, description: string) {
    const item = items.find(i => i.nameEn === description);
    // A foreign supplier (no KSA VAT registration) charges no VAT — default new lines to 0% instead of the item's own rate.
    const foreignSupplier = isForeignSupplierRef(suppliers.find(s => s.id === form.supplierId));
    setForm(f => {
      const isLastRow = f.lines[f.lines.length - 1]?.id === lineId;
      const nextLines = f.lines.map(l => l.id === lineId ? {
        ...l,
        itemId: item ? item.id : '',
        description,
        code: item ? item.skuCode : l.code,
        unit: item ? item.baseUom : l.unit,
        price: item ? (item.wholesaleRate || item.stdCost || l.price) : l.price,
        // VAT comes from the Stock Item Master's own rate; with no item selected, leave it blank (0 is just "not set" here)
        vatPct: item ? (foreignSupplier ? 0 : item.vatRate) : 0,
      } : l);
      // auto-insert a fresh blank row once the last row gets an item, so the grid always has a ready row to type into
      if (item && isLastRow) nextLines.push(blankLine());
      return { ...f, lines: nextLines };
    });
  }
  function setLineField(lineId: string, field: 'qty' | 'price' | 'discPct' | 'vatPct', value: number) {
    setForm(f => ({ ...f, lines: f.lines.map(l => l.id === lineId ? { ...l, [field]: value } : l) }));
  }
  function setLineEta(lineId: string, value: string) {
    setForm(f => ({ ...f, lines: f.lines.map(l => l.id === lineId ? { ...l, eta: value } : l) }));
  }

  function submitForApproval() {
    setForm(f => ({ ...f, status: 'Pending Approval' }));
  }
  async function syncPO(po: PurchaseOrder) {
    if (!companyId) return;
    const err = await upsertPurchaseDocument(poToRow(po, companyId));
    if (err) toast('Could not sync purchase order to server');
  }

  // Fixed: this used to only update the open form and never persist the
  // approval to `orders`/localStorage — now it does, same as every other
  // status-change function here, so the DB sync below has something to send.
  function setApproval(status: 'Approved' | 'Rejected') {
    const updatedForm: PurchaseOrder = { ...form, status, approvedOn: new Date().toISOString().slice(0, 10) };
    setForm(updatedForm);
    setOrders(prev => {
      const updated = prev.some(p => p.id === updatedForm.id) ? prev.map(p => p.id === updatedForm.id ? updatedForm : p) : [...prev, updatedForm];
      savePOs(updated);
      return updated;
    });
    syncPO(updatedForm);
  }

  async function saveForm() {
    if (!form.supplierName.trim()) return;
    const poNumber = (!editing && companyId && await nextDocumentNumber(companyId, 'purchase_order', 'PO-')) || form.poNumber;
    const finalForm: PurchaseOrder = { ...form, poNumber };
    setOrders(prev => {
      const updated = editing ? prev.map(p => p.id === finalForm.id ? finalForm : p) : [...prev, finalForm];
      savePOs(updated);
      return updated;
    });
    setView('list');
    toast(editing ? 'Purchase order updated' : 'Purchase order created');
    syncPO(finalForm);
  }

  async function confirmPO() {
    if (!form.supplierName.trim()) return;
    const poNumber = (!editing && companyId && await nextDocumentNumber(companyId, 'purchase_order', 'PO-')) || form.poNumber;
    const updatedForm: PurchaseOrder = { ...form, poNumber, status: 'Pending Approval' };
    setForm(updatedForm);
    setOrders(prev => {
      const updated = editing ? prev.map(p => p.id === updatedForm.id ? updatedForm : p) : [...prev, updatedForm];
      savePOs(updated);
      return updated;
    });
    setView('list');
    toast('Purchase order confirmed and sent for approval');
    syncPO(updatedForm);
  }

  function confirmDelete(id: string) { setConfirmId(id); }
  function doDelete() {
    if (!confirmId) return;
    const deletedId = confirmId;
    setOrders(prev => {
      const updated = prev.filter(p => p.id !== deletedId);
      savePOs(updated);
      return updated;
    });
    setConfirmId(null);
    toast('Purchase order deleted');
    deletePurchaseDocument(deletedId);
  }

  const filtered = orders.filter(p => {
    const q = search.toLowerCase();
    const matchQ = !q || p.poNumber.toLowerCase().includes(q) || p.supplierName.toLowerCase().includes(q);
    const matchS = statusFilter === 'All' || p.status === statusFilter;
    return matchQ && matchS;
  });

  const totals = poTotals(form.lines);
  const isImportSupplierSelected = isForeignSupplierRef(suppliers.find(s => s.id === form.supplierId));
  const stage = pricingStageOf(form);
  const priceLocked = isForeignCurrencyPO(form) && stage === 'Unpriced';

  /* ── List view ── */
  if (view === 'list') {
    return (
      <div className="po-page">
        <div className="po-header">
          <div>
            <div className="po-title">Purchase Orders</div>
            <div className="po-subtitle">أوامر الشراء · Issue and track purchase orders to suppliers</div>
          </div>
          <button className="btn-primary" onClick={openNew}>
            <i className="fa-solid fa-plus" style={{ marginRight: 7 }} />New Purchase Order
          </button>
        </div>

        <div className="po-toolbar">
          <div className="po-search-wrap">
            <i className="fa-solid fa-magnifying-glass po-search-icon" />
            <input className="po-search" placeholder="Search PO number or supplier…" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Dropdown className="po-status-filter" options={['All', ...STATUSES]} value={statusFilter} onChange={setStatusFilter} />
        </div>

        <div className="po-table-wrap">
          <table className="po-table">
            <thead>
              <tr>
                <th>PO Number</th>
                <th>Supplier</th>
                <th>PO Date</th>
                <th>Warehouse</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Total</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(p => {
                const t = poTotals(p.lines);
                return (
                  <tr key={p.id}>
                    <td className="po-cell-strong">{p.poNumber}</td>
                    <td>{p.supplierName || '—'}</td>
                    <td>{p.poDate}</td>
                    <td>{warehouseLabel(p.warehouseId)}</td>
                    <td><span className={`po-status-badge po-status-${p.status.toLowerCase().replace(' ', '-')}`}>{p.status}</span></td>
                    <td style={{ textAlign: 'right' }}>
                      {p.currency || 'SAR'} {money(t.total)}
                      {isForeignCurrencyPO(p) && pricingStageOf(p) === 'Unpriced' && (
                        <span className="po-unpriced-chip">Unpriced</span>
                      )}
                    </td>
                    <td className="po-row-actions">
                      {(p.status === 'Approved' || p.status === 'Received') && (
                        <>
                          <button className="po-action-btn" onClick={() => navigate(`/goods-in-transit?po=${p.id}`)} title="Create Goods In Transit"><i className="fa-solid fa-ship" /></button>
                          <button className="po-action-btn" onClick={() => navigate(`/grn?po=${p.id}`)} title="Create GRN"><i className="fa-solid fa-dolly" /></button>
                          <button className="po-action-btn" onClick={() => navigate(`/purchase-invoice?po=${p.id}`)} title="Create Purchase Invoice"><i className="fa-solid fa-file-invoice-dollar" /></button>
                        </>
                      )}
                      <button className="po-action-btn" onClick={() => openEdit(p)} title="Edit"><i className="fa-solid fa-pen" /></button>
                      <button className="po-action-btn danger" onClick={() => confirmDelete(p.id)} title="Delete"><i className="fa-solid fa-trash" /></button>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr><td colSpan={7} className="po-empty-row">No purchase orders yet — click "New Purchase Order"</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {confirmId && (
          <div className="po-confirm-overlay">
            <div className="po-confirm-box">
              <div className="po-confirm-title">Delete Purchase Order?</div>
              <div className="po-confirm-body">This cannot be undone.</div>
              <div className="po-confirm-actions">
                <button className="btn-ghost" onClick={() => setConfirmId(null)}>Cancel</button>
                <button className="btn-danger" onClick={doDelete}>Delete</button>
              </div>
            </div>
          </div>
        )}

        {toasts.map(t => <div key={t.id} className="po-toast">{t.msg}</div>)}
      </div>
    );
  }

  /* ── Form view ── */
  const approvalStep = form.status === 'Draft' ? 1 : form.status === 'Pending Approval' ? 2 : 3;
  const rejected = form.status === 'Rejected';

  return (
    <div className="po-page">
    <div className="po-edit-view">
      <div className="po-header">
        <div>
          <div className="po-title">{editing ? `Edit ${form.poNumber}` : 'New Purchase Order'}</div>
          <div className="po-subtitle">أمر شراء · {form.poNumber}</div>
        </div>
        <div className="po-header-actions">
          <span className={`po-status-badge po-status-${form.status.toLowerCase().replace(' ', '-')}`}>{form.status}</span>
          {(form.status === 'Approved' || form.status === 'Received') && (
            <>
              <button className="po-pill-btn po-pill-outline" onClick={() => navigate(`/goods-in-transit?po=${form.id}`)}>
                <i className="fa-solid fa-ship" />Create Shipment
              </button>
              <button className="po-pill-btn po-pill-outline" onClick={() => navigate(`/grn?po=${form.id}`)}>
                <i className="fa-solid fa-dolly" />Create GRN
              </button>
              <button className="po-pill-btn po-pill-outline" onClick={() => navigate(`/purchase-invoice?po=${form.id}`)}>
                <i className="fa-solid fa-file-invoice-dollar" />Create Invoice
              </button>
            </>
          )}
          <button className="po-link-cancel" onClick={() => setView('list')}>Cancel</button>
          <button className="po-pill-btn po-pill-outline" onClick={saveForm}>
            <i className="fa-solid fa-floppy-disk" />Draft
          </button>
          <button className="po-pill-btn po-pill-outline" onClick={() => window.print()}>
            <i className="fa-solid fa-print" />Print
          </button>
          <button className="po-pill-btn po-pill-confirm" onClick={confirmPO}>
            <i className="fa-solid fa-check" />Confirm PO
          </button>
        </div>
      </div>

      <div className="po-split-layout">
      <div className="po-split-left">
      {/* Supplier details */}
      <div className="minimal-card po-card-colored" style={{ flex: 1 }}>
        <div className="po-card-header">
          <i className="fa-solid fa-truck" />
          <span>Supplier details</span>
          <span className="po-card-header-hint">Auto-fills from Supplier Master</span>
        </div>
        <div className="po-card-body po-inline-rows">
          <div className="po-inline-row">
            <label className="po-inline-label">Supplier *</label>
            <div className="po-inline-value">
              <SearchableDropdown
                options={suppliers.map(s => s.nameEn)}
                getMeta={opt => {
                  const s = suppliers.find(x => x.nameEn === opt);
                  if (!s) return undefined;
                  const loc = [s.city, s.country].filter(Boolean).join(', ');
                  return {
                    badge: s.supplierType === 'Import' ? 'Import' : (s.vendorGroup || 'Local'),
                    sublabel: [s.vat ? `VAT: ${s.vat}` : '', loc].filter(Boolean).join(' · '),
                  };
                }}
                value={form.supplierName}
                onChange={v => {
                  const match = suppliers.find(s => s.nameEn === v);
                  if (match) {
                    const c = supplierPrimaryContact(match);
                    const foreign = isForeignSupplierRef(match);
                    setForm(f => ({
                      ...f,
                      supplierName: match.nameEn,
                      supplierId: match.id,
                      supplierGroup: match.vendorGroup,
                      supplierVat: match.vat,
                      supplierCr: match.cr,
                      supplierAddress: match.address,
                      supplierContact: c.name,
                      supplierPhone: c.phone,
                      supplierEmail: c.email,
                      paymentTerms: match.priceList || f.paymentTerms,
                      // An Import supplier is usually quoted in USD; a Local one in SAR.
                      // This only sets the default — switch it back manually if a given
                      // Import supplier happens to quote in SAR, or vice versa.
                      currency: foreign ? 'USD' : 'SAR',
                      // A foreign supplier charges no KSA VAT — re-zero any lines already on the PO;
                      // switching back to a local supplier restores each line's own item VAT rate.
                      lines: f.lines.map(l => ({
                        ...l,
                        vatPct: !l.itemId ? l.vatPct : foreign ? 0 : (items.find(i => i.id === l.itemId)?.vatRate ?? l.vatPct),
                      })),
                    }));
                  } else {
                    setForm(f => ({ ...f, supplierName: v, supplierId: null }));
                  }
                }}
                placeholder="Search or add a supplier"
                emptyLabel="No matching supplier"
                onAddNew={v => {
                  savePendingDraft({ order: form, wasEditing: editing, pendingKind: 'supplier', pendingName: v });
                  navigate(`/supplier?quickAdd=${encodeURIComponent(v)}&returnTo=purchase-order`);
                }}
              />
            </div>
          </div>
          <div className="po-inline-row">
            <label className="po-inline-label">Group</label>
            <div className="po-inline-value">
              <input className="line-input" value={form.supplierGroup} disabled placeholder="— set on Supplier Master —" />
            </div>
          </div>
          <div className="po-inline-row">
            <label className="po-inline-label">VAT No.</label>
            <div className="po-inline-value">
              <input className="line-input" value={form.supplierVat} disabled placeholder="— set on Supplier Master —" />
            </div>
          </div>
          <div className="po-inline-row">
            <label className="po-inline-label">Address</label>
            <div className="po-inline-value">
              <input className="line-input" value={form.supplierAddress} disabled placeholder="— set on Supplier Master —" />
            </div>
          </div>
          <div className="po-inline-row">
            <label className="po-inline-label">Contact person</label>
            <div className="po-inline-value">
              <input className="line-input" value={form.supplierContact} onChange={e => setForm(f => ({ ...f, supplierContact: e.target.value }))} />
            </div>
          </div>
          <div className="po-inline-row">
            <label className="po-inline-label">Email</label>
            <div className="po-inline-value">
              <input className="line-input" value={form.supplierEmail} disabled placeholder="— set on Supplier Master —" />
            </div>
          </div>
        </div>
      </div>
      </div>
      <div className="po-split-right">
        {/* PO info + Delivery & terms, merged into one card */}
        <div className="minimal-card po-card-colored" style={{ flex: 1 }}>
          <div className="po-card-header">
            <i className="fa-solid fa-file-lines" />
            <span>PO information &amp; delivery</span>
          </div>
          <div className="po-card-body po-inline-rows">
            <div className="po-inline-row">
              <label className="po-inline-label">PO number</label>
              <div className="po-inline-value">
                <input className="line-input" value={form.poNumber} onChange={e => setForm(f => ({ ...f, poNumber: e.target.value }))} />
              </div>
            </div>
            <div className="po-inline-row">
              <label className="po-inline-label">PO date</label>
              <div className="po-inline-value">
                <input className="line-input" type="date" value={form.poDate} onChange={e => setForm(f => ({ ...f, poDate: e.target.value }))} />
              </div>
            </div>
            <div className="po-inline-row">
              <label className="po-inline-label">Ship to</label>
              <div className="po-inline-value">
                <Dropdown
                  options={warehouses.map(w => w.nameEn)}
                  value={warehouses.find(w => w.id === form.warehouseId)?.nameEn || ''}
                  onChange={v => {
                    const found = warehouses.find(w => w.nameEn === v);
                    setForm(f => ({
                      ...f,
                      warehouseId: found ? found.id : '',
                      deliveryAddress: found ? warehouseAddress(found) : f.deliveryAddress,
                    }));
                  }}
                  placeholder={warehouses.length ? 'Select warehouse' : 'No warehouses set up yet'}
                />
              </div>
            </div>
            <div className="po-inline-row">
              <label className="po-inline-label">Delivery address</label>
              <div className="po-inline-value">
                <input className="line-input" value={form.deliveryAddress} onChange={e => setForm(f => ({ ...f, deliveryAddress: e.target.value }))} placeholder="Street / area, city" />
              </div>
            </div>
            <div className="po-inline-row">
              <label className="po-inline-label">Payment terms</label>
              <div className="po-inline-value">
                <input className="line-input" value={form.paymentTerms} disabled placeholder="— set on Supplier Master —" />
              </div>
            </div>
            <div className="po-inline-row">
              <label className="po-inline-label">Currency</label>
              <div className="po-inline-value">
                <Dropdown options={['SAR', 'USD']} value={form.currency} onChange={v => setForm(f => ({ ...f, currency: v }))} />
              </div>
            </div>
            {form.currency !== 'SAR' && (
              <div className="po-inline-row">
                <label className="po-inline-label">Exchange rate <span className="po-inline-hint">({form.currency} → SAR)</span></label>
                <div className="po-inline-value">
                  <input className="line-input" type="number" min="0" step="0.0001" placeholder="e.g. 3.75"
                    value={form.exchangeRate === 0 ? '' : form.exchangeRate}
                    onChange={e => setForm(f => ({ ...f, exchangeRate: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0 }))} />
                </div>
              </div>
            )}
            {isForeignCurrencyPO(form) && stage === 'Confirmed' && (
              <>
                <div className="po-inline-row">
                  <label className="po-inline-label">Confirm ref</label>
                  <div className="po-inline-value">
                    <input className="line-input" value={form.supplierConfirmationRef} onChange={e => setForm(f => ({ ...f, supplierConfirmationRef: e.target.value }))} placeholder="Supplier quote / PI reference" />
                  </div>
                </div>
                <div className="po-inline-row">
                  <label className="po-inline-label">Confirm date</label>
                  <div className="po-inline-value">
                    <input className="line-input" type="date" value={form.supplierConfirmationDate} onChange={e => setForm(f => ({ ...f, supplierConfirmationDate: e.target.value }))} />
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      </div>

      {isForeignCurrencyPO(form) && (
        <div className="minimal-card">
          <div className="section-heading">Supplier confirmation stage</div>
          <div className="po-stage-toggle">
            <button
              type="button"
              className={`po-pill-btn ${stage === 'Unpriced' ? 'po-pill-confirm' : 'po-pill-outline'}`}
              onClick={() => setForm(f => ({ ...f, supplierConfirmationRef: '', supplierConfirmationDate: '' }))}
            >
              1. Unpriced PO
            </button>
            <button
              type="button"
              className={`po-pill-btn ${stage === 'Confirmed' ? 'po-pill-confirm' : 'po-pill-outline'}`}
              onClick={() => setForm(f => ({ ...f, supplierConfirmationDate: f.supplierConfirmationDate || new Date().toISOString().slice(0, 10) }))}
            >
              2. Supplier Confirmed
            </button>
          </div>
          {stage === 'Unpriced' && (
            <div className="po-stage-hint">Send this PO to the supplier for price &amp; delivery confirmation — price, VAT and line ETA stay locked until confirmed.</div>
          )}
        </div>
      )}

      {/* Line items */}
      <div className="minimal-card">
        <div className="section-heading">
          Line items
          {isImportSupplierSelected && (
            <span className="po-import-vat-note"><i className="fa-solid fa-lock" /> Import supplier — VAT locked at 0%</span>
          )}
        </div>

        <div className="po-lines-table-wrap">
          <table className="po-lines-table">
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
                <th style={{ width: 110 }}>Line ETA</th>
                <th style={{ width: 32 }}></th>
              </tr>
            </thead>
            <tbody>
              {form.lines.map((l, idx) => (
                <tr key={l.id}>
                  <td className="po-cell-muted">{idx + 1}</td>
                  <td className="po-cell-muted">{l.code || '—'}</td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <SearchableDropdown
                          options={items.map(i => i.nameEn)}
                          getMeta={opt => {
                            const it = items.find(x => x.nameEn === opt);
                            if (!it) return undefined;
                            return {
                              badge: it.skuCode,
                              sublabel: `Unit: ${it.baseUom || '—'} · Rate: SAR ${it.stdCost.toFixed(2)} · Stock: ${it.stockQty.toLocaleString()} ${it.baseUom || ''}`.trim(),
                            };
                          }}
                          value={l.description}
                          onChange={v => setLineItem(l.id, v)}
                          placeholder={items.length ? 'Search or add item' : 'No stock items set up yet'}
                          allowFreeText={false}
                          emptyLabel="No matching stock item"
                          onAddNew={v => {
                            savePendingDraft({ order: form, wasEditing: editing, pendingKind: 'item', pendingName: v, pendingLineId: l.id });
                            navigate(`/stockitem?quickAdd=${encodeURIComponent(v)}&returnTo=purchase-order`);
                          }}
                        />
                      </div>
                      {l.itemId && (
                        <button type="button" className="po-action-btn" title="Item history" onClick={() => setHistoryLine(l)}>
                          <i className="fa-solid fa-clock-rotate-left" />
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="po-cell-muted">{l.unit || '—'}</td>
                  <td><input className="po-mini-input" type="number" min="0" value={l.qty === 0 ? '' : l.qty} onChange={e => setLineField(l.id, 'qty', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td><input className="po-mini-input" type="number" min="0" step="0.01" disabled={priceLocked} placeholder={priceLocked ? 'TBD' : undefined} value={l.price === 0 ? '' : l.price} onChange={e => setLineField(l.id, 'price', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td><input className="po-mini-input" type="number" min="0" max="100" step="0.1" value={l.discPct} onChange={e => setLineField(l.id, 'discPct', parseFloat(e.target.value) || 0)} /></td>
                  <td className="po-cell-strong" style={{ textAlign: 'right' }}>{priceLocked ? '—' : money(lineTaxable(l))}</td>
                  <td><input className="po-mini-input" type="number" min="0" max="100" step="0.5" disabled={isImportSupplierSelected || priceLocked} value={!l.itemId ? '' : l.vatPct} onChange={e => setLineField(l.id, 'vatPct', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td className="po-cell-muted" style={{ textAlign: 'right' }}>{priceLocked ? '—' : money(lineVatAmt(l))}</td>
                  <td className="po-cell-strong" style={{ textAlign: 'right' }}>{priceLocked ? '—' : money(lineTotal(l))}</td>
                  <td><input className="po-mini-input" type="date" disabled={priceLocked} value={l.eta} onChange={e => setLineEta(l.id, e.target.value)} /></td>
                  <td><button className="po-action-btn danger" onClick={() => removeLine(l.id)} title="Remove"><i className="fa-solid fa-xmark" /></button></td>
                </tr>
              ))}
              {form.lines.length === 0 && (
                <tr><td colSpan={13} className="po-empty-row">No lines yet</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="po-two-col">
        {/* Notes */}
        <div className="minimal-card">
          <div className="section-heading">Notes</div>
          <textarea className="po-notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Delivery instructions, special terms, etc." />
        </div>

        {/* Summary */}
        <div className="minimal-card">
          <div className="section-heading">Purchase order summary</div>
          <div className="po-totals">
            {priceLocked ? (
              <div className="po-totals-row po-totals-grand"><span>Grand total</span><span>Pending Supplier Confirmation</span></div>
            ) : (
              <>
                <div className="po-totals-row"><span>Subtotal</span><span>{money(totals.subtotal)}</span></div>
                <div className="po-totals-row"><span>Total discount</span><span>{money(totals.discount)}</span></div>
                <div className="po-totals-row"><span>Taxable amount</span><span>{money(totals.taxable)}</span></div>
                <div className="po-totals-row"><span>Total VAT</span><span>{money(totals.vat)}</span></div>
                <div className="po-totals-row po-totals-grand"><span>Grand total</span><span>{form.currency} {money(totals.total)}</span></div>
                {form.currency !== 'SAR' && (
                  <div className="po-totals-row po-totals-sar">
                    <span>≈ SAR equivalent</span>
                    <span>{form.exchangeRate > 0 ? `SAR ${money(totals.total * form.exchangeRate)}` : '— enter exchange rate —'}</span>
                  </div>
                )}
              </>
            )}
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

        <div className="po-approval-track">
          <div className="po-approval-step">
            <div className="po-approval-dot done"><i className="fa-solid fa-check" /></div>
            <div className="po-approval-label">Created</div>
            <div className="po-approval-sub">{form.poDate}</div>
          </div>
          <div className={`po-approval-line${approvalStep >= 2 ? ' done' : ''}`} />
          <div className="po-approval-step">
            <div className={`po-approval-dot${approvalStep >= 2 ? (rejected ? ' rejected' : ' active') : ''}`}>{approvalStep >= 2 ? (rejected ? <i className="fa-solid fa-xmark" /> : '2') : '2'}</div>
            <div className="po-approval-label">Pending approval</div>
            <div className="po-approval-sub">{form.approverName || '—'}</div>
          </div>
          <div className={`po-approval-line${approvalStep >= 3 && !rejected ? ' done' : ''}`} />
          <div className="po-approval-step">
            <div className={`po-approval-dot${approvalStep >= 3 && !rejected ? ' done' : ''}`}>{approvalStep >= 3 && !rejected ? <i className="fa-solid fa-check" /> : '3'}</div>
            <div className="po-approval-label">{rejected ? 'Rejected' : 'Approved'}</div>
            <div className="po-approval-sub">{form.approvedOn || '—'}</div>
          </div>
        </div>

        {form.status === 'Draft' && (
          <div className="po-approval-actions">
            <button className="btn-primary" onClick={submitForApproval}>Submit for Approval</button>
          </div>
        )}
        {form.status === 'Pending Approval' && (
          <div className="po-approval-actions">
            <button className="btn-ghost" onClick={() => setApproval('Rejected')}>Reject</button>
            <button className="btn-primary" onClick={() => setApproval('Approved')}>Approve</button>
          </div>
        )}
      </div>

      {/* Linked documents — GRNs and Purchase Invoices raised against this PO, whichever route was taken */}
      {editing && (
        <div className="minimal-card">
          <div className="section-heading">Linked documents</div>
          <div className="po-linked-docs">
            <div className="po-linked-col">
              <div className="po-linked-col-title"><i className="fa-solid fa-dolly" /> Goods Receipt Notes</div>
              {linkedGrns.length === 0 && <div className="po-linked-empty">None yet</div>}
              {linkedGrns.map(d => (
                <div key={d.id} className="po-linked-row" onClick={() => navigate(`/grn?po=${form.id}`)}>
                  <span className="po-linked-number">{d.number}</span>
                  <span className="po-linked-date">{d.date}</span>
                  <span className={`po-status-badge po-status-${d.status.toLowerCase().replace(' ', '-')}`}>{d.status}</span>
                </div>
              ))}
            </div>
            <div className="po-linked-col">
              <div className="po-linked-col-title"><i className="fa-solid fa-ship" /> Goods In Transit</div>
              {linkedShipments.length === 0 && <div className="po-linked-empty">None yet</div>}
              {linkedShipments.map(d => (
                <div key={d.id} className="po-linked-row" onClick={() => navigate(`/goods-in-transit?po=${form.id}`)}>
                  <span className="po-linked-number">{d.number}</span>
                  <span className="po-linked-date">{d.date}</span>
                  <span className="po-linked-plain-status">{d.status}</span>
                </div>
              ))}
            </div>
            <div className="po-linked-col">
              <div className="po-linked-col-title"><i className="fa-solid fa-file-invoice-dollar" /> Purchase Invoices</div>
              {linkedInvoices.length === 0 && <div className="po-linked-empty">None yet</div>}
              {linkedInvoices.map(d => (
                <div key={d.id} className="po-linked-row" onClick={() => navigate(`/purchase-invoice?po=${form.id}`)}>
                  <span className="po-linked-number">{d.number}</span>
                  <span className="po-linked-date">{d.date}</span>
                  <span className={`po-status-badge po-status-${d.status.toLowerCase().replace(' ', '-')}`}>{d.status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>

    {/* ── Print view — shown only when printing (see @media print), built from the live form ──
         po-print-doc: scopes PurchaseOrderPrint.css overrides to this document only, so the
         "exact match to reference mockup" styling doesn't bleed into GRN/PI/SO/DN/SI/CN, which
         still use the shared printDocument.css look unchanged. ── */}
    <div className="print-doc po-print-doc">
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
          <span className="en-title">Purchase Order</span>
          <span className="title-sep">·</span>
          <span className="ar-title">أمر شراء</span>
        </div>
        {isForeignCurrencyPO(form) && (
          <div className="reg-badges" style={{ justifyContent: 'center', marginTop: 4 }}>
            <div className="reg-badge">{stage === 'Confirmed' ? 'Supplier Confirmed' : 'Unpriced — Request for Quotation'}</div>
          </div>
        )}

        <div className="info-grid">
          <div className="info-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-truck" /> Supplier Details</span><span className="ar">تفاصيل المورد</span></div>
            </div>
            <div className="box-body">
              <div className="info-row"><span className="label">Supplier</span><span className="value">:  {form.supplierName || '—'}</span></div>
              <div className="info-row"><span className="label">Group</span><span className="value">:  {form.supplierGroup || '—'}</span></div>
              <div className="info-row"><span className="label">VAT No</span><span className="value">:  {form.supplierVat || '—'}</span></div>
              <div className="info-row"><span className="label">Address</span><span className="value">:  {form.supplierAddress || '—'}</span></div>
              <div className="info-row"><span className="label">Contact</span><span className="value">:  {form.supplierContact || '—'}</span></div>
              <div className="info-row"><span className="label">Email</span><span className="value">:  {form.supplierEmail || '—'}</span></div>
            </div>
          </div>

          <div className="info-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-file-lines" /> PO &amp; Terms</span><span className="ar">بيانات أمر الشراء</span></div>
            </div>
            <div className="box-body">
              <div className="info-row"><span className="label">PO Number</span><span className="value">:  {form.poNumber}</span></div>
              <div className="info-row"><span className="label">PO Date</span><span className="value">:  {form.poDate}</span></div>
              <div className="info-divider" />
              <div className="info-row"><span className="label">Ship To</span><span className="value">:  {warehouseLabel(form.warehouseId)}</span></div>
              <div className="info-row"><span className="label">Payment Terms</span><span className="value">:  {form.paymentTerms || '—'}</span></div>
              <div className="info-row"><span className="label">Currency</span><span className="value">:  {form.currency}</span></div>
              {form.currency !== 'SAR' && form.exchangeRate > 0 && (
                <div className="info-row"><span className="label">Exchange Rate</span><span className="value">:  1 {form.currency} = SAR {form.exchangeRate}</span></div>
              )}
              {isForeignCurrencyPO(form) && stage === 'Confirmed' && form.supplierConfirmationRef && (
                <div className="info-row"><span className="label">Confirm Ref</span><span className="value">:  {form.supplierConfirmationRef}</span></div>
              )}
              {isForeignCurrencyPO(form) && stage === 'Confirmed' && form.supplierConfirmationDate && (
                <div className="info-row"><span className="label">Confirm Date</span><span className="value">:  {form.supplierConfirmationDate}</span></div>
              )}
            </div>
          </div>
        </div>

        <div className="items-section">
          <table>
            <colgroup>
              <col style={{ width: '4%' }} /><col style={{ width: '9%' }} /><col style={{ width: '22%' }} />
              <col style={{ width: '6%' }} /><col style={{ width: '6%' }} /><col style={{ width: '8%' }} />
              <col style={{ width: '6%' }} /><col style={{ width: '8%' }} /><col style={{ width: '6%' }} />
              <col style={{ width: '8%' }} /><col style={{ width: '9%' }} /><col style={{ width: '8%' }} />
            </colgroup>
            <thead>
              <tr>
                <th>#</th>
                <th>Code</th>
                <th>Description</th>
                <th>Unit</th>
                <th>Qty</th>
                <th>Price</th>
                <th>Disc%</th>
                <th>Taxable</th>
                <th>VAT%</th>
                <th>VAT Amt</th>
                <th>Total</th>
                <th>Line ETA</th>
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
                  <td className="num">{priceLocked ? 'TBD' : money(l.price)}</td>
                  <td className="num">{priceLocked ? '—' : l.discPct}</td>
                  <td className="num">{priceLocked ? '—' : money(lineTaxable(l))}</td>
                  <td className="center">{l.itemId && !priceLocked ? `${l.vatPct}%` : ''}</td>
                  <td className="num">{priceLocked ? '—' : money(lineVatAmt(l))}</td>
                  <td className="num" style={{ fontWeight: 600 }}>{priceLocked ? '—' : money(lineTotal(l))}</td>
                  <td className="center">{l.eta || (priceLocked ? 'TBD' : '—')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bottom-grid">
          <div className="notes-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-circle-info" /> Notes / Instructions</span><span className="ar">ملاحظات / تعليمات</span></div>
            </div>
            <div className="box-body">{form.notes || '—'}</div>
          </div>
          <div className="summary-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-calculator" /> Order Summary</span><span className="ar">ملخص أمر الشراء</span></div>
            </div>
            <div className="box-body">
              {priceLocked ? (
                <div className="summary-row total"><span>PO Total:</span><span>Pending Supplier Confirmation</span></div>
              ) : (
                <>
                  <div className="summary-row"><span>Subtotal:</span><span>{form.currency} {money(totals.subtotal)}</span></div>
                  <div className="summary-row"><span>Discount:</span><span>{form.currency} {money(totals.discount)}</span></div>
                  <div className="summary-row"><span>Taxable Amount:</span><span>{form.currency} {money(totals.taxable)}</span></div>
                  <div className="summary-row"><span>VAT:</span><span>{form.currency} {money(totals.vat)}</span></div>
                  <div className="summary-row total"><span>PO Total:</span><span>{form.currency} {money(totals.total)}</span></div>
                  {form.currency !== 'SAR' && form.exchangeRate > 0 && (
                    <div className="summary-row"><span>≈ SAR Equivalent:</span><span>SAR {money(totals.total * form.exchangeRate)}</span></div>
                  )}
                </>
              )}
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
            <div className="sig-title">Supplier Acknowledgement <span className="sig-ar">(إقرار المورد)</span></div>
            <div className="sig-line">Signature &amp; Date</div>
          </div>
        </div>

        <div className="print-footer">
          <span><i className="fa-solid fa-location-dot" style={{ marginRight: 4 }} />{company.address || '—'}</span>
          <span>Printed on: {printDateToday()}</span>
        </div>
      </div>
    </div>

      {toasts.map(t => <div key={t.id} className="po-toast">{t.msg}</div>)}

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
