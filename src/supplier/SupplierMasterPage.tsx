import { useState, useRef, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import Dropdown from '../components/Dropdown';
import { useCompany } from '../company/CompanyContext';
import { fetchMasterRows, upsertMasterRow, deleteMasterRow, newRowId } from '../lib/masterRows';
import { ErrorBanner } from '../shared/ui';
import './SupplierMasterPage.css';

/* ── types ── */
interface Contact { id: string; name: string; role: string; phone: string; email: string; primary: boolean; }
interface FileItem { id: string; name: string; }
interface VendorLookup { id: string; code: string; nameEn: string; active: boolean; }

/* ── persisted supplier record (the full form, one per supplier) ── */
export interface SupplierRecord {
  id: string;
  nameEn: string; nameAr: string; accountCode: string; cr: string; unified: string; vat: string; zatcaName: string;
  vendorCategory: string; vendorGroup: string; sinceDate: string;
  /** Drives automatic VAT handling on Purchase Order / Purchase Invoice line
   * items: an Import supplier locks every line at 0% VAT (import VAT is
   * self-assessed separately, not charged on the purchase document). Optional
   * so existing records without it fall back to the country-based check that
   * used to decide this — see isImportSupplierRef() in the purchase pages. */
  supplierType?: 'Local' | 'Import';
  bldgNo: string; addNo: string; street: string; district: string; city: string; region: string; zone: string; postal: string; poBox: string; country: string;
  contacts: Contact[];
  priceList: string; creditLimit: number; balance: number; manualStatus: string; activeStatus: boolean;
  crFiles: FileItem[]; vatFiles: FileItem[]; wathiqFiles: FileItem[];
}

const SUPPLIER_STORAGE = 'ksa_erp_suppliers_v1';

export function loadSuppliers(): SupplierRecord[] {
  try { const d = localStorage.getItem(SUPPLIER_STORAGE); if (d) return JSON.parse(d); } catch {}
  return [];
}
export function saveSuppliers(list: SupplierRecord[]) {
  try { localStorage.setItem(SUPPLIER_STORAGE, JSON.stringify(list)); } catch {}
}
function supplierUid() { return newRowId(); }

/* ── vendor category / group storage (manage inline like Stock Item Master) ── */
const VC_KEY = 'ksa_erp_vendor_categories_v1';
const VG_KEY = 'ksa_erp_vendor_groups_v1';

const VC_DEFAULTS: VendorLookup[] = [
  { id: 'vc1', code: 'RAWM', nameEn: 'Raw Material', active: true },
  { id: 'vc2', code: 'PACK', nameEn: 'Packaging',     active: true },
  { id: 'vc3', code: 'SERV', nameEn: 'Services',      active: true },
  { id: 'vc4', code: 'TRAD', nameEn: 'Trading',       active: true },
];
const VG_DEFAULTS: VendorLookup[] = [
  { id: 'vg1', code: 'LOCL', nameEn: 'Local',          active: true },
  { id: 'vg2', code: 'IMPT', nameEn: 'Import',         active: true },
  { id: 'vg3', code: 'SUBC', nameEn: 'Sub-Contractor', active: true },
];

function loadVendorCategories(): VendorLookup[] {
  try { const d = localStorage.getItem(VC_KEY); if (d) return JSON.parse(d); } catch {}
  saveVendorCategories(VC_DEFAULTS);
  return VC_DEFAULTS;
}
function saveVendorCategories(list: VendorLookup[]) {
  try { localStorage.setItem(VC_KEY, JSON.stringify(list)); } catch {}
}
function loadVendorGroups(): VendorLookup[] {
  try { const d = localStorage.getItem(VG_KEY); if (d) return JSON.parse(d); } catch {}
  saveVendorGroups(VG_DEFAULTS);
  return VG_DEFAULTS;
}
function saveVendorGroups(list: VendorLookup[]) {
  try { localStorage.setItem(VG_KEY, JSON.stringify(list)); } catch {}
}

/* ── tiny helpers ── */
function Tag({ type, children }: { type: 'blue'|'green'|'red'; children: React.ReactNode }) {
  return <span className={`sup-tag sup-tag-${type}`}>{children}</span>;
}

function LineInput({ label, required, ...props }: { label: string; required?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="sup-field">
      <label>{label}{required && <span className="sup-req">*</span>}</label>
      <input className="sup-line-input" {...props} />
    </div>
  );
}


function UploadCard({ title, files, onRemove, onAdd }: { title: string; files: FileItem[]; onRemove: (id: string) => void; onAdd: (name: string) => void; }) {
  const inp = useRef<HTMLInputElement>(null);
  return (
    <div className="sup-card">
      <div className="sup-card-title">{title}</div>
      <div className="sup-upload-box" onClick={() => inp.current?.click()}>
        <input ref={inp} type="file" style={{ display: 'none' }} onChange={e => { if (e.target.files?.[0]) onAdd(e.target.files[0].name); }} />
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
        <span>Click to upload or drag &amp; drop</span>
        <small>PDF, JPG or PNG (Max. 5MB)</small>
      </div>
      {files.length > 0 && (
        <div className="sup-file-list">
          {files.map(f => (
            <div key={f.id} className="sup-file-item">
              <div className="sup-file-info">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                {f.name}
              </div>
              <button className="sup-btn sup-btn-sm sup-btn-danger-text" onClick={() => onRemove(f.id)}>Remove</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── today as YYYY-MM-DD ── */
function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

/* ── KSA city → region + zone mapping ── */
const KSA_CITY_MAP: Record<string, { region: string; zone: string }> = {
  'Abha':                        { region: 'Asir',              zone: 'South'   },
  'Ad Darb':                     { region: 'Jazan',             zone: 'South'   },
  'Ad Dilam':                    { region: 'Riyadh',            zone: 'Central' },
  'Afif':                        { region: 'Makkah',            zone: 'West'    },
  'Al Baha':                     { region: 'Al Baha',           zone: 'South'   },
  'Al Jubail':                   { region: 'Eastern Province',  zone: 'East'    },
  'Al Jumum':                    { region: 'Makkah',            zone: 'West'    },
  'Al Kharj':                    { region: 'Riyadh',            zone: 'Central' },
  'Al Khobar':                   { region: 'Eastern Province',  zone: 'East'    },
  "Al Majma'ah":                 { region: 'Riyadh',            zone: 'Central' },
  'Al Midhnab':                  { region: 'Qassim',            zone: 'Central' },
  'Al Qawz':                     { region: 'Makkah',            zone: 'West'    },
  'Al Qunfudhah':                { region: 'Makkah',            zone: 'West'    },
  'Al Saghu':                    { region: 'Makkah',            zone: 'West'    },
  'Al Wajh':                     { region: 'Tabuk',             zone: 'North'   },
  'Ar Rayis':                    { region: 'Madinah',           zone: 'West'    },
  'Arar':                        { region: 'Northern Borders',  zone: 'North'   },
  'Asfan':                       { region: 'Makkah',            zone: 'West'    },
  'Bahrah':                      { region: 'Makkah',            zone: 'West'    },
  'Baish':                       { region: 'Jazan',             zone: 'South'   },
  'Baljurashi':                  { region: 'Al Baha',           zone: 'South'   },
  'Buraidah':                    { region: 'Qassim',            zone: 'Central' },
  'Dammam':                      { region: 'Eastern Province',  zone: 'East'    },
  'Duba':                        { region: 'Tabuk',             zone: 'North'   },
  'Ghianah Wahurqan':            { region: 'Riyadh',            zone: 'Central' },
  'Hail':                        { region: 'Hail',              zone: 'North'   },
  'Rafhaa':                      { region: 'Hail',              zone: 'North'   },
  'Jazan':                       { region: 'Jazan',             zone: 'South'   },
  'Jeddah':                      { region: 'Makkah',            zone: 'West'    },
  'Khamis Mushayt':              { region: 'Asir',              zone: 'South'   },
  'King Abdullah Economic City': { region: 'Makkah',            zone: 'West'    },
  'Mabraz':                      { region: 'Eastern Province',  zone: 'East'    },
  'Madinah':                     { region: 'Madinah',           zone: 'West'    },
  'Makkah':                      { region: 'Makkah',            zone: 'West'    },
  'Muhayil':                     { region: 'Asir',              zone: 'South'   },
  'Najran':                      { region: 'Najran',            zone: 'South'   },
  'Qurayyat':                    { region: 'Al Jouf',           zone: 'North'   },
  'Rabigh':                      { region: 'Makkah',            zone: 'West'    },
  'Riyadh':                      { region: 'Riyadh',            zone: 'Central' },
  'Rumah':                       { region: 'Riyadh',            zone: 'Central' },
  'Sabya':                       { region: 'Jazan',             zone: 'South'   },
  'Sakaka':                      { region: 'Al Jouf',           zone: 'North'   },
  'Samtah':                      { region: 'Jazan',             zone: 'South'   },
  'Sayhat':                      { region: 'Eastern Province',  zone: 'East'    },
  'Tabuk':                       { region: 'Tabuk',             zone: 'North'   },
  'Taif':                        { region: 'Makkah',            zone: 'West'    },
  'Tarut':                       { region: 'Eastern Province',  zone: 'East'    },
  'Thuwal':                      { region: 'Makkah',            zone: 'West'    },
  'Tumair':                      { region: 'Riyadh',            zone: 'Central' },
  'Umluj':                       { region: 'Tabuk',             zone: 'North'   },
  'Yanbu':                       { region: 'Madinah',           zone: 'West'    },
};

/* ── load lookup items from localStorage ── */
function loadLookup(tab: string): { id: string; nameEn: string; active: boolean }[] {
  try {
    const raw = localStorage.getItem('ksa_erp_lookups_v4');
    if (raw) {
      const data = JSON.parse(raw);
      return (data[tab] || []).filter((x: { active: boolean }) => x.active !== false);
    }
  } catch {}
  // seeds fallback — derived from user's city list
  const CITY_SEEDS = ['Abha','Ad Darb','Ad Dilam','Afif','Al Baha','Al Jubail','Al Jumum','Al Kharj','Al Khobar',"Al Majma'ah",'Al Midhnab','Al Qawz','Al Qunfudhah','Al Saghu','Al Wajh','Ar Rayis','Arar','Asfan','Bahrah','Baish','Baljurashi','Buraidah','Dammam','Duba','Ghianah Wahurqan','Hail','Rafhaa','Jazan','Jeddah','Khamis Mushayt','King Abdullah Economic City','Mabraz','Madinah','Makkah','Muhayil','Najran','Qurayyat','Rabigh','Riyadh','Rumah','Sabya','Sakaka','Samtah','Sayhat','Tabuk','Taif','Tarut','Thuwal','Tumair','Umluj','Yanbu'];
  const REGION_SEEDS = ['Asir','Al Baha','Eastern Province','Hail','Jazan','Al Jouf','Makkah','Madinah','Najran','Northern Borders','Qassim','Riyadh','Tabuk'];
  const ZONE_SEEDS   = ['Central','East','North','South','West'];
  const SEEDS: Record<string, { id: string; nameEn: string; active: boolean }[]> = {
    city:   CITY_SEEDS.map((n, i)   => ({ id: 'c' + i, nameEn: n, active: true })),
    region: REGION_SEEDS.map((n, i) => ({ id: 'r' + i, nameEn: n, active: true })),
    zone:   ZONE_SEEDS.map((n, i)   => ({ id: 'z' + i, nameEn: n, active: true })),
  };
  return SEEDS[tab] || [];
}

/* ── read role from Shell's localStorage slot (set by role selector) ── */
function isAdmin(): boolean {
  // Shell stores role as "RoleName|USR-XXX" in state; we detect via URL or
  // a lightweight check on the sidebar's data attribute. Fallback: check
  // sessionStorage key written by Shell, or just use a prop in the future.
  // For now we read a custom attribute Shell sets on <body>.
  const role = document.body.dataset.erpRole ?? 'Admin';
  return role === 'Admin';
}

/* ═══════════════════════════════════════════════════════ */
export default function SupplierMasterPage() {

  const navigate = useNavigate();
  const location = useLocation();

  /* ── list / form view ── */
  const [view, setView] = useState<'list' | 'form'>('list');
  const [editingId, setEditingId] = useState<string | null>(null);
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>(loadSuppliers);
  const [listSearch, setListSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const returnToRef = useRef<string | null>(null);

  // Real data lives in Supabase (`master_rows`, collection 'suppliers'), scoped to the
  // open company. The localStorage copy above is just the first paint / offline fallback.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const { rows, error } = await fetchMasterRows<SupplierRecord>(companyId, 'suppliers');
      if (!active) return;
      if (error) { setLoadError(`Could not refresh suppliers from the server — showing your last saved data. (${error})`); return; }
      setLoadError(null);
      if (rows.length === 0) return;
      const list = rows.map((r) => r.data);
      setSuppliers(list);
      saveSuppliers(list);
    })();
    return () => { active = false; };
  }, [companyId, reloadKey]);

  const [toastMsg, setToastMsg] = useState('');
  const [showToastFlag, setShowToastFlag] = useState(false);
  const toastTimer = useRef<number | null>(null);
  function showToast(msg: string) {
    setToastMsg(msg);
    setShowToastFlag(true);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setShowToastFlag(false), 3000);
  }

  const [tab, setTab] = useState<'general'|'pricing'|'docs'>('general');
  const [activeStatus, setActiveStatus] = useState(true);

  /* since date — admin editable, user gets today read-only */
  const admin = isAdmin();
  const [sinceDate, setSinceDate] = useState(todayISO());

  /* identity */
  const [nameEn, setNameEn]       = useState('');
  const [nameAr, setNameAr]       = useState('');
  const [accountCode, setAccountCode] = useState('');
  const [cr,     setCr]           = useState('');
  const [unified, setUnified]     = useState('');
  const [vat,    setVat]          = useState('');
  const [zatcaName, setZatcaName] = useState('');

  /* vendor category / group — manageable lookups (add / rename / delete) */
  const [vendorCategory, setVendorCategory] = useState('');
  const [vendorGroup,    setVendorGroup]     = useState('');
  const [supplierType,   setSupplierType]    = useState<'Local' | 'Import'>('Local');
  const [vendorCategories, setVendorCategories] = useState<VendorLookup[]>(() => loadVendorCategories());
  const [vendorGroups,     setVendorGroups]     = useState<VendorLookup[]>(() => loadVendorGroups());
  const [miniPopover, setMiniPopover] = useState<'category'|'group'|null>(null);
  const [miniEditId,   setMiniEditId]   = useState<string | null>(null);
  const [miniEditName, setMiniEditName] = useState('');
  const [miniNewName,  setMiniNewName]  = useState('');

  const categoryNames = vendorCategories.filter(c => c.active).map(c => c.nameEn);
  const groupNames     = vendorGroups.filter(g => g.active).map(g => g.nameEn);

  function closeMiniPopover() {
    setMiniPopover(null);
    setMiniEditId(null);
    setMiniEditName('');
    setMiniNewName('');
  }

  function miniCategoryAdd() {
    const name = miniNewName.trim();
    if (!name) return;
    const existing = loadVendorCategories();
    const created: VendorLookup = { id: 'vc' + Date.now(), code: name.slice(0, 4).toUpperCase(), nameEn: name, active: true };
    const updated = [...existing, created];
    saveVendorCategories(updated);
    setVendorCategories(updated);
    setMiniNewName('');
    setVendorCategory(name);
  }
  function miniCategoryDelete(id: string) {
    const existing = loadVendorCategories();
    const item = existing.find(c => c.id === id);
    const updated = existing.filter(c => c.id !== id);
    saveVendorCategories(updated);
    setVendorCategories(updated);
    if (vendorCategory === item?.nameEn) setVendorCategory('');
  }
  function miniCategorySaveEdit(id: string) {
    const name = miniEditName.trim();
    if (!name) return;
    const existing = loadVendorCategories();
    const updated = existing.map(c => c.id === id ? { ...c, nameEn: name } : c);
    saveVendorCategories(updated);
    setVendorCategories(updated);
    setMiniEditId(null);
    setMiniEditName('');
  }

  function miniGroupAdd() {
    const name = miniNewName.trim();
    if (!name) return;
    const existing = loadVendorGroups();
    const created: VendorLookup = { id: 'vg' + Date.now(), code: name.slice(0, 4).toUpperCase(), nameEn: name, active: true };
    const updated = [...existing, created];
    saveVendorGroups(updated);
    setVendorGroups(updated);
    setMiniNewName('');
    setVendorGroup(name);
  }
  function miniGroupDelete(id: string) {
    const existing = loadVendorGroups();
    const item = existing.find(g => g.id === id);
    const updated = existing.filter(g => g.id !== id);
    saveVendorGroups(updated);
    setVendorGroups(updated);
    if (vendorGroup === item?.nameEn) setVendorGroup('');
  }
  function miniGroupSaveEdit(id: string) {
    const name = miniEditName.trim();
    if (!name) return;
    const existing = loadVendorGroups();
    const updated = existing.map(g => g.id === id ? { ...g, nameEn: name } : g);
    saveVendorGroups(updated);
    setVendorGroups(updated);
    setMiniEditId(null);
    setMiniEditName('');
  }

  /* national address */
  const [bldgNo, setBldgNo]       = useState('');
  const [addNo,  setAddNo]        = useState('');
  const [street, setStreet]       = useState('');
  const [district, setDistrict]   = useState('');
  const [city,   setCity]         = useState('');
  const [region, setRegion]       = useState('');
  const [zone,   setZone]         = useState('');
  const [postal, setPostal]       = useState('');
  const [poBox,  setPoBox]        = useState('');
  const [country, setCountry]     = useState('Saudi Arabia');
  // A supplier based outside Saudi Arabia — no KSA VAT registration, so the National
  // Address / VAT fields below (which are KSA-specific) aren't required for them.
  const isForeignSupplier = country.trim() !== '' && country.trim().toLowerCase() !== 'saudi arabia';

  /* lookup options */
  const [cityOptions,   setCityOptions]   = useState<string[]>([]);
  const [regionOptions, setRegionOptions] = useState<string[]>([]);
  const [zoneOptions,   setZoneOptions]   = useState<string[]>([]);

  useEffect(() => {
    setCityOptions(loadLookup('city').map(x => x.nameEn));
    setRegionOptions(loadLookup('region').map(x => x.nameEn));
    setZoneOptions(loadLookup('zone').map(x => x.nameEn));
  }, []);

  function handleCityChange(val: string) {
    setCity(val);
    const mapping = KSA_CITY_MAP[val];
    if (mapping) {
      setRegion(mapping.region);
      setZone(mapping.zone);
    }
  }

  /* contacts */
  const [contacts, setContacts] = useState<Contact[]>([]);

  /* payment & credit — payment terms pre-filled from Company Profile default, still editable per supplier */
  const [priceList,   setPriceList]   = useState(() => {
    try { return localStorage.getItem('ksa_erp_company_defaults_v1_paymentTerms') || 'Net 30'; } catch { return 'Net 30'; }
  });
  const [creditLimit, setCreditLimit] = useState(0);
  const [balance,     setBalance]     = useState(0);
  const [manualStatus, setManualStatus] = useState('Active');

  const creditExceeded = balance > creditLimit;
  const systemStatus = creditExceeded
    ? 'ON HOLD (LIMIT EXCEEDED)'
    : manualStatus === 'Active' ? 'ACTIVE'
    : manualStatus === 'On Hold' ? 'ON HOLD (MANUAL)'
    : 'INACTIVE';
  const systemStatusType: 'green'|'red' = systemStatus === 'ACTIVE' ? 'green' : 'red';

  /* documents */
  const [crFiles,      setCrFiles]      = useState<FileItem[]>([]);
  const [vatFiles,     setVatFiles]     = useState<FileItem[]>([]);
  const [wathiqFiles,  setWathiqFiles]  = useState<FileItem[]>([]);

  const removeContact = (id: string) => setContacts(c => c.filter(x => x.id !== id));
  const addContact = () => setContacts(c => [...c, { id: Date.now().toString(), name: '', role: '', phone: '', email: '', primary: false }]);
  const updateContact = (id: string, field: keyof Contact, value: string | boolean) =>
    setContacts(c => c.map(x => x.id === id ? { ...x, [field]: value } : x));
  const setPrimary = (id: string) =>
    setContacts(c => c.map(x => ({ ...x, primary: x.id === id })));

  /* ── record <-> form state ── */
  function resetForm(prefillName?: string) {
    setTab('general');
    setActiveStatus(true);
    setSinceDate(todayISO());
    setNameEn(prefillName || '');
    setNameAr(''); setAccountCode(''); setCr(''); setUnified(''); setVat(''); setZatcaName('');
    setVendorCategory(''); setVendorGroup('');
    setBldgNo(''); setAddNo(''); setStreet(''); setDistrict(''); setCity(''); setRegion(''); setZone(''); setPostal(''); setPoBox(''); setCountry('Saudi Arabia');
    setContacts([]);
    setPriceList(() => { try { return localStorage.getItem('ksa_erp_company_defaults_v1_paymentTerms') || 'Net 30'; } catch { return 'Net 30'; } });
    setCreditLimit(0); setBalance(0); setManualStatus('Active');
    setCrFiles([]); setVatFiles([]); setWathiqFiles([]);
    setSupplierType('Local');
  }

  function loadRecordIntoForm(r: SupplierRecord) {
    setTab('general');
    setActiveStatus(r.activeStatus);
    setSinceDate(r.sinceDate);
    setNameEn(r.nameEn); setNameAr(r.nameAr); setAccountCode(r.accountCode); setCr(r.cr); setUnified(r.unified); setVat(r.vat); setZatcaName(r.zatcaName);
    setVendorCategory(r.vendorCategory); setVendorGroup(r.vendorGroup);
    // Legacy records saved before this field existed fall back to the old
    // country-based guess, so behavior doesn't silently change for them.
    setSupplierType(r.supplierType || (r.country && r.country.trim() && r.country.trim().toLowerCase() !== 'saudi arabia' ? 'Import' : 'Local'));
    setBldgNo(r.bldgNo); setAddNo(r.addNo); setStreet(r.street); setDistrict(r.district); setCity(r.city); setRegion(r.region); setZone(r.zone); setPostal(r.postal); setPoBox(r.poBox); setCountry(r.country || 'Saudi Arabia');
    setContacts(r.contacts);
    setPriceList(r.priceList); setCreditLimit(r.creditLimit); setBalance(r.balance); setManualStatus(r.manualStatus);
    setCrFiles(r.crFiles); setVatFiles(r.vatFiles); setWathiqFiles(r.wathiqFiles);
  }

  function buildRecordFromForm(id: string): SupplierRecord {
    return {
      id, nameEn, nameAr, accountCode, cr, unified, vat, zatcaName,
      vendorCategory, vendorGroup, sinceDate, supplierType,
      bldgNo, addNo, street, district, city, region, zone, postal, poBox, country,
      contacts, priceList, creditLimit, balance, manualStatus, activeStatus,
      crFiles, vatFiles, wathiqFiles,
    };
  }

  function openNewSupplier() {
    resetForm();
    setEditingId(null);
    setView('form');
  }
  function openEditSupplier(r: SupplierRecord) {
    loadRecordIntoForm(r);
    setEditingId(r.id);
    setView('form');
  }
  function confirmDeleteSupplier(id: string) { setConfirmDeleteId(id); }
  function doDeleteSupplier() {
    if (!confirmDeleteId) return;
    const deletedId = confirmDeleteId;
    setSuppliers(prev => {
      const updated = prev.filter(s => s.id !== deletedId);
      saveSuppliers(updated);
      return updated;
    });
    setConfirmDeleteId(null);
    showToast('Supplier deleted');
    if (companyId) void deleteMasterRow(deletedId);
  }

  function handleCancel() {
    returnToRef.current = null;
    setView('list');
  }

  function handleSaveSupplier() {
    if (!nameEn.trim()) return;
    const id = editingId || supplierUid();
    const record = buildRecordFromForm(id);
    setSuppliers(prev => {
      const updated = editingId ? prev.map(s => s.id === id ? record : s) : [...prev, record];
      saveSuppliers(updated);
      return updated;
    });
    if (companyId) {
      void upsertMasterRow(companyId, 'suppliers', id, record.accountCode || null, record).then((err) => {
        if (err) showToast(`Saved locally, but could not sync: ${err}`);
      });
    }
    const returnTo = returnToRef.current;
    returnToRef.current = null;
    if (returnTo === 'purchase-order') {
      navigate('/purchase-order');
    } else if (returnTo === 'purchase-invoice') {
      navigate('/purchase-invoice');
    } else {
      showToast(editingId ? 'Supplier updated' : 'Supplier added');
      setView('list');
    }
  }

  /* ── quick-add from another module (e.g. Purchase Order's "+ Add supplier") ── */
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const quickAdd = params.get('quickAdd');
    const returnTo = params.get('returnTo');
    if (quickAdd) {
      resetForm(quickAdd);
      setEditingId(null);
      returnToRef.current = returnTo;
      setView('form');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredSuppliers = suppliers.filter(s => {
    const q = listSearch.toLowerCase();
    return !q || s.nameEn.toLowerCase().includes(q) || s.cr.toLowerCase().includes(q) || s.vat.toLowerCase().includes(q);
  });

  /* ── list view ── */
  if (view === 'list') {
    return (
      <div className="sup-page">
        <div className="sup-header">
          <div>
            <h1 className="sup-title">Supplier Master</h1>
            <p className="sup-subtitle">الموردون · {suppliers.length} supplier{suppliers.length === 1 ? '' : 's'}</p>
          </div>
          <div className="sup-header-right">
            <button className="sup-btn sup-btn-primary" onClick={openNewSupplier}>+ New Supplier</button>
          </div>
        </div>

        {loadError && <ErrorBanner message={loadError} onRetry={() => setReloadKey(k => k + 1)} />}

        <div className="sup-list-toolbar">
          <input className="sup-list-search" placeholder="Search by name, CR or VAT number…" value={listSearch} onChange={e => setListSearch(e.target.value)} />
        </div>

        <table className="sup-table sup-list-table">
          <thead>
            <tr>
              <th>Supplier</th>
              <th>CR No.</th>
              <th>VAT No.</th>
              <th>Category</th>
              <th>Payment Terms</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {filteredSuppliers.map(s => (
              <tr key={s.id}>
                <td style={{ fontWeight: 600, color: '#111827' }}>
                  {s.nameEn || '—'}
                  {s.supplierType === 'Import' && <span className="sup-tag sup-tag-amber" style={{ marginLeft: 6, fontSize: 10 }}>Import</span>}
                </td>
                <td>{s.cr || '—'}</td>
                <td>{s.vat || '—'}</td>
                <td>{s.vendorCategory || '—'}</td>
                <td>{s.priceList || '—'}</td>
                <td>
                  <span className={`sup-tag sup-tag-${s.activeStatus ? 'green' : 'red'}`}>{s.activeStatus ? 'Active' : 'Inactive'}</span>
                </td>
                <td style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                  <button className="sup-btn sup-btn-sm" onClick={() => openEditSupplier(s)}>Edit</button>
                  <button className="sup-btn sup-btn-sm sup-btn-danger-text" onClick={() => confirmDeleteSupplier(s.id)}>Delete</button>
                </td>
              </tr>
            ))}
            {filteredSuppliers.length === 0 && (
              <tr><td colSpan={7} style={{ textAlign: 'center', color: '#9ca3af', padding: '32px 0' }}>No suppliers yet — click "+ New Supplier"</td></tr>
            )}
          </tbody>
        </table>

        {confirmDeleteId && (
          <div className="sup-confirm-overlay">
            <div className="sup-confirm-box">
              <div className="sup-confirm-title">Delete supplier?</div>
              <div className="sup-confirm-body">This cannot be undone.</div>
              <div className="sup-confirm-actions">
                <button className="sup-btn" onClick={() => setConfirmDeleteId(null)}>Cancel</button>
                <button className="sup-btn sup-btn-primary" style={{ background: '#dc2626' }} onClick={doDeleteSupplier}>Delete</button>
              </div>
            </div>
          </div>
        )}

        <div className={`sup-toast${showToastFlag ? ' show' : ''}`}>{toastMsg}</div>
      </div>
    );
  }

  /* ── render (form view) ── */
  return (
    <div className="sup-page">

      {/* Header */}
      <div className="sup-header">
        <div>
          <button className="sup-back-link" onClick={handleCancel}>&larr; All Suppliers</button>
          <h1 className="sup-title">{editingId ? 'Edit Supplier' : 'New Supplier'}</h1>
          <p className="sup-subtitle">{nameEn || 'New Supplier'} · ZATCA Phase 2</p>
        </div>
        <div className="sup-header-right">
          <div className="sup-toggle-wrapper">
            <span className="sup-toggle-label">Active Status</span>
            <label className="sup-switch">
              <input
                type="checkbox"
                checked={activeStatus && !creditExceeded}
                disabled={creditExceeded}
                onChange={e => setActiveStatus(e.target.checked)}
              />
              <span className="sup-slider" />
            </label>
          </div>
          <div className="sup-actions">
            <button className="sup-btn" onClick={handleCancel}>Cancel</button>
            <button className="sup-btn sup-btn-primary" onClick={handleSaveSupplier}>Save Changes</button>
          </div>
        </div>
      </div>

      {/* Credit hold alert */}
      {creditExceeded && (
        <div className="sup-alert sup-alert-danger">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          <span><strong>System Hold Applied:</strong> Current balance exceeds the Credit Limit. The account is locked until payment is received or limit is increased.</span>
        </div>
      )}

      {/* Tabs */}
      <div className="sup-tabs">
        {(['general','pricing','docs'] as const).map(t => {
          const labels: Record<string, string> = {
            general: 'General Profile',
            pricing: 'Payment & Credit Control',
            docs: 'Documents & Attachments',
          };
          return (
            <div key={t} className={`sup-tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
              {labels[t]}
            </div>
          );
        })}
      </div>

      {/* ── TAB 1: General Profile ── */}
      {tab === 'general' && (
        <div className="sup-card-grid">

          {/* Identity */}
          <div className="sup-card">
            <div className="sup-card-title">Identity</div>
            <div className="sup-form-grid">
              <LineInput label="Supplier name (EN)" required value={nameEn} onChange={e => setNameEn(e.target.value)} />
              <LineInput label="Supplier name (AR)" required value={nameAr} onChange={e => setNameAr(e.target.value)} dir="rtl" />
              <LineInput label="Account / Registration Code" value={accountCode} onChange={e => setAccountCode(e.target.value)} placeholder="e.g. ACC-0001" />
              <LineInput label="CR number (10 digits)" value={cr} maxLength={10} onChange={e => setCr(e.target.value)} />
              <LineInput label="Unified number (700XXXXXXXX)" value={unified} maxLength={10} onChange={e => setUnified(e.target.value)} />
              <div className="sup-field" style={{ position: 'relative' }}>
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Vendor Category</span>
                  <button className="sup-manage-link" onClick={() => { setMiniPopover(miniPopover === 'category' ? null : 'category'); setMiniEditId(null); setMiniNewName(''); }}>
                    <i className="fa-solid fa-gear" /> Manage
                  </button>
                </label>
                <Dropdown value={vendorCategory} onChange={setVendorCategory}
                  placeholder="Select category…"
                  options={categoryNames} />
                {miniPopover === 'category' && (
                  <div className="sup-mini-popover">
                    <div className="sup-mp-head">
                      <span>Vendor Categories</span>
                      <button className="sup-mp-close" onClick={closeMiniPopover}><i className="fa-solid fa-xmark" /></button>
                    </div>
                    <div className="sup-mp-list">
                      {vendorCategories.filter(c => c.active).map(c => (
                        <div key={c.id} className="sup-mp-row">
                          {miniEditId === c.id ? (
                            <>
                              <input className="sup-mp-edit-input" value={miniEditName} onChange={e => setMiniEditName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') miniCategorySaveEdit(c.id); if (e.key === 'Escape') setMiniEditId(null); }} autoFocus />
                              <button className="sup-mp-act save" onClick={() => miniCategorySaveEdit(c.id)} title="Save"><i className="fa-solid fa-check" /></button>
                              <button className="sup-mp-act" onClick={() => setMiniEditId(null)} title="Cancel"><i className="fa-solid fa-xmark" /></button>
                            </>
                          ) : (
                            <>
                              <span className="sup-mp-code">{c.code}</span>
                              <span className="sup-mp-name" onClick={() => { setVendorCategory(c.nameEn); closeMiniPopover(); }} title="Click to select">{c.nameEn}</span>
                              <button className="sup-mp-act" onClick={() => { setMiniEditId(c.id); setMiniEditName(c.nameEn); }} title="Edit"><i className="fa-solid fa-pencil" /></button>
                              <button className="sup-mp-act del" onClick={() => miniCategoryDelete(c.id)} title="Delete"><i className="fa-solid fa-trash" /></button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="sup-mp-add">
                      <input className="sup-mp-add-input" placeholder="New category name…" value={miniNewName} onChange={e => setMiniNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && miniCategoryAdd()} />
                      <button className="sup-mp-add-btn" onClick={miniCategoryAdd}><i className="fa-solid fa-plus" /> Add</button>
                    </div>
                  </div>
                )}
              </div>
              <div className="sup-field" style={{ position: 'relative' }}>
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Vendor Group</span>
                  <button className="sup-manage-link" onClick={() => { setMiniPopover(miniPopover === 'group' ? null : 'group'); setMiniEditId(null); setMiniNewName(''); }}>
                    <i className="fa-solid fa-gear" /> Manage
                  </button>
                </label>
                <Dropdown value={vendorGroup} onChange={setVendorGroup}
                  placeholder="Select group…"
                  options={groupNames} />
                {miniPopover === 'group' && (
                  <div className="sup-mini-popover">
                    <div className="sup-mp-head">
                      <span>Vendor Groups</span>
                      <button className="sup-mp-close" onClick={closeMiniPopover}><i className="fa-solid fa-xmark" /></button>
                    </div>
                    <div className="sup-mp-list">
                      {vendorGroups.filter(g => g.active).map(g => (
                        <div key={g.id} className="sup-mp-row">
                          {miniEditId === g.id ? (
                            <>
                              <input className="sup-mp-edit-input" value={miniEditName} onChange={e => setMiniEditName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') miniGroupSaveEdit(g.id); if (e.key === 'Escape') setMiniEditId(null); }} autoFocus />
                              <button className="sup-mp-act save" onClick={() => miniGroupSaveEdit(g.id)} title="Save"><i className="fa-solid fa-check" /></button>
                              <button className="sup-mp-act" onClick={() => setMiniEditId(null)} title="Cancel"><i className="fa-solid fa-xmark" /></button>
                            </>
                          ) : (
                            <>
                              <span className="sup-mp-code">{g.code}</span>
                              <span className="sup-mp-name" onClick={() => { setVendorGroup(g.nameEn); closeMiniPopover(); }} title="Click to select">{g.nameEn}</span>
                              <button className="sup-mp-act" onClick={() => { setMiniEditId(g.id); setMiniEditName(g.nameEn); }} title="Edit"><i className="fa-solid fa-pencil" /></button>
                              <button className="sup-mp-act del" onClick={() => miniGroupDelete(g.id)} title="Delete"><i className="fa-solid fa-trash" /></button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="sup-mp-add">
                      <input className="sup-mp-add-input" placeholder="New group name…" value={miniNewName} onChange={e => setMiniNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && miniGroupAdd()} />
                      <button className="sup-mp-add-btn" onClick={miniGroupAdd}><i className="fa-solid fa-plus" /> Add</button>
                    </div>
                  </div>
                )}
              </div>
              <div className="sup-field">
                <label><span>Supplier Type <span className="sup-req">*</span></span></label>
                <Dropdown value={supplierType} onChange={v => setSupplierType(v as 'Local' | 'Import')}
                  options={['Local', 'Import']} />
                <p className="sup-field-hint">Import locks every Purchase Order / Purchase Invoice line for this supplier at 0% VAT — import VAT is self-assessed separately, not charged on the document.</p>
              </div>
              <div className="sup-field">
                <label>
                  Supplier Since
                  {admin
                    ? <span className="sup-since-badge sup-since-admin">Admin · Editable</span>
                    : <span className="sup-since-badge sup-since-user">Auto · Today</span>
                  }
                </label>
                <input
                  className="sup-line-input"
                  type="date"
                  value={sinceDate}
                  onChange={e => setSinceDate(e.target.value)}
                  readOnly={!admin}
                  style={!admin ? { color: 'var(--sup-muted)', cursor: 'not-allowed' } : {}}
                />
              </div>

            </div>
          </div>

          {/* ZATCA */}
          <div className="sup-card">
            <div className="sup-card-title">ZATCA E-Invoicing</div>
            <div className="sup-form-grid">
              <div className="sup-field sup-field-full">
                <label>
                  VAT Registration Number (15 digits, starts &amp; ends with 3)
                  {isForeignSupplier
                    ? <span className="sup-auto-badge">Not required — foreign supplier</span>
                    : <span className="sup-req">*</span>}
                </label>
                <input className="sup-line-input" value={vat} maxLength={15} onChange={e => setVat(e.target.value)} placeholder={isForeignSupplier ? 'Leave blank if not KSA VAT-registered' : ''} />
              </div>
              <div className="sup-field sup-field-full">
                <label>ZATCA taxpayer name (as registered)</label>
                <input className="sup-line-input" value={zatcaName} onChange={e => setZatcaName(e.target.value)} />
              </div>
            </div>
          </div>

          {/* National Address */}
          <div className="sup-card sup-card-full">
            <div className="sup-card-title">National Address</div>
            {isForeignSupplier && (
              <div className="sup-hint" style={{ marginBottom: 10 }}>
                This is a foreign supplier — the KSA National Address fields below are optional; just fill in what applies.
              </div>
            )}
            <div className="sup-form-grid sup-form-grid-4">
              <div className="sup-field">
                <label>Country</label>
                <input className="sup-line-input" value={country} onChange={e => setCountry(e.target.value)} placeholder="Saudi Arabia" />
              </div>
              <LineInput label="Building no." required={!isForeignSupplier} value={bldgNo} maxLength={4} onChange={e => setBldgNo(e.target.value)} />
              <LineInput label="Additional no." value={addNo} maxLength={4} onChange={e => setAddNo(e.target.value)} />
              <LineInput label="Street name" required={!isForeignSupplier} value={street} onChange={e => setStreet(e.target.value)} />
              <LineInput label="District" required={!isForeignSupplier} value={district} onChange={e => setDistrict(e.target.value)} />
              <div className="sup-field">
                <label>City {!isForeignSupplier && <span className="sup-req">*</span>}</label>
                <Dropdown
                  options={cityOptions.map(c => ({ value: c, label: c }))}
                  value={city}
                  onChange={handleCityChange}
                  placeholder="Select city…"
                />
              </div>
              <div className="sup-field">
                <label>Region <span className="sup-auto-badge">Auto</span></label>
                <Dropdown
                  options={regionOptions.map(r => ({ value: r, label: r }))}
                  value={region}
                  onChange={setRegion}
                  placeholder="Auto-filled from city…"
                />
              </div>
              <div className="sup-field">
                <label>Zone <span className="sup-auto-badge">Auto</span></label>
                <Dropdown
                  options={zoneOptions.map(z => ({ value: z, label: z }))}
                  value={zone}
                  onChange={setZone}
                  placeholder="Auto-filled from city…"
                />
              </div>
              <LineInput label="Postal code" required={!isForeignSupplier} value={postal} maxLength={5} onChange={e => setPostal(e.target.value)} />
              <LineInput label="P.O. Box" value={poBox} onChange={e => setPoBox(e.target.value)} />
            </div>
          </div>

          {/* Contact Persons */}
          <div className="sup-card sup-card-full">
            <div className="sup-card-header-flex">
              <div className="sup-card-title">Contact Persons</div>
              <button className="sup-btn sup-btn-sm" onClick={addContact}>+ Add Contact</button>
            </div>
            <table className="sup-table">
              <thead>
                <tr>
                  <th>Name</th><th>Role</th><th>Phone</th><th>Email</th><th>Primary</th><th></th>
                </tr>
              </thead>
              <tbody>
                {contacts.map(c => (
                  <tr key={c.id}>
                    <td><input className="sup-line-input" style={{width:'100%',minWidth:120}} value={c.name} placeholder="Full name" onChange={e => updateContact(c.id,'name',e.target.value)}/></td>
                    <td><input className="sup-line-input" style={{width:'100%',minWidth:100}} value={c.role} placeholder="Role / Title" onChange={e => updateContact(c.id,'role',e.target.value)}/></td>
                    <td><input className="sup-line-input" style={{width:'100%',minWidth:120}} value={c.phone} placeholder="+966 5x xxx xxxx" onChange={e => updateContact(c.id,'phone',e.target.value)}/></td>
                    <td><input className="sup-line-input" style={{width:'100%',minWidth:140}} value={c.email} placeholder="email@company.com" onChange={e => updateContact(c.id,'email',e.target.value)}/></td>
                    <td style={{textAlign:'center'}}>
                      <input type="radio" name="primary-contact" checked={c.primary} onChange={() => setPrimary(c.id)} style={{accentColor:'#3b5bdb',cursor:'pointer'}}/>
                    </td>
                    <td><button className="sup-btn sup-btn-sm sup-btn-danger-text" onClick={() => removeContact(c.id)}>Remove</button></td>
                  </tr>
                ))}
                {contacts.length === 0 && (
                  <tr><td colSpan={6} style={{textAlign:'center',color:'#9ca3af',padding:'16px',fontSize:13}}>No contacts — click + Add Contact</td></tr>
                )}
              </tbody>
            </table>
          </div>

        </div>
      )}

      {/* ── TAB 2: Payment & Credit Control ── */}
      {tab === 'pricing' && (
        <div className="sup-card-grid">

          {/* Payment & Credit */}
          <div className="sup-card">
            <div className="sup-card-title">Payment &amp; Credit Control</div>
            <div className="sup-form-grid">
              <div className="sup-field sup-field-full">
                <label>Payment Terms <span className="sup-auto-badge">from Company Profile</span></label>
                <Dropdown value={priceList} onChange={setPriceList}
                  options={['Cash on Delivery (COD)','Net 7','Net 15','Net 30','Net 45','Net 60','Net 90']} />
              </div>
              <div className="sup-field">
                <label>Credit Limit (SAR)</label>
                <input className="sup-line-input" type="number" value={creditLimit} onChange={e => setCreditLimit(Number(e.target.value))} />
              </div>
              <div className="sup-field">
                <label>Current Balance (SAR)</label>
                <input className="sup-line-input" type="number" value={balance} onChange={e => setBalance(Number(e.target.value))} />
              </div>
              <div className="sup-field sup-field-full">
                <Dropdown value={manualStatus} onChange={setManualStatus}
                  options={[{value:'Active',label:'Active'},{value:'On Hold',label:'On Hold (Manual)'},{value:'Inactive',label:'Inactive / Closed'}]} />
              </div>
              <div className="sup-field sup-field-full">
                <label>System Enforced State</label>
                <div style={{ paddingTop: 6 }}>
                  <Tag type={systemStatusType}>{systemStatus}</Tag>
                </div>
              </div>
            </div>
          </div>

        </div>
      )}

      {/* ── TAB 3: Documents ── */}
      {tab === 'docs' && (
        <div className="sup-card-grid">
          <UploadCard title="Commercial Registration (CR)"
            files={crFiles}
            onRemove={id => setCrFiles(f => f.filter(x => x.id !== id))}
            onAdd={name => setCrFiles(f => [...f, { id: Date.now().toString(), name }])} />
          <UploadCard title="VAT Certificate"
            files={vatFiles}
            onRemove={id => setVatFiles(f => f.filter(x => x.id !== id))}
            onAdd={name => setVatFiles(f => [...f, { id: Date.now().toString(), name }])} />
          <div className="sup-card sup-card-full">
            <UploadCard title="National Address Document (Wathiq)"
              files={wathiqFiles}
              onRemove={id => setWathiqFiles(f => f.filter(x => x.id !== id))}
              onAdd={name => setWathiqFiles(f => [...f, { id: Date.now().toString(), name }])} />
          </div>
        </div>
      )}

      <div className={`sup-toast${showToastFlag ? ' show' : ''}`}>{toastMsg}</div>
    </div>
  );
}
