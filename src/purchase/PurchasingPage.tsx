import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { supabase } from '../lib/supabase';

/* =========================================
   TYPES
   ========================================= */
interface Supplier {
  id: string;
  code: string;
  nameEn: string;
  balance: number;
  // From ledgers.currency. Decides dual pricing and the FX rate.
  currency: string;
  // Segment from ledgers.category, and the default address's email.
  group: string;
  email: string;
  // 'Approved' | 'On Hold' | 'Blocked' from the ledger master. A blocked
  // supplier must not receive new orders.
  status: string;
  // Set when the supplier's CR or VAT certificate has lapsed.
  docsExpired: boolean;
  // From ledgers.supplier_type ('Local' | 'Import'). An import supplier's
  // PO carries no VAT — import VAT is paid at customs on the clearance,
  // not on the supplier's invoice. Null on rows saved before that column
  // existed, so it falls back to the currency.
  supplierType: string;
}

interface StockItem {
  code: string;
  desc: string;
  unit: string;
  price: number;
  // Real stock sits per-godown (any number of godowns, any names) rather than
  // a fixed Main/Central pair, so this carries whatever the warehouse table
  // actually has: { "Main Warehouse": 900, "Jeddah Godown": 300, ... }.
  qtyByGodown: Record<string, number>;
}

interface LineItem {
  id: string;
  code: string;
  desc: string;
  unit: string;
  qty: number;
  price: number;
  isSupplierPrice: boolean;
  vatPct: number;
  maxQty: number;
  // GIT lines only: which PO line this shipment line belongs to (Option A:
  // stored inside the document's lines JSON). Snapshot quantities are for display.
  poId?: string;
  poNumber?: string;
  poLineId?: string;
  orderedQty?: number;
  shippedEarlier?: number;
  // Import lines only: the price in the supplier's currency. `price` above
  // always holds the SAR value, so every existing total keeps working.
  priceFx?: number;
}

interface DropdownOption {
  value: string;
  label: string;
  meta?: string;
  metaClass?: 'success' | 'warning' | 'default';
}

export interface PurchasingPageProps {
  companyId: string;
}

/* =========================================
   MOCK DATA (Replace with Supabase fetches)
   ========================================= */
const SUPPLIERS: Supplier[] = [
  { id: 'SUP-001', code: 'SUP-001', nameEn: 'Trade Creditors Control', balance: 12450.00, currency: 'SAR', group: '', email: '', status: 'Approved', docsExpired: false, supplierType: 'Local' },
  { id: 'SUP-002', code: 'SUP-002', nameEn: 'Riyadh Packaging Co.', balance: 0, currency: 'SAR', group: '', email: '', status: 'Approved', docsExpired: false, supplierType: 'Local' },
  { id: 'SUP-003', code: 'SUP-003', nameEn: 'Eastern Logistics Hub', balance: 8540.50, currency: 'USD', group: '', email: '', status: 'Approved', docsExpired: false, supplierType: 'Import' },
];

const USERS: DropdownOption[] = [
  { value: 'Ahmed Khan', label: 'Ahmed Khan' },
  { value: 'Sara Al-Qahtani', label: 'Sara Al-Qahtani' },
  { value: 'Omar Hassan', label: 'Omar Hassan' },
];

const MODES: DropdownOption[] = [
  { value: 'Local Supplier (SAR + VAT)', label: 'Local Supplier (SAR + VAT)' },
  { value: 'Import Supplier (USD → SAR FX)', label: 'Import Supplier (USD → SAR FX)' },
  { value: 'Unpriced PO / RFQ (TBD)', label: 'Unpriced PO / RFQ (TBD)' },
];

const BRANCHES: DropdownOption[] = [
  { value: 'Riyadh', label: 'Riyadh' },
  { value: 'Jeddah', label: 'Jeddah' },
  { value: 'Dammam', label: 'Dammam' },
];

const GODOWNS: DropdownOption[] = [
  { value: 'Main Warehouse', label: 'Main Warehouse' },
  { value: 'Central Hub', label: 'Central Hub' },
];

const PAYMENTS: DropdownOption[] = [
  { value: 'Net 30 Days', label: 'Net 30 Days' },
  { value: 'Net 15 Days', label: 'Net 15 Days' },
  { value: 'Cash on Delivery', label: 'Cash on Delivery' },
  { value: 'Advance Payment', label: 'Advance Payment' },
];

const STOCK_ITEMS: StockItem[] = [
  { code: 'IT-001', desc: 'Industrial Adhesive | لاصق صناعي', unit: 'PCS', price: 18.00, qtyByGodown: { 'Main Warehouse': 150 } },
  { code: 'IT-002', desc: 'Safety Gloves | قفازات أمان', unit: 'BOX', price: 24.00, qtyByGodown: { 'Central Hub': 25 } },
  { code: 'IT-003', desc: 'Cleaning Liquid | سائل تنظيف', unit: 'LTR', price: 9.50, qtyByGodown: { 'Main Warehouse': 45, 'Central Hub': 10 } },
  { code: 'IT-004', desc: 'Heavy Duty Tape | شريط لاصق قوي', unit: 'PCS', price: 7.50, qtyByGodown: { 'Main Warehouse': 200, 'Central Hub': 50 } },
  { code: 'IT-005', desc: 'Protective Goggles | نظارات واقية', unit: 'PCS', price: 13.00, qtyByGodown: { 'Main Warehouse': 10 } },
];

// Supplier-specific negotiated prices (replace with a real lookup — see note below).
// { [supplierId]: { [itemCode]: price } }. Any item/supplier combo not listed here
// falls back to STOCK_ITEMS' standard/catalog price.
// True when a stored expiry date is in the past.
const hasLapsed = (iso: string | null) => {
  if (!iso) return false;
  const when = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(when.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return when.getTime() < today.getTime();
};

const SUPPLIER_ITEM_PRICES: Record<string, Record<string, number>> = {
  'SUP-001': { 'IT-001': 17.50, 'IT-003': 9.00 },
  'SUP-002': { 'IT-002': 23.00, 'IT-004': 7.00 },
  'SUP-003': { 'IT-005': 12.50 },
};

/* =========================================
   HELPERS
   ========================================= */
const fmt = (n: number) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const uid = () => Math.random().toString(36).slice(2, 9);

const getStockQty = (item: StockItem, warehouse: string) => {
  return item.qtyByGodown[warehouse] || 0;
};

// Price to charge THIS supplier for THIS item — their own negotiated rate if one
// is on file, otherwise the item's standard/catalog price as a fallback.
const getPriceForSupplier = (supplierId: string, item: StockItem): { price: number; isSupplierPrice: boolean } => {
  const negotiated = supplierId ? SUPPLIER_ITEM_PRICES[supplierId]?.[item.code] : undefined;
  return negotiated !== undefined
    ? { price: negotiated, isSupplierPrice: true }
    : { price: item.price, isSupplierPrice: false };
};

const createBlankLine = (): LineItem => ({
  id: uid(),
  code: '',
  desc: '',
  unit: '',
  qty: 0,
  price: 0,
  isSupplierPrice: false,
  vatPct: 0,
  maxQty: 0,
  priceFx: 0,
});

/* =========================================
   COMPONENT: CUSTOM SEARCHABLE DROPDOWN
   ========================================= */
interface SearchableDropdownProps {
  value: string;
  options: DropdownOption[];
  placeholder: string;
  onChange: (value: string) => void;
  style?: React.CSSProperties;
  // When set, typing a query that matches nothing shows a "+ Add '<query>'"
  // row; picking it calls onCreateNew(query) instead of onChange.
  onCreateNew?: (query: string) => void;
  createLabel?: string;
}

const stripHtml = (s: string) => s.replace(/<[^>]*>/g, '');

function SearchableDropdown({ value, options, placeholder, onChange, style, onCreateNew, createLabel }: SearchableDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setQuery('');
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selectedOption = options.find(o => o.value === value);
  const filteredOptions = options.filter(o =>
    stripHtml(o.label).toLowerCase().includes(query.toLowerCase())
  );

  // While open, the field shows exactly what you're typing (direct search).
  // While closed, it shows the selected option's plain-text label.
  const displayValue = isOpen ? query : (selectedOption ? stripHtml(selectedOption.label) : '');

  const selectOption = (optValue: string) => {
    onChange(optValue);
    setIsOpen(false);
    setQuery('');
  };

  const trimmedQuery = query.trim();
  const showCreateNew = Boolean(onCreateNew) && trimmedQuery.length > 0 &&
    !options.some(o => stripHtml(o.label).toLowerCase() === trimmedQuery.toLowerCase());

  return (
    <div className="dropdown" ref={wrapperRef} style={style}>
      <div className={`dropdown-trigger ${isOpen ? 'active' : ''}`}>
        <input
          ref={inputRef}
          type="text"
          className="dropdown-search-input"
          placeholder={placeholder}
          value={displayValue}
          onFocus={() => {
            setIsOpen(true);
            setQuery('');
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setIsOpen(false);
              setQuery('');
              inputRef.current?.blur();
            } else if (e.key === 'Enter' && filteredOptions.length === 1) {
              selectOption(filteredOptions[0].value);
              inputRef.current?.blur();
            }
          }}
        />
        <i className="fa-solid fa-chevron-down" />
      </div>

      {isOpen && (
        <div className="dropdown-menu">
          <div className="dropdown-list">
            {filteredOptions.length === 0 && !showCreateNew && (
              <div className="dropdown-empty">No results found</div>
            )}
            {showCreateNew && (
              <div
                className="dropdown-item dropdown-item-create"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onCreateNew?.(trimmedQuery);
                  setIsOpen(false);
                  setQuery('');
                }}
              >
                <span className="dropdown-item-main">
                  <i className="fa-solid fa-plus" style={{ marginRight: 6 }} />
                  {createLabel || 'Add'} "{trimmedQuery}"
                </span>
              </div>
            )}
            {filteredOptions.map(opt => (
              <div
                key={opt.value}
                className="dropdown-item"
                // onMouseDown (not onClick) fires before the input's onBlur,
                // so the selection registers before the dropdown closes.
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectOption(opt.value);
                }}
              >
                <span className="dropdown-item-main" dangerouslySetInnerHTML={{ __html: opt.label }} />
                {opt.meta && (
                  <span className={`dropdown-item-meta ${opt.metaClass || ''}`}>
                    {opt.meta}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* =========================================
   COMPONENT: PRICE INPUT (always shows 2 decimals once you leave the field)
   ========================================= */
interface PriceInputProps {
  value: number;
  onChange: (value: number) => void;
  className?: string;
}

function PriceInput({ value, onChange, className }: PriceInputProps) {
  const [text, setText] = useState(value ? fmt(value) : '');
  const [editing, setEditing] = useState(false);

  // Keep the displayed text in sync with the real value when it changes
  // from elsewhere (e.g. picking an item) while this field isn't being edited.
  useEffect(() => {
    if (!editing) {
      setText(value ? fmt(value) : '');
    }
  }, [value, editing]);

  return (
    <input
      type="text"
      inputMode="decimal"
      className={className}
      placeholder="0.00"
      value={text}
      onFocus={() => setEditing(true)}
      onChange={(e) => {
        const raw = e.target.value;
        if (/^\d*\.?\d*$/.test(raw)) {
          setText(raw);
          onChange(Number(raw) || 0);
        }
      }}
      onBlur={() => {
        setEditing(false);
        setText(value ? fmt(value) : '');
      }}
    />
  );
}

/* =========================================
   COMPONENT: NEW STOCK ITEM MODAL (quick-create without leaving the PO)
   ========================================= */
interface NewItemModalProps {
  initialDesc: string;
  onCancel: () => void;
  onSave: (item: StockItem) => void;
}

function NewItemModal({ initialDesc, onCancel, onSave }: NewItemModalProps) {
  const [code, setCode] = useState(() => `IT-${Math.random().toString(36).slice(2, 6).toUpperCase()}`);
  const [desc, setDesc] = useState(initialDesc);
  const [unit, setUnit] = useState('PCS');
  const [price, setPrice] = useState('');

  const canSave = code.trim() && desc.trim() && unit.trim();

  return (
    <div className="modal-overlay" onMouseDown={onCancel}>
      <div className="modal-box" onMouseDown={(e) => e.stopPropagation()}>
        <div className="card-header"><i className="fa-solid fa-plus" /> Add New Stock Item</div>
        <div className="card-body">
          <div className="form-row">
            <label>Item Code *</label>
            <input type="text" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          </div>
          <div className="form-row">
            <label>Description *</label>
            <input type="text" value={desc} onChange={(e) => setDesc(e.target.value)} autoFocus />
          </div>
          <div className="form-grid">
            <div className="form-row">
              <label>Unit *</label>
              <input type="text" value={unit} onChange={(e) => setUnit(e.target.value.toUpperCase())} />
            </div>
            <div className="form-row">
              <label>Standard Price</label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                value={price}
                onChange={(e) => { if (/^\d*\.?\d*$/.test(e.target.value)) setPrice(e.target.value); }}
              />
            </div>
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" className="po-btn" onClick={onCancel}>Cancel</button>
          <button
            type="button"
            className="po-btn po-btn-primary"
            disabled={!canSave}
            style={!canSave ? { opacity: .5, cursor: 'not-allowed' } : undefined}
            onClick={() => {
              if (!canSave) return;
              onSave({
                code: code.trim(),
                desc: desc.trim(),
                unit: unit.trim(),
                price: Number(price) || 0,
                qtyByGodown: {},
              });
            }}
          >
            Add Item
          </button>
        </div>
      </div>
    </div>
  );
}

/* =========================================
   COMPONENT: NEW SUPPLIER MODAL (quick-create without leaving the PO)
   ========================================= */
interface NewSupplierModalProps {
  initialName: string;
  onCancel: () => void;
  onSave: (supplier: Supplier) => void;
}

function NewSupplierModal({ initialName, onCancel, onSave }: NewSupplierModalProps) {
  const [code, setCode] = useState(() => `SUP-${Math.random().toString(36).slice(2, 6).toUpperCase()}`);
  const [nameEn, setNameEn] = useState(initialName);

  const canSave = code.trim() && nameEn.trim();

  return (
    <div className="modal-overlay" onMouseDown={onCancel}>
      <div className="modal-box" onMouseDown={(e) => e.stopPropagation()}>
        <div className="card-header"><i className="fa-solid fa-plus" /> Add New Supplier</div>
        <div className="card-body">
          <div className="form-row">
            <label>Supplier Code *</label>
            <input type="text" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          </div>
          <div className="form-row">
            <label>Supplier Name *</label>
            <input type="text" value={nameEn} onChange={(e) => setNameEn(e.target.value)} autoFocus />
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" className="po-btn" onClick={onCancel}>Cancel</button>
          <button
            type="button"
            className="po-btn po-btn-primary"
            disabled={!canSave}
            style={!canSave ? { opacity: .5, cursor: 'not-allowed' } : undefined}
            onClick={() => {
              if (!canSave) return;
              onSave({ id: code.trim(), code: code.trim(), nameEn: nameEn.trim(), balance: 0, currency: 'SAR', group: '', email: '', status: 'Approved', docsExpired: false, supplierType: 'Local' });
            }}
          >
            Add Supplier
          </button>
        </div>
      </div>
    </div>
  );
}

/* =========================================
   MAIN COMPONENT
   ========================================= */
export function PurchasingPage({ companyId }: PurchasingPageProps) {
  // --- Header State ---
  const [poDate, setPoDate] = useState(() => {
    const d = new Date();
    return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
  });
  const [poNumber, setPoNumber] = useState('');
  const [reference, setReference] = useState('');
  const [remarks, setRemarks] = useState('');
  const [expectedDate, setExpectedDate] = useState('');
  // Import documents only. docCurrency follows the supplier; fxRate is typed
  // per document and frozen on it, so a later rate move never restates an
  // order that was already placed.
  const [docCurrency, setDocCurrency] = useState('SAR');
  const [fxRate, setFxRate] = useState(3.75);
  // Whether this document's supplier is an import supplier. Drives VAT;
  // the currency drives dual pricing.
  const [docImport, setDocImport] = useState(false);

  // --- Persistence state ---
  // docId is null until the PO is saved once; after that, Save/Approve update
  // the same purchase_documents row instead of inserting a new one.
  const [docId, setDocId] = useState<string | null>(null);
  const [docStatus, setDocStatus] = useState<'Draft' | 'Approved'>('Draft');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'error'>('idle');
  const [saveError, setSaveError] = useState('');
  const [savedCount, setSavedCount] = useState(0);
  const [poPrefix, setPoPrefix] = useState('PO-');

  // Goods In Transit: the same form, saved as doc_type 'goods_in_transit' and
  // linked back to the PO it ships against (origin_id / origin_number).
  type DocType = 'purchase_order' | 'goods_in_transit';
  const [docType, setDocType] = useState<DocType>('purchase_order');
  const [gitCount, setGitCount] = useState(0);
  // Approved POs for the chosen supplier that still have pending quantity,
  // oldest first, with their lines. Loaded when a supplier is picked in a GIT.
  // How many approved POs the loaded pending lines came from, for the header note.
  const [openPoCount, setOpenPoCount] = useState(0);
  const [gitSearch, setGitSearch] = useState('');
  // Quantity already shipped by other GITs, keyed "poId|poLineId".

  // "Saved POs" panel — a short list fetched on demand when the button opens.
  type SavedDocSummary = { id: string; doc_number: string; doc_type: DocType; supplier_name: string; doc_date: string; grand_total: number; status: string };
  const [savedListOpen, setSavedListOpen] = useState(false);
  const [savedDocs, setSavedDocs] = useState<SavedDocSummary[]>([]);
  const [savedListLoading, setSavedListLoading] = useState(false);

  // --- Form State ---
  const [supplierId, setSupplierId] = useState('');
  const [supplierAr, setSupplierAr] = useState('');
  const [vatNo, setVatNo] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');

  const [requestedBy, setRequestedBy] = useState('');
  const [orderMode, setOrderMode] = useState('Local Supplier (SAR + VAT)');
  const [branch, setBranch] = useState('');
  const [godown, setGodown] = useState('Main Warehouse');
  const [payment, setPayment] = useState('Net 30 Days');

  // --- Line Items State ---
  const [lines, setLines] = useState<LineItem[]>([]);

  // "Locked" Supplier field: renders as plain, non-editable text once set, so
  // it can't be bumped by accident after pricing depends on it. A small
  // pencil icon switches it back to its editable dropdown on purpose.
  // (Stock Item, per line, stays a plain always-editable dropdown — not locked.)
  const [supplierUnlocked, setSupplierUnlocked] = useState(false);
  // In a GIT the supplier locks once Order No(s) are picked; the pencil clears them.
  const isGit = docType === 'goods_in_transit';
  // Import = the supplier is marked Import in the ledger master. No VAT is
  // shown or charged; it is settled at customs instead. Dual pricing shows
  // whenever the currency is not SAR, which is usually the same suppliers.
  const isImport = docImport || docCurrency !== 'SAR';
  const selectedPoIds = useMemo(() => Array.from(new Set(lines.map((l) => l.poId).filter(Boolean) as string[])), [lines]);
  const selectedPoNumbers = useMemo(() => Array.from(new Set(lines.map((l) => l.poNumber).filter(Boolean) as string[])), [lines]);
  const supplierLocked = Boolean(supplierId) && (isGit ? lines.length > 0 && !supplierUnlocked : !supplierUnlocked);

  // Stock items are now local state (not a fixed const) so a new one can be
  // added on the fly from the item picker, without leaving the PO screen.
  const [stockItems, setStockItems] = useState<StockItem[]>(STOCK_ITEMS);
  const [newItemDraft, setNewItemDraft] = useState<{ rowId: string; query: string } | null>(null);

  // Suppliers are local state too, so a new one can be added inline from the PO.
  const [suppliers, setSuppliers] = useState<Supplier[]>(SUPPLIERS);

  const selectedSupplier = suppliers.find((s) => s.id === supplierId);
  const supplierBlocked = selectedSupplier?.status === 'Blocked';
  const supplierWarning = selectedSupplier
    ? (supplierBlocked
        ? `${selectedSupplier.nameEn} is Blocked in the ledger master — no new orders.`
        : selectedSupplier.status === 'On Hold'
          ? `${selectedSupplier.nameEn} is On Hold. Check before committing this order.`
          : selectedSupplier.docsExpired
            ? `${selectedSupplier.nameEn} has a lapsed CR or VAT certificate.`
            : '')
    : '';

  const [newSupplierQuery, setNewSupplierQuery] = useState<string | null>(null);

  // Branches and godowns, loaded from the company's real masters when
  // Supabase is configured; otherwise the static mock lists above.
  const [branchOptions, setBranchOptions] = useState<DropdownOption[]>(BRANCHES);
  const [godownOptions, setGodownOptions] = useState<DropdownOption[]>(GODOWNS);

  /* ---------------------------------------------------------
     Load real masters (suppliers, stock items, branches, godowns,
     the company's PO numbering prefix, and how many POs already
     exist) once per company. Falls back to the mock arrays above
     when Supabase isn't configured, same as Company Profile does.
     --------------------------------------------------------- */
  useEffect(() => {
    let active = true;
    if (!supabase || !companyId) return;
    (async () => {
      const [companyRes, ledgerRes, itemRes, godownRes, branchRes, countRes, gitCountRes] = await Promise.all([
        supabase!.from('companies').select('prefix_po').eq('id', companyId).single(),
        supabase!.from('ledgers').select('id, code, name_en, opening_balance, currency, supplier_type, category, supplier_status, cr_expiry, vat_cert_expiry, account_groups(name_en)').eq('company_id', companyId),
        supabase!.from('stock_items').select('id, code, name_en, unit, price, stock_item_godowns(name, qty)').eq('company_id', companyId),
        supabase!.from('stock_item_godowns').select('name, stock_items!inner(company_id)').eq('stock_items.company_id', companyId),
        supabase!.from('branches').select('branch_code, name_en, linked_godown').eq('company_id', companyId),
        supabase!.from('purchase_documents').select('id', { count: 'exact', head: true }).eq('company_id', companyId).eq('doc_type', 'purchase_order'),
        supabase!.from('purchase_documents').select('id', { count: 'exact', head: true }).eq('company_id', companyId).eq('doc_type', 'goods_in_transit'),
      ]);
      if (!active) return;

      if (!companyRes.error && companyRes.data?.prefix_po) setPoPrefix(`${companyRes.data.prefix_po}-`);

      if (!ledgerRes.error && ledgerRes.data) {
        type LedgerRow = { id: string; code: string; name_en: string; opening_balance: number; currency: string | null; supplier_type: string | null; category: string | null; supplier_status: string | null; cr_expiry: string | null; vat_cert_expiry: string | null; account_groups: { name_en: string } | { name_en: string }[] | null };
        const rows = ledgerRes.data as unknown as LedgerRow[];
        const toGroupName = (g: LedgerRow['account_groups']) => (Array.isArray(g) ? g[0]?.name_en : g?.name_en);
        const supplierRows = rows.filter((r) => toGroupName(r.account_groups) === 'Sundry Creditors');
        // Email lives on the ledger's default address, not on the ledger itself.
        const emailByLedger: Record<string, string> = {};
        if (supplierRows.length) {
          const { data: addrRows } = await supabase!
            .from('ledger_addresses')
            .select('ledger_id, email, is_default')
            .in('ledger_id', supplierRows.map((r) => r.id));
          (addrRows || []).forEach((a: { ledger_id: string; email: string | null; is_default: boolean }) => {
            if (!a.email) return;
            if (a.is_default || !emailByLedger[a.ledger_id]) emailByLedger[a.ledger_id] = a.email;
          });
        }
        if (supplierRows.length) {
          setSuppliers(supplierRows.map((r) => ({ id: r.id, code: r.code, nameEn: r.name_en, balance: Number(r.opening_balance) || 0, currency: r.currency || 'SAR', group: r.category || '', email: emailByLedger[r.id] || '', status: r.supplier_status || 'Approved', docsExpired: hasLapsed(r.cr_expiry) || hasLapsed(r.vat_cert_expiry), supplierType: r.supplier_type || ((r.currency && r.currency !== 'SAR') ? 'Import' : 'Local') })));
        }
      }

      if (!itemRes.error && itemRes.data) {
        type ItemRow = { id: string; code: string; name_en: string; unit: string; price: number; stock_item_godowns: { name: string; qty: number }[] | null };
        const rows = itemRes.data as unknown as ItemRow[];
        if (rows.length) {
          setStockItems(
            rows.map((r) => ({
              code: r.code,
              desc: r.name_en,
              unit: r.unit,
              price: Number(r.price) || 0,
              qtyByGodown: Object.fromEntries((r.stock_item_godowns || []).map((g) => [g.name, Number(g.qty) || 0])),
            })),
          );
        }
      }

      if (!godownRes.error && godownRes.data) {
        type GodownRow = { name: string };
        const names = Array.from(new Set((godownRes.data as unknown as GodownRow[]).map((g) => g.name))).filter(Boolean);
        if (names.length) {
          setGodownOptions(names.map((n) => ({ value: n, label: n })));
          setGodown((g) => (names.includes(g) ? g : names[0]));
        }
      }

      if (!branchRes.error && branchRes.data) {
        type BranchRow = { branch_code: string; name_en: string; linked_godown: string | null };
        const rows = branchRes.data as unknown as BranchRow[];
        if (rows.length) {
          setBranchOptions(rows.map((r) => ({ value: r.name_en, label: `${r.branch_code} — ${r.name_en}` })));
        }
      }

      if (typeof countRes.count === 'number') setSavedCount(countRes.count);
      if (typeof gitCountRes.count === 'number') setGitCount(gitCountRes.count);
    })();
    return () => {
      active = false;
    };
  }, [companyId]);

  // Initialize with 5 blank rows
  useEffect(() => {
    setLines(Array.from({ length: 5 }).map(() => createBlankLine()));
  }, []);

  // --- Derived Values ---
  const totals = useMemo(() => {
    let sub = 0, taxable = 0, vat = 0, total = 0, subFx = 0;
    lines.forEach(l => {
      const gross = (Number(l.qty) || 0) * (Number(l.price) || 0);
      // An import document carries no VAT whatever the item's rate says.
      const vatAmt = isImport ? 0 : gross * ((Number(l.vatPct) || 0) / 100);
      sub += gross;
      taxable += gross;
      vat += vatAmt;
      total += gross + vatAmt;
      subFx += (Number(l.qty) || 0) * (Number(l.priceFx) || 0);
    });
    return { sub, taxable, vat, total, subFx };
  }, [lines, isImport]);

  // --- GIT data ---
  // Loads, for one supplier, every Approved PO with its lines, and how much
  // each PO line has already shipped on other GITs (excluding `excludeGitId`,
  // so an open GIT doesn't count its own quantity twice).
  // Returns the shipped map and all approved POs (not just the open ones),
  // so callers can use these values straight away.
  const loadGitContext = async (supplier: string, excludeGitId: string | null) => {
    const empty = { shipped: {} as Record<string, number>, allPos: [] as { id: string; doc_number: string; doc_date: string; lines: LineItem[] }[] };
    if (!supabase || !companyId || !supplier) {
      setOpenPoCount(0);
      return empty;
    }
    const [poRes, gitRes] = await Promise.all([
      supabase
        .from('purchase_documents')
        .select('id, doc_number, doc_date, created_at, lines')
        .eq('company_id', companyId)
        .eq('doc_type', 'purchase_order')
        .eq('status', 'Approved')
        .eq('supplier_id', supplier)
        .order('doc_date', { ascending: true })
        .order('created_at', { ascending: true }),
      supabase.from('purchase_documents').select('id, lines').eq('company_id', companyId).eq('doc_type', 'goods_in_transit'),
    ]);
    if (poRes.error || gitRes.error) {
      setSaveState('error');
      setSaveError((poRes.error || gitRes.error)!.message);
      return empty;
    }

    const shipped: Record<string, number> = {};
    (gitRes.data || []).filter((g) => g.id !== excludeGitId).forEach((g) => {
      ((g.lines as LineItem[]) || []).forEach((l) => {
        if (!l.poId || !l.poLineId) return;
        const key = `${l.poId}|${l.poLineId}`;
        shipped[key] = (shipped[key] || 0) + (Number(l.qty) || 0);
      });
    });

    const allPos = (poRes.data || []).map((p) => ({
      id: p.id as string,
      doc_number: p.doc_number as string,
      doc_date: p.doc_date as string,
      lines: ((p.lines as LineItem[]) || []),
    }));
    setOpenPoCount(allPos.filter((p) => p.lines.some((l) => (Number(l.qty) || 0) - (shipped[`${p.id}|${l.id}`] || 0) > 0)).length);
    return { shipped, allPos };
  };

  // Every still-pending line across the supplier's approved POs, oldest PO
  // first. There is no PO selection step: you ship by typing a quantity, and
  // the POs on the shipment are whichever lines you filled in.
  const buildPendingLines = (
    allPos: { id: string; doc_number: string; lines: LineItem[] }[],
    shipped: Record<string, number>,
    previous: LineItem[],
  ): LineItem[] => {
    const prevQty = new Map(previous.map((l) => [`${l.poId}|${l.poLineId}`, Number(l.qty) || 0]));
    const rows: LineItem[] = [];
    allPos.forEach((p) => {
      p.lines.forEach((pl) => {
        if (!pl.code) return;
        const ordered = Number(pl.qty) || 0;
        const key = `${p.id}|${pl.id}`;
        const earlier = shipped[key] || 0;
        const open = ordered - earlier;
        if (open <= 0) return;
        rows.push({
          ...createBlankLine(),
          code: pl.code,
          desc: pl.desc,
          unit: pl.unit,
          price: Number(pl.price) || 0,
          priceFx: Number(pl.priceFx) || 0,
          isSupplierPrice: pl.isSupplierPrice,
          vatPct: Number(pl.vatPct) || 0,
          qty: Math.min(prevQty.get(key) ?? 0, open),
          maxQty: open,
          poId: p.id,
          poNumber: p.doc_number,
          poLineId: pl.id,
          orderedQty: ordered,
          shippedEarlier: earlier,
        });
      });
    });
    return rows;
  };

  // --- Handlers ---
  const handleAddRow = () => {
    setLines([...lines, createBlankLine()]);
  };

  // The pending lines actually shown, after the search box. Searching only
  // hides rows; a quantity typed on a hidden row is still saved.
  const gitVisibleLines = useMemo(() => {
    const q = gitSearch.trim().toLowerCase();
    if (!q) return lines;
    return lines.filter((l) =>
      `${l.code} ${l.desc} ${l.poNumber || ''}`.toLowerCase().includes(q),
    );
  }, [lines, gitSearch]);

  // Fills an item's GIT quantity across its open rows, oldest PO first.
  const allocateGroup = (code: string, total: number) => {
    let remaining = Math.max(0, total);
    setLines(lines.map((l) => {
      if (l.code !== code || l.poId === undefined) return l;
      const take = Math.min(remaining, l.maxQty);
      remaining -= take;
      return { ...l, qty: take };
    }));
  };

  const handleDeleteRow = (id: string) => {
    if (!isGit && lines.length === 1) {
      alert('You need at least one item line.');
      return;
    }
    setLines(lines.filter(l => l.id !== id));
  };

  const handleItemSelect = (rowId: string, itemCode: string) => {
    const item = stockItems.find(i => i.code === itemCode);
    if (!item) return;

    const availableQty = getStockQty(item, godown);
    const { price, isSupplierPrice } = getPriceForSupplier(supplierId, item);

    setLines(lines.map(l => {
      if (l.id === rowId) {
        return {
          ...l,
          code: item.code,
          desc: item.desc,
          unit: item.unit,
          price,
          isSupplierPrice,
          qty: 0,      // left blank — you enter the quantity
          vatPct: 0,   // left blank — you enter the VAT rate
          maxQty: availableQty
        };
      }
      return l;
    }));
  };

  const handleQtyChange = (rowId: string, val: number) => {
    setLines(lines.map(l => l.id === rowId ? { ...l, qty: val } : l));
  };

  const handlePriceChange = (rowId: string, val: number) => {
    setLines(lines.map(l => l.id === rowId ? { ...l, price: val } : l));
  };

  // Import: you type the supplier's own currency and the SAR value follows at
  // the document's rate. The SAR cell stays editable for a landed-cost override.
  const handlePriceFxChange = (rowId: string, val: number) => {
    setLines(lines.map(l => l.id === rowId ? { ...l, priceFx: val, price: Number((val * fxRate).toFixed(2)) } : l));
  };

  const handleFxRateChange = (rate: number) => {
    setFxRate(rate);
    setLines(lines.map(l => (l.priceFx ? { ...l, price: Number(((Number(l.priceFx) || 0) * rate).toFixed(2)) } : l)));
  };

  const handleVatChange = (rowId: string, val: number) => {
    setLines(lines.map(l => l.id === rowId ? { ...l, vatPct: val } : l));
  };

  const handleGodownChange = (newGodown: string) => {
    setGodown(newGodown);
    setLines(lines.map(l => {
      if (!l.code) return l;
      const item = stockItems.find(i => i.code === l.code);
      return item ? { ...l, maxQty: getStockQty(item, newGodown) } : l;
    }));
  };

  // Re-price any already-added lines when the supplier changes, so a line
  // picked before the supplier was chosen still ends up at that supplier's rate.
  const handleSupplierChange = (newSupplierId: string) => {
    setSupplierId(newSupplierId);
    // The supplier's own currency decides whether this is an import document.
    const sup = suppliers.find((s) => s.id === newSupplierId);
    const cur = sup?.currency || 'SAR';
    const imp = sup?.supplierType === 'Import';
    setDocCurrency(cur);
    setDocImport(imp);
    setOrderMode(imp || cur !== 'SAR' ? `Import Supplier (${cur} → SAR FX)` : 'Local Supplier (SAR + VAT)');
    if (isGit) {
      // A GIT is built from the supplier's approved POs: pick the supplier and
      // every pending line loads at once, with no quantity until you type one.
      setLines([]);
      setGitSearch('');
      setSupplierUnlocked(false);
      (async () => {
        const ctx = await loadGitContext(newSupplierId, docId);
        setLines(buildPendingLines(ctx.allPos, ctx.shipped, []));
      })();
      return;
    }
    setLines(lines.map(l => {
      if (!l.code) return l;
      const item = stockItems.find(i => i.code === l.code);
      if (!item) return l;
      const { price, isSupplierPrice } = getPriceForSupplier(newSupplierId, item);
      return { ...l, price, isSupplierPrice };
    }));
  };

  // Assign the next PO number once we know this company's real prefix and
  // how many POs already exist (both arrive from the load effect above).
  // Skipped once a document has actually been saved (docId set) so editing
  // a saved PO never silently renumbers it.
  useEffect(() => {
    if (!poNumber && !docId) {
      setPoNumber(`${poPrefix}${String(savedCount + 1).padStart(4, '0')}`);
    }
  }, [poPrefix, savedCount, poNumber, docId]);

  // Builds the purchase_documents row for the current form state.
  const buildDocRow = useCallback(() => {
    const supplier = suppliers.find((s) => s.id === supplierId);
    return {
      company_id: companyId,
      doc_type: docType,
      // One PO -> origin_id points at it. Several POs -> origin_id stays empty
      // and every line keeps its own PO link; origin_number lists them all.
      origin_id: selectedPoIds.length === 1 ? selectedPoIds[0] : null,
      origin_number: selectedPoNumbers.length ? selectedPoNumbers.join(', ') : null,
      doc_number: poNumber,
      doc_date: poDate.split('-').reverse().join('-'), // dd-mm-yyyy -> yyyy-mm-dd
      supplier_id: supplierId || null,
      supplier_name: supplier?.nameEn || '',
      supplier_name_ar: supplierAr || null,
      supplier_vat: vatNo || null,
      supplier_phone: phone || null,
      supplier_address: address || null,
      warehouse: godown,
      branch: branch || null,
      payment_terms: payment,
      expected_arrival_date: expectedDate ? expectedDate.split('-').reverse().join('-') : null,
      supplier_group: supplier?.group || null,
      supplier_email: supplier?.email || null,
      currency: docCurrency,
      fx_rate: docCurrency !== 'SAR' ? fxRate : 1,
      reference: reference || null,
      buyer: requestedBy || null,
      notes: remarks || null,
      // A GIT saves only the lines it actually ships.
      lines: isGit ? lines.filter((l) => l.code && (Number(l.qty) || 0) > 0) : lines.filter((l) => l.code),
      subtotal: totals.taxable,
      vat_total: totals.vat,
      grand_total: totals.total,
    };
  }, [companyId, docType, isGit, docCurrency, isImport, fxRate, expectedDate, selectedPoIds, selectedPoNumbers, poNumber, poDate, supplierId, suppliers, supplierAr, vatNo, phone, address, godown, branch, payment, reference, requestedBy, remarks, lines, totals]);

  // Shared by Save Draft and Approve PO — only `status` differs between them.
  const persistPurchaseOrder = useCallback(
    async (status: 'Draft' | 'Approved') => {
      if (!supabase || !companyId) {
        setSaveState('error');
        setSaveError('Supabase is not configured');
        return;
      }
      if (!supplierId) {
        setSaveState('error');
        setSaveError('Select a supplier first');
        return;
      }
      if (!lines.some((l) => l.code)) {
        setSaveState('error');
        setSaveError('Add at least one item line');
        return;
      }
      if (supplierBlocked) {
        setSaveState('error');
        setSaveError('This supplier is Blocked in the ledger master — no new orders.');
        return;
      }

      setSaveState('saving');
      setSaveError('');

      // A GIT may only ship what is still open on its PO: the PO quantity
      // minus what earlier GITs for the same PO already shipped.
      if (docType === 'goods_in_transit') {
        const qtyError = await checkGitQuantities();
        if (qtyError) {
          setSaveState('error');
          setSaveError(qtyError);
          return;
        }
      }

      const row = { ...buildDocRow(), status };
      const result = docId
        ? await supabase.from('purchase_documents').update(row).eq('id', docId).select('id').single()
        : await supabase.from('purchase_documents').insert(row).select('id').single();
      if (result.error) {
        setSaveState('error');
        setSaveError(result.error.message);
        return;
      }
      setDocId(result.data.id);
      setDocStatus(status);
      setSaveState('idle');
      if (!docId) {
        if (docType === 'goods_in_transit') setGitCount((c) => c + 1);
        else setSavedCount((c) => c + 1);
      }
    },
    [buildDocRow, companyId, docId, docType, lines, supplierId, supplierBlocked],
  );

  // Checks every line on this GIT against the open quantity on its source PO.
  // Returns an error message, or null when all lines fit.
  const checkGitQuantities = async (): Promise<string | null> => {
    if (!supabase || !companyId) return 'Supabase is not configured';
    const active = lines.filter((l) => l.code && (Number(l.qty) || 0) > 0);
    if (active.length === 0) return 'Enter a GIT quantity on at least one line';
    if (active.some((l) => !l.poId || !l.poLineId)) return 'Every GIT line must belong to an order';

    const poIds = Array.from(new Set(active.map((l) => l.poId as string)));
    const [poRes, gitRes] = await Promise.all([
      supabase.from('purchase_documents').select('id, doc_number, status, lines').in('id', poIds),
      supabase.from('purchase_documents').select('id, lines').eq('company_id', companyId).eq('doc_type', 'goods_in_transit'),
    ]);
    if (poRes.error) return poRes.error.message;
    if (gitRes.error) return gitRes.error.message;

    // Ordered quantity per PO line, read from the database (not the screen).
    const ordered = new Map<string, { qty: number; poNumber: string }>();
    (poRes.data || []).forEach((p) => {
      if (p.status !== 'Approved') return;
      ((p.lines as LineItem[]) || []).forEach((l) => ordered.set(`${p.id}|${l.id}`, { qty: Number(l.qty) || 0, poNumber: p.doc_number }));
    });
    const approvedIds = new Set((poRes.data || []).filter((p) => p.status === 'Approved').map((p) => p.id));
    const unapproved = poIds.find((id) => !approvedIds.has(id));
    if (unapproved) return 'Only Approved POs can be shipped';

    const shipped: Record<string, number> = {};
    (gitRes.data || []).filter((g) => g.id !== docId).forEach((g) => {
      ((g.lines as LineItem[]) || []).forEach((l) => {
        if (!l.poId || !l.poLineId) return;
        const key = `${l.poId}|${l.poLineId}`;
        shipped[key] = (shipped[key] || 0) + (Number(l.qty) || 0);
      });
    });

    for (const l of active) {
      const key = `${l.poId}|${l.poLineId}`;
      const po = ordered.get(key);
      if (!po) return `${l.code} is no longer on ${l.poNumber}`;
      const qty = Number(l.qty) || 0;
      const left = po.qty - (shipped[key] || 0);
      if (qty > left) return `${l.code} on ${po.poNumber}: only ${Math.max(left, 0)} left to ship`;
    }
    return null;
  };

  // "+ New" — clears the form back to a blank PO (next number, blank lines).
  const startNewPO = () => {
    setDocId(null);
    setDocType('purchase_order');
    setOpenPoCount(0);
    setGitSearch('');
    setDocStatus('Draft');
    setSaveState('idle');
    setSaveError('');
    setPoNumber('');
    setReference('');
    setRemarks('');
    setExpectedDate('');
    setDocCurrency('SAR');
    setDocImport(false);
    setFxRate(3.75);
    setSupplierId('');
    setSupplierAr(''); setVatNo(''); setPhone(''); setAddress('');
    setSupplierUnlocked(false);
    setRequestedBy('');
    setLines(Array.from({ length: 5 }).map(() => createBlankLine()));
  };

  // Opens/closes the "Saved POs" panel, fetching the list the first time
  // (and every time it's reopened, so a just-saved PO shows up).
  const toggleSavedList = async () => {
    if (savedListOpen) {
      setSavedListOpen(false);
      return;
    }
    setSavedListOpen(true);
    if (!supabase || !companyId) return;
    setSavedListLoading(true);
    const { data, error } = await supabase
      .from('purchase_documents')
      .select('id, doc_number, doc_type, supplier_name, doc_date, grand_total, status')
      .eq('company_id', companyId)
      .in('doc_type', ['purchase_order', 'goods_in_transit'])
      .order('doc_date', { ascending: false })
      .order('created_at', { ascending: false });
    setSavedListLoading(false);
    if (!error && data) setSavedDocs(data as SavedDocSummary[]);
  };

  // "Create GIT" on a saved PO: opens a new GIT with the PO's supplier and
  // lines, each line's quantity set to what is still open on the PO.
  const startNewGit = () => {
    const today = new Date();
    setDocId(null);
    setDocType('goods_in_transit');
    setPoNumber(`GIT-${String(gitCount + 1).padStart(4, '0')}`);
    setPoDate(`${String(today.getDate()).padStart(2, '0')}-${String(today.getMonth() + 1).padStart(2, '0')}-${today.getFullYear()}`);
    setReference('');
    setRemarks('');
    setDocStatus('Draft');
    setSaveState('idle');
    setSaveError('');
    setSupplierId('');
    setSupplierAr(''); setVatNo(''); setPhone(''); setAddress('');
    setSupplierUnlocked(false);
    setOpenPoCount(0);
    setGitSearch('');
    setLines([]);
  };

  // Loads a saved PO or GIT back into the form for viewing/editing.
  const openSavedDoc = async (id: string) => {
    if (!supabase) return;
    setSavedListOpen(false);
    const { data, error } = await supabase.from('purchase_documents').select('*').eq('id', id).single();
    if (error || !data) return;
    const isGit = data.doc_type === 'goods_in_transit';
    setDocId(data.id);
    setDocType(isGit ? 'goods_in_transit' : 'purchase_order');
    setDocStatus(data.status === 'Approved' ? 'Approved' : 'Draft');
    setPoNumber(data.doc_number || '');
    setPoDate(data.doc_date ? data.doc_date.split('-').reverse().join('-') : poDate);
    setReference(data.reference || '');
    setRemarks(data.notes || '');
    setSupplierId(data.supplier_id || '');
    setSupplierAr(data.supplier_name_ar || '');
    setVatNo(data.supplier_vat || '');
    setPhone(data.supplier_phone || '');
    setAddress(data.supplier_address || '');
    setSupplierUnlocked(false);
    setRequestedBy(data.buyer || '');
    setBranch(data.branch || '');
    if (data.warehouse) setGodown(data.warehouse);
    if (data.payment_terms) setPayment(data.payment_terms);
    setExpectedDate(data.expected_arrival_date ? String(data.expected_arrival_date).split('-').reverse().join('-') : '');
    setDocCurrency(data.currency || 'SAR');
    setDocImport(Number(data.vat_total) === 0 && (data.currency || 'SAR') !== 'SAR');
    setFxRate(Number(data.fx_rate) > 0 ? Number(data.fx_rate) : 3.75);
    const storedLines: LineItem[] = Array.isArray(data.lines) ? data.lines : [];
    if (isGit) {
      // Reload the supplier's PO context (excluding this GIT's own quantities),
      // so the pending figures reflect the PO as it is now.
      setGitSearch('');
      const ctx = await loadGitContext(data.supplier_id || '', data.id);
      // Rebuild the full pending list and carry this GIT's saved quantities
      // onto it, so an item missed the first time can still be added.
      const rebuilt = buildPendingLines(ctx.allPos, ctx.shipped, storedLines);
      // Keep any saved line whose PO line has since gone, rather than dropping
      // it silently; the save check will flag it.
      const rebuiltKeys = new Set(rebuilt.map((l) => `${l.poId}|${l.poLineId}`));
      const orphans = storedLines.filter((l) => !rebuiltKeys.has(`${l.poId}|${l.poLineId}`));
      setLines([...rebuilt, ...orphans]);
      return;
    }
    const restored = storedLines.map((l) => {
      const item = stockItems.find((i) => i.code === l.code);
      return item ? { ...l, maxQty: getStockQty(item, data.warehouse || godown) } : l;
    });
    const padded = restored.length >= 5 ? restored : [...restored, ...Array.from({ length: 5 - restored.length }).map(() => createBlankLine())];
    setLines(padded);
  };

  // Dropdown options mapped for rendering
  // A blocked or on-hold supplier still appears, so you can see why you
  // cannot order from them, but the status replaces the balance in the meta.
  const supplierOptions: DropdownOption[] = suppliers.map(s => {
    const flagged = s.status !== 'Approved' || s.docsExpired;
    const flag = s.status !== 'Approved' ? s.status : 'Docs expired';
    return {
      value: s.id,
      label: `${s.code} — ${s.nameEn}`,
      meta: flagged ? flag : `SAR ${fmt(s.balance)}${s.balance > 0 ? ' Cr' : ''}`,
      metaClass: flagged ? 'warning' : (s.balance > 0 ? 'warning' : 'success'),
    };
  });

  const itemOptions: DropdownOption[] = stockItems.map(item => {
    const qty = getStockQty(item, godown);
    return {
      value: item.code,
      label: `<strong>${item.code}</strong> — ${item.desc}`,
      meta: `${fmt(item.price)} | ${qty > 0 ? `Qty: ${qty}` : 'Out of Stock'}`,
      metaClass: qty > 0 ? 'success' : 'warning'
    };
  });

  return (
    <>
      <style>{`
        :root{
          --primary:#1e40af;
          --primary-light:#eff6ff;
          --primary-border:#bfdbfe;
          --bg:#f8fafc;
          --surface:#ffffff;
          --border:#e5e7eb;
          --text:#111827;
          --text-muted:#6b7280;
          --text-light:#9ca3af;
          --danger:#ef4444;
          --success:#059669;
          --radius:6px;
        }
        .po-page {
          box-sizing: border-box;
          font-family: 'Inter', sans-serif;
          /* Matches Company Profile's .cp-page base (11px) so the two
             pages share the same overall scale -- this file used to set
             12.5px, which made every inherited label/cell look "zoomed"
             next to Company Profile even after the .btn collision was fixed. */
          font-size: 11px;
          background: var(--bg);
          color: var(--text);
          overflow: hidden;
          display: flex;
          /* Fill the content area edge-to-edge, cancelling .erp-content-area's
             own 18px/20px padding, exactly as Company Profile's .cp-embedded
             does -- so both modules start at the same place and share a scale. */
          padding: 0;
          margin: -18px -20px;
          width: calc(100% + 40px);
          height: calc(100% + 36px);
        }
        .po-page *, .po-page *::before, .po-page *::after { box-sizing: border-box; }
        .po-page h1, .po-page h2, .po-page h3, .po-page p { margin: 0; }

        .app-container {
          width: 100%; height: 100%;
          background: var(--surface); border: none;
          border-radius: 0; box-shadow: none;
          display: flex; flex-direction: column;
        }

        .top-header {
          display: flex; justify-content: space-between; align-items: center;
          padding: 6px 16px; border-bottom: 1px solid var(--border); flex-shrink: 0;
        }
        .tab-group { display: flex; align-items: center; gap: 12px; }
        .tab-title {
          color: var(--primary); font-weight: 600; font-size: 13.5px;
          padding-bottom: 8px; margin-bottom: -9px; border-bottom: 2px solid var(--primary);
        }
        .doc-badge {
          background: var(--primary-light); color: var(--primary);
          font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 12px;
        }
        .top-actions { display: flex; gap: 6px; }
        /* Matches Company Profile's .cp-btn exactly: same padding, font,
           background, border and hover treatment. */
        /* Named .po-btn (not .btn) on purpose: the app's shared/ui.css defines
           a global ".btn" with !important rules (min-height 34px, 13px font,
           8px radius) meant to apply everywhere by default — reusing that
           bare name here would always lose to it and force a bigger "zoomed"
           look no matter what we set locally. */
        .po-btn {
          display: inline-flex; align-items: center; gap: 4px;
          padding: 5px 10px; border: 1px solid #cbd5e1;
          background: #f8fafc; border-radius: 4px; color: var(--text);
          font-weight: 600; font-size: 11px; line-height: 14px; cursor: pointer; transition: all .12s ease;
        }
        .po-btn:hover { background: var(--primary-light); border-color: #93c5fd; color: var(--primary); }
        .po-btn-primary { background: var(--primary); color: #fff; border-color: var(--primary); }
        .po-btn-primary:hover { background: #1e3a8a; border-color: #1e3a8a; color: #fff; }
        .po-btn-sm { padding: 3px 6px; font-size: 10px; }

        .locked-field {
          display: flex; align-items: center; justify-content: space-between; gap: 6px;
          padding: 3px 0; border-bottom: 1.5px solid var(--border);
          font-size: 10.5px; color: var(--text); min-height: 20px;
        }
        .locked-field-sm { border-bottom: none; padding: 2px 4px; font-size: 10.5px; }
        .locked-edit-btn {
          border: none; background: transparent; color: var(--text-light);
          cursor: pointer; padding: 2px 4px; font-size: 10px; border-radius: 4px;
          flex-shrink: 0; opacity: .7; transition: all .15s;
        }
        .locked-edit-btn:hover { opacity: 1; background: var(--primary-light); color: var(--primary); }

        .main-content {
          padding: 10px 16px; display: flex; flex-direction: column; gap: 8px; flex: 1;
        }
        .top-grid { display: grid; grid-template-columns: 1.6fr 1fr 1fr; gap: 8px; flex-shrink: 0; }

        .card { border: 1px solid var(--border); border-radius: var(--radius); display: flex; flex-direction: column; background: #fff; }
        .card-header {
          background: var(--primary-light); border-bottom: 1px solid var(--primary-border);
          padding: 5px 10px; display: flex; align-items: center; gap: 6px;
          color: var(--primary); font-weight: 600; font-size: 10.5px;
          border-radius: var(--radius) var(--radius) 0 0;
        }
        .card-header i { font-size: 10px; }
        .card-body { padding: 8px; display: flex; flex-direction: column; gap: 6px; }

        .form-row { display: flex; flex-direction: column; gap: 2px; }
        .form-row label { font-size: 9.5px; color: var(--text-muted); font-weight: 500; letter-spacing: .2px; }
        .form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
        .input-inline-row { display: flex; align-items: flex-end; gap: 8px; }
        .input-inline-row label { width: 85px; flex-shrink: 0; font-size: 9.5px; color: var(--text-muted); font-weight: 500; margin-bottom: 4px; }
        .input-inline-row .input-wrap { flex: 1; position: relative; }

        .po-page input, .po-page textarea {
          width: 100%; padding: 3px 0; border: none; border-bottom: 1.5px solid var(--border);
          border-radius: 0; font-family: inherit; font-size: 10.5px; color: var(--text);
          background: transparent; outline: none; transition: border-color .2s;
        }
        .po-page input:focus, .po-page textarea:focus { border-bottom: 2px solid var(--primary); }
        .po-page input::placeholder { color: var(--text-light); }
        .po-page textarea { resize: none; height: 36px; padding-top: 2px; }

        .po-page input[type="number"]::-webkit-outer-spin-button,
        .po-page input[type="number"]::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
        .po-page input[type="number"] { -moz-appearance: textfield; }

        .dropdown { position: relative; width: 100%; }
        .dropdown-trigger {
          width: 100%; padding: 3px 20px 3px 0; border: none; border-bottom: 1.5px solid var(--border);
          background: transparent; text-align: left; font-size: 10.5px;
          color: var(--text);
          display: flex; justify-content: space-between; align-items: center;
        }
        .dropdown-trigger.active, .dropdown-trigger:focus-within { border-bottom: 2px solid var(--primary); outline: none; }
        .dropdown-trigger i { font-size: 10px; color: var(--text-muted); margin-left: 4px; flex-shrink: 0; }
        .dropdown-search-input {
          flex: 1; min-width: 0; border: none !important; background: transparent !important;
          padding: 0 !important; font-size: 10.5px; color: var(--text); outline: none;
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
          /* The generic "td input { text-align: center }" rule (for the plain
             Qty/VAT number cells) otherwise wins here too since it's the only
             rule that explicitly sets text-align on the <input> itself. */
          text-align: left !important;
        }
        .dropdown-search-input::placeholder { color: var(--text-light); }
        .dropdown-menu {
          position: absolute; top: 100%; left: 0; right: 0; z-index: 100;
          background: #fff; border: 1px solid var(--border); border-radius: 4px;
          box-shadow: 0 4px 12px rgba(0,0,0,0.1); margin-top: 4px;
          display: flex; flex-direction: column;
        }
        .dropdown-list { max-height: 240px; overflow-y: auto; }

        .saved-po-panel {
          position: absolute; top: 100%; left: 0; z-index: 200; margin-top: 4px;
          width: 280px; max-height: 300px; overflow-y: auto;
          background: #fff; border: 1px solid var(--border); border-radius: 6px;
          box-shadow: 0 8px 20px rgba(0,0,0,0.12);
        }
        .saved-po-row { padding: 7px 10px; cursor: pointer; border-bottom: 1px solid #f3f4f6; }
        .saved-po-row:last-child { border-bottom: none; }
        .saved-po-row:hover { background: var(--primary-light); }
        .saved-po-row-main { display: flex; justify-content: space-between; align-items: center; }
        .saved-po-number { font-weight: 600; font-size: 10.5px; color: var(--primary); }
        .saved-po-status { font-size: 9.5px; font-weight: 600; padding: 1px 6px; border-radius: 10px; text-transform: uppercase; }
        .saved-po-status-draft { background: #f3f4f6; color: var(--text-muted); }
        .saved-po-status-approved { background: #dcfce7; color: var(--success); }
        .saved-po-type { margin-left: 6px; font-size: 9px; font-weight: 600; color: var(--text-muted); border: 1px solid var(--border); border-radius: 3px; padding: 0 4px; }
        .origin-tag { margin-left: 10px; font-size: 11px; color: var(--text-muted); }
        /* Says at a glance whether this document carries VAT, which is the
           difference the person on the screen actually cares about. */
        .mode-badge { display: inline-flex; align-items: center; gap: 5px; margin-left: 8px; padding: 2px 8px; border-radius: 10px; font-size: 10px; font-weight: 600; border: 1px solid; }
        .mode-badge i { font-size: 9px; }
        .mode-badge-cur { font-weight: 700; padding-left: 5px; margin-left: 1px; border-left: 1px solid currentColor; opacity: .85; }
        /* Grey, not red: how much you hold is information, not a problem. */
        .on-hand-note { display: block; margin-top: 1px; font-size: 8.5px; color: var(--text-light); text-align: right; line-height: 1.2; }
        .supplier-flag { display: flex; align-items: flex-start; gap: 6px; margin-top: 6px; padding: 5px 8px; border-radius: 4px; font-size: 10px; line-height: 1.4; color: #b45309; background: #fffbeb; border: 1px solid #fde68a; }
        .supplier-flag-blocked { color: #b91c1c; background: #fef2f2; border-color: #fecaca; }
        .supplier-flag i { margin-top: 1px; }
        .mode-local { color: #1d4ed8; background: #eff6ff; border-color: #bfdbfe; }
        .mode-import { color: #b45309; background: #fffbeb; border-color: #fde68a; }
        .git-orders-note { display: block; padding: 3px 0; font-size: 10.5px; color: var(--text-muted); border-bottom: 1.5px solid var(--border); min-height: 20px; }
        .fx-cur { font-size: 9.5px; color: var(--text-muted); white-space: nowrap; }
        .import-vat-note { font-size: 9.5px; color: var(--text-muted); font-style: italic; }
        .git-search { width: 180px; padding: 2px 6px !important; border: 1px solid var(--border) !important; border-radius: var(--radius); font-size: 10.5px; background: #fff !important; }
        .git-group-row td { background: var(--primary-light); }
        .saved-po-row-sub { display: flex; justify-content: space-between; gap: 6px; font-size: 10.5px; color: var(--text-muted); margin-top: 2px; }
        .saved-po-row-sub span:first-child { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .dropdown-item {
          padding: 6px 8px; cursor: pointer; font-size: 10.5px; color: var(--text);
          display: flex; justify-content: space-between; align-items: center; gap: 10px;
          border-bottom: 1px solid #f3f4f6;
        }
        .dropdown-item:last-child { border-bottom: none; }
        .dropdown-item:hover { background: var(--primary-light); color: var(--primary); }
        .dropdown-item-main {
          flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left;
          font-weight: 400;
        }
        /* The stock-item dropdown wraps its item code in <strong> (so the code
           stands out while scanning); keep that same weight as the rest of
           the row instead of true bold. */
        .dropdown-item-main strong { font-weight: 400; }
        .dropdown-item-meta {
          font-size: 10.5px; font-weight: 600; white-space: nowrap;
          padding: 2px 6px; border-radius: 4px; background: #f1f5f9; color: var(--text-muted);
        }
        .dropdown-item-meta.warning { background: #fee2e2; color: var(--danger); }
        .dropdown-item-meta.success { background: #dcfce7; color: var(--success); }
        .dropdown-empty { padding: 8px; font-size: 11px; color: var(--text-muted); text-align: center; }
        .dropdown-item-create { color: var(--primary); font-weight: 600; }
        .dropdown-item-create:hover { background: var(--primary-light); }

        .modal-overlay {
          position: fixed; inset: 0; background: rgba(15, 23, 42, .45);
          display: flex; align-items: center; justify-content: center; z-index: 1000;
        }
        .modal-box {
          background: #fff; border-radius: 8px; width: 360px; max-width: 90vw;
          box-shadow: 0 12px 32px rgba(0,0,0,.2); overflow: hidden;
        }
        .modal-box .card-header { border-radius: 0; }
        .modal-box .card-body { padding: 12px; gap: 10px; }
        .modal-actions { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 12px; border-top: 1px solid var(--border); }

        .table-wrap { border: 1px solid var(--border); border-radius: var(--radius); overflow: visible; flex: 1; }
        table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        th {
          background: #fff; color: var(--primary); font-weight: 600; font-size: 9.5px;
          text-transform: uppercase; letter-spacing: .4px; padding: 6px 4px;
          border-bottom: 1px solid var(--border); text-align: center; white-space: nowrap;
        }
        td { padding: 3px 4px; border-bottom: 1px solid var(--border); text-align: center; vertical-align: middle; height: 26px; position: relative; font-size: 10.5px; }
        tbody tr:hover td { background: #f8fafc; }
        tr:last-child td { border-bottom: none; }

        td input {
          border: none; border-bottom: 1px solid transparent; background: transparent;
          padding: 2px 4px; text-align: center; width: 100%; font-size: 10.5px;
          border-radius: 0; height: 22px;
        }
        td input:hover { border-bottom-color: var(--border); }
        td input:focus { border-bottom: 1px solid var(--primary); background: transparent; }
        td input.error { border-bottom: 1px solid var(--danger) !important; background: #fef2f2; }

        td .dropdown-trigger { border-bottom: 1px solid transparent; height: 22px; padding: 2px 20px 2px 4px; color: var(--text-muted); }
        td .dropdown:hover .dropdown-trigger { border-bottom-color: var(--border); }
        td .dropdown-trigger i { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); }
        td .dropdown-menu { width: 380px; left: 0; }

        .text-right { text-align: right; padding-right: 8px !important; }
        .text-bold { font-weight: 600; }
        .text-primary { color: var(--primary); }
        .text-muted { color: var(--text-muted); }

        .icon-btn {
          border: none; background: transparent; color: var(--danger);
          cursor: pointer; padding: 2px 4px; border-radius: 4px; font-size: 12px; opacity: .6;
          transition: all .15s;
        }
        .icon-btn:hover { opacity: 1; background: #fee2e2; transform: scale(1.1); }

        .price-source-badge {
          position: absolute; left: 0; top: -9px; font-size: 8px; font-weight: 700;
          letter-spacing: .3px; padding: 0 3px; border-radius: 3px; text-transform: uppercase;
          pointer-events: none; line-height: 1.4;
        }
        .price-source-badge.supplier { background: #dcfce7; color: var(--success); }
        .price-source-badge.standard { background: #fef3c7; color: #92400e; }

        .bottom-grid {
          display: grid; grid-template-columns: 1.3fr 1fr; gap: 8px;
          padding: 0 16px 10px 16px; flex-shrink: 0;
        }
        .summary-box {
          background: var(--primary-light); border: 1px solid var(--primary-border);
          border-radius: var(--radius); padding: 8px 12px;
          display: flex; flex-direction: column; justify-content: center; gap: 5px;
        }
        .summary-row { display: flex; justify-content: space-between; font-size: 10.5px; color: #334155; }
        .summary-row.total { border-top: 1px solid var(--primary-border); padding-top: 5px; margin-top: 2px; font-size: 13px; font-weight: 700; color: var(--primary); }

        .footer {
          display: flex; justify-content: space-between; align-items: center;
          padding: 10px 20px; border-top: 1px solid var(--border);
          background: #fff; flex-shrink: 0;
        }
        .status-badge { background: #f3f4f6; color: var(--text-muted); font-size: 11px; font-weight: 600; padding: 3px 10px; border-radius: 12px; }
        .footer-actions { display: flex; gap: 8px; }
      `}</style>

      <div className="po-page">
        <div className="app-container">

          <div className="top-header">
            <div className="tab-group">
              <div className="tab-title">{docType === 'goods_in_transit' ? 'Goods In Transit' : 'Purchase Orders'}</div>
              <div className="doc-badge">{docId ? poNumber : (docType === 'goods_in_transit' ? 'New GIT' : 'New PO')}</div>
              {supplierId && (
                <span
                  className={`mode-badge ${isImport ? 'mode-import' : 'mode-local'}`}
                  title={isImport
                    ? 'Import supplier — no VAT on this document; import VAT is paid to customs on the declaration'
                    : 'Local supplier — KSA VAT applies'}
                >
                  <i className={`fa-solid ${isImport ? 'fa-ship' : 'fa-location-dot'}`} />
                  {isImport ? 'Import' : 'Local'} {isGit ? 'GIT' : 'PO'}
                  <span className="mode-badge-cur">{docCurrency}</span>
                  {isImport && <span className="mode-badge-cur">No VAT</span>}
                </span>
              )}
              {isGit && selectedPoNumbers.length > 0 && (
                <span className="origin-tag">Against {selectedPoNumbers.length > 1 ? 'POs' : 'PO'} {selectedPoNumbers.join(', ')}</span>
              )}
            </div>
            <div className="top-actions">
              <button className="po-btn" onClick={startNewGit} title="Start a new goods-in-transit shipment">
                <i className="fa-solid fa-truck-fast" /> New GIT
              </button>
              <div style={{ position: 'relative' }}>
                <button className="po-btn" onClick={toggleSavedList}><i className="fa-regular fa-folder-open" /> Saved POs ({savedCount})</button>
                {savedListOpen && (
                  <div className="saved-po-panel">
                    {savedListLoading ? (
                      <div className="dropdown-empty">Loading…</div>
                    ) : savedDocs.length === 0 ? (
                      <div className="dropdown-empty">No saved purchase orders yet</div>
                    ) : (
                      savedDocs.map((d) => (
                        <div key={d.id} className="saved-po-row" onMouseDown={(e) => { e.preventDefault(); openSavedDoc(d.id); }}>
                          <div className="saved-po-row-main">
                            <span className="saved-po-number">
                              {d.doc_number}
                              <span className="saved-po-type">{d.doc_type === 'goods_in_transit' ? 'GIT' : 'PO'}</span>
                            </span>
                            <span className={`saved-po-status saved-po-status-${d.status.toLowerCase()}`}>{d.status}</span>
                          </div>
                          <div className="saved-po-row-sub">
                            <span>{d.supplier_name || '—'}</span>
                            <span>{d.doc_date ? d.doc_date.split('-').reverse().join('-') : ''}</span>
                            <span>SAR {fmt(Number(d.grand_total) || 0)}</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
              <button className="po-btn">CSV</button>
              <button className="po-btn">JSON</button>
              <button className="po-btn po-btn-primary" onClick={startNewPO}><i className="fa-solid fa-plus" /> New</button>
            </div>
          </div>

          <div className="main-content">

            <div className="top-grid">
              <div className="card">
                <div className="card-header"><i className="fa-solid fa-truck" /> Supplier Details (Sundry Creditors)</div>
                <div className="card-body">
                  <div className="form-row">
                    <label>Supplier Name *</label>
                    {supplierLocked ? (
                      <div className="locked-field">
                        <span dangerouslySetInnerHTML={{ __html: supplierOptions.find(o => o.value === supplierId)?.label || '' }} />
                        <button
                          type="button"
                          className="locked-edit-btn"
                          onClick={() => {
                            if (isGit) {
                              // Changing the supplier of a GIT drops its order lines.
                              setLines([]);
                              setOpenPoCount(0);
                              setGitSearch('');
                            }
                            setSupplierUnlocked(true);
                          }}
                          title="Change supplier"
                        >
                          <i className="fa-solid fa-pen" />
                        </button>
                      </div>
                    ) : (
                      <SearchableDropdown
                        value={supplierId}
                        options={supplierOptions}
                        placeholder="Select Supplier..."
                        onChange={(val) => { handleSupplierChange(val); setSupplierUnlocked(false); }}
                        onCreateNew={(q) => setNewSupplierQuery(q)}
                        createLabel="Add new supplier"
                      />
                    )}
                    {supplierWarning && (
                      <div className={`supplier-flag${supplierBlocked ? ' supplier-flag-blocked' : ''}`}>
                        <i className={`fa-solid ${supplierBlocked ? 'fa-ban' : 'fa-triangle-exclamation'}`} /> {supplierWarning}
                      </div>
                    )}
                  </div>
                  <div className="form-row"><label>Supplier Name (Arabic)</label><input type="text" dir="rtl" value={supplierAr} onChange={e => setSupplierAr(e.target.value)} /></div>
                  <div className="form-grid">
                    <div className="form-row"><label>VAT No. (15-Digit)</label><input type="text" value={vatNo} onChange={e => setVatNo(e.target.value)} /></div>
                    <div className="form-row"><label>Contact Phone</label><input type="text" value={phone} onChange={e => setPhone(e.target.value)} /></div>
                  </div>
                  <div className="form-row"><label>Supplier / Delivery Address</label><input type="text" value={address} onChange={e => setAddress(e.target.value)} /></div>
                </div>
              </div>

              <div className="card">
                <div className="card-header"><i className="fa-solid fa-file-lines" /> PO Info</div>
                <div className="card-body">
                  <div className="input-inline-row">
                    <label>PO Date *</label>
                    <div className="input-wrap"><input type="text" value={poDate} onChange={e => setPoDate(e.target.value)} style={{fontWeight:600}} /></div>
                  </div>
                  <div className="input-inline-row">
                    <label>PO Number *</label>
                    <div className="input-wrap"><input type="text" value={poNumber} onChange={e => setPoNumber(e.target.value)} style={{fontWeight:600}} /></div>
                  </div>
                  {isGit && (
                    <div className="input-inline-row">
                      <label>Orders</label>
                      <div className="input-wrap">
                        <span className="git-orders-note">
                          {supplierId
                            ? (lines.length > 0
                                ? `${lines.length} pending line${lines.length === 1 ? '' : 's'} from ${openPoCount} approved PO${openPoCount === 1 ? '' : 's'}`
                                : 'No pending lines for this supplier')
                            : 'Select a supplier to load pending lines'}
                        </span>
                      </div>
                    </div>
                  )}
                  <div className="input-inline-row">
                    <label>Expected Date</label>
                    <div className="input-wrap">
                      <input
                        type="date"
                        value={expectedDate ? expectedDate.split('-').reverse().join('-') : ''}
                        onChange={(e) => setExpectedDate(e.target.value ? e.target.value.split('-').reverse().join('-') : '')}
                      />
                    </div>
                  </div>
                  <div className="input-inline-row">
                    <label>Requested By</label>
                    <div className="input-wrap">
                      <SearchableDropdown value={requestedBy} options={USERS} placeholder="Select User..." onChange={setRequestedBy} />
                    </div>
                  </div>
                  <div className="input-inline-row">
                    <label>Reference</label>
                    <div className="input-wrap"><input type="text" value={reference} onChange={e => setReference(e.target.value)} /></div>
                  </div>
                </div>
              </div>

              <div className="card">
                <div className="card-header"><i className="fa-solid fa-gear" /> Details</div>
                <div className="card-body">
                  <div className="input-inline-row">
                    <label>Order Mode</label>
                    <div className="input-wrap">
                      <SearchableDropdown value={orderMode} options={MODES} placeholder="Select Mode..." onChange={setOrderMode} />
                    </div>
                  </div>
                  {isImport && (
                    <div className="input-inline-row">
                      <label>FX Rate</label>
                      <div className="input-wrap" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="fx-cur">1 {docCurrency} =</span>
                        <input
                          type="number"
                          step="0.0001"
                          value={fxRate || ''}
                          onChange={(e) => handleFxRateChange(Number(e.target.value))}
                          style={{ fontWeight: 600 }}
                        />
                        <span className="fx-cur">SAR</span>
                      </div>
                    </div>
                  )}
                  <div className="input-inline-row">
                    <label>Branch</label>
                    <div className="input-wrap">
                      <SearchableDropdown value={branch} options={branchOptions} placeholder="Select Branch..." onChange={setBranch} />
                    </div>
                  </div>
                  <div className="input-inline-row">
                    <label>Godown</label>
                    <div className="input-wrap">
                      <SearchableDropdown value={godown} options={godownOptions} placeholder="Select Godown..." onChange={handleGodownChange} />
                    </div>
                  </div>
                  <div className="input-inline-row">
                    <label>Payment</label>
                    <div className="input-wrap">
                      <SearchableDropdown value={payment} options={PAYMENTS} placeholder="Select Terms..." onChange={setPayment} />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="card" style={{ flex: 1 }}>
              <div className="card-header" style={{ justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <i className="fa-solid fa-list" /> {isGit ? 'Pending Lines — enter what is shipping' : 'Purchase Order Line Items'}
                </div>
                {isGit ? (
                  lines.length > 0 && (
                    <input
                      className="git-search"
                      type="text"
                      value={gitSearch}
                      placeholder="Search item or PO…"
                      onChange={(e) => setGitSearch(e.target.value)}
                    />
                  )
                ) : (
                  <button className="po-btn po-btn-primary po-btn-sm" onClick={handleAddRow}><i className="fa-solid fa-plus" /> Add Item Row</button>
                )}
              </div>
              {isGit ? (
              <div className="table-wrap">
                <table>
                  <colgroup>
                    <col style={{ width: '3%' }} /><col style={{ width: '8%' }} /><col style={{ width: '16%' }} />
                    <col style={{ width: '5%' }} /><col style={{ width: '7%' }} /><col style={{ width: '8%' }} />
                    <col style={{ width: '8%' }} /><col style={{ width: '8%' }} /><col style={{ width: '8%' }} />
                    <col style={{ width: '8%' }} /><col style={{ width: '5%' }} /><col style={{ width: '5%' }} />
                    <col style={{ width: '7%' }} /><col style={{ width: '4%' }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>PO NO</th>
                      <th>ITEM / DESCRIPTION</th>
                      <th>UNIT</th>
                      <th>ORDERED</th>
                      <th>SHIPPED EARLIER</th>
                      <th>GIT QTY</th>
                      <th>PENDING</th>
                      <th>{isImport ? `PRICE (${docCurrency})` : 'PRICE'}</th>
                      <th>{isImport ? 'PRICE (SAR)' : 'TAXABLE'}</th>
                      <th>{isImport ? 'LINE TOTAL (SAR)' : 'VAT%'}</th>
                      {!isImport && <><th>VAT AMT</th><th>LINE TOTAL</th></>}
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.length === 0 && (
                      <tr>
                        <td colSpan={14} className="text-muted" style={{ textAlign: 'center', padding: 16 }}>
                          {supplierId ? 'No pending lines for this supplier' : 'Select a supplier to load every pending line'}
                        </td>
                      </tr>
                    )}
                    {lines.length > 0 && gitVisibleLines.length === 0 && (
                      <tr>
                        <td colSpan={14} className="text-muted" style={{ textAlign: 'center', padding: 16 }}>
                          Nothing matches "{gitSearch}"
                        </td>
                      </tr>
                    )}
                    {gitVisibleLines.map((l, i) => {
                      const gross = (Number(l.qty) || 0) * (Number(l.price) || 0);
                      const vatAmt = isImport ? 0 : gross * ((Number(l.vatPct) || 0) / 100);
                      const total = gross + vatAmt;
                      const qty = Number(l.qty) || 0;
                      const pending = Math.max(0, (l.orderedQty ?? 0) - (l.shippedEarlier ?? 0) - qty);
                      const isOver = qty > l.maxQty;
                      const sameItem = lines.filter((x) => x.code === l.code);
                      const isFirstOfItem = gitVisibleLines.filter((x) => x.code === l.code)[0]?.id === l.id;
                      const groupQty = sameItem.reduce((s, x) => s + (Number(x.qty) || 0), 0);
                      const groupOpen = sameItem.reduce((s, x) => s + (x.maxQty || 0), 0);

                      return (
                        <React.Fragment key={l.id}>
                          {sameItem.length > 1 && isFirstOfItem && (
                            <tr className="git-group-row">
                              <td />
                              <td />
                              <td style={{ textAlign: 'left' }}><strong>{l.code}</strong> {l.desc}</td>
                              <td />
                              <td />
                              <td />
                              <td>
                                <input
                                  type="number"
                                  className="text-right"
                                  value={groupQty || ''}
                                  placeholder="0"
                                  onChange={(e) => allocateGroup(l.code, Number(e.target.value))}
                                  title="Total to ship for this item. It is filled oldest PO first."
                                />
                              </td>
                              <td className="text-right text-muted">{Math.max(0, groupOpen - groupQty)}</td>
                              <td colSpan={6} className="text-muted" style={{ textAlign: 'left', fontSize: 10 }}>
                                Open {groupOpen} across {sameItem.length} POs. Fill total goes oldest PO first.
                              </td>
                            </tr>
                          )}
                          <tr>
                            <td className="text-muted">{i + 1}</td>
                            <td className="text-muted">{l.poNumber || '—'}</td>
                            <td style={{ textAlign: 'left' }}>{l.code ? <><strong>{l.code}</strong> — {l.desc}</> : '—'}</td>
                            <td className="text-muted">{l.unit || '—'}</td>
                            <td className="text-right">{l.orderedQty ?? 0}</td>
                            <td className="text-right">{l.shippedEarlier ?? 0}</td>
                            <td>
                              <input
                                type="number"
                                className={`text-right ${isOver ? 'error' : ''}`}
                                value={l.qty || ''}
                                placeholder="0"
                                onChange={(e) => handleQtyChange(l.id, Number(e.target.value))}
                                title={isOver ? `Only ${l.maxQty} left to ship on ${l.poNumber}.` : ''}
                              />
                            </td>
                            <td className="text-right">{pending}</td>
                            {isImport ? (
                              <>
                                <td className="text-right">{fmt(Number(l.priceFx) || 0)}</td>
                                <td className="text-right">{fmt(Number(l.price) || 0)}</td>
                                <td className="text-bold text-primary text-right">{fmt(gross)}</td>
                              </>
                            ) : (
                              <>
                                <td className="text-right">{fmt(Number(l.price) || 0)}</td>
                                <td className="text-bold text-right">{fmt(gross)}</td>
                                <td className="text-right">{l.vatPct || 0}%</td>
                                <td className="text-bold text-right">{fmt(vatAmt)}</td>
                                <td className="text-bold text-primary text-right">{fmt(total)}</td>
                              </>
                            )}
                            <td><button className="icon-btn" onClick={() => handleDeleteRow(l.id)}><i className="fa-solid fa-minus" /></button></td>
                          </tr>
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              ) : (
              <div className="table-wrap">
                <table>
                  <colgroup>
                    {isImport ? (
                      <>
                        <col style={{ width: '4%' }} /><col style={{ width: '36%' }} /><col style={{ width: '7%' }} />
                        <col style={{ width: '8%' }} /><col style={{ width: '11%' }} /><col style={{ width: '11%' }} />
                        <col style={{ width: '19%' }} /><col style={{ width: '4%' }} />
                      </>
                    ) : (
                      <>
                        <col style={{ width: '4%' }} /><col style={{ width: '40%' }} /><col style={{ width: '7%' }} />
                        <col style={{ width: '8%' }} /><col style={{ width: '9%' }} /><col style={{ width: '10%' }} />
                        <col style={{ width: '6%' }} /><col style={{ width: '10%' }} /><col style={{ width: '10%' }} />
                        <col style={{ width: '4%' }} />
                      </>
                    )}
                  </colgroup>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>ITEM / DESCRIPTION</th>
                      <th>UNIT</th>
                      <th>QTY</th>
                      {isImport ? (
                        <>
                          <th>PRICE ({docCurrency})</th>
                          <th>PRICE (SAR)</th>
                          <th>LINE TOTAL (SAR)</th>
                        </>
                      ) : (
                        <>
                          <th>PRICE</th>
                          <th>TAXABLE</th>
                          <th>VAT%</th>
                          <th>VAT AMT</th>
                          <th>LINE TOTAL</th>
                        </>
                      )}
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l, i) => {
                      const gross = (Number(l.qty) || 0) * (Number(l.price) || 0);
                      const vatAmt = isImport ? 0 : gross * ((Number(l.vatPct) || 0) / 100);
                      const total = gross + vatAmt;
                      // On a purchase order, stock on hand is context for deciding
                      // how much to order — never a ceiling. You buy because you are
                      // low, so ordering above the current balance is the normal case
                      // and must not be flagged as an error.
                      const onHand = l.code ? l.maxQty : null;

                      return (
                        <tr key={l.id}>
                          <td className="text-muted">{i + 1}</td>
                          <td style={{ padding: '0 4px', textAlign: 'left' }}>
                            <SearchableDropdown
                              value={l.code}
                              options={itemOptions}
                              placeholder="Select item..."
                              onChange={(val) => handleItemSelect(l.id, val)}
                              onCreateNew={(q) => setNewItemDraft({ rowId: l.id, query: q })}
                              createLabel="Add new item"
                            />
                          </td>
                          <td className="text-muted">{l.unit || '—'}</td>
                          <td>
                            <input
                              type="number"
                              className="text-right"
                              value={l.qty || ''}
                              placeholder="0"
                              onChange={(e) => handleQtyChange(l.id, Number(e.target.value))}
                              title={onHand !== null ? `${onHand} on hand in ${godown || 'this warehouse'}` : ''}
                            />
                            {onHand !== null && (
                              <span className="on-hand-note">{onHand} on hand</span>
                            )}
                          </td>
                          {isImport ? (
                            <>
                              <td><PriceInput className="text-right" value={l.priceFx || 0} onChange={(val) => handlePriceFxChange(l.id, val)} /></td>
                              <td><PriceInput className="text-right" value={l.price} onChange={(val) => handlePriceChange(l.id, val)} /></td>
                              <td className="text-bold text-primary text-right">{fmt(gross)}</td>
                            </>
                          ) : (
                            <>
                              <td>
                                <div style={{ position: 'relative' }}>
                                  <PriceInput className="text-right" value={l.price} onChange={(val) => handlePriceChange(l.id, val)} />
                                  {l.code && (
                                    <span
                                      className={`price-source-badge ${l.isSupplierPrice ? 'supplier' : 'standard'}`}
                                      title={l.isSupplierPrice ? 'This supplier\'s negotiated price' : 'No supplier-specific price on file — showing standard/catalog price'}
                                    >
                                      {l.isSupplierPrice ? 'Supplier' : 'Standard'}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="text-bold text-right">{fmt(gross)}</td>
                              <td><input type="number" value={l.vatPct || ''} placeholder="0" onChange={(e) => handleVatChange(l.id, Number(e.target.value))} /></td>
                              <td className="text-bold text-right">{fmt(vatAmt)}</td>
                              <td className="text-bold text-primary text-right">{fmt(total)}</td>
                            </>
                          )}
                          <td><button className="icon-btn" onClick={() => handleDeleteRow(l.id)}><i className="fa-solid fa-minus" /></button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              )}
            </div>

          </div>

          <div className="bottom-grid">
            <div className="card">
              <div className="card-header" style={{ justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}><i className="fa-solid fa-circle-info" /> Delivery Notes & Instructions</div>
                <button className="po-btn po-btn-sm" style={{ color: 'var(--text)' }}>عربي / EN</button>
              </div>
              <div className="card-body" style={{ gap: 6 }}>
                <div className="form-row" style={{ height: '100%' }}>
                  <label>Remarks / Special Instructions</label>
                  <textarea value={remarks} onChange={e => setRemarks(e.target.value)} />
                </div>
                <input type="text" value={saveState === 'error' ? saveError : 'SAR Zero Only'} readOnly style={{ marginTop: 4, fontWeight: 600, fontSize: 11, color: saveState === 'error' ? 'var(--danger)' : undefined }} />
              </div>
            </div>

            <div className="summary-box">
              {isImport ? (
                <>
                  <div className="summary-row"><span>Subtotal ({docCurrency}):</span><span>{docCurrency} {fmt(totals.subFx)}</span></div>
                  <div className="summary-row"><span>FX Rate:</span><span>{fxRate}</span></div>
                  <div className="summary-row"><span>Subtotal (SAR):</span><span>SAR {fmt(totals.sub)}</span></div>
                  <div className="summary-row"><span>Freight / Extra Charges:</span><span>0</span></div>
                  <div className="summary-row total"><span>{isGit ? 'GIT' : 'PO'} Total ({docCurrency}):</span><span>{docCurrency} {fmt(totals.subFx)}</span></div>
                  <div className="summary-row"><span>Equivalent:</span><span>SAR {fmt(totals.total)}</span></div>
                  <div className="summary-row import-vat-note"><span>Import — VAT paid at customs</span><span /></div>
                </>
              ) : (
                <>
                  <div className="summary-row"><span>Subtotal:</span><span>SAR {fmt(totals.sub)}</span></div>
                  <div className="summary-row"><span>Freight / Extra Charges:</span><span>0</span></div>
                  <div className="summary-row"><span>Taxable Amount:</span><span>SAR {fmt(totals.taxable)}</span></div>
                  <div className="summary-row"><span>VAT:</span><span>SAR {fmt(totals.vat)}</span></div>
                  <div className="summary-row total"><span>{isGit ? 'GIT' : 'PO'} Total:</span><span>SAR {fmt(totals.total)}</span></div>
                </>
              )}
            </div>
          </div>

          <div className="footer">
            <div className="status-badge">{saveState === 'saving' ? 'Saving…' : docStatus}</div>
            <div className="footer-actions">
              <button
                className="po-btn"
                disabled={!docId}
                title={docId ? 'Open the printable A4 view' : 'Save the document first'}
                onClick={() => docId && window.open(`/print/po/${docId}`, '_blank', 'noopener')}
              >
                <i className="fa-solid fa-print" /> Print
              </button>
              <button className="po-btn" disabled={saveState === 'saving'} onClick={() => persistPurchaseOrder('Draft')}>Save Draft</button>
              <button className="po-btn po-btn-primary" disabled={saveState === 'saving'} onClick={() => persistPurchaseOrder('Approved')}>{docType === 'goods_in_transit' ? 'Approve GIT' : 'Approve PO'}</button>
            </div>
          </div>

        </div>
      </div>

      {newItemDraft && (
        <NewItemModal
          initialDesc={newItemDraft.query}
          onCancel={() => setNewItemDraft(null)}
          onSave={(item) => {
            // Apply the new item straight into the line here (rather than via
            // handleItemSelect) since setStockItems hasn't committed yet and
            // handleItemSelect would look the item up in the old list.
            setStockItems((prev) => [...prev, item]);
            const availableQty = getStockQty(item, godown);
            const { price, isSupplierPrice } = getPriceForSupplier(supplierId, item);
            setLines((prev) => prev.map(l => l.id === newItemDraft.rowId ? {
              ...l,
              code: item.code,
              desc: item.desc,
              unit: item.unit,
              price,
              isSupplierPrice,
              qty: 0,
              vatPct: 0,
              maxQty: availableQty,
            } : l));
            setNewItemDraft(null);
          }}
        />
      )}

      {newSupplierQuery !== null && (
        <NewSupplierModal
          initialName={newSupplierQuery}
          onCancel={() => setNewSupplierQuery(null)}
          onSave={(supplier) => {
            setSuppliers((prev) => [...prev, supplier]);
            handleSupplierChange(supplier.id);
            setSupplierUnlocked(false);
            setNewSupplierQuery(null);
          }}
        />
      )}
    </>
  );
}
