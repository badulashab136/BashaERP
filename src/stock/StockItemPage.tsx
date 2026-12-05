import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import './StockItemPage.css';
import Dropdown from '../components/Dropdown';
import { loadStockGroups, saveStockGroups, type StockGroup } from './StockGroupPage';
import { loadStockCategories, saveStockCategories, type StockCategory } from './StockCategoryPage';
import { useCompany } from '../company/CompanyContext';
import { fetchMasterRows, upsertMasterRow, deleteMasterRow } from '../lib/masterRows';
import { nextDocumentNumber } from '../lib/numbering';
import { ErrorBanner } from '../shared/ui';

/* ─────────────────────────── Types ─────────────────────────── */
interface GodownRow {
  warehouse: string;
  batchNo: string;
  mfgDate: string;
  expiryDate: string;
  qty: number;
  rate: number;
}

export interface StockItem {
  id: string;
  nameEn: string;
  nameAr: string;
  skuCode: string;
  aliasCode: string;
  stockGroup: string;
  stockCategory: string;
  itemRange: string;
  itemClass: string;
  itemType: string;

  baseUom: string;
  enableAltUom: boolean;
  altUom: string;
  altConversionFactor: number;
  descEn: string;
  descAr: string;
  warehouseNotes: string;
  maintainBatches: boolean;
  trackMfgDate: boolean;
  useExpiryDate: boolean;
  setBom: boolean;
  ignoreNegative: boolean;
  costingMethod: string;
  marketValuation: string;
  hsCode: string;
  vatApplicability: string;
  taxabilityType: string;
  vatRate: number;
  supplyType: string;
  zatcaReason: string;
  stdCost: number;
  stdSellingPrice: number;
  wholesaleRate: number;
  mrpRate: number;
  reorderLevel: number;
  moqQty: number;
  leadTimeDays: number;
  defaultSupplier: string;
  godowns: GodownRow[];
  /** Manual quantity corrections and warehouse-to-warehouse transfers, posted
   *  from the Stock Adjustments screen. Optional so existing items (and the
   *  seed data below) don't need a migration — missing means none yet. */
  stockLedgerEntries?: StockLedgerEntry[];
  /** Off hides the item from every Sales/Purchase item picker (new lines
   *  only — existing documents, stock balances and the Item History popup
   *  are unaffected). Optional, like stockLedgerEntries above: missing means
   *  active, so no migration is needed for existing items. */
  active?: boolean;
}

export interface StockLedgerEntry {
  id: string;
  type: 'adjustment' | 'transfer_in' | 'transfer_out';
  warehouseId: string;
  qtyDelta: number;
  reason: string;
  approverName: string;
  date: string;
  createdAt: string;
  transferId?: string;
  docNumber?: string; // Stock Transfer screen's own number series, e.g. "TRF-0001" — absent on adjustments and on transfers posted before this field existed.
  countId?: string; // Groups the variance entries posted together from one Physical Stock Count / Cycle Count session — absent on ordinary manual adjustments and transfers.
}

interface Toast { id: number; msg: string; }
interface ConfirmState { open: boolean; title: string; body: string; onOk: () => void; }

/* ─────────────────────────── Constants ─────────────────────────── */
const STORAGE_KEY = 'tallyprime_ksa_stock_items_v2';

const GROUPS = {
  baseUom: ['Pcs', 'Box', 'Carton', 'Kg', 'Ltr', 'Set'],
  altUom: ['Box', 'Carton', 'Set', 'Pcs'],
  costingMethod: ['Avg. Cost', 'FIFO', 'LIFO Annual', 'LIFO Perpetual', 'Last Purchase Cost', 'Standard Cost'],
  marketValuation: ['Avg. Price', 'Last Sale Price', 'Std. Price'],
  vatApplicability: ['Applicable (ZATCA)', 'Exempt', 'Zero-Rated', 'Out of Scope'],
  taxabilityType: ['Taxable 15% Standard', 'Zero-Rated 0%', 'Exempt'],
  vatRate: ['15', '5', '0'],
  supplyType: ['Goods', 'Services'],
};

const BLANK_ITEM: StockItem = {
  id: '', nameEn: '', nameAr: '', skuCode: '', aliasCode: '',
  stockGroup: 'Primary', stockCategory: 'General',
  itemRange: '', itemClass: '', itemType: '',
  baseUom: 'Pcs',
  enableAltUom: false, altUom: 'Box', altConversionFactor: 12,
  descEn: '', descAr: '', warehouseNotes: '',
  maintainBatches: false, trackMfgDate: false, useExpiryDate: false,
  setBom: false, ignoreNegative: false,
  costingMethod: 'Avg. Cost', marketValuation: 'Avg. Price', hsCode: '',
  vatApplicability: 'Applicable (ZATCA)', taxabilityType: 'Taxable 15% Standard', vatRate: 15,
  supplyType: 'Goods', zatcaReason: '',
  stdCost: 0, stdSellingPrice: 0, wholesaleRate: 0, mrpRate: 0,
  reorderLevel: 0, moqQty: 1, leadTimeDays: 7, defaultSupplier: '',
  godowns: [], active: true,
};

const INITIAL_KSA_ITEMS: StockItem[] = [
  {
    id: 'ITM-0001', nameEn: 'Samsung Galaxy S24 Ultra', nameAr: 'سامسونج جالاكسي إس 24 ألترا',
    skuCode: 'SAM-S24U-256', aliasCode: 'SGS24U',
    stockGroup: 'Electronics & IT', stockCategory: 'Tier-1 OEM',
    itemRange: '', itemClass: '', itemType: '',
    baseUom: 'Pcs', enableAltUom: false, altUom: 'Box', altConversionFactor: 1,
    descEn: 'Samsung Galaxy S24 Ultra 256GB Titanium Black', descAr: 'جوال سامسونج 256 جيجا أسود تيتانيوم',
    warehouseNotes: 'Handle with care – fragile electronics',
    maintainBatches: true, trackMfgDate: true, useExpiryDate: false,
    setBom: false, ignoreNegative: true,
    costingMethod: 'FIFO', marketValuation: 'Last Sale Price', hsCode: '8517.12.00',
    vatApplicability: 'Applicable (ZATCA)', taxabilityType: 'Taxable 15% Standard', vatRate: 15,
    supplyType: 'Goods', zatcaReason: '',
    stdCost: 3800, stdSellingPrice: 4499, wholesaleRate: 4100, mrpRate: 4799,
    reorderLevel: 10, moqQty: 1, leadTimeDays: 14, defaultSupplier: 'Samsung KSA',
    godowns: [
      { warehouse: 'Main Warehouse - Riyadh', batchNo: 'BATCH-S24-2024-01', mfgDate: '2024-01-10', expiryDate: '', qty: 48, rate: 3800 },
      { warehouse: 'Showroom Store', batchNo: 'BATCH-S24-2024-01', mfgDate: '2024-01-10', expiryDate: '', qty: 12, rate: 3800 },
    ],
  },
  {
    id: 'ITM-0002', nameEn: 'Nescafé Gold 200g', nameAr: 'نسكافيه جولد 200 جرام',
    skuCode: 'NSC-GOLD-200', aliasCode: 'NSGOLD',
    stockGroup: 'FMCG & Beverages', stockCategory: 'Fast Moving (A-Class)',
    itemRange: '', itemClass: '', itemType: '',
    baseUom: 'Pcs', enableAltUom: true, altUom: 'Carton', altConversionFactor: 24,
    descEn: 'Nescafé Gold Blend Instant Coffee 200g Jar', descAr: 'قهوة نسكافيه جولد فورية 200 جرام',
    warehouseNotes: 'Store in cool, dry place – away from direct sunlight',
    maintainBatches: true, trackMfgDate: true, useExpiryDate: true,
    setBom: false, ignoreNegative: false,
    costingMethod: 'Avg. Cost', marketValuation: 'Avg. Price', hsCode: '2101.11.00',
    vatApplicability: 'Zero-Rated', taxabilityType: 'Zero-Rated 0%', vatRate: 0,
    supplyType: 'Goods', zatcaReason: 'Basic foodstuff – Zero-Rated per ZATCA',
    stdCost: 32, stdSellingPrice: 42, wholesaleRate: 38, mrpRate: 45,
    reorderLevel: 100, moqQty: 24, leadTimeDays: 5, defaultSupplier: 'Nestlé Arabia',
    godowns: [
      { warehouse: 'Main Warehouse - Riyadh', batchNo: 'NSC-MFG-2024-03', mfgDate: '2024-03-01', expiryDate: '2026-02-28', qty: 480, rate: 32 },
      { warehouse: 'Jeddah Distribution Center', batchNo: 'NSC-MFG-2024-03', mfgDate: '2024-03-01', expiryDate: '2026-02-28', qty: 240, rate: 32 },
    ],
  },
  {
    id: 'ITM-0003', nameEn: 'Toyota Camry Air Filter', nameAr: 'فلتر هواء تويوتا كامري',
    skuCode: 'TOY-AF-CAMRY-V6', aliasCode: 'TCAMAF',
    stockGroup: 'Industrial Spare Parts', stockCategory: 'Tier-1 OEM',
    itemRange: '', itemClass: '', itemType: '',
    baseUom: 'Pcs', enableAltUom: false, altUom: 'Box', altConversionFactor: 10,
    descEn: 'OEM Air Filter for Toyota Camry 2.5L 2018-2024', descAr: 'فلتر هواء أصلي تويوتا كامري 2.5 لتر',
    warehouseNotes: 'OEM parts – verify part number before dispatch',
    maintainBatches: false, trackMfgDate: false, useExpiryDate: false,
    setBom: false, ignoreNegative: false,
    costingMethod: 'Avg. Cost', marketValuation: 'Last Sale Price', hsCode: '8421.31.00',
    vatApplicability: 'Applicable (ZATCA)', taxabilityType: 'Taxable 15% Standard', vatRate: 15,
    supplyType: 'Goods', zatcaReason: '',
    stdCost: 85, stdSellingPrice: 145, wholesaleRate: 120, mrpRate: 165,
    reorderLevel: 20, moqQty: 5, leadTimeDays: 7, defaultSupplier: 'Toyota Parts Arabia',
    godowns: [
      { warehouse: 'Dammam Port Hub', batchNo: '', mfgDate: '', expiryDate: '', qty: 150, rate: 85 },
      { warehouse: 'Main Warehouse - Riyadh', batchNo: '', mfgDate: '', expiryDate: '', qty: 60, rate: 85 },
    ],
  },
  {
    id: 'ITM-0004', nameEn: 'Panadol Extra 500mg', nameAr: 'بنادول إكسترا 500 ملجم',
    skuCode: 'PAN-EXT-500-24', aliasCode: 'PANEXT',
    stockGroup: 'Medical & Pharma', stockCategory: 'Cold Chain',
    itemRange: '', itemClass: '', itemType: '',
    baseUom: 'Box', enableAltUom: true, altUom: 'Carton', altConversionFactor: 12,
    descEn: 'Panadol Extra 500mg + 65mg Caffeine – 24 Tablets', descAr: 'بنادول إكسترا 500 ملجم + 65 ملجم كافيين – 24 قرص',
    warehouseNotes: 'Pharmaceutical – store below 25°C, batch traceability mandatory',
    maintainBatches: true, trackMfgDate: true, useExpiryDate: true,
    setBom: false, ignoreNegative: true,
    costingMethod: 'FIFO', marketValuation: 'Std. Price', hsCode: '3004.90.10',
    vatApplicability: 'Exempt', taxabilityType: 'Exempt', vatRate: 0,
    supplyType: 'Goods', zatcaReason: 'Registered pharmaceutical – VAT Exempt per ZATCA',
    stdCost: 8.5, stdSellingPrice: 14, wholesaleRate: 11.5, mrpRate: 16,
    reorderLevel: 50, moqQty: 12, leadTimeDays: 10, defaultSupplier: 'GSK Arabia',
    godowns: [
      { warehouse: 'Main Warehouse - Riyadh', batchNo: 'GSK-2024-JAN-R1', mfgDate: '2024-01-15', expiryDate: '2027-01-14', qty: 600, rate: 8.5 },
    ],
  },
  {
    id: 'ITM-0005', nameEn: 'Portland Cement OPC 50kg', nameAr: 'أسمنت بورتلاند عادي 50 كجم',
    skuCode: 'CEM-OPC-50KG', aliasCode: 'CEMOPC',
    stockGroup: 'Building Materials', stockCategory: 'General',
    itemRange: '', itemClass: '', itemType: '',
    baseUom: 'Kg', enableAltUom: true, altUom: 'Box', altConversionFactor: 50,
    descEn: 'OPC 42.5R Portland Cement – 50kg bag (SASO approved)', descAr: 'أسمنت بورتلاند 42.5 – كيس 50 كجم (معتمد SASO)',
    warehouseNotes: 'Keep dry – stack max 10 bags high – check for lumps before dispatch',
    maintainBatches: false, trackMfgDate: true, useExpiryDate: true,
    setBom: false, ignoreNegative: false,
    costingMethod: 'Avg. Cost', marketValuation: 'Avg. Price', hsCode: '2523.29.00',
    vatApplicability: 'Applicable (ZATCA)', taxabilityType: 'Taxable 15% Standard', vatRate: 15,
    supplyType: 'Goods', zatcaReason: '',
    stdCost: 18, stdSellingPrice: 25, wholesaleRate: 22, mrpRate: 28,
    reorderLevel: 500, moqQty: 100, leadTimeDays: 3, defaultSupplier: 'YAMAMAH Cement',
    godowns: [
      { warehouse: 'Main Warehouse - Riyadh', batchNo: '', mfgDate: '2024-02-01', expiryDate: '2024-08-01', qty: 2000, rate: 18 },
      { warehouse: 'Dammam Port Hub', batchNo: '', mfgDate: '2024-02-01', expiryDate: '2024-08-01', qty: 5000, rate: 18 },
    ],
  },
];

/* ─── Warehouse master (shared store — read-only here) ───
   Godown rows look up warehouses from the same Warehouse master that GRN and
   Purchase Order use (Company Profile → Warehouses), instead of a hardcoded list. */
interface WarehouseRef { id: string; nameEn: string; active: boolean; }
const WH_STORAGE = 'ksa_erp_warehouses_v1';
function loadWarehouseRefs(): WarehouseRef[] {
  try {
    const raw = localStorage.getItem(WH_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return data.filter((w: any) => w.active !== false).map((w: any) => ({ id: w.id, nameEn: w.nameEn, active: w.active !== false }));
    }
  } catch {}
  return [];
}

export function loadItems(): StockItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(INITIAL_KSA_ITEMS));
  return INITIAL_KSA_ITEMS;
}

export function saveItems(items: StockItem[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

function newId(items: StockItem[]): string {
  const nums = items.map(i => parseInt(i.id.replace('ITM-', ''), 10)).filter(n => !isNaN(n));
  const next = nums.length ? Math.max(...nums) + 1 : 1;
  return `ITM-${String(next).padStart(4, '0')}`;
}

/* ─────────────────────────── Helpers ─────────────────────────── */
function vatCascade(applicability: string): Pick<StockItem, 'taxabilityType' | 'vatRate'> {
  if (applicability === 'Zero-Rated') return { taxabilityType: 'Zero-Rated 0%', vatRate: 0 };
  if (applicability === 'Exempt' || applicability === 'Out of Scope') return { taxabilityType: 'Exempt', vatRate: 0 };
  return { taxabilityType: 'Taxable 15% Standard', vatRate: 15 };
}

function fmtSAR(n: number) {
  return n.toLocaleString('en-SA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/* ─────────────────────────── Component ─────────────────────────── */
/* ── Classification helpers (read from masters localStorage) ── */
function loadRctById(key: string): {id:string;nameEn:string}[] {
  try { const d = localStorage.getItem(key); if(d) return JSON.parse(d); } catch{}
  return [];
}

export default function StockItemPage() {
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;
  const [items, setItems] = useState<StockItem[]>(() => loadItems());
  // Item code -> the `master_rows` row's real uuid, once synced to Supabase.
  const [dbIds, setDbIds] = useState<Record<string, string>>({});
  const [form, setForm] = useState<StockItem>({ ...BLANK_ITEM });

  // Real data lives in Supabase (`master_rows`, collection 'stockItems'), scoped to the
  // open company — kept here rather than the narrower typed `stock_items` table because
  // this form (godown batches, BOM, ZATCA fields) is far richer than that table's columns.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const { rows, error } = await fetchMasterRows<StockItem>(companyId, 'stockItems');
      if (!active) return;
      if (error) { setLoadError(`Could not refresh stock items from the server — showing your last saved data. (${error})`); return; }
      setLoadError(null);
      if (rows.length === 0) return;
      const list = rows.map((r) => r.data);
      setItems(list);
      saveItems(list);
      setDbIds(Object.fromEntries(rows.map((r) => [r.code || r.data.id, r.id])));
    })();
    return () => { active = false; };
  }, [companyId, reloadKey]);

  /* ── Dynamic masters ── */
  const [stockGroups, setStockGroups]         = useState<StockGroup[]>(() => loadStockGroups());
  const [stockCategories, setStockCategories] = useState<StockCategory[]>(() => loadStockCategories());
  const [warehouseRefs] = useState<WarehouseRef[]>(() => loadWarehouseRefs());
  const warehouseNames = warehouseRefs.map(w => w.nameEn);
  const [miniPopover, setMiniPopover]         = useState<'group' | 'category' | 'range' | 'class' | 'type' | 'unit' | null>(null);
  const [miniEditId, setMiniEditId]           = useState<string | null>(null);
  const [miniEditName, setMiniEditName]       = useState('');
  const [miniNewName, setMiniNewName]         = useState('');
  const [units, setUnits]                     = useState<{id:string;nameEn:string;active:boolean}[]>(() => loadUnits());
  const [miniUnitTarget, setMiniUnitTarget]   = useState<'base' | 'alt'>('base');
  const unitNames = units.filter(u => u.active !== false).map(u => u.nameEn);

  const groupNames    = stockGroups.filter(g => g.active).map(g => g.nameEn);
  const categoryNames = stockCategories.filter(c => c.active).map(c => c.nameEn);

  function closeMiniPopover() {
    setMiniPopover(null);
    setMiniEditId(null);
    setMiniEditName('');
    setMiniNewName('');
  }

  /* ── Mini popover: group actions ── */
  function miniGroupAdd() {
    const name = miniNewName.trim();
    if (!name) return;
    const existing = loadStockGroups();
    const newGroup: StockGroup = {
      id: 'sg' + Date.now(), code: name.slice(0, 4).toUpperCase(),
      nameEn: name, nameAr: '', description: '', active: true,
    };
    const updated = [...existing, newGroup];
    saveStockGroups(updated);
    setStockGroups(updated);
    setMiniNewName('');
    set('stockGroup', name);
    toast(`✓ Group "${name}" added`);
  }

  function miniGroupDelete(id: string) {
    const existing = loadStockGroups();
    const item = existing.find(g => g.id === id);
    const updated = existing.filter(g => g.id !== id);
    saveStockGroups(updated);
    setStockGroups(updated);
    if (form.stockGroup === item?.nameEn) set('stockGroup', '');
    toast(`🗑 Group deleted`);
  }

  function miniGroupSaveEdit(id: string) {
    const name = miniEditName.trim();
    if (!name) return;
    const existing = loadStockGroups();
    const updated = existing.map(g => g.id === id ? { ...g, nameEn: name } : g);
    saveStockGroups(updated);
    setStockGroups(updated);
    setMiniEditId(null);
    setMiniEditName('');
    toast(`✓ Group renamed`);
  }

  /* ── Mini popover: category actions ── */
  function miniCatAdd() {
    const name = miniNewName.trim();
    if (!name) return;
    const existing = loadStockCategories();
    const newCat: StockCategory = {
      id: 'sc' + Date.now(), code: name.slice(0, 4).toUpperCase(),
      nameEn: name, nameAr: '', parentGroupId: '', description: '', active: true,
    };
    const updated = [...existing, newCat];
    saveStockCategories(updated);
    setStockCategories(updated);
    setMiniNewName('');
    set('stockCategory', name);
    toast(`✓ Category "${name}" added`);
  }

  function miniCatDelete(id: string) {
    const existing = loadStockCategories();
    const item = existing.find(c => c.id === id);
    const updated = existing.filter(c => c.id !== id);
    saveStockCategories(updated);
    setStockCategories(updated);
    if (form.stockCategory === item?.nameEn) set('stockCategory', '');
    toast(`🗑 Category deleted`);
  }

  function miniCatSaveEdit(id: string) {
    const name = miniEditName.trim();
    if (!name) return;
    const existing = loadStockCategories();
    const updated = existing.map(c => c.id === id ? { ...c, nameEn: name } : c);
    saveStockCategories(updated);
    setStockCategories(updated);
    setMiniEditId(null);
    setMiniEditName('');
    toast(`✓ Category renamed`);
  }

  /* ── RCT storage helpers ── */
  const SK_RANGE = 'ksa_erp_range_v1';
  const SK_CLASS = 'ksa_erp_class_v1';
  const SK_TYPE  = 'ksa_erp_type_v1';
  const SK_UNIT  = 'ksa_erp_unit_v1';
  function saveRanges(d: {id:string;nameEn:string;nameAr:string;active:boolean}[]) { try { localStorage.setItem(SK_RANGE, JSON.stringify(d)); } catch {} }
  function saveClasses(d: {id:string;rangeId:string;nameEn:string;nameAr:string;active:boolean}[]) { try { localStorage.setItem(SK_CLASS, JSON.stringify(d)); } catch {} }
  function saveTypes(d: {id:string;classId:string;nameEn:string;nameAr:string;active:boolean}[]) { try { localStorage.setItem(SK_TYPE, JSON.stringify(d)); } catch {} }
  function loadUnits(): {id:string;nameEn:string;active:boolean}[] {
    try {
      const raw = localStorage.getItem(SK_UNIT);
      if (raw) { const data = JSON.parse(raw); if (Array.isArray(data)) return data; }
    } catch {}
    const seed = ['Pcs', 'Box', 'Carton', 'Kg', 'Ltr', 'Set'].map((n, i) => ({ id: 'unit-seed-' + i, nameEn: n, active: true }));
    try { localStorage.setItem(SK_UNIT, JSON.stringify(seed)); } catch {}
    return seed;
  }
  function saveUnits(d: {id:string;nameEn:string;active:boolean}[]) { try { localStorage.setItem(SK_UNIT, JSON.stringify(d)); } catch {} }

  /* ── Mini popover: range actions ── */
  function miniRangeAdd() {
    const name = miniNewName.trim(); if (!name) return;
    const newItem = { id: 'rng' + Date.now(), nameEn: name, nameAr: '', active: true };
    const updated = [...rctRanges, newItem];
    saveRanges(updated); setRctRanges(updated as typeof rctRanges);
    setMiniNewName(''); set('itemRange', name); toast(`✓ Range "${name}" added`);
  }
  function miniRangeDelete(id: string) {
    const item = rctRanges.find(r => r.id === id);
    const updated = rctRanges.filter(r => r.id !== id);
    saveRanges(updated); setRctRanges(updated);
    if (form.itemRange === item?.nameEn) set('itemRange', '');
    toast(`🗑 Range deleted`);
  }
  function miniRangeSaveEdit(id: string) {
    const name = miniEditName.trim(); if (!name) return;
    const updated = rctRanges.map(r => r.id === id ? { ...r, nameEn: name } : r);
    saveRanges(updated); setRctRanges(updated);
    setMiniEditId(null); setMiniEditName(''); toast(`✓ Range renamed`);
  }

  /* ── Mini popover: class actions ── */
  function miniClassAdd() {
    const name = miniNewName.trim(); if (!name) return;
    const selRange = rctRanges.find(r => r.nameEn === form.itemRange);
    const newItem = { id: 'cls' + Date.now(), rangeId: selRange?.id ?? '', nameEn: name, nameAr: '', active: true };
    const updated = [...rctClasses, newItem];
    saveClasses(updated); setRctClasses(updated);
    setMiniNewName(''); set('itemClass', name); toast(`✓ Class "${name}" added`);
  }
  function miniClassDelete(id: string) {
    const item = rctClasses.find(c => c.id === id);
    const updated = rctClasses.filter(c => c.id !== id);
    saveClasses(updated); setRctClasses(updated);
    if (form.itemClass === item?.nameEn) set('itemClass', '');
    toast(`🗑 Class deleted`);
  }
  function miniClassSaveEdit(id: string) {
    const name = miniEditName.trim(); if (!name) return;
    const updated = rctClasses.map(c => c.id === id ? { ...c, nameEn: name } : c);
    saveClasses(updated); setRctClasses(updated);
    setMiniEditId(null); setMiniEditName(''); toast(`✓ Class renamed`);
  }

  /* ── Mini popover: type actions ── */
  function miniTypeAdd() {
    const name = miniNewName.trim(); if (!name) return;
    const selClass = rctClasses.find(c => c.nameEn === form.itemClass);
    const newItem = { id: 'typ' + Date.now(), classId: selClass?.id ?? '', nameEn: name, nameAr: '', active: true };
    const updated = [...rctTypes, newItem];
    saveTypes(updated); setRctTypes(updated);
    setMiniNewName(''); set('itemType', name); toast(`✓ Type "${name}" added`);
  }
  function miniTypeDelete(id: string) {
    const item = rctTypes.find(t => t.id === id);
    const updated = rctTypes.filter(t => t.id !== id);
    saveTypes(updated); setRctTypes(updated);
    if (form.itemType === item?.nameEn) set('itemType', '');
    toast(`🗑 Type deleted`);
  }
  function miniTypeSaveEdit(id: string) {
    const name = miniEditName.trim(); if (!name) return;
    const updated = rctTypes.map(t => t.id === id ? { ...t, nameEn: name } : t);
    saveTypes(updated); setRctTypes(updated);
    setMiniEditId(null); setMiniEditName(''); toast(`✓ Type renamed`);
  }

  /* ── Mini popover: unit actions ── */
  function miniUnitAdd() {
    const name = miniNewName.trim(); if (!name) return;
    const newItem = { id: 'unit' + Date.now(), nameEn: name, active: true };
    const updated = [...units, newItem];
    saveUnits(updated); setUnits(updated);
    setMiniNewName('');
    set(miniUnitTarget === 'alt' ? 'altUom' : 'baseUom', name);
    toast(`✓ Unit "${name}" added`);
  }
  function miniUnitDelete(id: string) {
    const item = units.find(u => u.id === id);
    const updated = units.filter(u => u.id !== id);
    saveUnits(updated); setUnits(updated);
    if (item && form.baseUom === item.nameEn) set('baseUom', '');
    if (item && form.altUom === item.nameEn) set('altUom', '');
    toast(`🗑 Unit deleted`);
  }
  function miniUnitSaveEdit(id: string) {
    const name = miniEditName.trim(); if (!name) return;
    const item = units.find(u => u.id === id);
    const updated = units.map(u => u.id === id ? { ...u, nameEn: name } : u);
    saveUnits(updated); setUnits(updated);
    if (item && form.baseUom === item.nameEn) set('baseUom', name);
    if (item && form.altUom === item.nameEn) set('altUom', name);
    setMiniEditId(null); setMiniEditName(''); toast(`✓ Unit renamed`);
  }

  /* classification data from masters */
  const [rctRanges, setRctRanges] = useState<{id:string;nameEn:string;nameAr:string;active:boolean}[]>(() => loadRctById('ksa_erp_range_v1') as {id:string;nameEn:string;nameAr:string;active:boolean}[]);
  const [rctClasses,setRctClasses] = useState<{id:string;rangeId:string;nameEn:string;nameAr:string;active:boolean}[]>([]);
  const [rctTypes,  setRctTypes]   = useState<{id:string;classId:string;nameEn:string;nameAr:string;active:boolean}[]>([]);
  /* load full class/type lists once */
  useEffect(() => {
    try {
      const cd = localStorage.getItem('ksa_erp_class_v1');
      if(cd) setRctClasses(JSON.parse(cd));
      const td = localStorage.getItem('ksa_erp_type_v1');
      if(td) setRctTypes(JSON.parse(td));
    } catch {}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rangeNames = rctRanges.map(r=>r.nameEn);
  const classesForRange = form.itemRange ? rctClasses.filter(c=>{ const r=rctRanges.find(x=>x.nameEn===form.itemRange); return r && c.rangeId===r.id; }) : rctClasses;
  const classNames = classesForRange.map(c=>c.nameEn);
  const typesForClass = form.itemClass ? rctTypes.filter(t=>{ const c=rctClasses.find(x=>x.nameEn===form.itemClass); return c && t.classId===c.id; }) : rctTypes;
  const typeNames = typesForClass.map(t=>t.nameEn);

  const [activeTab, setActiveTab] = useState(0);
  const [drawerSearch, setDrawerSearch] = useState('');
  const [drawerGroup, setDrawerGroup] = useState('All');
  const [drawerCategory, setDrawerCategory] = useState('All');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirm, setConfirm] = useState<ConfirmState>({ open: false, title: '', body: '', onOk: () => {} });
  const [validationMsg, setValidationMsg] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const returnToRef = useRef<string | null>(null);

  // Lands on the list, same as Customers/Suppliers — except when opened as a
  // quick-add from another module (e.g. Purchase Order "+ Add" on an unknown
  // stock item), which should drop straight into a blank form as before.
  const [view, setView] = useState<'list' | 'form'>(() => {
    const params = new URLSearchParams(location.search);
    return (params.get('returnTo') || params.get('quickAdd')) ? 'form' : 'list';
  });

  // Quick-add from another module (e.g. Purchase Order "+ Add" on an unknown stock item)
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const quickAdd = params.get('quickAdd');
    const returnTo = params.get('returnTo');
    if (returnTo) returnToRef.current = returnTo;
    if (quickAdd) {
      setForm({ ...BLANK_ITEM, nameEn: quickAdd });
      setIsEditing(false);
      setActiveTab(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toastRef = useRef(0);

  /* ── Keyboard shortcuts ── */
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === 's') { e.preventDefault(); handleSave(); }
      if (e.ctrlKey && e.key === 'l') { e.preventDefault(); setView(v => (v === 'list' ? 'form' : 'list')); }
      if (e.key === 'F1') { e.preventDefault(); setActiveTab(0); }
      if (e.key === 'F2') { e.preventDefault(); setActiveTab(1); }
      if (e.key === 'Escape') { setConfirm(c => ({ ...c, open: false })); closeMiniPopover(); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, items]);

  const toast = useCallback((msg: string) => {
    const id = ++toastRef.current;
    setToasts(t => [...t, { id, msg }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 2500);
  }, []);

  /* ── Form helpers ── */
  function set<K extends keyof StockItem>(k: K, v: StockItem[K]) {
    setForm(f => ({ ...f, [k]: v }));
  }

  function handleVatChange(val: string) {
    const extra = vatCascade(val);
    setForm(f => ({ ...f, vatApplicability: val, ...extra }));
  }

  function handleBatchToggle(val: boolean) {
    setForm(f => ({ ...f, maintainBatches: val, trackMfgDate: val ? f.trackMfgDate : false, useExpiryDate: val ? f.useExpiryDate : false }));
  }

  /* ── Save ── */
  async function handleSave() {
    if (!form.nameEn.trim()) { setValidationMsg('Item name (English) is required.'); return; }
    if (!form.skuCode.trim()) { setValidationMsg('SKU Code is required.'); return; }
    setValidationMsg('');
    // A gapless number from the DB when we can get one (safe under concurrent users);
    // otherwise fall back to the old client-side max+1 scan.
    const newItemId = isEditing ? form.id : (companyId && await nextDocumentNumber(companyId, 'stockItem', 'ITM-')) || newId(items);
    const updated = isEditing
      ? items.map(i => i.id === form.id ? { ...form } : i)
      : [...items, { ...form, id: newItemId }];
    setItems(updated);
    saveItems(updated);
    const savedItem = isEditing ? form : updated[updated.length - 1];
    if (companyId) {
      const rowId = dbIds[savedItem.id] || crypto.randomUUID();
      void upsertMasterRow(companyId, 'stockItems', rowId, savedItem.id, savedItem).then((err) => {
        if (!err) setDbIds((prev) => ({ ...prev, [savedItem.id]: rowId }));
        else toast(`Saved locally, but could not sync: ${err}`);
      });
    }
    if (returnToRef.current === 'purchase-order') {
      navigate('/purchase-order');
      return;
    }
    if (returnToRef.current === 'sales-order') {
      navigate('/sales-order');
      return;
    }
    if (returnToRef.current === 'sales-invoice') {
      navigate('/sales-invoice');
      return;
    }
    if (returnToRef.current === 'purchase-invoice') {
      navigate('/purchase-invoice');
      return;
    }
    if (returnToRef.current === 'delivery-note') {
      navigate('/delivery-note');
      return;
    }
    toast(isEditing ? `✓ ${form.nameEn} updated` : `✓ ${form.nameEn} saved`);
    setIsEditing(false);
    setForm({ ...BLANK_ITEM });
    setActiveTab(0);
    setView('list');
  }

  /* ── New / Load ── */
  function handleNew() {
    setForm({ ...BLANK_ITEM });
    setIsEditing(false);
    setActiveTab(0);
    setValidationMsg('');
    setView('form');
  }

  function handleLoad(item: StockItem) {
    setForm({ ...item });
    setIsEditing(true);
    setActiveTab(0);
    setValidationMsg('');
    setView('form');
    toast(`📋 Loaded: ${item.nameEn}`);
  }

  /* ── Delete ── */
  function handleDelete(id: string) {
    const item = items.find(i => i.id === id);
    setConfirm({
      open: true,
      title: 'Delete Stock Item',
      body: `Are you sure you want to delete "${item?.nameEn}"? This cannot be undone.`,
      onOk: () => {
        const updated = items.filter(i => i.id !== id);
        setItems(updated);
        saveItems(updated);
        const rowId = dbIds[id];
        if (companyId && rowId) void deleteMasterRow(rowId);
        if (form.id === id) { setForm({ ...BLANK_ITEM }); setIsEditing(false); setView('list'); }
        toast('🗑 Item deleted');
        setConfirm(c => ({ ...c, open: false }));
      },
    });
  }

  /* ── Godown helpers ── */
  function addGodownRow() {
    setForm(f => ({ ...f, godowns: [...f.godowns, { warehouse: warehouseNames[0] || '', batchNo: '', mfgDate: '', expiryDate: '', qty: 0, rate: 0 }] }));
  }
  function removeGodownRow(idx: number) {
    setForm(f => ({ ...f, godowns: f.godowns.filter((_, i) => i !== idx) }));
  }
  function setGodownField(idx: number, k: keyof GodownRow, v: string | number) {
    setForm(f => ({ ...f, godowns: f.godowns.map((r, i) => i === idx ? { ...r, [k]: v } : r) }));
  }

  /* ── Computed ── */
  const totalQty = form.godowns.reduce((s, r) => s + (r.qty || 0), 0);
  const totalAmt = form.godowns.reduce((s, r) => s + (r.qty || 0) * (r.rate || 0), 0);
  const vatAmt = (form.stdSellingPrice || 0) * (form.vatRate / 100);
  const totalIncVat = (form.stdSellingPrice || 0) + vatAmt;
  const grossMargin = form.stdSellingPrice && form.stdCost
    ? ((form.stdSellingPrice - form.stdCost) / form.stdSellingPrice) * 100
    : 0;

  /* ── CSV Export ── */
  function exportCSV() {
    const headers = ['ID', 'Name EN', 'Name AR', 'SKU', 'Group', 'Category', 'Base UOM', 'Costing Method', 'VAT Applicability', 'Std Cost', 'Std Selling Price', 'Total Qty'];
    const rows = items.map(it => [
      it.id, it.nameEn, it.nameAr, it.skuCode, it.stockGroup, it.stockCategory, it.baseUom,
      it.costingMethod, it.vatApplicability, it.stdCost, it.stdSellingPrice,
      it.godowns.reduce((s, r) => s + r.qty, 0),
    ]);
    const csv = '﻿' + [headers, ...rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'stock_items.csv'; a.click();
    URL.revokeObjectURL(url);
    toast('📊 CSV exported');
  }

  /* ── Drawer filter ── */
  const filteredItems = items.filter(it => {
    const q = drawerSearch.toLowerCase();
    if (q && !it.nameEn.toLowerCase().includes(q) && !it.nameAr.includes(q) && !it.skuCode.toLowerCase().includes(q)) return false;
    if (drawerGroup !== 'All' && it.stockGroup !== drawerGroup) return false;
    if (drawerCategory !== 'All' && it.stockCategory !== drawerCategory) return false;
    return true;
  });

  /* ─────────────────────────── Render ─────────────────────────── */
  return (
    <div className="si-page">
      {view === 'list' && (
        <>
          {/* ── List header ── */}
          <div className="si-header">
            <div className="si-header-left">
              <h1 className="si-page-title">Stock Item Master</h1>
              <p className="si-page-subtitle">{items.length} item{items.length !== 1 ? 's' : ''} · ZATCA Phase 2</p>
            </div>
            <div className="si-header-right">
              <button className="si-btn si-btn-sm" onClick={exportCSV}>
                <i className="fa-solid fa-file-csv" /> Export CSV
              </button>
              <button className="si-btn-primary" onClick={handleNew}>
                <i className="fa-solid fa-plus" /> New Item
              </button>
            </div>
          </div>

          <div className="si-drawer-filter">
            <div className="si-field">
              <label className="si-label"><span>Search</span></label>
              <input className="si-input" placeholder="Name, SKU, barcode…" value={drawerSearch} onChange={e => setDrawerSearch(e.target.value)} />
            </div>
            <div className="si-field">
              <label className="si-label"><span>Group</span></label>
              <Dropdown options={['All', ...groupNames]} value={drawerGroup} onChange={setDrawerGroup} placeholder="All Groups" />
            </div>
            <div className="si-field">
              <label className="si-label"><span>Category</span></label>
              <Dropdown options={['All', ...categoryNames]} value={drawerCategory} onChange={setDrawerCategory} placeholder="All Categories" />
            </div>
          </div>

          <div className="si-drawer-body">
            {filteredItems.length === 0 ? (
              <div style={{ textAlign: 'center', color: '#9ca3af', padding: '40px 24px', fontSize: 13 }}>
                <i className="fa-solid fa-boxes" style={{ fontSize: 24, display: 'block', marginBottom: 8 }} />
                {items.length === 0 ? 'No stock items yet — click "New Item"' : 'No items match your filter'}
              </div>
            ) : filteredItems.map(it => (
              <div key={it.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                <div style={{ display: 'flex', alignItems: 'center', padding: '12px 24px', gap: 10 }}>
                  <button className={`si-expand-btn${expandedId === it.id ? ' expanded' : ''}`} onClick={() => setExpandedId(expandedId === it.id ? null : it.id)}>
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M5 3l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  </button>
                  <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => handleLoad(it)}>
                    <div style={{ fontWeight: 600, fontSize: 13.5, color: '#111827', display: 'flex', alignItems: 'center', gap: 8 }}>
                      {it.nameEn}
                      <span className="si-badge si-badge-blue" style={{ fontSize: 10 }}>{it.id}</span>
                      {it.active === false && <span className="si-badge si-badge-red" style={{ fontSize: 10 }}>Inactive</span>}
                    </div>
                    <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2, display: 'flex', gap: 12 }}>
                      <span><span style={{ fontFamily: 'JetBrains Mono, monospace' }}>{it.skuCode}</span></span>
                      <span>{it.stockGroup}</span>
                      <span>{it.vatApplicability}</span>
                      <span style={{ fontFamily: 'JetBrains Mono, monospace' }}>SAR {fmtSAR(it.stdSellingPrice)}</span>
                    </div>
                  </div>
                  <button className="si-btn-danger" onClick={() => handleDelete(it.id)} title="Delete"><i className="fa-solid fa-trash" /></button>
                  <button className="si-btn si-btn-sm" onClick={() => handleLoad(it)}><i className="fa-solid fa-arrow-right" /> Load</button>
                </div>
                {expandedId === it.id && (
                  <div className="si-slide-down" style={{ padding: '0 24px 16px 56px', fontSize: 12.5, color: '#374151', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px 16px' }}>
                    <div><span style={{ color: '#6b7280' }}>Category: </span>{it.stockCategory}</div>
                    <div><span style={{ color: '#6b7280' }}>Base UOM: </span>{it.baseUom}</div>
                    <div><span style={{ color: '#6b7280' }}>Costing: </span>{it.costingMethod}</div>
                    <div><span style={{ color: '#6b7280' }}>VAT: </span>{it.vatRate}%</div>
                    <div><span style={{ color: '#6b7280' }}>Supply: </span>{it.supplyType}</div>
                    <div><span style={{ color: '#6b7280' }}>Std Cost: </span><span className="font-mono">SAR {fmtSAR(it.stdCost)}</span></div>
                    <div><span style={{ color: '#6b7280' }}>Wholesale: </span><span className="font-mono">SAR {fmtSAR(it.wholesaleRate)}</span></div>
                    <div><span style={{ color: '#6b7280' }}>MRP: </span><span className="font-mono">SAR {fmtSAR(it.mrpRate)}</span></div>
                    <div><span style={{ color: '#6b7280' }}>Reorder Level: </span>{it.reorderLevel} {it.baseUom}</div>
                    <div><span style={{ color: '#6b7280' }}>Lead Time: </span>{it.leadTimeDays} days</div>
                    <div><span style={{ color: '#6b7280' }}>Godowns: </span>{it.godowns.length} location{it.godowns.length !== 1 ? 's' : ''}</div>
                    {it.godowns.length > 0 && (
                      <div style={{ gridColumn: '1 / -1', borderTop: '1px dashed #e5e7eb', paddingTop: 8, marginTop: 4 }}>
                        <span style={{ color: '#6b7280' }}>Total Stock: </span>
                        <span className="font-mono" style={{ fontWeight: 600 }}>
                          {it.godowns.reduce((s, r) => s + r.qty, 0).toLocaleString()} {it.baseUom}
                        </span>
                        <span style={{ marginLeft: 16, color: '#6b7280' }}>Total Value: </span>
                        <span className="font-mono" style={{ fontWeight: 600 }}>
                          SAR {fmtSAR(it.godowns.reduce((s, r) => s + r.qty * r.rate, 0))}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="si-drawer-footer">
            <span style={{ color: '#6b7280' }}>{filteredItems.length} of {items.length} items shown</span>
          </div>
        </>
      )}

      {view === 'form' && (
      <>
      {/* ── Header ── */}
      <div className="si-header">
        <div className="si-header-left">
          <h1 className="si-page-title">Stock Item Master</h1>
          <p className="si-page-subtitle">
            {isEditing ? `${form.nameEn || 'Item'} · ZATCA Phase 2` : 'New Item · ZATCA Phase 2'}
          </p>
        </div>
        <div className="si-header-right">
          <button className="si-btn si-btn-sm" onClick={() => setView('list')}>
            <i className="fa-solid fa-list" /> Items
          </button>
          <button className="si-btn si-btn-sm" onClick={handleNew}>
            <i className="fa-solid fa-plus" /> New
          </button>
          <button className="si-btn si-btn-sm" onClick={exportCSV}>
            <i className="fa-solid fa-file-csv" /> Export
          </button>
          <button className="si-btn-primary" onClick={handleSave}>
            <i className="fa-solid fa-floppy-disk" /> Save
          </button>
        </div>
      </div>

      {loadError && <ErrorBanner message={loadError} onRetry={() => setReloadKey(k => k + 1)} />}

      {/* ── Body ── */}
      <div className="si-body">
        {validationMsg && (
          <div className="si-alert">
            <span><i className="fa-solid fa-triangle-exclamation" style={{ marginRight: 8 }} />{validationMsg}</span>
            <button className="si-alert-close" onClick={() => setValidationMsg('')}>✕</button>
          </div>
        )}

        {/* ── Core Identity Card ── */}
        <div className="si-card">
          <div className="si-card-title"><i className="fa-solid fa-fingerprint" style={{ marginRight: 6 }} />Core Identity</div>
          <div className="si-grid-3">
            <div className="si-field">
              <label className="si-label">
                <span>Item Name (EN) <span className="si-req">*</span></span>
              </label>
              <input className="si-input" placeholder="e.g. Samsung Galaxy S24 Ultra" value={form.nameEn} onChange={e => set('nameEn', e.target.value)} />
            </div>
            <div className="si-field">
              <label className="si-label"><span>Item Name (AR)</span></label>
              <input className="si-input" dir="rtl" placeholder="مثال: سامسونج جالاكسي" value={form.nameAr} onChange={e => set('nameAr', e.target.value)} />
            </div>
            <div className="si-field">
              <label className="si-label"><span>SKU Code <span className="si-req">*</span></span></label>
              <input className="si-input mono upper" placeholder="e.g. SAM-S24U-256" value={form.skuCode} onChange={e => set('skuCode', e.target.value.toUpperCase())} />
            </div>
            <div className="si-field">
              <label className="si-label"><span>Alias / Barcode</span></label>
              <input className="si-input mono" placeholder="e.g. 6281234567890" value={form.aliasCode} onChange={e => set('aliasCode', e.target.value)} />
            </div>
            <div className="si-field" style={{ position: 'relative' }}>
              <label className="si-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Stock Group <span className="si-req">*</span></span>
                <button className="si-manage-link" onClick={() => { setMiniPopover(miniPopover === 'group' ? null : 'group'); setMiniEditId(null); setMiniNewName(''); }}>
                  <i className="fa-solid fa-gear" /> Manage
                </button>
              </label>
              <Dropdown
                options={groupNames}
                value={form.stockGroup}
                onChange={v => set('stockGroup', v)}
                placeholder="Select group"
              />
              {miniPopover === 'group' && (
                <div className="si-mini-popover">
                  <div className="si-mp-head">
                    <span>Stock Groups</span>
                    <button className="si-mp-close" onClick={closeMiniPopover}><i className="fa-solid fa-xmark" /></button>
                  </div>
                  <div className="si-mp-list">
                    {stockGroups.filter(g => g.active).map(g => (
                      <div key={g.id} className="si-mp-row">
                        {miniEditId === g.id ? (
                          <>
                            <input className="si-mp-edit-input" value={miniEditName} onChange={e => setMiniEditName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') miniGroupSaveEdit(g.id); if (e.key === 'Escape') { setMiniEditId(null); } }} autoFocus />
                            <button className="si-mp-act save" onClick={() => miniGroupSaveEdit(g.id)} title="Save"><i className="fa-solid fa-check" /></button>
                            <button className="si-mp-act" onClick={() => setMiniEditId(null)} title="Cancel"><i className="fa-solid fa-xmark" /></button>
                          </>
                        ) : (
                          <>
                            <span className="si-mp-code">{g.code}</span>
                            <span className="si-mp-name" onClick={() => { set('stockGroup', g.nameEn); closeMiniPopover(); }} title="Click to select">{g.nameEn}</span>
                            <button className="si-mp-act" onClick={() => { setMiniEditId(g.id); setMiniEditName(g.nameEn); }} title="Edit"><i className="fa-solid fa-pencil" /></button>
                            <button className="si-mp-act del" onClick={() => miniGroupDelete(g.id)} title="Delete"><i className="fa-solid fa-trash" /></button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="si-mp-add">
                    <input className="si-mp-add-input" placeholder="New group name…" value={miniNewName} onChange={e => setMiniNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && miniGroupAdd()} />
                    <button className="si-mp-add-btn" onClick={miniGroupAdd}><i className="fa-solid fa-plus" /> Add</button>
                  </div>
                </div>
              )}
            </div>
            <div className="si-field" style={{ position: 'relative' }}>
              <label className="si-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Stock Category</span>
                <button className="si-manage-link" onClick={() => { setMiniPopover(miniPopover === 'category' ? null : 'category'); setMiniEditId(null); setMiniNewName(''); }}>
                  <i className="fa-solid fa-gear" /> Manage
                </button>
              </label>
              <Dropdown
                options={categoryNames}
                value={form.stockCategory}
                onChange={v => set('stockCategory', v)}
                placeholder="Select category"
              />
              {miniPopover === 'category' && (
                <div className="si-mini-popover">
                  <div className="si-mp-head">
                    <span>Stock Categories</span>
                    <button className="si-mp-close" onClick={closeMiniPopover}><i className="fa-solid fa-xmark" /></button>
                  </div>
                  <div className="si-mp-list">
                    {stockCategories.filter(c => c.active).map(c => (
                      <div key={c.id} className="si-mp-row">
                        {miniEditId === c.id ? (
                          <>
                            <input className="si-mp-edit-input" value={miniEditName} onChange={e => setMiniEditName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') miniCatSaveEdit(c.id); if (e.key === 'Escape') setMiniEditId(null); }} autoFocus />
                            <button className="si-mp-act save" onClick={() => miniCatSaveEdit(c.id)} title="Save"><i className="fa-solid fa-check" /></button>
                            <button className="si-mp-act" onClick={() => setMiniEditId(null)} title="Cancel"><i className="fa-solid fa-xmark" /></button>
                          </>
                        ) : (
                          <>
                            <span className="si-mp-code">{c.code}</span>
                            <span className="si-mp-name" onClick={() => { set('stockCategory', c.nameEn); closeMiniPopover(); }} title="Click to select">{c.nameEn}</span>
                            <button className="si-mp-act" onClick={() => { setMiniEditId(c.id); setMiniEditName(c.nameEn); }} title="Edit"><i className="fa-solid fa-pencil" /></button>
                            <button className="si-mp-act del" onClick={() => miniCatDelete(c.id)} title="Delete"><i className="fa-solid fa-trash" /></button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="si-mp-add">
                    <input className="si-mp-add-input" placeholder="New category name…" value={miniNewName} onChange={e => setMiniNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && miniCatAdd()} />
                    <button className="si-mp-add-btn" onClick={miniCatAdd}><i className="fa-solid fa-plus" /> Add</button>
                  </div>
                </div>
              )}
            </div>
            {/* Range with mini-popover */}
            <div className="si-field" style={{ position: 'relative' }}>
              <label className="si-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Range</span>
                <button className="si-manage-link" onClick={() => { setMiniPopover(miniPopover === 'range' ? null : 'range'); setMiniEditId(null); setMiniNewName(''); }}>
                  <i className="fa-solid fa-gear" /> Manage
                </button>
              </label>
              <Dropdown options={rangeNames} value={form.itemRange} onChange={v => { set('itemRange', v); set('itemClass', ''); set('itemType', ''); }} placeholder="Select range" />
              {miniPopover === 'range' && (
                <div className="si-mini-popover">
                  <div className="si-mp-head">
                    <span>Ranges</span>
                    <button className="si-mp-close" onClick={closeMiniPopover}><i className="fa-solid fa-xmark" /></button>
                  </div>
                  <div className="si-mp-list">
                    {rctRanges.filter(r => r.active !== false).map(r => (
                      <div key={r.id} className="si-mp-row">
                        {miniEditId === r.id ? (
                          <>
                            <input className="si-mp-edit-input" value={miniEditName} onChange={e => setMiniEditName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') miniRangeSaveEdit(r.id); if (e.key === 'Escape') setMiniEditId(null); }} autoFocus />
                            <button className="si-mp-act save" onClick={() => miniRangeSaveEdit(r.id)}><i className="fa-solid fa-check" /></button>
                            <button className="si-mp-act" onClick={() => setMiniEditId(null)}><i className="fa-solid fa-xmark" /></button>
                          </>
                        ) : (
                          <>
                            <span className="si-mp-name" onClick={() => { set('itemRange', r.nameEn); set('itemClass', ''); set('itemType', ''); closeMiniPopover(); }}>{r.nameEn}</span>
                            <button className="si-mp-act" onClick={() => { setMiniEditId(r.id); setMiniEditName(r.nameEn); }}><i className="fa-solid fa-pencil" /></button>
                            <button className="si-mp-act del" onClick={() => miniRangeDelete(r.id)}><i className="fa-solid fa-trash" /></button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="si-mp-add">
                    <input className="si-mp-add-input" placeholder="New range name…" value={miniNewName} onChange={e => setMiniNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && miniRangeAdd()} />
                    <button className="si-mp-add-btn" onClick={miniRangeAdd}><i className="fa-solid fa-plus" /> Add</button>
                  </div>
                </div>
              )}
            </div>

            {/* Class with mini-popover */}
            <div className="si-field" style={{ position: 'relative' }}>
              <label className="si-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Class</span>
                <button className="si-manage-link" onClick={() => { setMiniPopover(miniPopover === 'class' ? null : 'class'); setMiniEditId(null); setMiniNewName(''); }}>
                  <i className="fa-solid fa-gear" /> Manage
                </button>
              </label>
              <Dropdown options={classNames} value={form.itemClass} onChange={v => { set('itemClass', v); set('itemType', ''); }} placeholder="Select class" />
              {miniPopover === 'class' && (
                <div className="si-mini-popover">
                  <div className="si-mp-head">
                    <span>Classes{form.itemRange ? ` — ${form.itemRange}` : ''}</span>
                    <button className="si-mp-close" onClick={closeMiniPopover}><i className="fa-solid fa-xmark" /></button>
                  </div>
                  <div className="si-mp-list">
                    {classesForRange.filter(c => c.active !== false).map(c => (
                      <div key={c.id} className="si-mp-row">
                        {miniEditId === c.id ? (
                          <>
                            <input className="si-mp-edit-input" value={miniEditName} onChange={e => setMiniEditName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') miniClassSaveEdit(c.id); if (e.key === 'Escape') setMiniEditId(null); }} autoFocus />
                            <button className="si-mp-act save" onClick={() => miniClassSaveEdit(c.id)}><i className="fa-solid fa-check" /></button>
                            <button className="si-mp-act" onClick={() => setMiniEditId(null)}><i className="fa-solid fa-xmark" /></button>
                          </>
                        ) : (
                          <>
                            <span className="si-mp-name" onClick={() => { set('itemClass', c.nameEn); set('itemType', ''); closeMiniPopover(); }}>{c.nameEn}</span>
                            <button className="si-mp-act" onClick={() => { setMiniEditId(c.id); setMiniEditName(c.nameEn); }}><i className="fa-solid fa-pencil" /></button>
                            <button className="si-mp-act del" onClick={() => miniClassDelete(c.id)}><i className="fa-solid fa-trash" /></button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="si-mp-add">
                    <input className="si-mp-add-input" placeholder="New class name…" value={miniNewName} onChange={e => setMiniNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && miniClassAdd()} />
                    <button className="si-mp-add-btn" onClick={miniClassAdd}><i className="fa-solid fa-plus" /> Add</button>
                  </div>
                </div>
              )}
            </div>

            {/* Type with mini-popover */}
            <div className="si-field" style={{ position: 'relative' }}>
              <label className="si-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Type</span>
                <button className="si-manage-link" onClick={() => { setMiniPopover(miniPopover === 'type' ? null : 'type'); setMiniEditId(null); setMiniNewName(''); }}>
                  <i className="fa-solid fa-gear" /> Manage
                </button>
              </label>
              <Dropdown options={typeNames} value={form.itemType} onChange={v => set('itemType', v)} placeholder="Select type" />
              {miniPopover === 'type' && (
                <div className="si-mini-popover">
                  <div className="si-mp-head">
                    <span>Types{form.itemClass ? ` — ${form.itemClass}` : ''}</span>
                    <button className="si-mp-close" onClick={closeMiniPopover}><i className="fa-solid fa-xmark" /></button>
                  </div>
                  <div className="si-mp-list">
                    {typesForClass.filter(t => t.active !== false).map(t => (
                      <div key={t.id} className="si-mp-row">
                        {miniEditId === t.id ? (
                          <>
                            <input className="si-mp-edit-input" value={miniEditName} onChange={e => setMiniEditName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') miniTypeSaveEdit(t.id); if (e.key === 'Escape') setMiniEditId(null); }} autoFocus />
                            <button className="si-mp-act save" onClick={() => miniTypeSaveEdit(t.id)}><i className="fa-solid fa-check" /></button>
                            <button className="si-mp-act" onClick={() => setMiniEditId(null)}><i className="fa-solid fa-xmark" /></button>
                          </>
                        ) : (
                          <>
                            <span className="si-mp-name" onClick={() => { set('itemType', t.nameEn); closeMiniPopover(); }}>{t.nameEn}</span>
                            <button className="si-mp-act" onClick={() => { setMiniEditId(t.id); setMiniEditName(t.nameEn); }}><i className="fa-solid fa-pencil" /></button>
                            <button className="si-mp-act del" onClick={() => miniTypeDelete(t.id)}><i className="fa-solid fa-trash" /></button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="si-mp-add">
                    <input className="si-mp-add-input" placeholder="New type name…" value={miniNewName} onChange={e => setMiniNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && miniTypeAdd()} />
                    <button className="si-mp-add-btn" onClick={miniTypeAdd}><i className="fa-solid fa-plus" /> Add</button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Base UOM + Alt UOM */}
          <div style={{ marginTop: 20 }}>
            <div className="si-grid-2" style={{ maxWidth: 600 }}>
              <div className="si-field" style={{ position: 'relative' }}>
                <label className="si-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Base Unit of Measure <span className="si-req">*</span></span>
                  <button className="si-manage-link" onClick={() => { setMiniUnitTarget('base'); setMiniPopover(miniPopover === 'unit' && miniUnitTarget === 'base' ? null : 'unit'); setMiniEditId(null); setMiniNewName(''); }}>
                    <i className="fa-solid fa-gear" /> Manage
                  </button>
                </label>
                <Dropdown options={unitNames} value={form.baseUom} onChange={v => set('baseUom', v)} placeholder="Select UOM" />
                {miniPopover === 'unit' && miniUnitTarget === 'base' && (
                  <div className="si-mini-popover">
                    <div className="si-mp-head">
                      <span>Units</span>
                      <button className="si-mp-close" onClick={closeMiniPopover}><i className="fa-solid fa-xmark" /></button>
                    </div>
                    <div className="si-mp-list">
                      {units.filter(u => u.active !== false).map(u => (
                        <div key={u.id} className="si-mp-row">
                          {miniEditId === u.id ? (
                            <>
                              <input className="si-mp-edit-input" value={miniEditName} onChange={e => setMiniEditName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') miniUnitSaveEdit(u.id); if (e.key === 'Escape') setMiniEditId(null); }} autoFocus />
                              <button className="si-mp-act save" onClick={() => miniUnitSaveEdit(u.id)}><i className="fa-solid fa-check" /></button>
                              <button className="si-mp-act" onClick={() => setMiniEditId(null)}><i className="fa-solid fa-xmark" /></button>
                            </>
                          ) : (
                            <>
                              <span className="si-mp-name" onClick={() => { set('baseUom', u.nameEn); closeMiniPopover(); }}>{u.nameEn}</span>
                              <button className="si-mp-act" onClick={() => { setMiniEditId(u.id); setMiniEditName(u.nameEn); }}><i className="fa-solid fa-pencil" /></button>
                              <button className="si-mp-act del" onClick={() => miniUnitDelete(u.id)}><i className="fa-solid fa-trash" /></button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="si-mp-add">
                      <input className="si-mp-add-input" placeholder="New unit name…" value={miniNewName} onChange={e => setMiniNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && miniUnitAdd()} />
                      <button className="si-mp-add-btn" onClick={miniUnitAdd}><i className="fa-solid fa-plus" /> Add</button>
                    </div>
                  </div>
                )}
              </div>
              <div className="si-field" style={{ position: 'relative' }}>
                <label className="si-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Alternate UOM</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button className="si-manage-link" onClick={() => { setMiniUnitTarget('alt'); setMiniPopover(miniPopover === 'unit' && miniUnitTarget === 'alt' ? null : 'unit'); setMiniEditId(null); setMiniNewName(''); }}>
                      <i className="fa-solid fa-gear" /> Manage
                    </button>
                    <label className="si-toggle" title="Enable alternate unit">
                      <input type="checkbox" checked={form.enableAltUom} onChange={e => set('enableAltUom', e.target.checked)} />
                      <span className="si-toggle-slider" />
                    </label>
                  </div>
                </label>
                <Dropdown options={unitNames} value={form.altUom} onChange={v => set('altUom', v)} placeholder="Select Alt UOM" disabled={!form.enableAltUom} />
                {miniPopover === 'unit' && miniUnitTarget === 'alt' && (
                  <div className="si-mini-popover">
                    <div className="si-mp-head">
                      <span>Units</span>
                      <button className="si-mp-close" onClick={closeMiniPopover}><i className="fa-solid fa-xmark" /></button>
                    </div>
                    <div className="si-mp-list">
                      {units.filter(u => u.active !== false).map(u => (
                        <div key={u.id} className="si-mp-row">
                          {miniEditId === u.id ? (
                            <>
                              <input className="si-mp-edit-input" value={miniEditName} onChange={e => setMiniEditName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') miniUnitSaveEdit(u.id); if (e.key === 'Escape') setMiniEditId(null); }} autoFocus />
                              <button className="si-mp-act save" onClick={() => miniUnitSaveEdit(u.id)}><i className="fa-solid fa-check" /></button>
                              <button className="si-mp-act" onClick={() => setMiniEditId(null)}><i className="fa-solid fa-xmark" /></button>
                            </>
                          ) : (
                            <>
                              <span className="si-mp-name" onClick={() => { set('altUom', u.nameEn); closeMiniPopover(); }}>{u.nameEn}</span>
                              <button className="si-mp-act" onClick={() => { setMiniEditId(u.id); setMiniEditName(u.nameEn); }}><i className="fa-solid fa-pencil" /></button>
                              <button className="si-mp-act del" onClick={() => miniUnitDelete(u.id)}><i className="fa-solid fa-trash" /></button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="si-mp-add">
                      <input className="si-mp-add-input" placeholder="New unit name…" value={miniNewName} onChange={e => setMiniNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && miniUnitAdd()} />
                      <button className="si-mp-add-btn" onClick={miniUnitAdd}><i className="fa-solid fa-plus" /> Add</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
            {form.enableAltUom && (
              <div className="si-alt-row" style={{ maxWidth: 400, marginTop: 12 }}>
                <div className="si-field">
                  <label className="si-label"><span>Conversion Factor</span></label>
                  <input className="si-input mono text-right" type="number" min="0.001" step="any" value={form.altConversionFactor} onChange={e => set('altConversionFactor', parseFloat(e.target.value) || 1)} />
                </div>
                <div style={{ paddingBottom: 6, color: '#6b7280', fontSize: 12.5 }}>
                  <span style={{ fontFamily: 'JetBrains Mono, monospace', color: '#3b5bdb', fontWeight: 600 }}>1 {form.altUom}</span>
                  {' = '}
                  <span style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 600 }}>{form.altConversionFactor} {form.baseUom}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── Tabs ── */}
        <div className="si-tab-wrapper">
          <div className="si-tablist">
            {[
              { label: 'General', hint: 'F1', icon: 'fa-info-circle' },
              { label: 'Stock & Pricing', hint: 'F2', icon: 'fa-tags' },
            ].map((tab, i) => (
              <button key={i} className={`si-tab${activeTab === i ? ' active' : ''}`} onClick={() => setActiveTab(i)}>
                <i className={`fa-solid ${tab.icon}`} style={{ fontSize: 12 }} />
                {tab.label}
                <span className="si-tab-hint">{tab.hint}</span>
              </button>
            ))}
          </div>

          <div className="si-tab-body">

            {/* ══════════════════════════════════════════════
                F1 — GENERAL
                Left col: Description + Valuation
                Right col: Batch Tracking toggles
            ══════════════════════════════════════════════ */}
            {activeTab === 0 && (
              <div className="si-two-col-layout">

                {/* LEFT — text fields + valuation */}
                <div className="si-col-main" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

                  {/* Description */}
                  <div className="si-section">
                    <div className="si-section-header">
                      <i className="fa-solid fa-align-left" />
                      <span>Description</span>
                    </div>
                    <div className="si-field">
                      <label className="si-label"><span>Description (EN)</span></label>
                      <textarea
                        className="si-input si-textarea"
                        rows={3}
                        placeholder="Full product description in English"
                        value={form.descEn}
                        onChange={e => set('descEn', e.target.value)}
                      />
                    </div>
                    <div className="si-field" style={{ marginTop: 10 }}>
                      <label className="si-label"><span>Warehouse Notes</span></label>
                      <textarea
                        className="si-input si-textarea"
                        rows={2}
                        placeholder="Internal notes for warehouse staff (handling, storage conditions)"
                        value={form.warehouseNotes}
                        onChange={e => set('warehouseNotes', e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Valuation */}
                  <div className="si-section">
                    <div className="si-section-header">
                      <i className="fa-solid fa-calculator" />
                      <span>Valuation Method</span>
                    </div>
                    <div className="si-field">
                      <label className="si-label"><span>Costing Method <span className="si-req">*</span></span></label>
                      <Dropdown options={GROUPS.costingMethod} value={form.costingMethod} onChange={v => set('costingMethod', v)} placeholder="Select method" />
                    </div>
                    <div className="si-field" style={{ marginTop: 10 }}>
                      <label className="si-label"><span>Market Valuation Method</span></label>
                      <Dropdown options={GROUPS.marketValuation} value={form.marketValuation} onChange={v => set('marketValuation', v)} placeholder="Select method" />
                    </div>
                    <div className="si-field" style={{ marginTop: 10 }}>
                      <label className="si-label"><span>HS Code <span style={{ color: '#6b7280', fontWeight: 400 }}>(ZATCA)</span></span></label>
                      <input className="si-input mono" placeholder="e.g. 8517.12.00" value={form.hsCode} onChange={e => set('hsCode', e.target.value)} />
                    </div>
                  </div>
                </div>

                {/* RIGHT — batch toggles */}
                <div className="si-col-side">
                  <div className="si-section si-section-full">
                    <div className="si-section-header">
                      <i className="fa-solid fa-toggle-on" />
                      <span>Status</span>
                    </div>
                    <div className="si-toggle-row">
                      <div>
                        <div className="si-toggle-row-label">Active</div>
                        <div className="si-toggle-row-sub">Off hides this item from Sales/Purchase pickers for new lines — existing documents are unaffected</div>
                      </div>
                      <label className="si-toggle">
                        <input type="checkbox" checked={form.active !== false} onChange={e => set('active', e.target.checked)} />
                        <span className="si-toggle-slider" />
                      </label>
                    </div>
                  </div>
                  <div className="si-section si-section-full">
                    <div className="si-section-header">
                      <i className="fa-solid fa-layer-group" />
                      <span>Batch Tracking</span>
                    </div>
                    {[
                      { key: 'maintainBatches' as const, label: 'Maintain Batches', sub: 'Enable batch-wise stock tracking', disabled: false, onChange: (v: boolean) => handleBatchToggle(v) },
                      { key: 'trackMfgDate' as const, label: 'Track Manufacturing Date', sub: 'Record Mfg. date at time of receipt', disabled: !form.maintainBatches, onChange: (v: boolean) => set('trackMfgDate', v) },
                      { key: 'useExpiryDate' as const, label: 'Use Expiry Date', sub: 'Enable expiry tracking and alerts', disabled: !form.maintainBatches, onChange: (v: boolean) => set('useExpiryDate', v) },
                      { key: 'setBom' as const, label: 'Set Bill of Materials (BOM)', sub: 'Composite / manufactured item', disabled: false, onChange: (v: boolean) => set('setBom', v) },
                      { key: 'ignoreNegative' as const, label: 'Ignore Negative Stock', sub: 'Allow sales even if stock goes negative', disabled: false, onChange: (v: boolean) => set('ignoreNegative', v) },
                    ].map(row => (
                      <div className="si-toggle-row" key={row.key}>
                        <div>
                          <div className="si-toggle-row-label">{row.label}</div>
                          <div className="si-toggle-row-sub">{row.sub}</div>
                        </div>
                        <label className="si-toggle">
                          <input type="checkbox" checked={form[row.key]} disabled={row.disabled} onChange={e => row.onChange(e.target.checked)} />
                          <span className="si-toggle-slider" />
                        </label>
                      </div>
                    ))}
                  </div>
                </div>

              </div>
            )}

            {/* ══════════════════════════════════════════════
                F2 — STOCK & PRICING
                Row 1: Pricing (left) | VAT Preview + ZATCA (right)
                Row 2: Reorder (left) | — (right)
                Row 3: Godowns table (full width)
            ══════════════════════════════════════════════ */}
            {activeTab === 1 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

                {/* ── Top two-column row ── */}
                <div className="si-two-col-layout">

                  {/* LEFT — Pricing + Reorder */}
                  <div className="si-col-main" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

                    {/* Pricing */}
                    <div className="si-section">
                      <div className="si-section-header">
                        <i className="fa-solid fa-tags" />
                        <span>Pricing</span>
                      </div>

                      {/* Cost vs Selling side by side */}
                      <div className="si-price-row">
                        <div className="si-field">
                          <label className="si-label"><span>Standard Cost (SAR)</span></label>
                          <input className="si-input mono text-right" type="number" min="0" step="0.01" placeholder="0.00"
                            value={form.stdCost || ''} onChange={e => set('stdCost', parseFloat(e.target.value) || 0)} />
                        </div>
                        <div className="si-price-arrow"><i className="fa-solid fa-arrow-right" /></div>
                        <div className="si-field">
                          <label className="si-label">
                            <span>Std. Selling Price (SAR)</span>
                            {form.stdSellingPrice > 0 && form.stdCost > 0 && (
                              <span className={`si-badge ${grossMargin >= 0 ? 'si-badge-green' : 'si-badge-red'}`} style={{ fontSize: 10 }}>
                                {grossMargin >= 0 ? '▲' : '▼'} {grossMargin.toFixed(1)}% GM
                              </span>
                            )}
                          </label>
                          <input className="si-input mono text-right" type="number" min="0" step="0.01" placeholder="0.00"
                            value={form.stdSellingPrice || ''} onChange={e => set('stdSellingPrice', parseFloat(e.target.value) || 0)} />
                        </div>
                      </div>

                      <div className="si-grid-2" style={{ marginTop: 10 }}>
                        <div className="si-field">
                          <label className="si-label"><span>Wholesale Rate (SAR)</span></label>
                          <input className="si-input mono text-right" type="number" min="0" step="0.01" placeholder="0.00"
                            value={form.wholesaleRate || ''} onChange={e => set('wholesaleRate', parseFloat(e.target.value) || 0)} />
                        </div>
                        <div className="si-field">
                          <label className="si-label"><span>MRP Rate (SAR)</span></label>
                          <input className="si-input mono text-right" type="number" min="0" step="0.01" placeholder="0.00"
                            value={form.mrpRate || ''} onChange={e => set('mrpRate', parseFloat(e.target.value) || 0)} />
                        </div>
                      </div>
                    </div>

                    {/* Reorder */}
                    <div className="si-section">
                      <div className="si-section-header">
                        <i className="fa-solid fa-rotate" />
                        <span>Reorder</span>
                      </div>
                      <div className="si-grid-3">
                        <div className="si-field">
                          <label className="si-label"><span>Reorder Level ({form.baseUom})</span></label>
                          <input className="si-input mono text-right" type="number" min="0" step="1" placeholder="0"
                            value={form.reorderLevel || ''} onChange={e => set('reorderLevel', parseFloat(e.target.value) || 0)} />
                        </div>
                        <div className="si-field">
                          <label className="si-label"><span>MOQ</span></label>
                          <input className="si-input mono text-right" type="number" min="1" step="1" placeholder="1"
                            value={form.moqQty || ''} onChange={e => set('moqQty', parseInt(e.target.value) || 1)} />
                        </div>
                        <div className="si-field">
                          <label className="si-label"><span>Lead Time (Days)</span></label>
                          <input className="si-input mono text-right" type="number" min="0" step="1" placeholder="7"
                            value={form.leadTimeDays || ''} onChange={e => set('leadTimeDays', parseInt(e.target.value) || 0)} />
                        </div>
                      </div>
                      <div className="si-field" style={{ marginTop: 10 }}>
                        <label className="si-label"><span>Default Supplier</span></label>
                        <input className="si-input" placeholder="e.g. Samsung KSA"
                          value={form.defaultSupplier} onChange={e => set('defaultSupplier', e.target.value)} />
                      </div>
                    </div>
                  </div>

                  {/* RIGHT — VAT Preview card + ZATCA fields */}
                  <div className="si-col-side" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

                    {/* VAT Live Preview */}
                    <div className="si-vat-card">
                      <div className="si-vat-card-header">
                        <i className="fa-solid fa-receipt" />
                        <span>VAT Preview</span>
                        <span className="si-vat-card-sub">on Std. Selling Price</span>
                      </div>
                      <div className="si-vat-card-row">
                        <span>Base Price</span>
                        <span className="si-vat-card-val">SAR {fmtSAR(form.stdSellingPrice)}</span>
                      </div>
                      <div className="si-vat-card-row">
                        <span>VAT {form.vatRate}%</span>
                        <span className="si-vat-card-val">SAR {fmtSAR(vatAmt)}</span>
                      </div>
                      <div className="si-vat-card-total">
                        <span>Total Incl. VAT</span>
                        <span>SAR {fmtSAR(totalIncVat)}</span>
                      </div>
                      <div className="si-vat-card-badge">
                        <span className={`si-badge ${form.vatApplicability === 'Applicable (ZATCA)' ? 'si-badge-blue' : form.vatApplicability === 'Zero-Rated' ? 'si-badge-green' : 'si-badge-gray'}`}>
                          {form.vatApplicability}
                        </span>
                      </div>
                    </div>

                    {/* ZATCA Classification */}
                    <div className="si-section si-section-full">
                      <div className="si-section-header">
                        <i className="fa-solid fa-landmark" />
                        <span>ZATCA Classification</span>
                      </div>
                      <div className="si-field">
                        <label className="si-label"><span>VAT Applicability <span className="si-req">*</span></span></label>
                        <Dropdown options={GROUPS.vatApplicability} value={form.vatApplicability} onChange={handleVatChange} placeholder="Select VAT type" />
                      </div>
                      <div className="si-field" style={{ marginTop: 10 }}>
                        <label className="si-label"><span>Taxability Type</span></label>
                        <Dropdown options={GROUPS.taxabilityType} value={form.taxabilityType} onChange={v => set('taxabilityType', v)} placeholder="Select type" />
                      </div>
                      <div className="si-grid-2" style={{ marginTop: 10 }}>
                        <div className="si-field">
                          <label className="si-label"><span>VAT Rate (%)</span></label>
                          <Dropdown options={GROUPS.vatRate} value={String(form.vatRate)} onChange={v => set('vatRate', parseFloat(v))} placeholder="Rate" />
                        </div>
                        <div className="si-field">
                          <label className="si-label"><span>Supply Type</span></label>
                          <Dropdown options={GROUPS.supplyType} value={form.supplyType} onChange={v => set('supplyType', v)} placeholder="Type" />
                        </div>
                      </div>
                      <div className="si-field" style={{ marginTop: 10 }}>
                        <label className="si-label"><span>ZATCA Reason / Note</span></label>
                        <input className="si-input" placeholder="e.g. Basic foodstuff – Zero-Rated per ZATCA"
                          value={form.zatcaReason} onChange={e => set('zatcaReason', e.target.value)} />
                      </div>
                    </div>
                  </div>
                </div>

                {/* ── Full-width Godowns table ── */}
                <div className="si-section" style={{ marginTop: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                    <div className="si-section-header" style={{ margin: 0 }}>
                      <i className="fa-solid fa-warehouse" />
                      <span>Opening Stock by Godown</span>
                      {form.godowns.length > 0 && (
                        <span className="si-badge si-badge-blue" style={{ fontSize: 10, marginLeft: 6 }}>
                          {totalQty.toLocaleString()} {form.baseUom} · SAR {fmtSAR(totalAmt)}
                        </span>
                      )}
                    </div>
                    <button className="si-btn si-btn-sm" onClick={addGodownRow}>
                      <i className="fa-solid fa-plus" /> Add Row
                    </button>
                  </div>
                  <div className="si-table-wrap">
                    <table className="si-table">
                      <thead>
                        <tr>
                          <th style={{ width: 220 }}>Warehouse</th>
                          {form.maintainBatches && <th>Batch No.</th>}
                          {form.trackMfgDate && <th>Mfg. Date</th>}
                          {form.useExpiryDate && <th>Expiry Date</th>}
                          <th className="text-right" style={{ width: 100 }}>Qty ({form.baseUom})</th>
                          <th className="text-right" style={{ width: 110 }}>Rate (SAR)</th>
                          <th className="text-right" style={{ width: 120 }}>Amount (SAR)</th>
                          <th style={{ width: 44 }}></th>
                        </tr>
                      </thead>
                      <tbody>
                        {form.godowns.length === 0 ? (
                          <tr>
                            <td colSpan={8} style={{ textAlign: 'center', color: '#9ca3af', padding: '28px 0', fontSize: 13 }}>
                              <i className="fa-solid fa-box-open" style={{ marginRight: 8 }} />No godown rows — click "Add Row" to begin
                            </td>
                          </tr>
                        ) : form.godowns.map((row, idx) => (
                          <tr key={idx}>
                            <td>
                              <Dropdown options={warehouseNames} value={row.warehouse} onChange={v => setGodownField(idx, 'warehouse', v)} placeholder={warehouseNames.length ? 'Select warehouse' : 'No warehouses set up yet'} />
                            </td>
                            {form.maintainBatches && (
                              <td><input className="si-input mono" placeholder="BATCH-001" value={row.batchNo} onChange={e => setGodownField(idx, 'batchNo', e.target.value)} /></td>
                            )}
                            {form.trackMfgDate && (
                              <td><input className="si-input" type="date" value={row.mfgDate} onChange={e => setGodownField(idx, 'mfgDate', e.target.value)} /></td>
                            )}
                            {form.useExpiryDate && (
                              <td><input className="si-input" type="date" value={row.expiryDate} onChange={e => setGodownField(idx, 'expiryDate', e.target.value)} /></td>
                            )}
                            <td><input className="si-input mono text-right" type="number" min="0" step="any" value={row.qty || ''} onChange={e => setGodownField(idx, 'qty', parseFloat(e.target.value) || 0)} /></td>
                            <td><input className="si-input mono text-right" type="number" min="0" step="0.01" value={row.rate || ''} onChange={e => setGodownField(idx, 'rate', parseFloat(e.target.value) || 0)} /></td>
                            <td style={{ textAlign: 'right', fontFamily: 'JetBrains Mono, monospace', fontWeight: 600, color: '#111827' }}>{fmtSAR(row.qty * row.rate)}</td>
                            <td style={{ textAlign: 'center' }}>
                              <button className="si-btn-danger" onClick={() => removeGodownRow(idx)} title="Remove"><i className="fa-solid fa-trash" /></button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      {form.godowns.length > 0 && (
                        <tfoot>
                          <tr>
                            <td colSpan={
                              1
                              + (form.maintainBatches ? 1 : 0)
                              + (form.trackMfgDate ? 1 : 0)
                              + (form.useExpiryDate ? 1 : 0)
                            } style={{ color: '#6b7280', fontSize: 12 }}>
                              {form.godowns.length} location{form.godowns.length !== 1 ? 's' : ''}
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: 700 }}>{totalQty.toLocaleString()}</td>
                            <td></td>
                            <td style={{ textAlign: 'right', fontWeight: 700 }}>SAR {fmtSAR(totalAmt)}</td>
                            <td></td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </div>

              </div>
            )}
          </div>
        </div>

        {/* ── Bottom Strip ── */}
        <div className="si-bottom-strip">
          <span className="si-shortcuts">
            <span><strong>F1</strong> General</span>
            <span><strong>F2</strong> Stock &amp; Pricing</span>
            <span><strong>Ctrl+S</strong> Save</span>
            <span><strong>Ctrl+L</strong> Items</span>
          </span>
          <div className="si-bottom-strip-actions">
            {isEditing && (
              <button className="si-btn si-btn-sm" onClick={() => handleDelete(form.id)} style={{ color: '#dc2626', borderColor: '#fca5a5' }}>
                <i className="fa-solid fa-trash" /> Delete
              </button>
            )}
            <button className="si-btn si-btn-sm" onClick={handleNew}>
              <i className="fa-solid fa-plus" /> New Item
            </button>
            <button className="si-btn-primary" onClick={handleSave}>
              <i className="fa-solid fa-floppy-disk" /> {isEditing ? 'Update Item' : 'Save Item'}
            </button>
          </div>
        </div>
      </div>
      </>
      )}

      {/* ── Confirm Dialog ── */}
      {confirm.open && (
        <div className="si-confirm-backdrop">
          <div className="si-confirm-box">
            <div className="si-confirm-title"><i className="fa-solid fa-triangle-exclamation" style={{ color: '#dc2626', marginRight: 8 }} />{confirm.title}</div>
            <div className="si-confirm-body">{confirm.body}</div>
            <div className="si-confirm-actions">
              <button className="si-btn" onClick={() => setConfirm(c => ({ ...c, open: false }))}>Cancel</button>
              <button className="si-btn-primary" style={{ background: '#dc2626', borderColor: '#dc2626' }} onClick={confirm.onOk}>Delete</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Toast Stack ── */}
      <div className="si-toast-stack">
        {toasts.map(t => <div key={t.id} className="si-toast">{t.msg}</div>)}
      </div>
    </div>
  );
}
