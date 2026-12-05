import { useState, useRef, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import Dropdown from '../components/Dropdown';
import { useCompany } from '../company/CompanyContext';
import { fetchMasterRows, upsertMasterRow, deleteMasterRow, newRowId, patchMasterRowData } from '../lib/masterRows';
import { useAuth } from '../auth/AuthProvider';
import { ErrorBanner } from '../shared/ui';
import { fetchUserProfile } from '../lib/userProfiles';
import './CustomerMasterPage.css';

/* ── types ── */
interface Contact { id: string; name: string; role: string; phone: string; email: string; primary: boolean; }
interface Address { id: string; label: string; city: string; street: string; buildingNo: string; postalCode: string; expanded: boolean; }
interface FileItem { id: string; name: string; }
interface SimpleLookup { id: string; nameEn: string; active: boolean; }
interface CustomerNote { id: string; text: string; authorName: string; createdAt: string; }
interface CreditLimitLogEntry {
  id: string; action: 'limit_change' | 'over_limit_approval';
  oldLimit: number; newLimit: number; approverName: string; reason: string;
  docType: string; docNumber: string; createdAt: string;
}

/* ── persisted customer record (the full form, one per customer) ──
   Mirrors Supplier Master's storage pattern so Sales Order has a real
   customer list to pick from, the same way Purchase Order picks suppliers. */
export interface CustomerRecord {
  id: string;
  nameEn: string; nameAr: string; accountCode: string; cr: string; unified: string; vat: string; zatcaName: string;
  sinceDate: string; salesman: string;
  bldgNo: string; addNo: string; street: string; district: string; city: string; region: string; zone: string; postal: string; poBox: string;
  contacts: Contact[];
  segment: string; subSegment: string; priceList: string;
  paymentTerms: string; creditLimit: number; balance: number; manualStatus: string; activeStatus: boolean;
  requiresApproval: boolean;
  insuranceEnabled: boolean; insProvider: string; insPolicyNo: string; insValidFrom: string; insValidTo: string;
  insNoFixedEnd: boolean; insNotes: string; insCoverage: string; insMaxAmt: number; insDeductible: number;
  addresses: Address[];
  crFiles: FileItem[]; vatFiles: FileItem[]; wathiqFiles: FileItem[];
  notes: CustomerNote[];
  creditLimitHistory: CreditLimitLogEntry[];
}

const CUSTOMER_STORAGE = 'ksa_erp_customers_v1';
export function loadCustomers(): CustomerRecord[] {
  try { const d = localStorage.getItem(CUSTOMER_STORAGE); if (d) return JSON.parse(d); } catch {}
  return [];
}
export function saveCustomers(list: CustomerRecord[]) {
  try { localStorage.setItem(CUSTOMER_STORAGE, JSON.stringify(list)); } catch {}
}
function customerUid() { return newRowId(); }

/* ── manageable lookups: Segment, Sub-Segment, Insurance Provider (same pattern as Stock Item's Range/Class/Type) ── */
const SK_SEGMENT      = 'ksa_erp_cust_segment_v1';
const SK_SUBSEGMENT   = 'ksa_erp_cust_subsegment_v1';
const SK_INS_PROVIDER = 'ksa_erp_cust_insurance_provider_v1';

const SEGMENT_DEFAULTS:    SimpleLookup[] = [{ id:'sg1', nameEn:'Retail',      active:true }, { id:'sg2', nameEn:'Wholesale', active:true }, { id:'sg3', nameEn:'Corporate', active:true }];
const SUBSEGMENT_DEFAULTS: SimpleLookup[] = [{ id:'ss1', nameEn:'Supermarket', active:true }, { id:'ss2', nameEn:'Hypermarket', active:true }, { id:'ss3', nameEn:'Convenience', active:true }];
const INS_PROVIDER_DEFAULTS: SimpleLookup[] = [];

function loadSimpleLookup(key: string, defaults: SimpleLookup[]): SimpleLookup[] {
  try { const d = localStorage.getItem(key); if (d) return JSON.parse(d); } catch {}
  try { localStorage.setItem(key, JSON.stringify(defaults)); } catch {}
  return defaults;
}
function saveSimpleLookup(key: string, list: SimpleLookup[]) {
  try { localStorage.setItem(key, JSON.stringify(list)); } catch {}
}

/* ── tiny helpers ── */
function Tag({ type, children }: { type: 'blue'|'green'|'red'; children: React.ReactNode }) {
  return <span className={`cm-tag cm-tag-${type}`}>{children}</span>;
}

function LineInput({ label, required, ...props }: { label: string; required?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="cm-field">
      <label>{label}{required && <span className="cm-req">*</span>}</label>
      <input className="cm-line-input" {...props} />
    </div>
  );
}


function UploadCard({ title, files, onRemove, onAdd }: { title: string; files: FileItem[]; onRemove: (id: string) => void; onAdd: (name: string) => void; }) {
  const inp = useRef<HTMLInputElement>(null);
  return (
    <div className="cm-card">
      <div className="cm-card-title">{title}</div>
      <div className="cm-upload-box" onClick={() => inp.current?.click()}>
        <input ref={inp} type="file" style={{ display: 'none' }} onChange={e => { if (e.target.files?.[0]) onAdd(e.target.files[0].name); }} />
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
        <span>Click to upload or drag &amp; drop</span>
        <small>PDF, JPG or PNG (Max. 5MB)</small>
      </div>
      {files.length > 0 && (
        <div className="cm-file-list">
          {files.map(f => (
            <div key={f.id} className="cm-file-item">
              <div className="cm-file-info">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                {f.name}
              </div>
              <button className="cm-btn cm-btn-sm cm-btn-danger-text" onClick={() => onRemove(f.id)}>Remove</button>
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
export default function CustomerMasterPage() {

  const navigate = useNavigate();
  const location = useLocation();

  /* ── list / form view ── */
  const [view, setView] = useState<'list' | 'form'>('list');
  const [editingId, setEditingId] = useState<string | null>(null);
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;
  const { session } = useAuth();
  const currentUserName = session?.user.email || 'Unknown user';
  const myRole = company?.role ?? null;
  const isSalesman = myRole === 'sales';

  // A Salesman only sees/creates customers linked to their own salesman record
  // (set by an admin on the Team & Roles page). Null while unresolved or for
  // every other role, in which case no scoping is applied.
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
  const [customers, setCustomers] = useState<CustomerRecord[]>(loadCustomers);
  const [listSearch, setListSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const returnToRef = useRef<string | null>(null);

  // Real data lives in Supabase (`master_rows`, collection 'customers'), scoped to the
  // open company. The localStorage copy above is just the first paint / offline fallback.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const { rows, error } = await fetchMasterRows<CustomerRecord>(companyId, 'customers');
      if (!active) return;
      if (error) { setLoadError(`Could not refresh customers from the server — showing your last saved data. (${error})`); return; }
      setLoadError(null);
      if (rows.length === 0) return;
      const list = rows.map((r) => r.data);
      setCustomers(list);
      saveCustomers(list);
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

  const [tab, setTab] = useState<'general'|'pricing'|'insurance'|'addresses'|'docs'|'notes'>('general');
  const [activeStatus, setActiveStatus] = useState(true);

  /* since date — admin editable, user gets today read-only */
  const admin = isAdmin();
  const [sinceDate, setSinceDate] = useState(todayISO());

  /* salesman — from localStorage (OrgChart), Sales + Customer Care depts */
  const [salesmanOptions, setSalesmanOptions] = useState<{ value: string; label: string }[]>([]);
  const [salesman, setSalesman] = useState('');

  useEffect(() => {
    try {
      const raw = localStorage.getItem('ksa_erp_employees_v1');
      const all: { id: string; nameEn: string; designation: string; department: string; active: boolean }[] = raw ? JSON.parse(raw) : [];
      const filtered = all.filter(e =>
        e.active !== false &&
        (e.department === 'Sales' || e.department === 'Customer Care' || e.department?.toLowerCase().includes('customer care'))
      );
      setSalesmanOptions(filtered.map(e => ({
        value: e.id,
        label: e.nameEn + (e.designation ? ` — ${e.designation}` : ''),
      })));
    } catch { /* ignore */ }
  }, []);

  /* identity */
  const [nameEn, setNameEn]       = useState('');
  const [nameAr, setNameAr]       = useState('');
  const [accountCode, setAccountCode] = useState('');
  const [cr,     setCr]           = useState('');
  const [unified, setUnified]     = useState('');
  const [vat,    setVat]          = useState('');
  const [zatcaName, setZatcaName] = useState('');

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

  /* pricing & credit */
  const [segment,     setSegment]     = useState('');
  const [subSegment,  setSubSegment]  = useState('');
  const [priceList,   setPriceList]   = useState('');

  /* segment / sub-segment — manageable lookups (add / rename / delete), same pattern as Stock Item's Range */
  const [segmentOptions,    setSegmentOptions]    = useState<SimpleLookup[]>(() => loadSimpleLookup(SK_SEGMENT, SEGMENT_DEFAULTS));
  const [subSegmentOptions, setSubSegmentOptions] = useState<SimpleLookup[]>(() => loadSimpleLookup(SK_SUBSEGMENT, SUBSEGMENT_DEFAULTS));
  const [miniPopover, setMiniPopover] = useState<'segment'|'subsegment'|'insprovider'|null>(null);
  const [miniEditId,   setMiniEditId]   = useState<string | null>(null);
  const [miniEditName, setMiniEditName] = useState('');
  const [miniNewName,  setMiniNewName]  = useState('');

  function closeMiniPopover() {
    setMiniPopover(null);
    setMiniEditId(null);
    setMiniEditName('');
    setMiniNewName('');
  }

  function miniSegmentAdd() {
    const name = miniNewName.trim(); if (!name) return;
    const created: SimpleLookup = { id: 'sg' + Date.now(), nameEn: name, active: true };
    const updated = [...segmentOptions, created];
    saveSimpleLookup(SK_SEGMENT, updated); setSegmentOptions(updated);
    setMiniNewName(''); setSegment(name);
  }
  function miniSegmentDelete(id: string) {
    const item = segmentOptions.find(s => s.id === id);
    const updated = segmentOptions.filter(s => s.id !== id);
    saveSimpleLookup(SK_SEGMENT, updated); setSegmentOptions(updated);
    if (segment === item?.nameEn) setSegment('');
  }
  function miniSegmentSaveEdit(id: string) {
    const name = miniEditName.trim(); if (!name) return;
    const updated = segmentOptions.map(s => s.id === id ? { ...s, nameEn: name } : s);
    saveSimpleLookup(SK_SEGMENT, updated); setSegmentOptions(updated);
    setMiniEditId(null); setMiniEditName('');
  }

  function miniSubSegmentAdd() {
    const name = miniNewName.trim(); if (!name) return;
    const created: SimpleLookup = { id: 'ss' + Date.now(), nameEn: name, active: true };
    const updated = [...subSegmentOptions, created];
    saveSimpleLookup(SK_SUBSEGMENT, updated); setSubSegmentOptions(updated);
    setMiniNewName(''); setSubSegment(name);
  }
  function miniSubSegmentDelete(id: string) {
    const item = subSegmentOptions.find(s => s.id === id);
    const updated = subSegmentOptions.filter(s => s.id !== id);
    saveSimpleLookup(SK_SUBSEGMENT, updated); setSubSegmentOptions(updated);
    if (subSegment === item?.nameEn) setSubSegment('');
  }
  function miniSubSegmentSaveEdit(id: string) {
    const name = miniEditName.trim(); if (!name) return;
    const updated = subSegmentOptions.map(s => s.id === id ? { ...s, nameEn: name } : s);
    saveSimpleLookup(SK_SUBSEGMENT, updated); setSubSegmentOptions(updated);
    setMiniEditId(null); setMiniEditName('');
  }
  /* payment terms — pre-filled from Company Profile default, still editable per customer */
  const [paymentTerms, setPaymentTerms] = useState(() => {
    try { return localStorage.getItem('ksa_erp_company_defaults_v1_paymentTerms') || 'Net 30'; } catch { return 'Net 30'; }
  });
  const [creditLimit, setCreditLimit] = useState(0);
  const [balance,     setBalance]     = useState(0);
  const [manualStatus, setManualStatus] = useState('Active');
  /* Off by default for every customer — Delivery Note and Sales Invoice skip
     approval unless this specific customer is flagged (e.g. known non-payment
     risk). A credit-limit breach still forces approval regardless of this flag. */
  const [requiresApproval, setRequiresApproval] = useState(false);

  const creditExceeded = balance > creditLimit;
  const systemStatus = creditExceeded
    ? 'ON HOLD (LIMIT EXCEEDED)'
    : manualStatus === 'Active' ? 'ACTIVE'
    : manualStatus === 'On Hold' ? 'ON HOLD (MANUAL)'
    : 'INACTIVE';
  const systemStatusType: 'green'|'red' = systemStatus === 'ACTIVE' ? 'green' : 'red';

  /* insurance */
  const [insuranceEnabled, setInsuranceEnabled] = useState(true);
  const [insProvider, setInsProvider]           = useState('');
  const [insProviderOptions, setInsProviderOptions] = useState<SimpleLookup[]>(() => loadSimpleLookup(SK_INS_PROVIDER, INS_PROVIDER_DEFAULTS));

  function miniInsProviderAdd() {
    const name = miniNewName.trim(); if (!name) return;
    const created: SimpleLookup = { id: 'ip' + Date.now(), nameEn: name, active: true };
    const updated = [...insProviderOptions, created];
    saveSimpleLookup(SK_INS_PROVIDER, updated); setInsProviderOptions(updated);
    setMiniNewName(''); setInsProvider(name);
  }
  function miniInsProviderDelete(id: string) {
    const item = insProviderOptions.find(p => p.id === id);
    const updated = insProviderOptions.filter(p => p.id !== id);
    saveSimpleLookup(SK_INS_PROVIDER, updated); setInsProviderOptions(updated);
    if (insProvider === item?.nameEn) setInsProvider('');
  }
  function miniInsProviderSaveEdit(id: string) {
    const name = miniEditName.trim(); if (!name) return;
    const updated = insProviderOptions.map(p => p.id === id ? { ...p, nameEn: name } : p);
    saveSimpleLookup(SK_INS_PROVIDER, updated); setInsProviderOptions(updated);
    setMiniEditId(null); setMiniEditName('');
  }
  const [insPolicyNo, setInsPolicyNo]           = useState('');
  const [insValidFrom, setInsValidFrom]         = useState('');
  const [insValidTo,   setInsValidTo]           = useState('');
  const [insNoFixedEnd, setInsNoFixedEnd]       = useState(false);
  const [insNotes,     setInsNotes]             = useState('');
  const [insCoverage, setInsCoverage]           = useState('Comprehensive');
  const [insMaxAmt,   setInsMaxAmt]             = useState(0);
  const [insDeductible, setInsDeductible]       = useState(0);

  /* delivery addresses */
  const [addresses, setAddresses] = useState<Address[]>([]);

  function toggleAddress(id: string) {
    setAddresses(prev => prev.map(a => a.id === id ? { ...a, expanded: !a.expanded } : a));
  }
  function addAddress() {
    const id = Date.now().toString();
    setAddresses(prev => [...prev, { id, label: 'New Address', city: '', street: '', buildingNo: '', postalCode: '', expanded: true }]);
  }

  /* sticky notes & credit limit history — read/appended, not edited in bulk */
  const [notes, setNotes] = useState<CustomerNote[]>([]);
  const [newNoteText, setNewNoteText] = useState('');
  const [creditLimitHistory, setCreditLimitHistory] = useState<CreditLimitLogEntry[]>([]);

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
    setSalesman('');
    setNameEn(prefillName || '');
    setNameAr(''); setAccountCode(''); setCr(''); setUnified(''); setVat(''); setZatcaName('');
    setBldgNo(''); setAddNo(''); setStreet(''); setDistrict(''); setCity(''); setRegion(''); setZone(''); setPostal(''); setPoBox('');
    setContacts([]);
    setSegment(''); setSubSegment('');
    setPriceList('');
    setPaymentTerms(() => { try { return localStorage.getItem('ksa_erp_company_defaults_v1_paymentTerms') || 'Net 30'; } catch { return 'Net 30'; } });
    setCreditLimit(0); setBalance(0); setManualStatus('Active');
    setInsuranceEnabled(true); setInsProvider(''); setInsPolicyNo(''); setInsValidFrom(''); setInsValidTo('');
    setInsNoFixedEnd(false); setInsNotes(''); setInsCoverage('Comprehensive'); setInsMaxAmt(0); setInsDeductible(0);
    setAddresses([]);
    setCrFiles([]); setVatFiles([]); setWathiqFiles([]);
    setNotes([]); setNewNoteText(''); setCreditLimitHistory([]);
  }

  function loadRecordIntoForm(r: CustomerRecord) {
    setTab('general');
    setActiveStatus(r.activeStatus);
    setSinceDate(r.sinceDate);
    setSalesman(r.salesman);
    setNameEn(r.nameEn); setNameAr(r.nameAr); setAccountCode(r.accountCode); setCr(r.cr); setUnified(r.unified); setVat(r.vat); setZatcaName(r.zatcaName);
    setBldgNo(r.bldgNo); setAddNo(r.addNo); setStreet(r.street); setDistrict(r.district); setCity(r.city); setRegion(r.region); setZone(r.zone); setPostal(r.postal); setPoBox(r.poBox);
    setContacts(r.contacts);
    setSegment(r.segment); setSubSegment(r.subSegment);
    setPriceList(r.priceList);
    setPaymentTerms(r.paymentTerms); setCreditLimit(r.creditLimit); setBalance(r.balance); setManualStatus(r.manualStatus);
    setRequiresApproval(!!r.requiresApproval);
    setInsuranceEnabled(r.insuranceEnabled); setInsProvider(r.insProvider); setInsPolicyNo(r.insPolicyNo); setInsValidFrom(r.insValidFrom); setInsValidTo(r.insValidTo);
    setInsNoFixedEnd(r.insNoFixedEnd); setInsNotes(r.insNotes); setInsCoverage(r.insCoverage); setInsMaxAmt(r.insMaxAmt); setInsDeductible(r.insDeductible);
    setAddresses(r.addresses);
    setCrFiles(r.crFiles); setVatFiles(r.vatFiles); setWathiqFiles(r.wathiqFiles);
    setNotes(r.notes || []); setNewNoteText(''); setCreditLimitHistory(r.creditLimitHistory || []);
  }

  function buildRecordFromForm(id: string): CustomerRecord {
    return {
      id, nameEn, nameAr, accountCode, cr, unified, vat, zatcaName, sinceDate, salesman,
      bldgNo, addNo, street, district, city, region, zone, postal, poBox,
      contacts, segment, subSegment, priceList,
      paymentTerms, creditLimit, balance, manualStatus, activeStatus, requiresApproval,
      insuranceEnabled, insProvider, insPolicyNo, insValidFrom, insValidTo,
      insNoFixedEnd, insNotes, insCoverage, insMaxAmt, insDeductible,
      addresses,
      crFiles, vatFiles, wathiqFiles,
      notes, creditLimitHistory,
    };
  }

  async function addNote() {
    const text = newNoteText.trim();
    if (!text) return;
    const entry: CustomerNote = { id: newRowId(), text, authorName: currentUserName, createdAt: new Date().toISOString() };
    const updatedNotes = [entry, ...notes];
    setNotes(updatedNotes);
    setNewNoteText('');
    if (editingId) {
      setCustomers(prev => {
        const updated = prev.map(c => c.id === editingId ? { ...c, notes: updatedNotes } : c);
        saveCustomers(updated);
        return updated;
      });
      if (companyId) {
        const err = await patchMasterRowData<CustomerRecord>(companyId, 'customers', editingId, { notes: updatedNotes });
        if (err) showToast('Could not sync note to server');
      }
    }
  }

  function deleteNote(id: string) {
    const updatedNotes = notes.filter(n => n.id !== id);
    setNotes(updatedNotes);
    if (editingId) {
      setCustomers(prev => {
        const updated = prev.map(c => c.id === editingId ? { ...c, notes: updatedNotes } : c);
        saveCustomers(updated);
        return updated;
      });
      if (companyId) void patchMasterRowData<CustomerRecord>(companyId, 'customers', editingId, { notes: updatedNotes });
    }
  }

  function openNewCustomer() {
    resetForm();
    if (isSalesman && mySalesmanEmployeeId) setSalesman(mySalesmanEmployeeId);
    setEditingId(null);
    setView('form');
  }
  function openEditCustomer(r: CustomerRecord) {
    loadRecordIntoForm(r);
    setEditingId(r.id);
    setView('form');
  }
  function confirmDeleteCustomer(id: string) { setConfirmDeleteId(id); }
  function doDeleteCustomer() {
    if (!confirmDeleteId) return;
    const deletedId = confirmDeleteId;
    setCustomers(prev => {
      const updated = prev.filter(c => c.id !== deletedId);
      saveCustomers(updated);
      return updated;
    });
    setConfirmDeleteId(null);
    showToast('Customer deleted');
    if (companyId) void deleteMasterRow(deletedId);
  }

  function handleCancel() {
    returnToRef.current = null;
    setView('list');
  }

  function handleSaveCustomer() {
    if (!nameEn.trim()) return;
    const id = editingId || customerUid();
    const record = buildRecordFromForm(id);
    setCustomers(prev => {
      const updated = editingId ? prev.map(c => c.id === id ? record : c) : [...prev, record];
      saveCustomers(updated);
      return updated;
    });
    if (companyId) {
      void upsertMasterRow(companyId, 'customers', id, record.accountCode || null, record).then((err) => {
        if (err) showToast(`Saved locally, but could not sync: ${err}`);
      });
    }
    const returnTo = returnToRef.current;
    returnToRef.current = null;
    if (returnTo === 'sales-order') {
      navigate('/sales-order');
    } else if (returnTo === 'sales-invoice') {
      navigate('/sales-invoice');
    } else if (returnTo === 'delivery-note') {
      navigate('/delivery-note');
    } else {
      showToast(editingId ? 'Customer updated' : 'Customer added');
      setView('list');
    }
  }

  /* ── quick-add from another module (e.g. Sales Order's "+ Add customer") ── */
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

  const filteredCustomers = customers
    .filter(c => !isSalesman || (mySalesmanEmployeeId ? c.salesman === mySalesmanEmployeeId : false))
    .filter(c => {
      const q = listSearch.toLowerCase();
      return !q || c.nameEn.toLowerCase().includes(q) || c.cr.toLowerCase().includes(q) || c.vat.toLowerCase().includes(q);
    });

  /* ── list view ── */
  if (view === 'list') {
    return (
      <div className="cm-page">
        <div className="cm-header">
          <div>
            <h1 className="cm-title">Customer Master</h1>
            <p className="cm-subtitle">العملاء · {customers.length} customer{customers.length === 1 ? '' : 's'}</p>
          </div>
          <div className="cm-header-right">
            <button className="cm-btn cm-btn-primary" onClick={openNewCustomer}>+ New Customer</button>
          </div>
        </div>

        {loadError && <ErrorBanner message={loadError} onRetry={() => setReloadKey(k => k + 1)} />}
        {isSalesman && !mySalesmanEmployeeId && (
          <ErrorBanner message="Your account isn't linked to a salesman record yet, so no customers show here — ask an admin to link you on the Team & Roles page." />
        )}

        <div className="cm-list-toolbar">
          <input className="cm-list-search" placeholder="Search by name, CR or VAT number…" value={listSearch} onChange={e => setListSearch(e.target.value)} />
        </div>

        <table className="cm-table cm-list-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>CR No.</th>
              <th>VAT No.</th>
              <th>Segment</th>
              <th>Credit Limit</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {filteredCustomers.map(c => (
              <tr key={c.id}>
                <td style={{ fontWeight: 600, color: '#111827' }}>{c.nameEn || '—'}</td>
                <td>{c.cr || '—'}</td>
                <td>{c.vat || '—'}</td>
                <td>{c.segment || '—'}</td>
                <td>{c.creditLimit ? `SAR ${c.creditLimit.toLocaleString()}` : '—'}</td>
                <td>
                  <span className={`cm-tag cm-tag-${c.balance > c.creditLimit ? 'red' : c.activeStatus ? 'green' : 'red'}`}>
                    {c.balance > c.creditLimit ? 'On Hold' : c.activeStatus ? 'Active' : 'Inactive'}
                  </span>
                  {c.requiresApproval && (
                    <span className="cm-tag cm-tag-red" style={{ marginLeft: 6 }} title="Delivery Notes and Sales Invoices for this customer require approval">
                      Needs Approval
                    </span>
                  )}
                </td>
                <td style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                  <button className="cm-btn cm-btn-sm" onClick={() => openEditCustomer(c)}>Edit</button>
                  <button className="cm-btn cm-btn-sm cm-btn-danger-text" onClick={() => confirmDeleteCustomer(c.id)}>Delete</button>
                </td>
              </tr>
            ))}
            {filteredCustomers.length === 0 && (
              <tr><td colSpan={7} style={{ textAlign: 'center', color: '#9ca3af', padding: '32px 0' }}>No customers yet — click "+ New Customer"</td></tr>
            )}
          </tbody>
        </table>

        {confirmDeleteId && (
          <div className="cm-confirm-overlay">
            <div className="cm-confirm-box">
              <div className="cm-confirm-title">Delete customer?</div>
              <div className="cm-confirm-body">This cannot be undone.</div>
              <div className="cm-confirm-actions">
                <button className="cm-btn" onClick={() => setConfirmDeleteId(null)}>Cancel</button>
                <button className="cm-btn cm-btn-primary" style={{ background: '#dc2626' }} onClick={doDeleteCustomer}>Delete</button>
              </div>
            </div>
          </div>
        )}

        <div className={`cm-toast${showToastFlag ? ' show' : ''}`}>{toastMsg}</div>
      </div>
    );
  }

  /* ── render (form view) ── */
  return (
    <div className="cm-page">

      {/* Header */}
      <div className="cm-header">
        <div>
          <button className="cm-back-link" onClick={handleCancel}>&larr; All Customers</button>
          <h1 className="cm-title">{editingId ? 'Edit Customer' : 'New Customer'}</h1>
          <p className="cm-subtitle">{nameEn || 'New Customer'} · ZATCA Phase 2</p>
        </div>
        <div className="cm-header-right">
          <div className="cm-toggle-wrapper">
            <span className="cm-toggle-label">Active Status</span>
            <label className="cm-switch">
              <input
                type="checkbox"
                checked={activeStatus && !creditExceeded}
                disabled={creditExceeded}
                onChange={e => setActiveStatus(e.target.checked)}
              />
              <span className="cm-slider" />
            </label>
          </div>
          <div className="cm-actions">
            <button className="cm-btn" onClick={handleCancel}>Cancel</button>
            <button className="cm-btn cm-btn-primary" onClick={handleSaveCustomer}>Save Changes</button>
          </div>
        </div>
      </div>

      {/* Credit hold alert */}
      {creditExceeded && (
        <div className="cm-alert cm-alert-danger">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          <span><strong>System Hold Applied:</strong> Current balance exceeds the Credit Limit. The account is locked until payment is received or limit is increased.</span>
        </div>
      )}

      {/* Tabs */}
      <div className="cm-tabs">
        {(['general','pricing','insurance','addresses','docs','notes'] as const).map(t => {
          const labels: Record<string, string> = {
            general: 'General Profile',
            pricing: 'Classification & Pricing',
            insurance: 'Insurance',
            addresses: 'Delivery Addresses',
            docs: 'Documents & Attachments',
            notes: 'Notes & Credit History',
          };
          return (
            <div key={t} className={`cm-tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
              {labels[t]}
            </div>
          );
        })}
      </div>

      {/* ── TAB 1: General Profile ── */}
      {tab === 'general' && (
        <div className="cm-card-grid">

          {/* Identity */}
          <div className="cm-card">
            <div className="cm-card-title">Identity</div>
            <div className="cm-form-grid">
              <LineInput label="Customer name (EN)" required value={nameEn} onChange={e => setNameEn(e.target.value)} />
              <LineInput label="Customer name (AR)" required value={nameAr} onChange={e => setNameAr(e.target.value)} dir="rtl" />
              <LineInput label="Account / Registration Code" value={accountCode} onChange={e => setAccountCode(e.target.value)} placeholder="e.g. ACC-0001" />
              <LineInput label="CR number (10 digits)" value={cr} maxLength={10} onChange={e => setCr(e.target.value)} />
              <LineInput label="Unified number (700XXXXXXXX)" value={unified} maxLength={10} onChange={e => setUnified(e.target.value)} />
              <div className="cm-field">
                <label>
                  Customer Since
                  {admin
                    ? <span className="cm-since-badge cm-since-admin">Admin · Editable</span>
                    : <span className="cm-since-badge cm-since-user">Auto · Today</span>
                  }
                </label>
                <input
                  className="cm-line-input"
                  type="date"
                  value={sinceDate}
                  onChange={e => setSinceDate(e.target.value)}
                  readOnly={!admin}
                  style={!admin ? { color: 'var(--cm-muted)', cursor: 'not-allowed' } : {}}
                />
              </div>

              {/* Salesman — Sales + Customer Care */}
              <div className="cm-field">
                <label>Salesman</label>
                <Dropdown
                  value={salesman}
                  onChange={setSalesman}
                  placeholder="Select salesman…"
                  options={salesmanOptions.map(o => ({ value: o.value, label: o.label }))}
                />
                {salesmanOptions.length === 0 && (
                  <span className="cm-field-hint">Add employees in HR → Org Chart</span>
                )}
              </div>

            </div>
          </div>

          {/* ZATCA */}
          <div className="cm-card">
            <div className="cm-card-title">ZATCA E-Invoicing</div>
            <div className="cm-form-grid">
              <div className="cm-field cm-field-full">
                <label>VAT Registration Number (15 digits, starts &amp; ends with 3)<span className="cm-req">*</span></label>
                <input className="cm-line-input" value={vat} maxLength={15} onChange={e => setVat(e.target.value)} />
              </div>
              <div className="cm-field cm-field-full">
                <label>ZATCA taxpayer name (as registered)</label>
                <input className="cm-line-input" value={zatcaName} onChange={e => setZatcaName(e.target.value)} />
              </div>
            </div>
          </div>

          {/* National Address */}
          <div className="cm-card cm-card-full">
            <div className="cm-card-title">National Address</div>
            <div className="cm-form-grid cm-form-grid-4">
              <LineInput label="Building no." required value={bldgNo} maxLength={4} onChange={e => setBldgNo(e.target.value)} />
              <LineInput label="Additional no." value={addNo} maxLength={4} onChange={e => setAddNo(e.target.value)} />
              <LineInput label="Street name" required value={street} onChange={e => setStreet(e.target.value)} />
              <LineInput label="District" required value={district} onChange={e => setDistrict(e.target.value)} />
              <div className="cm-field">
                <label>City <span className="cm-req">*</span></label>
                <Dropdown
                  options={cityOptions.map(c => ({ value: c, label: c }))}
                  value={city}
                  onChange={handleCityChange}
                  placeholder="Select city…"
                />
              </div>
              <div className="cm-field">
                <label>Region <span className="cm-auto-badge">Auto</span></label>
                <Dropdown
                  options={regionOptions.map(r => ({ value: r, label: r }))}
                  value={region}
                  onChange={setRegion}
                  placeholder="Auto-filled from city…"
                />
              </div>
              <div className="cm-field">
                <label>Zone <span className="cm-auto-badge">Auto</span></label>
                <Dropdown
                  options={zoneOptions.map(z => ({ value: z, label: z }))}
                  value={zone}
                  onChange={setZone}
                  placeholder="Auto-filled from city…"
                />
              </div>
              <LineInput label="Postal code" required value={postal} maxLength={5} onChange={e => setPostal(e.target.value)} />
              <LineInput label="P.O. Box" value={poBox} onChange={e => setPoBox(e.target.value)} />
              <LineInput label="Country" value="Saudi Arabia" disabled />
            </div>
          </div>

          {/* Contact Persons */}
          <div className="cm-card cm-card-full">
            <div className="cm-card-header-flex">
              <div className="cm-card-title">Contact Persons</div>
              <button className="cm-btn cm-btn-sm" onClick={addContact}>+ Add Contact</button>
            </div>
            <table className="cm-table">
              <thead>
                <tr>
                  <th>Name</th><th>Role</th><th>Phone</th><th>Email</th><th>Primary</th><th></th>
                </tr>
              </thead>
              <tbody>
                {contacts.map(c => (
                  <tr key={c.id}>
                    <td><input className="cm-line-input" style={{width:'100%',minWidth:120}} value={c.name} placeholder="Full name" onChange={e => updateContact(c.id,'name',e.target.value)}/></td>
                    <td><input className="cm-line-input" style={{width:'100%',minWidth:100}} value={c.role} placeholder="Role / Title" onChange={e => updateContact(c.id,'role',e.target.value)}/></td>
                    <td><input className="cm-line-input" style={{width:'100%',minWidth:120}} value={c.phone} placeholder="+966 5x xxx xxxx" onChange={e => updateContact(c.id,'phone',e.target.value)}/></td>
                    <td><input className="cm-line-input" style={{width:'100%',minWidth:140}} value={c.email} placeholder="email@company.com" onChange={e => updateContact(c.id,'email',e.target.value)}/></td>
                    <td style={{textAlign:'center'}}>
                      <input type="radio" name="primary-contact" checked={c.primary} onChange={() => setPrimary(c.id)} style={{accentColor:'#3b5bdb',cursor:'pointer'}}/>
                    </td>
                    <td><button className="cm-btn cm-btn-sm cm-btn-danger-text" onClick={() => removeContact(c.id)}>Remove</button></td>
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

      {/* ── TAB 2: Classification & Pricing ── */}
      {tab === 'pricing' && (
        <div className="cm-card-grid">

          {/* Segmentation */}
          <div className="cm-card">
            <div className="cm-card-title">Segmentation</div>
            <div className="cm-form-grid">
              <div className="cm-field cm-field-full" style={{ position: 'relative' }}>
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Segment</span>
                  <button className="cm-manage-link" onClick={() => { setMiniPopover(miniPopover === 'segment' ? null : 'segment'); setMiniEditId(null); setMiniNewName(''); }}>
                    <i className="fa-solid fa-gear" /> Manage
                  </button>
                </label>
                <Dropdown value={segment} onChange={setSegment}
                  options={segmentOptions.filter(s => s.active).map(s => s.nameEn)} />
                {miniPopover === 'segment' && (
                  <div className="cm-mini-popover">
                    <div className="cm-mp-head">
                      <span>Segments</span>
                      <button className="cm-mp-close" onClick={closeMiniPopover}><i className="fa-solid fa-xmark" /></button>
                    </div>
                    <div className="cm-mp-list">
                      {segmentOptions.filter(s => s.active).map(s => (
                        <div key={s.id} className="cm-mp-row">
                          {miniEditId === s.id ? (
                            <>
                              <input className="cm-mp-edit-input" value={miniEditName} onChange={e => setMiniEditName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') miniSegmentSaveEdit(s.id); if (e.key === 'Escape') setMiniEditId(null); }} autoFocus />
                              <button className="cm-mp-act save" onClick={() => miniSegmentSaveEdit(s.id)}><i className="fa-solid fa-check" /></button>
                              <button className="cm-mp-act" onClick={() => setMiniEditId(null)}><i className="fa-solid fa-xmark" /></button>
                            </>
                          ) : (
                            <>
                              <span className="cm-mp-name" onClick={() => { setSegment(s.nameEn); closeMiniPopover(); }}>{s.nameEn}</span>
                              <button className="cm-mp-act" onClick={() => { setMiniEditId(s.id); setMiniEditName(s.nameEn); }}><i className="fa-solid fa-pencil" /></button>
                              <button className="cm-mp-act del" onClick={() => miniSegmentDelete(s.id)}><i className="fa-solid fa-trash" /></button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="cm-mp-add">
                      <input className="cm-mp-add-input" placeholder="New segment name…" value={miniNewName} onChange={e => setMiniNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && miniSegmentAdd()} />
                      <button className="cm-mp-add-btn" onClick={miniSegmentAdd}><i className="fa-solid fa-plus" /> Add</button>
                    </div>
                  </div>
                )}
              </div>
              <div className="cm-field cm-field-full" style={{ position: 'relative' }}>
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Sub-Segment</span>
                  <button className="cm-manage-link" onClick={() => { setMiniPopover(miniPopover === 'subsegment' ? null : 'subsegment'); setMiniEditId(null); setMiniNewName(''); }}>
                    <i className="fa-solid fa-gear" /> Manage
                  </button>
                </label>
                <Dropdown value={subSegment} onChange={setSubSegment}
                  options={subSegmentOptions.filter(s => s.active).map(s => s.nameEn)} />
                {miniPopover === 'subsegment' && (
                  <div className="cm-mini-popover">
                    <div className="cm-mp-head">
                      <span>Sub-Segments</span>
                      <button className="cm-mp-close" onClick={closeMiniPopover}><i className="fa-solid fa-xmark" /></button>
                    </div>
                    <div className="cm-mp-list">
                      {subSegmentOptions.filter(s => s.active).map(s => (
                        <div key={s.id} className="cm-mp-row">
                          {miniEditId === s.id ? (
                            <>
                              <input className="cm-mp-edit-input" value={miniEditName} onChange={e => setMiniEditName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') miniSubSegmentSaveEdit(s.id); if (e.key === 'Escape') setMiniEditId(null); }} autoFocus />
                              <button className="cm-mp-act save" onClick={() => miniSubSegmentSaveEdit(s.id)}><i className="fa-solid fa-check" /></button>
                              <button className="cm-mp-act" onClick={() => setMiniEditId(null)}><i className="fa-solid fa-xmark" /></button>
                            </>
                          ) : (
                            <>
                              <span className="cm-mp-name" onClick={() => { setSubSegment(s.nameEn); closeMiniPopover(); }}>{s.nameEn}</span>
                              <button className="cm-mp-act" onClick={() => { setMiniEditId(s.id); setMiniEditName(s.nameEn); }}><i className="fa-solid fa-pencil" /></button>
                              <button className="cm-mp-act del" onClick={() => miniSubSegmentDelete(s.id)}><i className="fa-solid fa-trash" /></button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="cm-mp-add">
                      <input className="cm-mp-add-input" placeholder="New sub-segment name…" value={miniNewName} onChange={e => setMiniNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && miniSubSegmentAdd()} />
                      <button className="cm-mp-add-btn" onClick={miniSubSegmentAdd}><i className="fa-solid fa-plus" /> Add</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Pricing & Credit */}
          <div className="cm-card">
            <div className="cm-card-title">Pricing &amp; Credit Control</div>
            <div className="cm-form-grid">
              <div className="cm-field cm-field-full">
                <Dropdown value={priceList} onChange={setPriceList}
                  options={[{value:'Retail',label:'Retail Price List (SAR)'},{value:'Wholesale',label:'Wholesale Price List (SAR)'},{value:'VIP',label:'VIP Price List (SAR)'}]} />
              </div>
              <div className="cm-field cm-field-full">
                <label>Payment Terms <span className="cm-auto-badge">from Company Profile</span></label>
                <Dropdown value={paymentTerms} onChange={setPaymentTerms}
                  options={['Cash on Delivery (COD)','Net 7','Net 15','Net 30','Net 45','Net 60','Net 90']} />
              </div>
              <div className="cm-field">
                <label>Credit Limit (SAR)</label>
                <input className="cm-line-input" type="number" value={creditLimit} onChange={e => setCreditLimit(Number(e.target.value))} />
              </div>
              <div className="cm-field">
                <label>Current Balance (SAR)</label>
                <input className="cm-line-input" type="number" value={balance} onChange={e => setBalance(Number(e.target.value))} />
              </div>
              <div className="cm-field cm-field-full">
                <label>Account Status</label>
                <Dropdown value={manualStatus} onChange={setManualStatus}
                  options={[{value:'Active',label:'Active'},{value:'On Hold',label:'On Hold (Manual)'},{value:'Inactive',label:'Inactive / Closed'}]} />
                <p style={{ fontSize: 12, color: 'var(--cm-muted)', marginTop: 4 }}>
                  On Hold or Inactive blocks new Sales Orders, Delivery Notes and Sales Invoices for this
                  customer outright, until it's changed back to Active here.
                </p>
              </div>
              <div className="cm-field cm-field-full">
                <label>System Enforced State</label>
                <div style={{ paddingTop: 6 }}>
                  <Tag type={systemStatusType}>{systemStatus}</Tag>
                </div>
              </div>
            </div>
          </div>

          <div className="cm-card cm-card-toggle-row">
            <div>
              <div className="cm-card-title" style={{ marginBottom: 4 }}>Requires Approval</div>
              <p style={{ fontSize: 12, color: 'var(--cm-muted)' }}>
                When on, this customer's Delivery Notes and Sales Invoices must go through
                Pending Approval before they can be confirmed — use this for non-payment or
                other flagged accounts. Normal customers can leave this off; a credit-limit
                breach still requires approval either way.
              </p>
            </div>
            <div className="cm-toggle-wrapper">
              <span className="cm-toggle-label">{requiresApproval ? 'Required' : 'Not required'}</span>
              <label className="cm-switch">
                <input type="checkbox" checked={requiresApproval} onChange={e => setRequiresApproval(e.target.checked)} />
                <span className="cm-slider" />
              </label>
            </div>
          </div>

        </div>
      )}

      {/* ── TAB 3: Insurance ── */}
      {tab === 'insurance' && (
        <div>
          <div className="cm-card cm-card-toggle-row" style={{ marginBottom: 24 }}>
            <div>
              <div className="cm-card-title" style={{ marginBottom: 4 }}>Insurance Coverage</div>
              <p style={{ fontSize: 12, color: 'var(--cm-muted)' }}>Enable this if the customer requires insurance coverage for goods in transit or storage.</p>
            </div>
            <div className="cm-toggle-wrapper">
              <span className="cm-toggle-label">{insuranceEnabled ? 'Enabled' : 'Disabled'}</span>
              <label className="cm-switch">
                <input type="checkbox" checked={insuranceEnabled} onChange={e => setInsuranceEnabled(e.target.checked)} />
                <span className="cm-slider" />
              </label>
            </div>
          </div>

          <div className={`cm-card-grid${insuranceEnabled ? '' : ' cm-disabled'}`}>
            <div className="cm-card">
              <div className="cm-card-title">Policy Details</div>
              <div className="cm-form-grid">
                <div className="cm-field cm-field-full" style={{ position: 'relative' }}>
                  <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Insurance Provider</span>
                    <button className="cm-manage-link" onClick={() => { setMiniPopover(miniPopover === 'insprovider' ? null : 'insprovider'); setMiniEditId(null); setMiniNewName(''); }}>
                      <i className="fa-solid fa-gear" /> Manage
                    </button>
                  </label>
                  <Dropdown value={insProvider} onChange={setInsProvider}
                    placeholder="Select provider…"
                    options={insProviderOptions.filter(p => p.active).map(p => p.nameEn)} />
                  {miniPopover === 'insprovider' && (
                    <div className="cm-mini-popover">
                      <div className="cm-mp-head">
                        <span>Insurance Providers</span>
                        <button className="cm-mp-close" onClick={closeMiniPopover}><i className="fa-solid fa-xmark" /></button>
                      </div>
                      <div className="cm-mp-list">
                        {insProviderOptions.filter(p => p.active).map(p => (
                          <div key={p.id} className="cm-mp-row">
                            {miniEditId === p.id ? (
                              <>
                                <input className="cm-mp-edit-input" value={miniEditName} onChange={e => setMiniEditName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') miniInsProviderSaveEdit(p.id); if (e.key === 'Escape') setMiniEditId(null); }} autoFocus />
                                <button className="cm-mp-act save" onClick={() => miniInsProviderSaveEdit(p.id)}><i className="fa-solid fa-check" /></button>
                                <button className="cm-mp-act" onClick={() => setMiniEditId(null)}><i className="fa-solid fa-xmark" /></button>
                              </>
                            ) : (
                              <>
                                <span className="cm-mp-name" onClick={() => { setInsProvider(p.nameEn); closeMiniPopover(); }}>{p.nameEn}</span>
                                <button className="cm-mp-act" onClick={() => { setMiniEditId(p.id); setMiniEditName(p.nameEn); }}><i className="fa-solid fa-pencil" /></button>
                                <button className="cm-mp-act del" onClick={() => miniInsProviderDelete(p.id)}><i className="fa-solid fa-trash" /></button>
                              </>
                            )}
                          </div>
                        ))}
                        {insProviderOptions.length === 0 && (
                          <div style={{ padding: '14px 12px', fontSize: 12, color: '#9ca3af', textAlign: 'center' }}>No providers yet — add one below</div>
                        )}
                      </div>
                      <div className="cm-mp-add">
                        <input className="cm-mp-add-input" placeholder="New provider name…" value={miniNewName} onChange={e => setMiniNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && miniInsProviderAdd()} />
                        <button className="cm-mp-add-btn" onClick={miniInsProviderAdd}><i className="fa-solid fa-plus" /> Add</button>
                      </div>
                    </div>
                  )}
                </div>
                <LineInput label="Policy Number" value={insPolicyNo} onChange={e => setInsPolicyNo(e.target.value)} />
                <LineInput label="Valid From" type="date" value={insValidFrom} onChange={e => setInsValidFrom(e.target.value)} />
                <div className="cm-field">
                  <label>Valid To</label>
                  <input
                    className="cm-line-input"
                    type="date"
                    value={insNoFixedEnd ? '' : insValidTo}
                    onChange={e => setInsValidTo(e.target.value)}
                    disabled={insNoFixedEnd}
                  />
                </div>
                <div className="cm-field cm-field-full" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    id="cm-ins-no-end"
                    checked={insNoFixedEnd}
                    onChange={e => { setInsNoFixedEnd(e.target.checked); if (e.target.checked) setInsValidTo(''); }}
                    style={{ accentColor: '#3b5bdb', cursor: 'pointer' }}
                  />
                  <label htmlFor="cm-ins-no-end" style={{ margin: 0, cursor: 'pointer' }}>Until further notice (no fixed end date)</label>
                </div>
                <div className="cm-field cm-field-full">
                  <label>Notes</label>
                  <input
                    className="cm-line-input"
                    value={insNotes}
                    onChange={e => setInsNotes(e.target.value)}
                    placeholder={insNoFixedEnd ? 'e.g. Until further notice' : 'Optional note'}
                  />
                </div>
                <div className="cm-field cm-field-full">
                  <Dropdown value={insCoverage} onChange={setInsCoverage}
                    options={[{value:'Comprehensive',label:'Comprehensive'},{value:'Third Party',label:'Third Party'}]} />
                </div>
              </div>
            </div>
            <div className="cm-card">
              <div className="cm-card-title">Coverage Limits</div>
              <div className="cm-form-grid">
                <div className="cm-field cm-field-full">
                  <label>Maximum Coverage Amount (SAR)</label>
                  <input className="cm-line-input" type="number" value={insMaxAmt} onChange={e => setInsMaxAmt(Number(e.target.value))} />
                </div>
                <div className="cm-field cm-field-full">
                  <label>Deductible / Excess (SAR)</label>
                  <input className="cm-line-input" type="number" value={insDeductible} onChange={e => setInsDeductible(Number(e.target.value))} />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── TAB 4: Delivery Addresses ── */}
      {tab === 'addresses' && (
        <div className="cm-card cm-card-full">
          <div className="cm-card-title">Delivery Addresses</div>
          <table className="cm-table">
            <thead>
              <tr><th>Label</th><th>City</th><th>Street</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {addresses.map((addr, i) => (
                <>
                  <tr key={addr.id} style={{ cursor: 'pointer' }} onClick={() => toggleAddress(addr.id)}>
                    <td>
                      {i === 0 && <Tag type="blue">Default</Tag>}
                      {' '}{addr.label}
                    </td>
                    <td>{addr.city}</td>
                    <td>{addr.street}</td>
                    <td style={{ color: 'var(--cm-primary)', fontSize: 12, fontWeight: 500 }}>
                      {addr.expanded ? 'Hide Details' : 'View Details'}
                    </td>
                  </tr>
                  {addr.expanded && (
                    <tr key={`${addr.id}-exp`} className="cm-expandable-row">
                      <td colSpan={4}>
                        <div className="cm-expand-content">
                          <div className="cm-field">
                            <label>Building No.</label>
                            <input className="cm-line-input" value={addr.buildingNo}
                              onChange={e => setAddresses(prev => prev.map(a => a.id === addr.id ? { ...a, buildingNo: e.target.value } : a))} />
                          </div>
                          <div className="cm-field">
                            <label>Street</label>
                            <input className="cm-line-input" value={addr.street}
                              onChange={e => setAddresses(prev => prev.map(a => a.id === addr.id ? { ...a, street: e.target.value } : a))} />
                          </div>
                          <div className="cm-field">
                            <label>Postal Code</label>
                            <input className="cm-line-input" value={addr.postalCode}
                              onChange={e => setAddresses(prev => prev.map(a => a.id === addr.id ? { ...a, postalCode: e.target.value } : a))} />
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </>
              ))}
            </tbody>
          </table>
          <button className="cm-btn-add" onClick={addAddress}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14"/></svg>
            Add Delivery Address
          </button>
        </div>
      )}

      {/* ── TAB 5: Documents ── */}
      {tab === 'docs' && (
        <div className="cm-card-grid">
          <UploadCard title="Commercial Registration (CR)"
            files={crFiles}
            onRemove={id => setCrFiles(f => f.filter(x => x.id !== id))}
            onAdd={name => setCrFiles(f => [...f, { id: Date.now().toString(), name }])} />
          <UploadCard title="VAT Certificate"
            files={vatFiles}
            onRemove={id => setVatFiles(f => f.filter(x => x.id !== id))}
            onAdd={name => setVatFiles(f => [...f, { id: Date.now().toString(), name }])} />
          <div className="cm-card cm-card-full">
            <UploadCard title="National Address Document (Wathiq)"
              files={wathiqFiles}
              onRemove={id => setWathiqFiles(f => f.filter(x => x.id !== id))}
              onAdd={name => setWathiqFiles(f => [...f, { id: Date.now().toString(), name }])} />
          </div>
        </div>
      )}

      {/* ── TAB 6: Notes & Credit History ── */}
      {tab === 'notes' && (
        <div className="cm-card-grid">
          <div className="cm-card cm-card-full">
            <div className="cm-card-title">Sticky notes</div>
            <div className="cm-notes-add">
              <textarea
                className="cm-notes-input"
                rows={2}
                placeholder="Add a note about this customer — e.g. always pays late, VIP, confirm PO before shipping…"
                value={newNoteText}
                onChange={e => setNewNoteText(e.target.value)}
              />
              <button className="btn-primary" onClick={addNote} disabled={!newNoteText.trim()}>Add note</button>
            </div>
            <div className="cm-notes-list">
              {notes.length === 0 && <div className="cm-notes-empty">No notes yet.</div>}
              {notes.map(n => (
                <div key={n.id} className="cm-sticky-note">
                  <div className="cm-sticky-note-text">{n.text}</div>
                  <div className="cm-sticky-note-meta">
                    <span>{n.authorName} · {new Date(n.createdAt).toLocaleString()}</span>
                    <button className="cm-sticky-note-del" onClick={() => deleteNote(n.id)} title="Delete note"><i className="fa-solid fa-xmark" /></button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="cm-card cm-card-full">
            <div className="cm-card-title">Credit limit history</div>
            <div className="cm-credit-history">
              {creditLimitHistory.length === 0 && <div className="cm-notes-empty">No credit limit changes or over-limit approvals yet.</div>}
              {creditLimitHistory.map(h => (
                <div key={h.id} className="cm-credit-history-row">
                  <Tag type={h.action === 'limit_change' ? 'blue' : 'red'}>
                    {h.action === 'limit_change' ? 'Limit raised' : 'Over-limit approved'}
                  </Tag>
                  <div className="cm-credit-history-detail">
                    {h.action === 'limit_change'
                      ? <span>SAR {h.oldLimit.toLocaleString()} → SAR {h.newLimit.toLocaleString()}</span>
                      : <span>Limit kept at SAR {h.oldLimit.toLocaleString()}</span>}
                    <span className="cm-credit-history-sub">{h.approverName || '—'} · {h.docNumber || h.docType} · {new Date(h.createdAt).toLocaleString()}</span>
                    {h.reason && <span className="cm-credit-history-reason">“{h.reason}”</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className={`cm-toast${showToastFlag ? ' show' : ''}`}>{toastMsg}</div>
    </div>
  );
}
