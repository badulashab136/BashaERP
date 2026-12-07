import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import './companyProfile.css';

interface Branch {
  code: string;
  name: string;
  city: string;
  godown: string;
}

interface ProfileFields {
  nameEn: string;
  nameAr: string;
  cr: string;
  u700: string;
  vat: string;
  contact: string;
  spl: string;
  bldg: string;
  postal: string;
  stEn: string;
  distEn: string;
  cityEn: string;
  stAr: string;
  distAr: string;
  cityAr: string;
  fy: string;
  lock: string;
  bank: string;
  swift: string;
  iban: string;
  z2: boolean;
  v15: boolean;
  v0: boolean;
  vex: boolean;
  pfxPo: string;
  pfxGrn: string;
  pfxInv: string;
}

const DEFAULT_PROFILE: ProfileFields = {
  nameEn: 'Soudal Trading Co.',
  nameAr: 'شركة سودال التجارية',
  cr: '4030599507',
  u700: '7001489210',
  vat: '312725223600003',
  contact: '+966 13 845 2200 | info@soudaltrading.sa',
  spl: 'EMAD4120',
  bldg: '4120 / 7892',
  postal: '32241',
  stEn: 'King Fahd Road',
  distEn: 'Al-Rakah',
  cityEn: 'Dammam',
  stAr: 'طريق الملك فهد',
  distAr: 'حي الراكة',
  cityAr: 'الدمام',
  fy: '01-January',
  lock: '2026-11-30',
  bank: 'Al Rajhi Bank',
  swift: 'RJHISARI',
  iban: 'SA4480000123608010458921',
  z2: true,
  v15: true,
  v0: true,
  vex: true,
  pfxPo: 'PO-2026-',
  pfxGrn: 'GRN-2026-',
  pfxInv: 'INV-2026-',
};

const DEFAULT_BRANCHES: Branch[] = [
  { code: 'BR-01', name: 'Dammam Head Office', city: 'Dammam', godown: 'Main Warehouse' },
  { code: 'BR-02', name: 'Jeddah Branch', city: 'Jeddah', godown: 'Jeddah Godown' },
  { code: 'BR-03', name: 'Riyadh Hub', city: 'Riyadh', godown: 'Riyadh Hub' },
];

const STORAGE_KEY = 'erp_company_profile';

// --- Supabase <-> ProfileFields mapping (used only when a companyId is
// supplied — i.e. when this page is reached from inside the signed-in app
// at /company, not the standalone no-login /company-profile route). ---

function fyToDate(fy: string): string {
  const year = new Date().getFullYear();
  const month = fy === '01-April' ? '04' : fy === '01-July' ? '07' : '01';
  return `${year}-${month}-01`;
}

function dateToFy(dateStr: string | null | undefined): string {
  if (!dateStr) return '01-January';
  const month = dateStr.slice(5, 7);
  if (month === '04') return '01-April';
  if (month === '07') return '01-July';
  return '01-January';
}

function splitContact(contact: string): { phone: string; email: string } {
  const parts = contact.split('|').map((s) => s.trim());
  return { phone: parts[0] || '', email: parts[1] || '' };
}

function joinContact(phone: string | null | undefined, email: string | null | undefined): string {
  const p = phone?.trim();
  const e = email?.trim();
  if (p && e) return `${p} | ${e}`;
  return p || e || '';
}

// Loose shape of the row we read back from `companies` / `branches` — only
// the columns this page reads or writes.
interface CompanyRow {
  name_en?: string | null;
  name_ar?: string | null;
  cr_number?: string | null;
  unified_number?: string | null;
  vat_number?: string | null;
  phone?: string | null;
  email?: string | null;
  spl_short_code?: string | null;
  building_no?: string | null;
  postal_code?: string | null;
  street_name?: string | null;
  district?: string | null;
  city?: string | null;
  street_name_ar?: string | null;
  district_ar?: string | null;
  city_ar?: string | null;
  fiscal_year_start?: string | null;
  period_lock_date?: string | null;
  bank_name?: string | null;
  swift_code?: string | null;
  iban?: string | null;
  zatca_phase2_enabled?: boolean | null;
  vat_standard_15?: boolean | null;
  vat_zero_rated?: boolean | null;
  vat_exempt?: boolean | null;
  prefix_po?: string | null;
  prefix_grn?: string | null;
  prefix_invoice?: string | null;
  logo_url?: string | null;
}

function rowToProfile(row: CompanyRow): ProfileFields {
  return {
    nameEn: row.name_en || '',
    nameAr: row.name_ar || '',
    cr: row.cr_number || '',
    u700: row.unified_number || '',
    vat: row.vat_number || '',
    contact: joinContact(row.phone, row.email),
    spl: row.spl_short_code || '',
    bldg: row.building_no || '',
    postal: row.postal_code || '',
    stEn: row.street_name || '',
    distEn: row.district || '',
    cityEn: row.city || '',
    stAr: row.street_name_ar || '',
    distAr: row.district_ar || '',
    cityAr: row.city_ar || '',
    fy: dateToFy(row.fiscal_year_start),
    lock: row.period_lock_date || '',
    bank: row.bank_name || '',
    swift: row.swift_code || '',
    iban: row.iban || '',
    z2: row.zatca_phase2_enabled ?? true,
    v15: row.vat_standard_15 ?? true,
    v0: row.vat_zero_rated ?? true,
    vex: row.vat_exempt ?? true,
    pfxPo: row.prefix_po || 'PO-',
    pfxGrn: row.prefix_grn || 'GRN-',
    pfxInv: row.prefix_invoice || 'INV-',
  };
}

function profileToRow(p: ProfileFields, logoUrl: string): CompanyRow {
  const { phone, email } = splitContact(p.contact);
  return {
    name_en: p.nameEn.trim(),
    name_ar: p.nameAr.trim() || null,
    cr_number: p.cr.trim() || null,
    unified_number: p.u700.trim() || null,
    vat_number: p.vat.trim() || null,
    phone: phone || null,
    email: email || null,
    spl_short_code: p.spl.trim() || null,
    building_no: p.bldg.trim() || null,
    postal_code: p.postal.trim() || null,
    street_name: p.stEn.trim() || null,
    district: p.distEn.trim() || null,
    city: p.cityEn.trim() || null,
    street_name_ar: p.stAr.trim() || null,
    district_ar: p.distAr.trim() || null,
    city_ar: p.cityAr.trim() || null,
    fiscal_year_start: fyToDate(p.fy),
    period_lock_date: p.lock || null,
    bank_name: p.bank.trim() || null,
    swift_code: p.swift.trim() || null,
    iban: p.iban.trim() || null,
    zatca_phase2_enabled: p.z2,
    vat_standard_15: p.v15,
    vat_zero_rated: p.v0,
    vat_exempt: p.vex,
    prefix_po: p.pfxPo.trim() || null,
    prefix_grn: p.pfxGrn.trim() || null,
    prefix_invoice: p.pfxInv.trim() || null,
    logo_url: logoUrl || null,
  };
}

function buildPayload(profile: ProfileFields, branches: Branch[], logoUrl: string) {
  const bldg = profile.bldg.trim();
  const stEn = profile.stEn.trim();
  const distEn = profile.distEn.trim();
  const cityEn = profile.cityEn.trim();
  const postal = profile.postal.trim();
  return {
    nameEn: profile.nameEn.trim(),
    nameAr: profile.nameAr.trim(),
    cr: profile.cr.trim(),
    unified700: profile.u700.trim(),
    vat: profile.vat.trim(),
    contact: profile.contact.trim(),
    shortAddr: profile.spl.trim(),
    bldg,
    stEn,
    distEn,
    cityEn,
    postal,
    stAr: profile.stAr.trim(),
    distAr: profile.distAr.trim(),
    cityAr: profile.cityAr.trim(),
    address: `${bldg.split('/')[0].trim()} ${stEn}, ${distEn}, ${cityEn} ${postal}, Kingdom of Saudi Arabia`,
    fiscalStart: profile.fy,
    lockDate: profile.lock,
    bank: profile.bank.trim(),
    swift: profile.swift.trim(),
    iban: profile.iban.trim(),
    zatcaPhase2: profile.z2,
    vat15: profile.v15,
    vat0: profile.v0,
    vatEx: profile.vex,
    prefixes: {
      po: profile.pfxPo.trim(),
      grn: profile.pfxGrn.trim(),
      inv: profile.pfxInv.trim(),
    },
    logo: logoUrl,
    branches,
  };
}

interface CompanyProfilePageProps {
  // When supplied (reached from inside the signed-in app at /company), the
  // page loads from and saves to Supabase instead of localStorage.
  companyId?: string;
  // Called after a successful Supabase save, so the caller can refresh
  // anything derived from the company (e.g. the app header's company name).
  onSaved?: () => void;
}

export function CompanyProfilePage({ companyId, onSaved }: CompanyProfilePageProps = {}) {
  const [tab, setTab] = useState<'profile' | 'letterhead'>('profile');
  const [profile, setProfile] = useState<ProfileFields>(companyId ? { ...DEFAULT_PROFILE, nameEn: '', nameAr: '' } : DEFAULT_PROFILE);
  const [branches, setBranches] = useState<Branch[]>(companyId ? [] : DEFAULT_BRANCHES);
  const [logoUrl, setLogoUrl] = useState('');
  const [lhBranch, setLhBranch] = useState('__HQ__');
  const [savePill, setSavePill] = useState(companyId ? 'Loading…' : 'KSA ZATCA Ready');
  const [auditStamp, setAuditStamp] = useState('Last Altered: USR-104 (07-12-2026)');
  const logoInputRef = useRef<HTMLInputElement>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load — from Supabase when a companyId is supplied, otherwise restore a
  // previously saved profile from localStorage the same way the original
  // mockup did on DOMContentLoaded.
  useEffect(() => {
    let active = true;

    if (companyId) {
      if (!supabase) {
        setSavePill('Supabase not configured');
        return;
      }
      (async () => {
        const [companyRes, branchesRes] = await Promise.all([
          supabase!.from('companies').select('*').eq('id', companyId).single(),
          supabase!.from('branches').select('*').eq('company_id', companyId).order('branch_code'),
        ]);
        if (!active) return;
        if (companyRes.error) {
          console.error('company load error', companyRes.error);
          setSavePill('Could not load');
        } else {
          setProfile(rowToProfile(companyRes.data as CompanyRow));
          setLogoUrl((companyRes.data as CompanyRow).logo_url || '');
          setSavePill('KSA ZATCA Ready');
        }
        if (!branchesRes.error && branchesRes.data) {
          setBranches(
            branchesRes.data.length
              ? branchesRes.data.map((b: { branch_code: string | null; name_en: string | null; city: string | null; linked_godown: string | null }) => ({
                  code: b.branch_code || '',
                  name: b.name_en || '',
                  city: b.city || '',
                  godown: b.linked_godown || '',
                }))
              : [{ code: 'BR-01', name: '', city: '', godown: '' }],
          );
        }
      })();
      return () => {
        active = false;
      };
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      setProfile((p) => ({
        ...p,
        nameEn: s.nameEn || p.nameEn,
        nameAr: s.nameAr || p.nameAr,
        cr: s.cr || p.cr,
        u700: s.unified700 || p.u700,
        vat: s.vat || p.vat,
        spl: s.shortAddr || p.spl,
        bank: s.bank || p.bank,
        swift: s.swift || p.swift,
        iban: s.iban || p.iban,
      }));
      if (s.logo) setLogoUrl(s.logo);
      if (Array.isArray(s.branches) && s.branches.length) {
        setBranches(
          s.branches.map((b: Partial<Branch> & { nameEn?: string; warehouse?: string }) => ({
            code: b.code || '',
            name: b.name || b.nameEn || '',
            city: b.city || '',
            godown: b.godown || b.warehouse || '',
          })),
        );
      }
    } catch {
      // ignore malformed/absent saved profile
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
  }, []);

  function field<K extends keyof ProfileFields>(key: K, value: ProfileFields[K]) {
    setProfile((p) => ({ ...p, [key]: value }));
  }

  function addBranch() {
    setBranches((b) => [...b, { code: 'BR-0' + (b.length + 1), name: '', city: '', godown: '' }]);
  }

  function updateBranch(i: number, key: keyof Branch, value: string) {
    setBranches((b) => b.map((x, idx) => (idx === i ? { ...x, [key]: value } : x)));
  }

  function removeBranch(i: number) {
    setBranches((b) => (b.length > 1 ? b.filter((_, idx) => idx !== i) : b));
  }

  function uploadLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = (ev) => setLogoUrl((ev.target?.result as string) || '');
    r.readAsDataURL(f);
  }

  async function saveProfile() {
    if (companyId) {
      if (!supabase) {
        setSavePill('Supabase not configured');
        return;
      }
      if (!profile.nameEn.trim()) {
        setSavePill('Name required');
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => setSavePill('KSA ZATCA Ready'), 1800);
        return;
      }
      const { error: updateErr } = await supabase.from('companies').update(profileToRow(profile, logoUrl)).eq('id', companyId);
      const { error: deleteErr } = await supabase.from('branches').delete().eq('company_id', companyId);
      let insertErr = null;
      if (!deleteErr && branches.length) {
        const rows = branches
          .filter((b) => b.name.trim() || b.code.trim())
          .map((b) => ({
            company_id: companyId,
            name_en: b.name.trim() || b.code.trim() || 'Branch',
            branch_code: b.code.trim() || null,
            city: b.city.trim() || null,
            linked_godown: b.godown.trim() || null,
          }));
        if (rows.length) {
          const { error } = await supabase.from('branches').insert(rows);
          insertErr = error;
        }
      }
      if (updateErr || deleteErr || insertErr) {
        console.error('save error', updateErr, deleteErr, insertErr);
        setSavePill('Save failed');
      } else {
        setSavePill('Saved ✓');
        onSaved?.();
      }
      setAuditStamp(
        'Last Altered: USR-104 (' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ')',
      );
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => setSavePill('KSA ZATCA Ready'), 1800);
      return;
    }

    const payload = buildPayload(profile, branches, logoUrl);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // storage can be unavailable (private mode, quota) — fine to no-op
    }
    setSavePill('Saved ✓');
    setAuditStamp(
      'Last Altered: USR-104 (' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ')',
    );
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => setSavePill('KSA ZATCA Ready'), 1800);
  }

  function exportJson() {
    const payload = buildPayload(profile, branches, logoUrl);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'company-profile-compact.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // --- Derived letterhead values (mirrors the mockup's syncLetterhead()) ---
  const nameEn = profile.nameEn || 'Soudal Trading Co.';
  const nameAr = profile.nameAr || 'شركة سودال التجارية';
  const cr = profile.cr || '4030599507';
  const u700 = profile.u700 || '7001489210';
  const vat = profile.vat || '312725223600003';
  const spl = profile.spl || 'EMAD4120';
  const contact = profile.contact || '';

  const br = lhBranch !== '__HQ__' ? branches[parseInt(lhBranch, 10)] : undefined;

  const bldg = (profile.bldg || '').split('/')[0].trim();
  const stEn = profile.stEn || '';
  const distEn = profile.distEn || '';
  const cityEn = br?.city || profile.cityEn || '';
  const postal = profile.postal || '';
  const footerEn = `${bldg} ${stEn}, ${distEn}, ${cityEn} ${postal}, Kingdom of Saudi Arabia`;

  const stAr = profile.stAr || '';
  const distAr = profile.distAr || '';
  const cityAr = profile.cityAr || '';
  const footerAr = `${stAr}، ${distAr}، ${cityAr} ${postal}`;

  const brBadge = br ? `${br.code} · ${br.name || 'Branch'}` : 'HQ · All Branches';
  const bodyTitleEn = br ? `Official Bilingual A4 Letterhead · ${br.name || 'Branch'}` : `Official Bilingual A4 Letterhead · ${nameEn}`;
  const bodyTitleAr = `نموذج الترويسة الرسمية · ${nameAr}`;
  const bodyGodown = br
    ? `Linked Godown: ${br.godown || '—'} · City: ${br.city || '—'}`
    : `Linked Godowns: ${branches.map((x) => x.godown).filter(Boolean).join(' · ') || '—'}`;

  const bank = profile.bank || '';
  const iban = profile.iban || '';
  const swift = profile.swift || '';

  return (
    <div className={companyId ? 'cp-page cp-embedded' : 'cp-page'}>
      <div className="cp-shell">
        {/* HEADER */}
        <div className="cp-top-bar">
          <div className="cp-title-cluster">
            <span className="cp-title-en">Company Profile</span>
            <span style={{ color: '#94a3b8' }}>·</span>
            <span className="cp-title-ar">ملف الشركة</span>
            <span className="cp-pill-status">{savePill}</span>
          </div>
          <div className="cp-action-cluster">
            <Link to="/" className="cp-btn" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>
              ← Back to ERP
            </Link>
            <button type="button" className="cp-btn" onClick={exportJson}>
              Export JSON
            </button>
            <button type="button" className="cp-btn cp-primary" onClick={saveProfile}>
              Save Profile
            </button>
          </div>
        </div>

        {/* TABS */}
        <div className="cp-tab-bar" role="tablist">
          <button
            type="button"
            className={`cp-tab-btn${tab === 'profile' ? ' cp-active' : ''}`}
            onClick={() => setTab('profile')}
          >
            Company Profile <span className="cp-ar">· ملف الشركة</span>
          </button>
          <button
            type="button"
            className={`cp-tab-btn${tab === 'letterhead' ? ' cp-active' : ''}`}
            onClick={() => setTab('letterhead')}
          >
            A4 Letterhead <span className="cp-ar">· الترويسة الرسمية A4</span>
          </button>
        </div>

        {/* TAB 1: COMPANY PROFILE */}
        <div id="cp-panel-profile" className={`cp-tab-panel${tab === 'profile' ? ' cp-active' : ''}`}>
          <div className="cp-main-grid">
            <div className="cp-col-stack">
              {/* 1. Statutory Identity */}
              <div className="cp-sec-box">
                <div className="cp-sec-head">
                  <span>1. Company Identity &amp; Statutory IDs</span>
                  <span className="cp-ar">هوية الشركة والتسجيل</span>
                </div>
                <div className="cp-sec-body">
                  <div className="cp-grid-2">
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>Company Name (EN) *</span>
                        <span className="cp-ar">الاسم إنجليزي</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        value={profile.nameEn}
                        onChange={(e) => field('nameEn', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>Company Name (AR) *</span>
                        <span className="cp-ar">الاسم عربي</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in cp-ar"
                        value={profile.nameAr}
                        onChange={(e) => field('nameAr', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>CR Number (10-Digit) *</span>
                        <span className="cp-ar">السجل التجاري</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        maxLength={10}
                        value={profile.cr}
                        onChange={(e) => field('cr', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>700-Unified Number</span>
                        <span className="cp-ar">الرقم الموحد</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        maxLength={10}
                        value={profile.u700}
                        onChange={(e) => field('u700', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>KSA VAT No. (15-Digit) *</span>
                        <span className="cp-ar">الرقم الضريبي</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        maxLength={15}
                        value={profile.vat}
                        onChange={(e) => field('vat', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>Phone &amp; Email</span>
                        <span className="cp-ar">الهاتف والبريد</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        value={profile.contact}
                        onChange={(e) => field('contact', e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. KSA SPL National Address */}
              <div className="cp-sec-box">
                <div className="cp-sec-head">
                  <span>2. KSA National Address (SPL)</span>
                  <span className="cp-ar">العنوان الوطني</span>
                </div>
                <div className="cp-sec-body">
                  <div className="cp-grid-3">
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>SPL Short Code *</span>
                        <span className="cp-ar">المختصر</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        maxLength={8}
                        style={{ fontWeight: 700, color: 'var(--cp-primary)' }}
                        value={profile.spl}
                        onChange={(e) => field('spl', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>Building / Sec No.</span>
                        <span className="cp-ar">المبنى / الفرعي</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        value={profile.bldg}
                        onChange={(e) => field('bldg', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>Postal Code</span>
                        <span className="cp-ar">الرمز البريدي</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        value={profile.postal}
                        onChange={(e) => field('postal', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>Street (EN)</span>
                        <span className="cp-ar">الشارع</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        value={profile.stEn}
                        onChange={(e) => field('stEn', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>District (EN)</span>
                        <span className="cp-ar">الحي</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        value={profile.distEn}
                        onChange={(e) => field('distEn', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>City (EN)</span>
                        <span className="cp-ar">المدينة</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        value={profile.cityEn}
                        onChange={(e) => field('cityEn', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>Street (AR)</span>
                        <span className="cp-ar">الشارع عربي</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in cp-ar"
                        value={profile.stAr}
                        onChange={(e) => field('stAr', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>District (AR)</span>
                        <span className="cp-ar">الحي عربي</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in cp-ar"
                        value={profile.distAr}
                        onChange={(e) => field('distAr', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>City (AR)</span>
                        <span className="cp-ar">المدينة عربي</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in cp-ar"
                        value={profile.cityAr}
                        onChange={(e) => field('cityAr', e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. Branches & Godowns */}
              <div className="cp-sec-box">
                <div className="cp-sec-head">
                  <span>3. Branches &amp; Linked Godowns</span>
                  <button
                    type="button"
                    className="cp-btn cp-primary"
                    style={{ padding: '1px 7px', fontSize: '9.5px' }}
                    onClick={addBranch}
                  >
                    + Branch
                  </button>
                </div>
                <table className="cp-c-table">
                  <thead>
                    <tr>
                      <th style={{ width: '14%' }}>Code</th>
                      <th style={{ width: '34%' }}>Branch Name</th>
                      <th style={{ width: '20%' }}>City</th>
                      <th style={{ width: '26%' }}>Godown</th>
                      <th style={{ width: '6%' }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {branches.map((b, i) => (
                      <tr key={i}>
                        <td>
                          <input
                            type="text"
                            className="cp-u-in"
                            style={{ fontWeight: 700, color: 'var(--cp-primary)' }}
                            value={b.code}
                            onChange={(e) => updateBranch(i, 'code', e.target.value)}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            className="cp-u-in"
                            value={b.name}
                            onChange={(e) => updateBranch(i, 'name', e.target.value)}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            className="cp-u-in"
                            value={b.city}
                            onChange={(e) => updateBranch(i, 'city', e.target.value)}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            className="cp-u-in"
                            value={b.godown}
                            onChange={(e) => updateBranch(i, 'godown', e.target.value)}
                          />
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            onClick={() => removeBranch(i)}
                            style={{ border: 'none', background: 'none', color: 'var(--cp-danger)', cursor: 'pointer' }}
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="cp-col-stack">
              {/* 4. Fiscal & Currency */}
              <div className="cp-sec-box">
                <div className="cp-sec-head">
                  <span>4. Fiscal Year &amp; Base Currency</span>
                  <span className="cp-ar">السنة المالية والعملة</span>
                </div>
                <div className="cp-sec-body">
                  <div className="cp-grid-3">
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>Base Currency</span>
                        <span className="cp-ar">العملة</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        value="SAR · Saudi Riyal"
                        readOnly
                        style={{ fontWeight: 700, color: 'var(--cp-primary)' }}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>Fiscal Year Start</span>
                        <span className="cp-ar">بداية السنة</span>
                      </label>
                      <select className="cp-u-sel" value={profile.fy} onChange={(e) => field('fy', e.target.value)}>
                        <option value="01-January">01-January</option>
                        <option value="01-April">01-April</option>
                        <option value="01-July">01-July</option>
                      </select>
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>Period Lock Date</span>
                        <span className="cp-ar">إقفال الفترة</span>
                      </label>
                      <input
                        type="date"
                        className="cp-u-in"
                        value={profile.lock}
                        onChange={(e) => field('lock', e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* 5. Bank & IBAN */}
              <div className="cp-sec-box">
                <div className="cp-sec-head">
                  <span>5. Primary Bank &amp; KSA IBAN</span>
                  <span className="cp-ar">الحساب البنكي</span>
                </div>
                <div className="cp-sec-body">
                  <div className="cp-grid-2">
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>Bank Name</span>
                        <span className="cp-ar">البنك</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        value={profile.bank}
                        onChange={(e) => field('bank', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>SWIFT Code</span>
                        <span className="cp-ar">سويفت</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        value={profile.swift}
                        onChange={(e) => field('swift', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp" style={{ gridColumn: 'span 2' }}>
                      <label className="cp-f-lbl">
                        <span>IBAN (24 Characters)</span>
                        <span className="cp-ar">الآيبان</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        maxLength={24}
                        style={{ fontFamily: 'monospace' }}
                        value={profile.iban}
                        onChange={(e) => field('iban', e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* 6. ZATCA & VAT */}
              <div className="cp-sec-box">
                <div className="cp-sec-head">
                  <span>6. ZATCA E-Invoicing &amp; VAT</span>
                  <span className="cp-ar">الضريبة وزاتكا</span>
                </div>
                <div className="cp-sec-body">
                  <div className="cp-tgl-row">
                    <span>ZATCA Phase-2 QR &amp; XML Clearance</span>
                    <label className="cp-sw">
                      <input type="checkbox" checked={profile.z2} onChange={(e) => field('z2', e.target.checked)} />
                      <span className="cp-sl"></span>
                    </label>
                  </div>
                  <div className="cp-tgl-row">
                    <span>VAT-15 (Standard 15%)</span>
                    <label className="cp-sw">
                      <input type="checkbox" checked={profile.v15} onChange={(e) => field('v15', e.target.checked)} />
                      <span className="cp-sl"></span>
                    </label>
                  </div>
                  <div className="cp-tgl-row">
                    <span>VAT-0 (Zero-Rated Export / GCC)</span>
                    <label className="cp-sw">
                      <input type="checkbox" checked={profile.v0} onChange={(e) => field('v0', e.target.checked)} />
                      <span className="cp-sl"></span>
                    </label>
                  </div>
                  <div className="cp-tgl-row">
                    <span>VAT-EX (Exempt Supplies)</span>
                    <label className="cp-sw">
                      <input type="checkbox" checked={profile.vex} onChange={(e) => field('vex', e.target.checked)} />
                      <span className="cp-sl"></span>
                    </label>
                  </div>
                </div>
              </div>

              {/* 7. Voucher Prefixes & Logo */}
              <div className="cp-sec-box">
                <div className="cp-sec-head">
                  <span>7. Voucher Prefixes &amp; Logo</span>
                  <span className="cp-ar">الترقيم والشعار</span>
                </div>
                <div className="cp-sec-body" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className="cp-grid-3">
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>PO Prefix</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        style={{ fontWeight: 700, color: 'var(--cp-primary)' }}
                        value={profile.pfxPo}
                        onChange={(e) => field('pfxPo', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>GRN Prefix</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        style={{ fontWeight: 700, color: 'var(--cp-primary)' }}
                        value={profile.pfxGrn}
                        onChange={(e) => field('pfxGrn', e.target.value)}
                      />
                    </div>
                    <div className="cp-f-grp">
                      <label className="cp-f-lbl">
                        <span>Invoice Prefix</span>
                      </label>
                      <input
                        type="text"
                        className="cp-u-in"
                        style={{ fontWeight: 700, color: 'var(--cp-primary)' }}
                        value={profile.pfxInv}
                        onChange={(e) => field('pfxInv', e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="cp-logo-row">
                    <div className="cp-logo-box">
                      {logoUrl ? (
                        <img src={logoUrl} alt="Logo" />
                      ) : (
                        <span style={{ fontWeight: 800, fontSize: '11px' }}>SOUDAL</span>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: '5px' }}>
                      <input
                        type="file"
                        ref={logoInputRef}
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={uploadLogo}
                      />
                      <button
                        type="button"
                        className="cp-btn"
                        style={{ padding: '4px 8px', fontSize: '10px' }}
                        onClick={() => logoInputRef.current?.click()}
                      >
                        Upload Logo
                      </button>
                      <button
                        type="button"
                        className="cp-btn"
                        style={{ padding: '4px 8px', fontSize: '10px' }}
                        onClick={() => setLogoUrl('')}
                      >
                        Reset
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* TAB 2: A4 LETTERHEAD PREVIEW */}
        <div id="cp-panel-letterhead" className={`cp-tab-panel${tab === 'letterhead' ? ' cp-active' : ''}`}>
          <div className="cp-lh-toolbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--cp-primary)' }}>Branch Letterhead:</span>
              <select
                className="cp-u-sel"
                style={{ width: '230px', fontWeight: 600 }}
                value={lhBranch}
                onChange={(e) => setLhBranch(e.target.value)}
              >
                <option value="__HQ__">Head Office (All Branches)</option>
                {branches.map((b, i) => (
                  <option key={i} value={i}>
                    {b.code} · {b.name || 'Branch'} ({b.city || 'KSA'})
                  </option>
                ))}
              </select>
            </div>
            <button type="button" className="cp-btn cp-primary" onClick={() => window.print()}>
              Print A4 Letterhead
            </button>
          </div>

          <div className="cp-a4-wrap">
            <div className="cp-a4-sheet">
              <div className="cp-lh-header">
                <div>
                  <div className="cp-lh-names">
                    <span>{nameEn}</span>
                    <div className="cp-sep"></div>
                    <span className="cp-ar">{nameAr}</span>
                  </div>
                  <div className="cp-lh-badges">
                    <span>CR {cr}</span>
                    <span>·</span>
                    <span>700-No {u700}</span>
                    <span>·</span>
                    <span>VAT {vat}</span>
                    <span>·</span>
                    <span>SPL {spl}</span>
                    <span>·</span>
                    <span>{brBadge}</span>
                  </div>
                  <div className="cp-lh-contact">{contact}</div>
                </div>
                <div style={{ minWidth: '125px', textAlign: 'right' }}>
                  {logoUrl ? (
                    <img src={logoUrl} alt="Logo" style={{ maxWidth: '155px', maxHeight: '58px', objectFit: 'contain' }} />
                  ) : (
                    <>
                      <div style={{ background: '#dc2626', width: '120px', height: '20px', marginLeft: 'auto' }}></div>
                      <div style={{ fontWeight: 900, fontSize: '26px', letterSpacing: '-1px', color: '#000' }}>SOUDAL</div>
                    </>
                  )}
                </div>
              </div>

              <div className="cp-lh-body">
                <div style={{ margin: 'auto', textAlign: 'center' }}>
                  <div style={{ fontWeight: 700, color: 'var(--cp-primary)', fontSize: '12.5px' }}>{bodyTitleEn}</div>
                  <div style={{ fontFamily: "'Cairo',sans-serif", fontSize: '12.5px', color: 'var(--cp-primary)', marginTop: '3px' }}>
                    {bodyTitleAr}
                  </div>
                  <div style={{ fontSize: '10px', color: 'var(--cp-muted)', marginTop: '6px' }}>{bodyGodown}</div>
                </div>

                <div className="cp-lh-bank-box">
                  <span>
                    <strong>Bank:</strong> {bank || '—'}
                  </span>
                  <span>
                    <strong>IBAN:</strong> {iban || '—'}
                  </span>
                  <span>
                    <strong>SWIFT:</strong> {swift || '—'}
                  </span>
                </div>
              </div>

              <div className="cp-lh-sigs">
                <div>
                  <div style={{ fontWeight: 700, color: 'var(--cp-primary)' }}>Prepared By · إعداد</div>
                  <div className="cp-lh-sig-line">Signature &amp; Date</div>
                </div>
                <div>
                  <div style={{ fontWeight: 700, color: 'var(--cp-primary)' }}>Approved By · اعتماد</div>
                  <div className="cp-lh-sig-line">Signature &amp; Date</div>
                </div>
                <div>
                  <div style={{ fontWeight: 700, color: 'var(--cp-primary)' }}>Received By · استلام</div>
                  <div className="cp-lh-sig-line">Signature &amp; Date</div>
                </div>
              </div>

              <div className="cp-lh-footer">
                <span>{footerEn}</span>
                <span style={{ fontFamily: "'Cairo',sans-serif" }}>{footerAr}</span>
              </div>
            </div>
          </div>
        </div>

        {/* COMPACT AUDIT FOOTER */}
        <div className="cp-foot-bar">
          <span>Created: USR-101 (01-12-2026)</span>
          <span>{auditStamp}</span>
        </div>
      </div>
    </div>
  );
}
