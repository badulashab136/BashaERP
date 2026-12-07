import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import './PurchaseInvoicePage.css';
import '../shared/printDocument.css';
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
  /** The unit price originally agreed in the source PO's currency (e.g. USD),
   * frozen at the point this line was pulled in — shown as a reference next
   * to the SAR price above so it can be checked against the supplier's own
   * USD invoice. Never used in any total — every total here stays pure SAR. */
  priceForeign?: number;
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

  /** Carried from the source PO when raised that way — purely a reference
   * for the priceForeign shown per line; every amount in this invoice is
   * SAR regardless of these. 'SAR'/0 for a Direct Invoice. */
  currency: string;
  exchangeRate: number;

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
  currency: string; exchangeRate: number;
  lines: POLineRef[];
}

const PI_STORAGE = 'ksa_erp_purchase_invoices_v1';
const PO_STORAGE = 'ksa_erp_purchase_orders_v1';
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

/* ─── Direct Invoice mode — supplier and stock-item master lookups, shared
   with the same localStorage the Purchase Order page reads, so a Direct
   Invoice's supplier/item pickers are the real masters, not a copy. ─── */
const ITEM_STORAGE = 'tallyprime_ksa_stock_items_v2';
const SUPPLIER_STORAGE = 'ksa_erp_suppliers_v1';
interface StockItemRef { id: string; nameEn: string; skuCode: string; baseUom: string; wholesaleRate: number; stdCost: number; vatRate: number; stockQty: number; }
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
function composeAddress(s: any): string {
  const parts = [[s.bldgNo, s.street].filter(Boolean).join(' '), s.district, s.city, s.region, s.postal].filter((p: string) => p && p.trim());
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
function loadStockItemRefs(): StockItemRef[] {
  try {
    const raw = localStorage.getItem(ITEM_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.filter((it: any) => it.active !== false).map((it: any) => ({
          id: it.id, nameEn: it.nameEn, skuCode: it.skuCode, baseUom: it.baseUom,
          wholesaleRate: it.wholesaleRate || 0, stdCost: it.stdCost || 0,
          vatRate: typeof it.vatRate === 'number' ? it.vatRate : 0,
          stockQty: Array.isArray(it.godowns) ? it.godowns.reduce((s: number, g: any) => s + (Number(g.qty) || 0), 0) : 0,
        }));
      }
    }
  } catch {}
  return [];
}

/* ─── Pending draft — when adding a new supplier or stock item from a Direct
   Invoice, save the in-progress invoice here, navigate to the real master to
   fill in full details, and resume + auto-fill when we come back. ─── */
interface PendingDraft {
  invoice: PurchaseInvoice;
  wasEditing: boolean;
  pendingKind: 'supplier' | 'item';
  pendingName: string;
  pendingLineId?: string;
}
const DRAFT_STORAGE = 'ksa_erp_pi_pending_draft_v1';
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
function blankLine(): PILine { return { id: lineUid(), itemId: '', description: '', code: '', unit: '', qty: 0, price: 0, discPct: 0, vatPct: 0 }; }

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
    currency: 'SAR', exchangeRate: 0,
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
    delivery_date: null, delivery_address: null, shipping_terms: null, currency: pi.currency || null, exchange_rate: pi.exchangeRate || null, reference: null,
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
    currency: r.currency || 'SAR',
    exchangeRate: r.exchange_rate ?? 0,
    lines: (r.lines as unknown as PILine[]) || [],
    notes: r.notes || '',
    approverName: r.approver_name || '',
    approvedOn: r.approved_on || '',
  };
}

function poLineToPI(l: POLineRef, poCurrency: string, poExchangeRate: number): PILine {
  // The PO's price is in poCurrency (e.g. USD) — convert it to a starting SAR
  // price here so this invoice's totals stay pure SAR like every other one;
  // the original figure is kept alongside as priceForeign for reference, and
  // the SAR price can still be adjusted to match what the supplier actually billed.
  const isForeign = poCurrency !== 'SAR' && poCurrency !== '';
  const sarPrice = isForeign && poExchangeRate > 0 ? Math.round(l.price * poExchangeRate * 100) / 100 : l.price;
  return {
    id: lineUid(), itemId: l.itemId, description: l.description, code: l.code, unit: l.unit, qty: l.qty,
    price: sarPrice, discPct: l.discPct || 0, vatPct: l.vatPct ?? 0,
    priceForeign: isForeign ? l.price : undefined,
  };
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
  const { session } = useAuth();
  const preparedBy = resolvePreparedBy(session?.user?.email);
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
  const navigate = useNavigate();
  // 'po' = bill raised against an Approved/Received PO (existing flow, unchanged).
  // 'direct' = Direct Invoice — supplier and line items picked right here, no PO required.
  const [mode, setMode] = useState<'po' | 'direct'>('po');
  const [historyLine, setHistoryLine] = useState<PILine | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierRef[]>(loadSupplierRefs);
  const [items, setItems] = useState<StockItemRef[]>(loadStockItemRefs);
  const [warehouses, setWarehouses] = useState<WarehouseRef[]>(loadWarehouseRefs);

  useEffect(() => {
    setEligiblePOs(loadEligiblePOs());
    setApproverNames(loadApproverNames());
    setSuppliers(loadSupplierRefs());
    setItems(loadStockItemRefs());
    setWarehouses(loadWarehouseRefs());
  }, [view]);

  // Resume a draft after creating a new Supplier / Stock Item from a Direct Invoice
  useEffect(() => {
    const draft = loadPendingDraft();
    if (!draft) return;
    clearPendingDraft();
    const freshSuppliers = loadSupplierRefs();
    const freshItems = loadStockItemRefs();
    setSuppliers(freshSuppliers);
    setItems(freshItems);

    let resumed = draft.invoice;
    if (draft.pendingKind === 'supplier') {
      const match = freshSuppliers.find(s => s.nameEn.trim().toLowerCase() === draft.pendingName.trim().toLowerCase());
      if (match) {
        const c = supplierPrimaryContact(match);
        resumed = {
          ...resumed,
          supplierName: match.nameEn, supplierId: match.id, supplierGroup: match.vendorGroup, supplierVat: match.vat,
          supplierCr: match.cr, supplierAddress: match.address, supplierContact: c.name, supplierPhone: c.phone,
          supplierEmail: c.email, paymentTerms: match.priceList || resumed.paymentTerms,
          dueDate: dueDateFrom(resumed.invoiceDate, match.priceList || resumed.paymentTerms),
        };
      }
    } else if (draft.pendingKind === 'item' && draft.pendingLineId) {
      const match = freshItems.find(i => i.nameEn.trim().toLowerCase() === draft.pendingName.trim().toLowerCase());
      if (match) {
        resumed = {
          ...resumed,
          lines: resumed.lines.map(l => l.id === draft.pendingLineId ? {
            ...l, itemId: match.id, description: match.nameEn, code: match.skuCode, unit: match.baseUom,
            price: match.wholesaleRate || match.stdCost || l.price, vatPct: match.vatRate,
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
        currency: po.currency || 'SAR', exchangeRate: po.exchangeRate || 0,
        lines: po.lines.filter(l => l.description.trim()).map(l => poLineToPI(l, po.currency || 'SAR', po.exchangeRate || 0)),
        dueDate: dueDateFrom(base.invoiceDate, paymentTerms),
      };
    });
    setEditing(false);
    setView('form');
    setSearchParams(params => { params.delete('po'); return params; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  /* Opened via the mobile floating "New Purchase Invoice" button (?new=1). */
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
    setMode('po');
    setView('form');
  }
  function openEdit(p: PurchaseInvoice) {
    setForm({ ...p, lines: p.lines.map(l => ({ ...l })) });
    setEditing(true);
    // A saved invoice with no PO behind it was raised as a Direct Invoice.
    setMode(p.poId ? 'po' : 'direct');
    setView('form');
  }

  /** Switching mode clears whatever supplier/lines came from the other mode —
   *  a Direct Invoice's supplier/items aren't a PO's, and vice versa. */
  function switchMode(next: 'po' | 'direct') {
    if (next === mode) return;
    setMode(next);
    setForm(f => ({
      ...f,
      poId: '', poNumber: '',
      supplierName: '', supplierId: null, supplierGroup: '', supplierVat: '', supplierCr: '', supplierAddress: '',
      supplierContact: '', supplierPhone: '', supplierEmail: '', paymentTerms: '',
      lines: next === 'direct' ? [blankLine()] : [],
    }));
  }

  /** Direct Invoice only — picking a supplier directly (no PO behind it). */
  function selectSupplierDirect(name: string) {
    const match = suppliers.find(s => s.nameEn === name);
    if (!match) {
      setForm(f => ({ ...f, supplierName: name, supplierId: null }));
      return;
    }
    const c = supplierPrimaryContact(match);
    const foreign = isForeignSupplierRef(match);
    setForm(f => {
      const paymentTerms = match.priceList || f.paymentTerms;
      return {
        ...f,
        supplierName: match.nameEn, supplierId: match.id, supplierGroup: match.vendorGroup, supplierVat: match.vat,
        supplierCr: match.cr, supplierAddress: match.address, supplierContact: c.name, supplierPhone: c.phone,
        supplierEmail: c.email, paymentTerms,
        dueDate: dueDateFrom(f.invoiceDate, paymentTerms),
        // A foreign supplier charges no KSA VAT — re-zero any lines already on the invoice;
        // switching back to a local supplier restores each line's own item VAT rate.
        lines: f.lines.map(l => ({
          ...l,
          vatPct: !l.itemId ? l.vatPct : foreign ? 0 : (items.find(i => i.id === l.itemId)?.vatRate ?? l.vatPct),
        })),
      };
    });
  }

  /** Direct Invoice only — picking a stock item directly on a line, with the
   *  same auto-fill + auto-append-blank-row behavior as Purchase Order. */
  function setLineItemDirect(lineId: string, description: string) {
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
        vatPct: item ? (foreignSupplier ? 0 : item.vatRate) : 0,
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
        currency: po.currency || 'SAR', exchangeRate: po.exchangeRate || 0,
        lines: po.lines.filter(l => l.description.trim()).map(l => poLineToPI(l, po.currency || 'SAR', po.exchangeRate || 0)),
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
  const isImportSupplierSelected = isForeignSupplierRef(suppliers.find(s => s.id === form.supplierId));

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

      <div className="pi-mode-toggle">
        <button type="button" className={`pi-mode-btn${mode === 'po' ? ' active' : ''}`} onClick={() => switchMode('po')}>
          <i className="fa-solid fa-file-signature" /> From Purchase Order
        </button>
        <button type="button" className={`pi-mode-btn${mode === 'direct' ? ' active' : ''}`} onClick={() => switchMode('direct')}>
          <i className="fa-solid fa-bolt" /> Direct Invoice (no PO)
        </button>
      </div>

      <div className="pi-split-layout">
      <div className="pi-split-left">
      {/* Supplier details */}
      <div className="minimal-card pi-card-colored" style={{ flex: 1 }}>
        <div className="pi-card-header">
          <i className="fa-solid fa-truck" />
          <span>Supplier details</span>
          <span className="pi-card-header-hint">{mode === 'direct' ? 'Pick or add a supplier directly' : 'Auto-fills from the selected PO'}</span>
        </div>
        <div className="pi-card-body pi-inline-rows">
          <div className="pi-inline-row">
            <label className="pi-inline-label">Supplier</label>
            <div className="pi-inline-value">
              {mode === 'direct' ? (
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
                  onChange={selectSupplierDirect}
                  placeholder="Search or add a supplier"
                  emptyLabel="No matching supplier"
                  onAddNew={v => {
                    savePendingDraft({ invoice: form, wasEditing: editing, pendingKind: 'supplier', pendingName: v });
                    navigate(`/supplier?quickAdd=${encodeURIComponent(v)}&returnTo=purchase-invoice`);
                  }}
                />
              ) : (
                <input className="line-input" value={form.supplierName} disabled placeholder="— pick a PO —" />
              )}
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
            {mode === 'po' && (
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
            )}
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
            <div className="pi-inline-row">
              <label className="pi-inline-label">Warehouse</label>
              <div className="pi-inline-value">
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
            {form.currency !== 'SAR' && (
              <div className="pi-inline-row">
                <label className="pi-inline-label">Order currency <span className="pi-inline-hint">(from PO — reference only, every amount here is SAR)</span></label>
                <div className="pi-inline-value" style={{ display: 'flex', gap: 8 }}>
                  <input className="line-input" value={form.currency} disabled style={{ maxWidth: 80 }} />
                  <input className="line-input" type="number" min="0" step="0.0001" placeholder="Exchange rate"
                    value={form.exchangeRate === 0 ? '' : form.exchangeRate}
                    onChange={e => setForm(f => ({ ...f, exchangeRate: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0 }))} />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      </div>

      {/* Line items */}
      <div className="minimal-card">
        <div className="section-heading">
          Line items
          {isImportSupplierSelected && (
            <span className="pi-import-vat-note"><i className="fa-solid fa-lock" /> Import supplier — VAT locked at 0%</span>
          )}
        </div>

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
                {mode === 'direct' && <th style={{ width: 32 }}></th>}
              </tr>
            </thead>
            <tbody>
              {form.lines.map((l, idx) => (
                <tr key={l.id}>
                  <td className="pi-cell-muted">{idx + 1}</td>
                  <td className="pi-cell-muted">{l.code || '—'}</td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        {mode === 'direct' ? (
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
                            onChange={v => setLineItemDirect(l.id, v)}
                            placeholder={items.length ? 'Search or add item' : 'No stock items set up yet'}
                            allowFreeText={false}
                            emptyLabel="No matching stock item"
                            onAddNew={v => {
                              savePendingDraft({ invoice: form, wasEditing: editing, pendingKind: 'item', pendingName: v, pendingLineId: l.id });
                              navigate(`/stockitem?quickAdd=${encodeURIComponent(v)}&returnTo=purchase-invoice`);
                            }}
                          />
                        ) : (
                          <span className="pi-cell-muted">{l.description}</span>
                        )}
                      </div>
                      {l.itemId && (
                        <button type="button" className="pi-action-btn" title="Item history" onClick={() => setHistoryLine(l)}>
                          <i className="fa-solid fa-clock-rotate-left" />
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="pi-cell-muted">{l.unit || '—'}</td>
                  <td><input className="pi-mini-input" type="number" min="0" value={l.qty === 0 ? '' : l.qty} onChange={e => setLineField(l.id, 'qty', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td>
                    <input className="pi-mini-input" type="number" min="0" step="0.01" value={l.price === 0 ? '' : l.price} onChange={e => setLineField(l.id, 'price', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} />
                    {typeof l.priceForeign === 'number' && (
                      <div className="pi-price-foreign-note">≈ {form.currency} {l.priceForeign}</div>
                    )}
                  </td>
                  <td><input className="pi-mini-input" type="number" min="0" max="100" step="0.1" value={l.discPct} onChange={e => setLineField(l.id, 'discPct', parseFloat(e.target.value) || 0)} /></td>
                  <td className="pi-cell-strong" style={{ textAlign: 'right' }}>{money(lineTaxable(l))}</td>
                  <td><input className="pi-mini-input" type="number" min="0" max="100" step="0.5" disabled={isImportSupplierSelected} value={!l.itemId ? '' : l.vatPct} onChange={e => setLineField(l.id, 'vatPct', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} /></td>
                  <td className="pi-cell-muted" style={{ textAlign: 'right' }}>{money(lineVatAmt(l))}</td>
                  <td className="pi-cell-strong" style={{ textAlign: 'right' }}>{money(lineTotal(l))}</td>
                  {mode === 'direct' && (
                    <td><button type="button" className="pi-action-btn danger" onClick={() => removeLine(l.id)} title="Remove"><i className="fa-solid fa-xmark" /></button></td>
                  )}
                </tr>
              ))}
              {form.lines.length === 0 && (
                <tr><td colSpan={mode === 'direct' ? 12 : 11} className="pi-empty-row">{mode === 'direct' ? 'Add a line item above' : 'Pick a PO above to bring in its items'}</td></tr>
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
            {form.currency !== 'SAR' && form.lines.some(l => typeof l.priceForeign === 'number') && (
              <div className="pi-totals-row pi-totals-foreign">
                <span>≈ Original order value ({form.currency})</span>
                <span>{form.currency} {money(form.lines.reduce((s, l) => s + (l.priceForeign || 0) * (l.qty || 0), 0))}</span>
              </div>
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
          <span className="en-title">Purchase Invoice</span>
          <span className="title-sep">·</span>
          <span className="ar-title">فاتورة مشتريات</span>
        </div>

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
            </div>
          </div>

          <div className="info-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-file-lines" /> Invoice &amp; Terms</span><span className="ar">بيانات الفاتورة</span></div>
            </div>
            <div className="box-body">
              <div className="info-row"><span className="label">Invoice No</span><span className="value">:  {form.invoiceNumber}</span></div>
              <div className="info-row"><span className="label">Invoice Date</span><span className="value">:  {form.invoiceDate}</span></div>
              <div className="info-row"><span className="label">Against PO</span><span className="value">:  {form.poNumber || '—'}</span></div>
              <div className="info-row"><span className="label">Warehouse</span><span className="value">:  {warehouses.find(w => w.id === form.warehouseId)?.nameEn || '—'}</span></div>
              <div className="info-row"><span className="label">Supplier Inv. No</span><span className="value">:  {form.supplierInvoiceNo || '—'}</span></div>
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
          <div className="notes-box">
            <div className="box-header">
              <div className="bilingual-title"><span><i className="fa-solid fa-circle-info" /> Notes</span><span className="ar">ملاحظات</span></div>
            </div>
            <div className="box-body">{form.notes || '—'}</div>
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

      {toasts.map(t => <div key={t.id} className="pi-toast">{t.msg}</div>)}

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
