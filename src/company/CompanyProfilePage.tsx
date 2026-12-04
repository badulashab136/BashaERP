import React, { useState, useRef, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import './CompanyProfilePage.css';
import Dropdown from '../components/Dropdown';
import {
  getMyCompany, upsertCompany, createCompanyRpc,
  getBranches, upsertBranch,
  getBanks, upsertBank,
  getEmployees, upsertEmployee, deleteEmployee as dbDeleteEmployee,
  getApprovalRules, upsertApprovalRules,
  type Company as DbCompany,
} from '../lib/db';

/* ─── Types ─── */
interface Branch {
  id: string;
  code: string;
  name: string;
  nameAr: string;
  costCenter: string;
  city: string;
  manager: string;
  status: 'Active' | 'Inactive';
  // Address
  buildingNo: string;
  additionalNo: string;
  streetName: string;
  district: string;
  postalCode: string;
  poBox: string;
  phone: string;
  email: string;
}

interface Bank {
  id: string;
  code: string;
  name: string;
  iban: string;
  swift: string;
  currency: string;
  status: 'Active' | 'Inactive';
}

interface StatDoc {
  label: string;
  filename: string;
}

type TabKey = 1 | 2 | 3 | 4 | 5 | 6;

/* ─── Employee ─── */
interface Employee {
  id: string;
  nameEn: string;
  nameAr: string;
  designation: string;
  designationAr: string;
  department: string;
  reportsTo: string; // employee id or ''
  phone: string;
  email: string;
  active: boolean;
}

const EMP_STORAGE = 'ksa_erp_employees_v1';
const COMPANY_HEADER_STORAGE = 'ksa_erp_company_header_v1';

export interface CompanyHeader { nameEn: string; vat: string; cr: string; address: string; phone: string; email: string; }

/** Small, synchronous cache of the company's header details (name/VAT/CR/address/phone/email),
 *  written whenever Company Profile is saved, so other modules (e.g. the PO print view) can
 *  read them instantly without an async Supabase round-trip. */
export function mirrorCompanyHeaderToLocalStorage(h: CompanyHeader) {
  try { localStorage.setItem(COMPANY_HEADER_STORAGE, JSON.stringify(h)); } catch {}
}
export function loadCompanyHeader(): CompanyHeader {
  try {
    const raw = localStorage.getItem(COMPANY_HEADER_STORAGE);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { nameEn: '', vat: '', cr: '', address: '', phone: '', email: '' };
}

const APPROVAL_RULES_STORAGE = 'ksa_erp_approval_rules_v1';

/** The Approvals tab's settings: the pool of up to 3 named approvers, and which one of
 *  them is assigned to each document type. Mirrored to localStorage (like the company
 *  header) so other modules — e.g. the PO page's Approver dropdown — can read it
 *  synchronously without an async Supabase round-trip. */
export interface ApprovalRulesCache {
  approvers: string[]; // the non-empty pool names (at most 3), in slot order
  bySalesOrder: string;
  bySalesInvoice: string;
  byCreditNote: string;
  byPurchaseOrder: string;
  byGRN: string;
  byPurchaseInvoice: string;
  byCreditLimit: string;
}
const BLANK_APPROVAL_RULES: ApprovalRulesCache = {
  approvers: [], bySalesOrder: '', bySalesInvoice: '', byCreditNote: '',
  byPurchaseOrder: '', byGRN: '', byPurchaseInvoice: '', byCreditLimit: '',
};
export function mirrorApprovalRulesToLocalStorage(r: ApprovalRulesCache) {
  try { localStorage.setItem(APPROVAL_RULES_STORAGE, JSON.stringify(r)); } catch {}
}
export function loadApprovalRulesCache(): ApprovalRulesCache {
  try {
    const raw = localStorage.getItem(APPROVAL_RULES_STORAGE);
    if (raw) return { ...BLANK_APPROVAL_RULES, ...JSON.parse(raw) };
  } catch {}
  return BLANK_APPROVAL_RULES;
}

const DEPARTMENTS = [
  'Management','Sales','Procurement','Warehouse & Logistics',
  'Finance & Accounts','HR & Admin','IT & Systems','Operations',
];

function loadEmployees(): Employee[] {
  try {
    const d = localStorage.getItem(EMP_STORAGE);
    if (d) return JSON.parse(d);
  } catch {}
  return [
    { id:'e1', nameEn:'Salem Al-Bar', nameAr:'سالم البار', designation:'General Manager', designationAr:'المدير العام', department:'Management', reportsTo:'', phone:'+966 11 000 0001', email:'salem@soudal.sa', active:true },
    { id:'e2', nameEn:'Radha Kumar', nameAr:'رادها كومار', designation:'Sales Manager', designationAr:'مدير المبيعات', department:'Sales', reportsTo:'e1', phone:'+966 11 000 0002', email:'radha@soudal.sa', active:true },
    { id:'e3', nameEn:'Ahmed Al-Qahtani', nameAr:'أحمد القحطاني', designation:'Warehouse Supervisor', designationAr:'مشرف المستودع', department:'Warehouse & Logistics', reportsTo:'e1', phone:'+966 11 000 0003', email:'ahmed@soudal.sa', active:true },
    { id:'e4', nameEn:'Faisal Al-Dosari', nameAr:'فيصل الدوسري', designation:'Sales Executive', designationAr:'مسؤول مبيعات', department:'Sales', reportsTo:'e2', phone:'+966 11 000 0004', email:'faisal@soudal.sa', active:true },
    { id:'e5', nameEn:'Priya Nair', nameAr:'بريا ناير', designation:'Accountant', designationAr:'محاسب', department:'Finance & Accounts', reportsTo:'e1', phone:'+966 11 000 0005', email:'priya@soudal.sa', active:true },
  ];
}

function saveEmployees(list: Employee[]) {
  localStorage.setItem(EMP_STORAGE, JSON.stringify(list));
}

function empUid() { return 'e' + Math.random().toString(36).slice(2, 9); }

const BLANK_EMP: Omit<Employee,'id'> = {
  nameEn:'', nameAr:'', designation:'', designationAr:'',
  department:'', reportsTo:'', phone:'', email:'', active:true,
};

/* ─── Warehouses ─── */
interface Warehouse {
  id: string;
  code: string;
  nameEn: string;
  branchId: string;      // linked to company branch
  warehouseType: string;
  keeper: string;        // warehouse keeper name
  city: string;
  address: string;
  phone: string;
  active: boolean;
}

const WH_STORAGE = 'ksa_erp_warehouses_v1';
const WH_TYPES = ['Main Warehouse','Distribution Center','Transit Hub','Showroom Store','Cold Storage','Bonded Warehouse'];

function loadWarehouses(): Warehouse[] {
  try {
    const d = localStorage.getItem(WH_STORAGE);
    if (d) return JSON.parse(d);
  } catch {}
  return [
    { id:'wh1', code:'WH-RUH', nameEn:'Main Warehouse – Riyadh', branchId:'', warehouseType:'Main Warehouse', keeper:'Ahmed Al-Qahtani', city:'Riyadh', address:'Industrial Area, King Abdulaziz Rd', phone:'+966 11 000 0100', active:true },
    { id:'wh2', code:'WH-JED', nameEn:'Jeddah Distribution Center', branchId:'', warehouseType:'Distribution Center', keeper:'', city:'Jeddah', address:'Jeddah Industrial City, Phase 2', phone:'+966 12 000 0200', active:true },
    { id:'wh3', code:'WH-DAM', nameEn:'Dammam Port Hub', branchId:'', warehouseType:'Transit Hub', keeper:'', city:'Dammam', address:'King Abdulaziz Port Area', phone:'+966 13 000 0300', active:true },
  ];
}

function saveWarehouses(list: Warehouse[]) {
  localStorage.setItem(WH_STORAGE, JSON.stringify(list));
}

function whUid() { return 'wh-' + Math.random().toString(36).slice(2, 9); }

const BLANK_WH: Omit<Warehouse,'id'> = {
  code:'', nameEn:'', branchId:'', warehouseType:'',
  keeper:'', city:'', address:'', phone:'', active:true,
};

/* ─── Constants ─── */
const SWIFT_MAP: Record<string, string> = {
  'Saudi National Bank (SNB)': 'NCBKSAJE',
  'Al Rajhi Bank': 'RJHISARI',
  'Riyad Bank': 'RIBLSARI',
  'Saudi Awwal Bank (SAB)': 'SABBSARI',
  'Banque Saudi Fransi': 'BSFRSARI',
  'Arab National Bank (ANB)': 'ARNBSARI',
  'Bank AlJazira': 'BJAZSAJE',
  'Alinma Bank': 'INMASAJE',
  'Gulf International Bank (GIB)': 'GULBSARI',
};

const COMPANY_TYPES = [
  'Limited Liability (LLC)',
  'Joint Stock (JSC)',
  'Sole Proprietorship',
  'Branch of Foreign Company',
  'General Partnership',
];

const KSA_CITIES = [
  'Riyadh', 'Jeddah', 'Mecca', 'Medina', 'Dammam',
  'Khobar', 'Tabuk', 'Abha', 'Hail', 'Najran',
  'Jizan', 'Yanbu', 'Qatif', 'Buraidah', 'Khamis Mushait',
];

const CURRENCIES = ['SAR', 'USD', 'EUR', 'GBP', 'AED', 'KWD', 'BHD', 'OMR', 'QAR'];

const DOC_TYPES = [
  { label: 'Commercial Registration (CR)', key: 'cr' },
  { label: 'VAT Certificate', key: 'vat' },
  { label: 'ZATCA Phase 2 Certificate', key: 'zatca' },
  { label: 'IBAN / Bank Letter', key: 'iban' },
];



function uid() { return crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16); }); }

/* ─── Org Chart Component ─── */
interface OrgNode extends Employee { children: OrgNode[]; }

function buildTree(employees: Employee[]): OrgNode[] {
  const map = new Map<string, OrgNode>();
  employees.forEach(e => map.set(e.id, { ...e, children: [] }));
  const roots: OrgNode[] = [];
  map.forEach(node => {
    if (node.reportsTo && map.has(node.reportsTo)) {
      map.get(node.reportsTo)!.children.push(node);
    } else {
      roots.push(node);
    }
  });
  return roots;
}

function OrgNode({ node, depth }: { node: OrgNode; depth: number }) {
  const colors = ['#3b5bdb','#0ca678','#e67700','#c92a2a','#7048e8','#1098ad'];
  const color = colors[depth % colors.length];
  return (
    <div className="org-node-wrap">
      <div className="org-node-card" style={{ borderTop: `3px solid ${color}` }}>
        <div className="org-node-avatar" style={{ background: color }}>{node.nameEn.charAt(0)}</div>
        <div className="org-node-name">{node.nameEn}</div>
        {node.nameAr && <div className="org-node-name-ar">{node.nameAr}</div>}
        <div className="org-node-desig">{node.designation}</div>
        <div className="org-node-dept">{node.department}</div>
      </div>
      {node.children.length > 0 && (
        <div className="org-children">
          {node.children.map(child => (
            <OrgNode key={child.id} node={child} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

function OrgChart({ employees }: { employees: Employee[] }) {
  const roots = buildTree(employees.filter(e => e.active));
  if (roots.length === 0) return (
    <div style={{ textAlign: 'center', padding: '60px 0', color: '#9ca3af' }}>
      No active employees to display
    </div>
  );
  return (
    <div className="org-chart-scroll">
      <div className="org-chart-root">
        {roots.map(r => <OrgNode key={r.id} node={r} depth={0} />)}
      </div>
    </div>
  );
}

/* ─── Validation ─── */
function validateVAT(v: string) { return /^3\d{13}3$/.test(v); }
function validateIBAN(v: string) { return /^SA\d{2}[A-Z0-9]{20}$/.test(v); }
function validateUnified(v: string) { return /^7\d{9}$/.test(v); }
function validateCR(v: string) { return /^\d{10}$/.test(v); }

/* ═══════════════════════════════════════════════════════════
   CompanyProfilePage
═══════════════════════════════════════════════════════════ */
export default function CompanyProfilePage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<TabKey>(1);
  const [toast, setToast] = useState('');
  const [showToastFlag, setShowToastFlag] = useState(false);
  const [showA4, setShowA4] = useState(false);
  const toastTimer = useRef<number | null>(null);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  /* ── Tab 1: Identity & Address ── */
  const [companyNameEn, setCompanyNameEn] = useState('Soudal Trading Co.');
  const [companyNameAr, setCompanyNameAr] = useState('شركة سودال للتجارة');
  const [companyType, setCompanyType] = useState('Limited Liability (LLC)');
  const [industry, setIndustry] = useState('Construction & Materials');
  const [crNumber, setCrNumber] = useState('');
  const [vatNumber, setVatNumber] = useState('');
  const [unifiedNumber, setUnifiedNumber] = useState('');
  const [misaNumber, setMisaNumber] = useState('');
  const [fiscalYearStart, setFiscalYearStart] = useState('01');
  const [baseCurrency, setBaseCurrency] = useState('SAR');
  const [decimalPlaces, setDecimalPlaces] = useState('2');
  const [zatcaPhase, setZatcaPhase] = useState('Phase 2');
  const [zatcaTaxpayerName, setZatcaTaxpayerName] = useState('');

  const [street, setStreet] = useState('');
  const [district, setDistrict] = useState('');
  const [city, setCity] = useState('Riyadh');
  const [postalCode, setPostalCode] = useState('');
  const [country, setCountry] = useState('Saudi Arabia');
  const [poBox, setPoBox] = useState('');
  const [buildingNo, setBuildingNo] = useState('');
  const [additionalNo, setAdditionalNo] = useState('');

  const [phone, setPhone] = useState('');
  const [phone2, setPhone2] = useState('');
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [fax, setFax] = useState('');

  /* ── Tab 2: Banking & Branches ── */
  const [bankName, setBankName] = useState('');
  const [iban, setIban] = useState('');
  const [swift, setSwift] = useState('');
  const [accountNo, setAccountNo] = useState('');
  const [bankCurrency, setBankCurrency] = useState('SAR');

  const [banks, setBanks] = useState<Bank[]>([]);
  const [expandedBranch, setExpandedBranch] = useState<string | null>(null);
  const [branches, setBranches] = useState<Branch[]>([
    { id: uid(), code: 'HQ', name: 'Head Office', nameAr: 'المكتب الرئيسي', costCenter: 'Management', city: 'Riyadh', manager: '', status: 'Active', buildingNo: '', additionalNo: '', streetName: '', district: '', postalCode: '', poBox: '', phone: '', email: '' },
  ]);

  const [statDocs, setStatDocs] = useState<StatDoc[]>([]);

  const [defaultWarehouse, setDefaultWarehouse] = useState('');
  const [defaultCostCenter, setDefaultCostCenter] = useState('');
  const [invoiceApproval, setInvoiceApproval] = useState('Auto');
  const [poApproval, setPoApproval] = useState('Auto');
  const [roundingMethod, setRoundingMethod] = useState('Nearest');
  const [defaultPaymentTerms, setDefaultPaymentTerms] = useState(() => {
    try { return localStorage.getItem('ksa_erp_company_defaults_v1_paymentTerms') || 'Net 30'; } catch { return 'Net 30'; }
  });
  useEffect(() => {
    try { localStorage.setItem('ksa_erp_company_defaults_v1_paymentTerms', defaultPaymentTerms); } catch {}
  }, [defaultPaymentTerms]);
  const [defaultVatRate, setDefaultVatRate] = useState('15%');

  /* ── Tab 3: Branding & Terms ── */
  const [logoUrl, setLogoUrl] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#1d4ed8');
  const [secondaryColor, setSecondaryColor] = useState('#374151');
  const [footerText, setFooterText] = useState('');
  const [footerTextAr, setFooterTextAr] = useState('');
  const [watermark, setWatermark] = useState('');

  const [prefixInvoice, setPrefixInvoice] = useState('INV');
  const [prefixQuote, setPrefixQuote] = useState('QT');
  const [prefixPO, setPrefixPO] = useState('PO');
  const [prefixReceipt, setPrefixReceipt] = useState('RCP');
  const [prefixCN, setPrefixCN] = useState('CN');
  const [prefixDN, setPrefixDN] = useState('DN');

  const [customTerms, setCustomTerms] = useState('');

  const [approver1Name, setApprover1Name] = useState('');
  const [approver1Title, setApprover1Title] = useState('');
  const [approver2Name, setApprover2Name] = useState('');
  const [approver2Title, setApprover2Title] = useState('');

  /* ── Tab 6: Approvals ── */
  const [apprPool1, setApprPool1] = useState('');
  const [apprPool2, setApprPool2] = useState('');
  const [apprPool3, setApprPool3] = useState('');
  const [assignSalesOrder, setAssignSalesOrder] = useState('');
  const [assignSalesInvoice, setAssignSalesInvoice] = useState('');
  const [assignCreditNote, setAssignCreditNote] = useState('');
  const [assignPurchaseOrder, setAssignPurchaseOrder] = useState('');
  const [assignGRN, setAssignGRN] = useState('');
  const [assignPurchaseInvoice, setAssignPurchaseInvoice] = useState('');
  const [assignCreditLimit, setAssignCreditLimit] = useState('');

  function mirrorApprovals(
    pool1: string, pool2: string, pool3: string,
    so: string, si: string, cn: string, po: string, grn: string, pi: string, cl: string,
  ) {
    mirrorApprovalRulesToLocalStorage({
      approvers: [pool1, pool2, pool3].filter(Boolean),
      bySalesOrder: so, bySalesInvoice: si, byCreditNote: cn,
      byPurchaseOrder: po, byGRN: grn, byPurchaseInvoice: pi, byCreditLimit: cl,
    });
  }

  /* ── Supabase load on mount ── */
  useEffect(() => {
    (async () => {
      const co = await getMyCompany();
      if (co) {
        setCompanyId(co.id);
        setCompanyNameEn(co.name_en ?? '');
        setCompanyNameAr(co.name_ar ?? '');
        setCompanyType(co.company_type ?? 'Limited Liability (LLC)');
        setCrNumber(co.cr_number ?? '');
        setVatNumber(co.vat_number ?? '');
        setUnifiedNumber(co.unified_number ?? '');
        setIndustry(co.industry_sector ?? 'Construction & Materials');
        setCity(co.city ?? 'Riyadh');
        setCountry(co.country ?? 'Saudi Arabia');
        setDistrict(co.district ?? '');
        setPostalCode(co.postal_code ?? '');
        setPoBox(co.po_box ?? '');
        setStreet(co.street_name ?? '');
        setFax(co.fax ?? '');
        setBuildingNo(co.building_no ?? '');
        setAdditionalNo(co.additional_no ?? '');
        setZatcaTaxpayerName(co.zatca_taxpayer_name ?? '');
        setZatcaPhase(co.zatca_phase ?? 'Phase 2');
        setApprover1Name(co.approver1_name ?? '');
        setApprover1Title(co.approver1_title ?? '');
        setApprover2Name(co.approver2_name ?? '');
        setApprover2Title(co.approver2_title ?? '');
        setPhone(co.phone ?? '');
        setPhone2(co.phone2 ?? '');
        setEmail(co.email ?? '');
        setWebsite(co.website ?? '');
        setLogoUrl(co.logo_url ?? '');
        setBaseCurrency(co.currency ?? 'SAR');
        if (co.primary_color) setPrimaryColor(co.primary_color);
        if (co.secondary_color) setSecondaryColor(co.secondary_color);
        setPrefixInvoice(co.prefix_invoice ?? 'INV');
        setPrefixQuote(co.prefix_quote ?? 'QT');
        setPrefixPO(co.prefix_po ?? 'PO');
        setPrefixReceipt(co.prefix_receipt ?? 'RCP');
        setPrefixCN(co.prefix_cn ?? 'CN');
        setPrefixDN(co.prefix_dn ?? 'DN');

        // Mirror the header fields to localStorage right away (not just on Save) so the
        // Purchase Order print view has them even if this profile was set up before this
        // mirror existed and the user hasn't re-saved since.
        mirrorCompanyHeaderToLocalStorage({
          nameEn: co.name_en ?? '', vat: co.vat_number ?? '', cr: co.cr_number ?? '',
          address: [co.building_no && `Bldg ${co.building_no}`, co.street_name, co.district, co.city, co.postal_code]
            .filter(Boolean).join(', '),
          phone: co.phone ?? '', email: co.email ?? '',
        });

        // load branches
        const dbBranches = await getBranches(co.id);
        if (dbBranches.length > 0) {
          setBranches(dbBranches.map(b => ({
            id: b.id,
            code: b.branch_code ?? '',
            name: b.name_en,
            nameAr: b.name_ar ?? '',
            costCenter: b.cost_center ?? '',
            city: b.city ?? '',
            manager: '',
            status: b.active ? 'Active' : 'Inactive',
            buildingNo: b.building_no ?? '',
            additionalNo: b.additional_no ?? '',
            streetName: b.street_name ?? b.address ?? '',
            district: b.district ?? '',
            postalCode: b.postal_code ?? '',
            poBox: b.po_box ?? '',
            phone: b.phone ?? '',
            email: b.email ?? '',
          })));
        }

        // load banks
        const dbBanks = await getBanks(co.id);
        if (dbBanks.length > 0) {
          setBanks(dbBanks.map(b => ({
            id: b.id,
            code: b.account_label ?? '',
            name: b.bank_name,
            iban: b.iban ?? '',
            swift: b.swift ?? '',
            currency: b.currency,
            status: b.status as 'Active' | 'Inactive',
          })));
        }

        // load employees
        const dbEmps = await getEmployees(co.id);
        if (dbEmps.length > 0) {
          const mapped = dbEmps.map(e => ({
            id: e.id,
            nameEn: e.name_en,
            nameAr: e.name_ar ?? '',
            designation: e.designation ?? '',
            designationAr: e.designation_ar ?? '',
            department: e.department ?? '',
            reportsTo: e.reports_to ?? '',
            phone: e.phone ?? '',
            email: e.email ?? '',
            active: e.active,
          }));
          setEmployees(mapped);
          saveEmployees(mapped); // keep localStorage in sync
        }

        // load approval rules
        const rules = await getApprovalRules(co.id);
        const pool1 = rules?.approver1_name ?? '';
        const pool2 = rules?.approver2_name ?? '';
        const pool3 = rules?.approver3_name ?? '';
        const so = rules?.sales_order_approver ?? '';
        const si = rules?.sales_invoice_approver ?? '';
        const cn = rules?.credit_note_approver ?? '';
        const po = rules?.purchase_order_approver ?? '';
        const grn = rules?.grn_approver ?? '';
        const pi = rules?.purchase_invoice_approver ?? '';
        const cl = rules?.credit_limit_approver ?? '';
        setApprPool1(pool1); setApprPool2(pool2); setApprPool3(pool3);
        setAssignSalesOrder(so); setAssignSalesInvoice(si); setAssignCreditNote(cn);
        setAssignPurchaseOrder(po); setAssignGRN(grn); setAssignPurchaseInvoice(pi); setAssignCreditLimit(cl);
        // Mirror right away (not just on Save) so modules like the PO page have it even if
        // this was set up before this tab existed and the user hasn't re-saved since.
        mirrorApprovals(pool1, pool2, pool3, so, si, cn, po, grn, pi, cl);
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Tab 4: Team & Org ── */
  const [employees, setEmployees] = useState<Employee[]>(loadEmployees);
  const [empDrawerOpen, setEmpDrawerOpen] = useState(false);
  const [empForm, setEmpForm] = useState<Employee>({ id:'', ...BLANK_EMP });
  const [empEditing, setEmpEditing] = useState(false);
  const [empSearch, setEmpSearch] = useState('');
  const [orgView, setOrgView] = useState<'list'|'chart'>('list');

  /* ── Tab 5: Warehouses ── */
  const [warehouses, setWarehouses] = useState<Warehouse[]>(loadWarehouses);
  const [whDrawerOpen, setWhDrawerOpen] = useState(false);
  const [whForm, setWhForm] = useState<Warehouse>({ id:'', ...BLANK_WH });
  const [whEditing, setWhEditing] = useState(false);
  const [whSearch, setWhSearch] = useState('');
  const [empDeptFilter, setEmpDeptFilter] = useState('All');

  function openNewEmp() {
    setEmpForm({ id: empUid(), ...BLANK_EMP });
    setEmpEditing(false);
    setEmpDrawerOpen(true);
  }
  function openEditEmp(e: Employee) {
    setEmpForm({ ...e });
    setEmpEditing(true);
    setEmpDrawerOpen(true);
  }
  async function saveEmp() {
    if (!empForm.nameEn.trim()) return;
    if (companyId) {
      await upsertEmployee({
        id: empForm.id,
        company_id: companyId,
        name_en: empForm.nameEn,
        name_ar: empForm.nameAr || null,
        designation: empForm.designation || null,
        designation_ar: empForm.designationAr || null,
        department: empForm.department || null,
        reports_to: empForm.reportsTo || null,
        phone: empForm.phone || null,
        email: empForm.email || null,
        active: empForm.active,
      });
    }
    setEmployees(prev => {
      const updated = empEditing
        ? prev.map(e => e.id === empForm.id ? empForm : e)
        : [...prev, empForm];
      saveEmployees(updated);
      return updated;
    });
    setEmpDrawerOpen(false);
    showToast(empEditing ? 'Employee updated' : 'Employee added');
  }
  async function deleteEmp(id: string) {
    if (companyId) await dbDeleteEmployee(id);
    setEmployees(prev => {
      const updated = prev.filter(e => e.id !== id);
      saveEmployees(updated);
      return updated;
    });
    showToast('Employee removed');
  }
  async function toggleEmpActive(id: string) {
    const emp = employees.find(e => e.id === id);
    if (emp && companyId) {
      await upsertEmployee({ id, company_id: companyId, name_en: emp.nameEn, active: !emp.active });
    }
    setEmployees(prev => {
      const updated = prev.map(e => e.id === id ? { ...e, active: !e.active } : e);
      saveEmployees(updated);
      return updated;
    });
  }

  /* ── Tab 5: Warehouses — handlers ── */
  function openNewWh() {
    setWhForm({ id: whUid(), ...BLANK_WH });
    setWhEditing(false);
    setWhDrawerOpen(true);
  }
  function openEditWh(w: Warehouse) {
    setWhForm({ ...w });
    setWhEditing(true);
    setWhDrawerOpen(true);
  }
  function saveWh() {
    if (!whForm.nameEn.trim()) return;
    setWarehouses(prev => {
      const updated = whEditing
        ? prev.map(w => w.id === whForm.id ? whForm : w)
        : [...prev, whForm];
      saveWarehouses(updated);
      return updated;
    });
    setWhDrawerOpen(false);
    showToast(whEditing ? 'Warehouse updated' : 'Warehouse added');
  }
  function deleteWh(id: string) {
    setWarehouses(prev => {
      const updated = prev.filter(w => w.id !== id);
      saveWarehouses(updated);
      return updated;
    });
    showToast('Warehouse removed');
  }
  function toggleWhActive(id: string) {
    setWarehouses(prev => {
      const updated = prev.map(w => w.id === id ? { ...w, active: !w.active } : w);
      saveWarehouses(updated);
      return updated;
    });
  }
  function whBranchLabel(branchId: string) {
    const b = branches.find(x => x.id === branchId);
    return b ? `${b.name}${b.city ? ' — ' + b.city : ''}` : '—';
  }

  /* ── Validation errors ── */
  const [errors, setErrors] = useState<Record<string, string>>({});

  /* ─── Helpers ─── */
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setShowToastFlag(true);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setShowToastFlag(false), 3000);
  }, []);

  function handleBankNameChange(name: string) {
    setBankName(name);
    if (SWIFT_MAP[name]) setSwift(SWIFT_MAP[name]);
  }

  function addBranch() {
    const newId = uid();
    setBranches(prev => [...prev, {
      id: newId, code: '', name: '', nameAr: '', costCenter: '', city: 'Riyadh', manager: '', status: 'Active',
      buildingNo: '', additionalNo: '', streetName: '', district: '', postalCode: '', poBox: '', phone: '', email: '',
    }]);
    setExpandedBranch(newId);
  }

  function updateBranch(id: string, field: keyof Branch, value: string) {
    setBranches(prev => prev.map(b => b.id === id ? { ...b, [field]: value } : b));
  }

  function deleteBranch(id: string) {
    setBranches(prev => prev.filter(b => b.id !== id));
  }

  function toggleBranchStatus(id: string) {
    setBranches(prev => prev.map(b =>
      b.id === id ? { ...b, status: b.status === 'Active' ? 'Inactive' : 'Active' } : b
    ));
  }

  function addBank() {
    if (!bankName || !iban) { showToast('Bank name and IBAN are required'); return; }
    if (!validateIBAN(iban)) { showToast('Invalid IBAN — must start with SA and be 24 chars'); return; }
    setBanks(prev => [...prev, {
      id: uid(), code: `BNK${prev.length + 1}`, name: bankName, iban, swift, currency: bankCurrency, status: 'Active',
    }]);
    setBankName(''); setIban(''); setSwift(''); setAccountNo(''); setBankCurrency('SAR');
    showToast('Bank account added');
  }

  function deleteBank(id: string) {
    setBanks(prev => prev.filter(b => b.id !== id));
  }

  function handleDocUpload(e: React.ChangeEvent<HTMLInputElement>, label: string) {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatDocs(prev => {
      const without = prev.filter(d => d.label !== label);
      return [...without, { label, filename: file.name }];
    });
    e.target.value = '';
  }

  function removeDoc(label: string) {
    setStatDocs(prev => prev.filter(d => d.label !== label));
  }

  function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    setLogoUrl(url);
    e.target.value = '';
  }



  function validate() {
    const e: Record<string, string> = {};
    if (!companyNameEn.trim()) e.companyNameEn = 'Required';
    if (vatNumber && !validateVAT(vatNumber)) e.vatNumber = 'Must match 3XXXXXXXXXXXXX3 (15 digits)';
    if (crNumber && !validateCR(crNumber)) e.crNumber = 'Must be 10 digits';
    if (unifiedNumber && !validateUnified(unifiedNumber)) e.unifiedNumber = 'Must start with 7 and be 10 digits';
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleSave() {
    if (!validate()) {
      // Switch to the tab that has the first error so the user can see it
      const e = (() => { const r: Record<string,string> = {};
        if (!companyNameEn.trim()) r.companyNameEn = 'Required';
        if (vatNumber && !validateVAT(vatNumber)) r.vatNumber = 'x';
        if (crNumber && !validateCR(crNumber)) r.crNumber = 'x';
        if (unifiedNumber && !validateUnified(unifiedNumber)) r.unifiedNumber = 'Must start with 7 and be 10 digits';
        return r; })();
      if (e.companyNameEn || e.vatNumber || e.crNumber || e.unifiedNumber) setActiveTab(1);
      showToast('Please fix validation errors');
      return;
    }
    setSaving(true);
    try {
      // Build company payload
      const payload: Partial<DbCompany> & { id?: string } = {
        name_en: companyNameEn,
        name_ar: companyNameAr || null,
        company_type: companyType || null,
        cr_number: crNumber || null,
        vat_number: vatNumber || null,
        unified_number: unifiedNumber || null,
        industry_sector: industry || null,
        building_no: buildingNo || null,
        additional_no: additionalNo || null,
        district: district || null,
        zatca_taxpayer_name: zatcaTaxpayerName || null,
        zatca_phase: zatcaPhase || null,
        city: city || null,
        postal_code: postalCode || null,
        po_box: poBox || null,
        street_name: street || null,
        fax: fax || null,
        country: country || 'Saudi Arabia',
        phone: phone || null,
        phone2: phone2 || null,
        email: email || null,
        website: website || null,
        logo_url: logoUrl || null,
        currency: baseCurrency || 'SAR',
        primary_color: primaryColor || null,
        secondary_color: secondaryColor || null,
        prefix_invoice: prefixInvoice || 'INV',
        prefix_quote: prefixQuote || 'QT',
        prefix_po: prefixPO || 'PO',
        prefix_receipt: prefixReceipt || 'RCP',
        prefix_cn: prefixCN || 'CN',
        prefix_dn: prefixDN || 'DN',
        approver1_name: approver1Name || null,
        approver1_title: approver1Title || null,
        approver2_name: approver2Name || null,
        approver2_title: approver2Title || null,
      };
      let cid = companyId;
      if (cid) {
        payload.id = cid;
        await upsertCompany(payload);
      } else {
        // first save — create via RPC so user gets admin role
        const newId = await createCompanyRpc(companyNameEn, companyNameAr || undefined);
        if (newId) {
          cid = newId;
          setCompanyId(newId);
          payload.id = newId;
          await upsertCompany(payload);
        }
      }

      if (cid) {
        // Save branches
        await Promise.all(branches.map(b =>
          upsertBranch({
            id: b.id,
            company_id: cid!,
            name_en: b.name,
            name_ar: b.nameAr || null,
            branch_code: b.code || null,
            building_no: b.buildingNo || null,
            additional_no: b.additionalNo || null,
            street_name: b.streetName || null,
            district: b.district || null,
            city: b.city || null,
            postal_code: b.postalCode || null,
            po_box: b.poBox || null,
            address: b.streetName || null,
            phone: b.phone || null,
            email: b.email || null,
            cost_center: b.costCenter || null,
            is_main: b.code === 'HQ',
            active: b.status === 'Active',
          })
        ));

        // Save banks
        await Promise.all(banks.map(b =>
          upsertBank({
            id: b.id,
            company_id: cid!,
            bank_name: b.name,
            iban: b.iban || null,
            swift: b.swift || null,
            currency: b.currency,
            account_label: b.code || null,
            status: b.status,
          })
        ));

        // Save employees
        await Promise.all(employees.map(e =>
          upsertEmployee({
            id: e.id,
            company_id: cid!,
            name_en: e.nameEn,
            name_ar: e.nameAr || null,
            designation: e.designation || null,
            designation_ar: e.designationAr || null,
            department: e.department || null,
            reports_to: e.reportsTo || null,
            phone: e.phone || null,
            email: e.email || null,
            active: e.active,
          })
        ));

        // Save approval rules
        await upsertApprovalRules({
          company_id: cid!,
          approver1_name: apprPool1 || null,
          approver2_name: apprPool2 || null,
          approver3_name: apprPool3 || null,
          sales_order_approver: assignSalesOrder || null,
          sales_invoice_approver: assignSalesInvoice || null,
          credit_note_approver: assignCreditNote || null,
          purchase_order_approver: assignPurchaseOrder || null,
          grn_approver: assignGRN || null,
          purchase_invoice_approver: assignPurchaseInvoice || null,
          credit_limit_approver: assignCreditLimit || null,
        });
        mirrorApprovals(apprPool1, apprPool2, apprPool3, assignSalesOrder, assignSalesInvoice, assignCreditNote, assignPurchaseOrder, assignGRN, assignPurchaseInvoice, assignCreditLimit);
      }

      mirrorCompanyHeaderToLocalStorage({
        nameEn: companyNameEn, vat: vatNumber, cr: crNumber,
        address: [buildingNo && `Bldg ${buildingNo}`, street, district, city, postalCode].filter(Boolean).join(', '),
        phone, email,
      });

      showToast('Changes saved to Supabase ✓');
    } catch (err) {
      console.error('handleSave error:', err);
      showToast('Save failed — check console');
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setErrors({});
    showToast('Form reset');
  }

  const subtitle = [
    companyNameEn,
    vatNumber ? 'VAT registered' : '',
    zatcaPhase ? `ZATCA ${zatcaPhase}` : '',
  ].filter(Boolean).join(' · ');

  /* ─── Render ─── */
  return (
    <div className="cp-page">
      <div className="cp-inner">
        {/* ── Header ── */}
        <header className="cp-header">
          <div>
            <h1>Company Profile</h1>
            <p className="cp-subtitle">{subtitle}</p>
          </div>
          <div className="cp-header-actions">
            <button className="btn-preview" onClick={() => setShowA4(true)}>
              <span>📄</span> Preview A4
            </button>
            <button className="btn-ghost" onClick={handleReset}>Cancel</button>
            <button className="btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </header>

        {/* ── Tabs ── */}
        <nav className="cp-tabs">
          {([
            [1, 'Identity & Address'],
            [2, 'Banking & Branches'],
            [3, 'Branding & Terms'],
            [4, 'Team & Org Chart'],
            [5, 'Warehouses'],
            [6, 'Approvals'],
          ] as [TabKey, string][]).map(([t, label]) => (
            <button
              key={t}
              className={`cp-tab-btn${activeTab === t ? ' active' : ''}`}
              onClick={() => setActiveTab(t)}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* ══════════════ TAB 1 ══════════════ */}
        <div className={`cp-tab-content${activeTab === 1 ? ' active' : ''}`}>
          <div className="cp-grid">

            {/* Card 1 — Identity */}
            <div className="minimal-card">
              <div className="section-heading">Identity</div>
              <div className="field-group">
                <div className={`field-row${errors.companyNameEn ? ' has-error' : ''}`}>
                  <label className="field-label">Company name (EN)</label>
                  <input className="line-input" value={companyNameEn} onChange={e => setCompanyNameEn(e.target.value)} placeholder="Soudal Trading Co." />
                  {errors.companyNameEn && <span className="field-error">{errors.companyNameEn}</span>}
                </div>
                <div className="field-row">
                  <label className="field-label">Company name (AR)</label>
                  <input className="line-input" dir="rtl" value={companyNameAr} onChange={e => setCompanyNameAr(e.target.value)} placeholder="الاسم بالعربي" />
                </div>
                <div className="field-row">
                  <label className="field-label">Company type</label>
                  <Dropdown value={companyType} onChange={setCompanyType} options={COMPANY_TYPES} />
                </div>
                <div className="field-row">
                  <label className="field-label">Industry sector</label>
                  <Dropdown value={industry} onChange={setIndustry} options={['Construction & Materials','Retail & Trading','Manufacturing','Services','Real Estate','Healthcare','F&B','Technology']} />
                </div>
                <div className={`field-row${errors.crNumber ? ' has-error' : ''}`}>
                  <label className="field-label">CR number (10 digits)</label>
                  <input className="line-input" value={crNumber} onChange={e => setCrNumber(e.target.value)} placeholder="1234567890" maxLength={10} />
                  {errors.crNumber && <span className="field-error">{errors.crNumber}</span>}
                </div>
                <div className={`field-row${errors.unifiedNumber ? ' has-error' : ''}`}>
                  <label className="field-label">Unified number (10 digits)</label>
                  <input className="line-input" value={unifiedNumber} onChange={e => setUnifiedNumber(e.target.value)} placeholder="7001234567" maxLength={10} />
                  {errors.unifiedNumber && <span className="field-error">{errors.unifiedNumber}</span>}
                </div>
                {companyType === 'Branch of Foreign Company' && (
                  <div className="field-row span-2 misa-row show">
                    <label className="field-label">MISA licence number</label>
                    <input className="line-input" value={misaNumber} onChange={e => setMisaNumber(e.target.value)} placeholder="MISA-XXXX" />
                  </div>
                )}
              </div>
            </div>

            {/* Card 2 — Address */}
            <div className="minimal-card">
              <div className="section-heading">Address</div>
              <div className="field-group">
                <div className="field-row">
                  <label className="field-label">Building no.</label>
                  <input className="line-input" value={buildingNo} onChange={e => setBuildingNo(e.target.value)} placeholder="8872" />
                </div>
                <div className="field-row">
                  <label className="field-label">Additional no.</label>
                  <input className="line-input" value={additionalNo} onChange={e => setAdditionalNo(e.target.value)} placeholder="3454" />
                </div>
                <div className="field-row span-2">
                  <label className="field-label">Street name</label>
                  <input className="line-input" value={street} onChange={e => setStreet(e.target.value)} placeholder="King Fahd Road" />
                </div>
                <div className="field-row">
                  <label className="field-label">District</label>
                  <input className="line-input" value={district} onChange={e => setDistrict(e.target.value)} placeholder="Al Olaya" />
                </div>
                <div className="field-row">
                  <label className="field-label">City</label>
                  <Dropdown value={city} onChange={setCity} options={KSA_CITIES} />
                </div>
                <div className="field-row">
                  <label className="field-label">Postal code</label>
                  <input className="line-input" value={postalCode} onChange={e => setPostalCode(e.target.value)} placeholder="12345" maxLength={5} />
                </div>
                <div className="field-row">
                  <label className="field-label">P.O. Box</label>
                  <input className="line-input" value={poBox} onChange={e => setPoBox(e.target.value)} placeholder="12345" />
                </div>
                <div className="field-row span-2">
                  <label className="field-label">Country</label>
                  <input className="line-input" value={country} onChange={e => setCountry(e.target.value)} />
                </div>
              </div>
            </div>

            {/* Card 3 — Contact */}
            <div className="minimal-card">
              <div className="section-heading">Contact</div>
              <div className="field-group">
                <div className="field-row">
                  <label className="field-label">Phone (primary)</label>
                  <input className="line-input" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+966 11 XXX XXXX" />
                </div>
                <div className="field-row">
                  <label className="field-label">Phone (secondary)</label>
                  <input className="line-input" value={phone2} onChange={e => setPhone2(e.target.value)} placeholder="+966 11 XXX XXXX" />
                </div>
                <div className="field-row span-2">
                  <label className="field-label">Email</label>
                  <input className="line-input" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="info@company.com" />
                </div>
                <div className="field-row span-2">
                  <label className="field-label">Website</label>
                  <input className="line-input" value={website} onChange={e => setWebsite(e.target.value)} placeholder="https://www.company.com" />
                </div>
                <div className="field-row span-2">
                  <label className="field-label">Fax</label>
                  <input className="line-input" value={fax} onChange={e => setFax(e.target.value)} placeholder="+966 11 XXX XXXX" />
                </div>
              </div>
            </div>

            {/* Card 4 — ZATCA & System */}
            <div className="minimal-card">
              <div className="section-heading">ZATCA & System</div>
              <div className="field-group">
                <div className={`field-row span-2${errors.vatNumber ? ' has-error' : ''}`}>
                  <label className="field-label">VAT number (15 digits, starts & ends with 3)</label>
                  <input className="line-input" value={vatNumber} onChange={e => setVatNumber(e.target.value)} placeholder="300000000000003" maxLength={15} />
                  {errors.vatNumber && <span className="field-error">{errors.vatNumber}</span>}
                </div>
                <div className="field-row span-2">
                  <label className="field-label">ZATCA taxpayer name (as registered)</label>
                  <input className="line-input" value={zatcaTaxpayerName} onChange={e => setZatcaTaxpayerName(e.target.value)} placeholder="As per ZATCA portal" />
                </div>
                <div className="field-row">
                  <label className="field-label">ZATCA phase</label>
                  <Dropdown value={zatcaPhase} onChange={setZatcaPhase} options={['Phase 1','Phase 2']} />
                </div>
                <div className="field-row">
                  <label className="field-label">Fiscal year start</label>
                  <Dropdown value={fiscalYearStart} onChange={setFiscalYearStart} options={['01','02','03','04','05','06','07','08','09','10','11','12'].map(m => ({ value: m, label: new Date(2024, parseInt(m)-1, 1).toLocaleString('en', {month:'long'}) }))} />
                </div>
                <div className="field-row">
                  <label className="field-label">Base currency</label>
                  <Dropdown value={baseCurrency} onChange={setBaseCurrency} options={CURRENCIES} />
                </div>
                <div className="field-row">
                  <label className="field-label">Decimal places</label>
                  <Dropdown value={decimalPlaces} onChange={setDecimalPlaces} options={['0','1','2','3']} />
                </div>
                <div className="field-row">
                  <label className="field-label">Rounding method</label>
                  <Dropdown value={roundingMethod} onChange={setRoundingMethod} options={['Nearest','Up','Down']} />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ══════════════ TAB 2 ══════════════ */}
        <div className={`cp-tab-content${activeTab === 2 ? ' active' : ''}`}>
          <div className="cp-grid">

            {/* Card 5 — Banking & Remittance */}
            <div className="minimal-card span-2">
              <div className="section-heading">Banking & Remittance</div>
              {/* Add Bank Form */}
              <div className="field-group cols-3" style={{marginBottom: 16}}>
                <div className="field-row">
                  <label className="field-label">Bank name</label>
                  <Dropdown value={bankName} onChange={handleBankNameChange} placeholder="Select bank…" options={[...Object.keys(SWIFT_MAP), 'Other']} />
                </div>
                <div className="field-row">
                  <label className="field-label">IBAN (SA + 22 chars)</label>
                  <input className="line-input" value={iban} onChange={e => setIban(e.target.value.toUpperCase())} placeholder="SA0000000000000000000000" maxLength={24} />
                </div>
                <div className="field-row">
                  <label className="field-label">SWIFT / BIC</label>
                  <input className="line-input" value={swift} onChange={e => setSwift(e.target.value)} placeholder="Auto-filled" />
                </div>
                <div className="field-row">
                  <label className="field-label">Account no.</label>
                  <input className="line-input" value={accountNo} onChange={e => setAccountNo(e.target.value)} placeholder="Optional" />
                </div>
                <div className="field-row">
                  <label className="field-label">Currency</label>
                  <Dropdown value={bankCurrency} onChange={setBankCurrency} options={CURRENCIES} />
                </div>
                <div className="field-row" style={{display:'flex', alignItems:'flex-end'}}>
                  <button className="btn-primary" style={{width:'100%', marginBottom: 6}} onClick={addBank}>+ Add Account</button>
                </div>
              </div>
              {banks.length > 0 && (
                <table className="branch-table">
                  <thead>
                    <tr>
                      <th>Bank</th><th>IBAN</th><th>SWIFT</th><th>Currency</th><th>Status</th><th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {banks.map(b => (
                      <tr key={b.id}>
                        <td>{b.name}</td>
                        <td>{b.iban}</td>
                        <td>{b.swift}</td>
                        <td>{b.currency}</td>
                        <td><span className={`status-badge ${b.status.toLowerCase()}`}>{b.status}</span></td>
                        <td>
                          <button className="row-action-btn danger" onClick={() => deleteBank(b.id)}>Remove</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {banks.length === 0 && (
                <p className="text-muted" style={{textAlign:'center', padding:'12px 0'}}>No bank accounts added yet</p>
              )}
            </div>

            {/* Card 6 — Branches & Locations */}
            <div className="minimal-card span-2">
              <div className="section-heading">
                Branches & Locations
                <button className="section-heading-action" onClick={addBranch}>+ Add branch</button>
              </div>
              <table className="branch-table">
                <thead>
                  <tr>
                    <th style={{width:28}}></th>
                    <th>Code</th><th>Name (EN)</th><th>Name (AR)</th><th>Department</th><th>City</th><th>Manager</th><th>Status</th><th></th>
                  </tr>
                </thead>
                <tbody>
                  {branches.map(b => {
                    const isOpen = expandedBranch === b.id;
                    return (
                      <React.Fragment key={b.id}>
                        <tr className={isOpen ? 'branch-row-open' : ''}>
                          <td>
                            <button className="branch-expand-btn" onClick={() => setExpandedBranch(isOpen ? null : b.id)} title="Toggle address">
                              <i className={`fa fa-chevron-${isOpen ? 'down' : 'right'}`} style={{fontSize:9}}></i>
                            </button>
                          </td>
                          <td><input className="line-input" value={b.code} onChange={e => updateBranch(b.id,'code',e.target.value)} style={{width:60}} /></td>
                          <td><input className="line-input" value={b.name} onChange={e => updateBranch(b.id,'name',e.target.value)} /></td>
                          <td><input className="line-input" dir="rtl" value={b.nameAr} onChange={e => updateBranch(b.id,'nameAr',e.target.value)} /></td>
                          <td>
                            <Dropdown value={b.costCenter} onChange={v => updateBranch(b.id,'costCenter',v)} options={DEPARTMENTS} placeholder="Dept" style={{width:150}} />
                          </td>
                          <td>
                            <Dropdown value={b.city} onChange={v => updateBranch(b.id,'city',v)} options={KSA_CITIES} style={{width:110}} />
                          </td>
                          <td><input className="line-input" value={b.manager} onChange={e => updateBranch(b.id,'manager',e.target.value)} /></td>
                          <td>
                            <button className="row-action-btn" onClick={() => toggleBranchStatus(b.id)}>
                              <span className={`status-badge ${b.status.toLowerCase()}`}>{b.status}</span>
                            </button>
                          </td>
                          <td>
                            <button className="row-action-btn danger" onClick={() => deleteBranch(b.id)}>✕</button>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="branch-address-row">
                            <td colSpan={9}>
                              <div className="branch-address-panel">
                                <div className="branch-address-label">
                                  <i className="fa fa-map-marker-alt"></i> Address — {b.name || 'Branch'}
                                </div>
                                <div className="branch-address-grid">
                                  <div className="field-row">
                                    <div className="field-label">Building no.</div>
                                    <input className="line-input" value={b.buildingNo} onChange={e => updateBranch(b.id,'buildingNo',e.target.value)} placeholder="e.g. 8872" />
                                  </div>
                                  <div className="field-row">
                                    <div className="field-label">Additional no.</div>
                                    <input className="line-input" value={b.additionalNo} onChange={e => updateBranch(b.id,'additionalNo',e.target.value)} placeholder="e.g. 3454" />
                                  </div>
                                  <div className="field-row span-2">
                                    <div className="field-label">Street name</div>
                                    <input className="line-input" value={b.streetName} onChange={e => updateBranch(b.id,'streetName',e.target.value)} placeholder="e.g. King Fahd Road" />
                                  </div>
                                  <div className="field-row">
                                    <div className="field-label">District</div>
                                    <input className="line-input" value={b.district} onChange={e => updateBranch(b.id,'district',e.target.value)} placeholder="e.g. Al Olaya" />
                                  </div>
                                  <div className="field-row">
                                    <div className="field-label">City</div>
                                    <Dropdown value={b.city} onChange={v => updateBranch(b.id,'city',v)} options={KSA_CITIES} />
                                  </div>
                                  <div className="field-row">
                                    <div className="field-label">Postal code</div>
                                    <input className="line-input" value={b.postalCode} onChange={e => updateBranch(b.id,'postalCode',e.target.value)} placeholder="e.g. 12345" />
                                  </div>
                                  <div className="field-row">
                                    <div className="field-label">P.O. Box</div>
                                    <input className="line-input" value={b.poBox} onChange={e => updateBranch(b.id,'poBox',e.target.value)} placeholder="e.g. 12345" />
                                  </div>
                                  <div className="field-row">
                                    <div className="field-label">Phone</div>
                                    <input className="line-input" value={b.phone} onChange={e => updateBranch(b.id,'phone',e.target.value)} placeholder="+966 11 XXX XXXX" />
                                  </div>
                                  <div className="field-row">
                                    <div className="field-label">Email</div>
                                    <input className="line-input" value={b.email} onChange={e => updateBranch(b.id,'email',e.target.value)} placeholder="branch@company.com" />
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Card 7 — Statutory Documents */}
            <div className="minimal-card">
              <div className="section-heading">Statutory Documents</div>
              {DOC_TYPES.map(({ label, key }) => {
                const uploaded = statDocs.find(d => d.label === label);
                return (
                  <div key={key} style={{marginBottom: 12}}>
                    <div className="field-label">{label}</div>
                    {uploaded ? (
                      <div className="uploaded-file">
                        <span>📎 {uploaded.filename}</span>
                        <button onClick={() => removeDoc(label)}>✕ Remove</button>
                      </div>
                    ) : (
                      <label className="upload-box" style={{display:'block'}}>
                        <strong>Upload</strong>
                        <p>PDF, JPG, PNG — max 5 MB</p>
                        <input type="file" accept=".pdf,.jpg,.jpeg,.png" style={{display:'none'}} onChange={e => handleDocUpload(e, label)} />
                      </label>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Card 8 — ERP Defaults */}
            <div className="minimal-card">
              <div className="section-heading">ERP Defaults</div>
              <div className="field-group cols-1">
                <div className="field-row">
                  <label className="field-label">Default warehouse</label>
                  <input className="line-input" value={defaultWarehouse} onChange={e => setDefaultWarehouse(e.target.value)} placeholder="e.g. Main Warehouse" />
                </div>
                <div className="field-row">
                  <label className="field-label">Default cost centre</label>
                  <input className="line-input" value={defaultCostCenter} onChange={e => setDefaultCostCenter(e.target.value)} placeholder="e.g. CC-001" />
                </div>
                <div className="field-row">
                  <label className="field-label">Default payment terms</label>
                  <Dropdown value={defaultPaymentTerms} onChange={setDefaultPaymentTerms} options={['Cash on Delivery (COD)','Net 7','Net 15','Net 30','Net 45','Net 60','Net 90']} />
                </div>
                <div className="field-row">
                  <label className="field-label">Default VAT rate</label>
                  <Dropdown value={defaultVatRate} onChange={setDefaultVatRate} options={['15% (Standard)','0% (Zero-rated)','Exempt']} />
                </div>
                <div className="field-row">
                  <label className="field-label">Invoice approval</label>
                  <Dropdown value={invoiceApproval} onChange={setInvoiceApproval} options={['Auto','Manual','Manager']} />
                </div>
                <div className="field-row">
                  <label className="field-label">Purchase order approval</label>
                  <Dropdown value={poApproval} onChange={setPoApproval} options={['Auto','Manual','Manager']} />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ══════════════ TAB 3 ══════════════ */}
        <div className={`cp-tab-content${activeTab === 3 ? ' active' : ''}`}>
          <div className="cp-grid">

            {/* Card 9 — Branding & Logo */}
            <div className="minimal-card">
              <div className="section-heading">Branding & Logo</div>
              <div className="logo-box" style={{marginBottom: 20}}>
                <div className="logo-preview">
                  {logoUrl
                    ? <img src={logoUrl} alt="Company logo" />
                    : <span>No logo</span>
                  }
                </div>
                <div>
                  <label className="btn-ghost" style={{cursor:'pointer'}}>
                    Upload logo
                    <input type="file" accept="image/*" style={{display:'none'}} onChange={handleLogoUpload} />
                  </label>
                  <p style={{fontSize:11, color:'#9ca3af', marginTop:6}}>PNG or SVG, recommended 240×80 px</p>
                  {logoUrl && <button className="row-action-btn danger mt-16" onClick={() => setLogoUrl('')}>Remove logo</button>}
                </div>
              </div>
              <div className="field-group">
                <div className="field-row">
                  <label className="field-label">Primary colour</label>
                  <div style={{display:'flex', alignItems:'center', gap:8, borderBottom:'1px solid #d1d5db', paddingBottom:4}}>
                    <input type="color" value={primaryColor} onChange={e => setPrimaryColor(e.target.value)} style={{width:28, height:22, border:'none', background:'none', cursor:'pointer', padding:0}} />
                    <input className="line-input" value={primaryColor} onChange={e => setPrimaryColor(e.target.value)} style={{border:'none', borderBottom:'none', flex:1}} />
                  </div>
                </div>
                <div className="field-row">
                  <label className="field-label">Secondary colour</label>
                  <div style={{display:'flex', alignItems:'center', gap:8, borderBottom:'1px solid #d1d5db', paddingBottom:4}}>
                    <input type="color" value={secondaryColor} onChange={e => setSecondaryColor(e.target.value)} style={{width:28, height:22, border:'none', background:'none', cursor:'pointer', padding:0}} />
                    <input className="line-input" value={secondaryColor} onChange={e => setSecondaryColor(e.target.value)} style={{border:'none', borderBottom:'none', flex:1}} />
                  </div>
                </div>
                <div className="field-row span-2">
                  <label className="field-label">Document footer (EN)</label>
                  <textarea className="line-textarea" value={footerText} onChange={e => setFooterText(e.target.value)} placeholder="e.g. Thank you for your business" rows={2} />
                </div>
                <div className="field-row span-2">
                  <label className="field-label">Document footer (AR)</label>
                  <textarea className="line-textarea" dir="rtl" value={footerTextAr} onChange={e => setFooterTextAr(e.target.value)} placeholder="شكراً لتعاملكم معنا" rows={2} />
                </div>
                <div className="field-row span-2">
                  <label className="field-label">Watermark text (draft documents)</label>
                  <input className="line-input" value={watermark} onChange={e => setWatermark(e.target.value)} placeholder="e.g. DRAFT" />
                </div>
              </div>
            </div>

            {/* Card 10 — Document Prefixes */}
            <div className="minimal-card">
              <div className="section-heading">Document Prefixes</div>
              <div className="field-group">
                {[
                  ['Sales Invoice', prefixInvoice, setPrefixInvoice],
                  ['Quotation', prefixQuote, setPrefixQuote],
                  ['Purchase Order', prefixPO, setPrefixPO],
                  ['Receipt Voucher', prefixReceipt, setPrefixReceipt],
                  ['Credit Note', prefixCN, setPrefixCN],
                  ['Debit Note', prefixDN, setPrefixDN],
                ].map(([label, val, setter]) => (
                  <div key={label as string} className="field-row">
                    <label className="field-label">{label as string}</label>
                    <input className="line-input" value={val as string} onChange={e => (setter as React.Dispatch<React.SetStateAction<string>>)(e.target.value)} placeholder="e.g. INV" maxLength={6} />
                  </div>
                ))}
              </div>
              <div className="text-muted mt-16">Preview: {prefixInvoice}-001, {prefixQuote}-001, {prefixPO}-001</div>
            </div>

            {/* Card 11 — Terms & Conditions */}
            <div className="minimal-card span-2">
              <div className="section-heading">Terms &amp; Conditions</div>
              <div className="field-row">
                <label className="field-label">Custom terms (additional clauses)</label>
                <textarea className="line-textarea" value={customTerms} onChange={e => setCustomTerms(e.target.value)} placeholder="Enter any additional terms and conditions…" rows={4} />
              </div>
            </div>

            {/* Card 12 — Approval & Sign-off */}
            <div className="minimal-card span-2">
              <div className="section-heading">Approval & Sign-off</div>
              <div className="field-group">
                <div className="field-row">
                  <label className="field-label">Approver 1 — name</label>
                  <input className="line-input" value={approver1Name} onChange={e => setApprover1Name(e.target.value)} placeholder="e.g. Salem Al-Bar" />
                </div>
                <div className="field-row">
                  <label className="field-label">Approver 1 — title</label>
                  <input className="line-input" value={approver1Title} onChange={e => setApprover1Title(e.target.value)} placeholder="e.g. General Manager" />
                </div>
                <div className="field-row">
                  <label className="field-label">Approver 2 — name</label>
                  <input className="line-input" value={approver2Name} onChange={e => setApprover2Name(e.target.value)} placeholder="e.g. Radha Krishnan" />
                </div>
                <div className="field-row">
                  <label className="field-label">Approver 2 — title</label>
                  <input className="line-input" value={approver2Title} onChange={e => setApprover2Title(e.target.value)} placeholder="e.g. Sales Manager" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

        {/* ══════════════ TAB 4 — TEAM & ORG CHART ══════════════ */}
        <div className={`cp-tab-content${activeTab === 4 ? ' active' : ''}`}>

          {/* Toolbar */}
          <div className="org-toolbar">
            <div className="org-search-wrap">
              <i className="fa-solid fa-magnifying-glass org-search-icon" />
              <input
                className="org-search"
                placeholder="Search employees…"
                value={empSearch}
                onChange={e => setEmpSearch(e.target.value)}
              />
            </div>
            <select className="org-dept-filter" value={empDeptFilter} onChange={e => setEmpDeptFilter(e.target.value)}>
              <option value="All">All Departments</option>
              {DEPARTMENTS.map(d => <option key={d}>{d}</option>)}
            </select>
            <div className="org-view-toggle">
              <button className={`org-view-btn${orgView==='list'?' active':''}`} onClick={() => setOrgView('list')}>
                <i className="fa-solid fa-list" /> List
              </button>
              <button className={`org-view-btn${orgView==='chart'?' active':''}`} onClick={() => setOrgView('chart')}>
                <i className="fa-solid fa-sitemap" /> Org Chart
              </button>
            </div>
            <div style={{display:'flex',alignItems:'center',gap:'8px'}}>
              <button className="btn-secondary" onClick={() => navigate('/orgchart')} style={{display:'flex',alignItems:'center',gap:'6px'}}>
                <i className="fa-solid fa-sitemap" style={{fontSize:'12px'}} />View Full Chart →
              </button>
              <button className="btn-primary" onClick={openNewEmp}>
                <i className="fa-solid fa-plus" style={{marginRight:6}} />Add Employee
              </button>
            </div>
          </div>

          {/* LIST VIEW */}
          {orgView === 'list' && (
            <div className="minimal-card" style={{marginTop:0}}>
              <table className="org-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Designation</th>
                    <th>Department</th>
                    <th>Reports To</th>
                    <th>Contact</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {employees
                    .filter(e => {
                      const q = empSearch.toLowerCase();
                      const matchSearch = !q || e.nameEn.toLowerCase().includes(q) || e.nameAr.includes(q) || e.designation.toLowerCase().includes(q);
                      const matchDept = empDeptFilter === 'All' || e.department === empDeptFilter;
                      return matchSearch && matchDept;
                    })
                    .map(e => {
                      const manager = employees.find(m => m.id === e.reportsTo);
                      return (
                        <tr key={e.id} className={e.active ? '' : 'org-row-inactive'}>
                          <td>
                            <div className="org-name-cell">
                              <div className="org-avatar">{e.nameEn.charAt(0)}</div>
                              <div>
                                <div className="org-name-en">{e.nameEn}</div>
                                <div className="org-name-ar">{e.nameAr}</div>
                              </div>
                            </div>
                          </td>
                          <td>
                            <div className="org-desig-en">{e.designation}</div>
                            <div className="org-desig-ar">{e.designationAr}</div>
                          </td>
                          <td><span className="org-dept-badge">{e.department || '—'}</span></td>
                          <td>{manager ? manager.nameEn : <span style={{color:'#9ca3af'}}>—</span>}</td>
                          <td>
                            <div style={{fontSize:12, color:'#6b7280'}}>{e.phone}</div>
                            <div style={{fontSize:12, color:'#6b7280'}}>{e.email}</div>
                          </td>
                          <td>
                            <button
                              className={`org-status-pill ${e.active ? 'active' : 'inactive'}`}
                              onClick={() => toggleEmpActive(e.id)}
                            >{e.active ? 'Active' : 'Inactive'}</button>
                          </td>
                          <td>
                            <div style={{display:'flex', gap:6}}>
                              <button className="row-action-btn" onClick={() => openEditEmp(e)}>
                                <i className="fa-solid fa-pen" />
                              </button>
                              <button className="row-action-btn danger" onClick={() => deleteEmp(e.id)}>
                                <i className="fa-solid fa-trash" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  {employees.length === 0 && (
                    <tr><td colSpan={7} style={{textAlign:'center', padding:'40px 0', color:'#9ca3af'}}>No employees yet — click Add Employee</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* ORG CHART VIEW */}
          {orgView === 'chart' && (
            <div className="minimal-card org-chart-wrap">
              <OrgChart employees={employees} />
            </div>
          )}

          {/* Employee Drawer */}
          {empDrawerOpen && (
            <>
              <div className="cp-drawer-backdrop" onClick={() => setEmpDrawerOpen(false)} />
              <div className="cp-drawer">
                <div className="cp-drawer-header">
                  <span className="cp-drawer-title">{empEditing ? 'Edit Employee' : 'Add Employee'}</span>
                  <button className="cp-drawer-close" onClick={() => setEmpDrawerOpen(false)}>×</button>
                </div>
                <div className="cp-drawer-body">
                  <div className="cp-drawer-section">Personal</div>
                  <div className="field-group">
                    <div className="field-row">
                      <label className="field-label">Name (EN) *</label>
                      <input className="line-input" value={empForm.nameEn} onChange={e => setEmpForm(f=>({...f, nameEn:e.target.value}))} placeholder="Full name" />
                    </div>
                    <div className="field-row">
                      <label className="field-label">Name (AR)</label>
                      <input className="line-input" dir="rtl" value={empForm.nameAr} onChange={e => setEmpForm(f=>({...f, nameAr:e.target.value}))} placeholder="الاسم بالعربية" />
                    </div>
                    <div className="field-row">
                      <label className="field-label">Designation (EN)</label>
                      <input className="line-input" value={empForm.designation} onChange={e => setEmpForm(f=>({...f, designation:e.target.value}))} placeholder="e.g. Sales Manager" />
                    </div>
                    <div className="field-row">
                      <label className="field-label">Designation (AR)</label>
                      <input className="line-input" dir="rtl" value={empForm.designationAr} onChange={e => setEmpForm(f=>({...f, designationAr:e.target.value}))} placeholder="المسمى الوظيفي" />
                    </div>
                  </div>
                  <div className="cp-drawer-section">Organisation</div>
                  <div className="field-group">
                    <div className="field-row">
                      <label className="field-label">Department</label>
                      <Dropdown options={DEPARTMENTS} value={empForm.department} onChange={v => setEmpForm(f=>({...f, department:v}))} placeholder="Select department" />
                    </div>
                    <div className="field-row">
                      <label className="field-label">Reports To</label>
                      <Dropdown
                        options={employees.filter(e => e.id !== empForm.id).map(e => e.nameEn)}
                        value={employees.find(e => e.id === empForm.reportsTo)?.nameEn || ''}
                        onChange={v => {
                          const found = employees.find(e => e.nameEn === v);
                          setEmpForm(f=>({...f, reportsTo: found ? found.id : ''}));
                        }}
                        placeholder="None (top level)"
                      />
                    </div>
                  </div>
                  <div className="cp-drawer-section">Contact</div>
                  <div className="field-group">
                    <div className="field-row">
                      <label className="field-label">Phone</label>
                      <input className="line-input" value={empForm.phone} onChange={e => setEmpForm(f=>({...f, phone:e.target.value}))} placeholder="+966 xx xxx xxxx" />
                    </div>
                    <div className="field-row">
                      <label className="field-label">Email</label>
                      <input className="line-input" value={empForm.email} onChange={e => setEmpForm(f=>({...f, email:e.target.value}))} placeholder="name@company.sa" />
                    </div>
                    <div className="field-row">
                      <label className="field-label">Active</label>
                      <label className="si-toggle">
                        <input type="checkbox" checked={empForm.active} onChange={e => setEmpForm(f=>({...f, active:e.target.checked}))} />
                        <span className="si-toggle-slider" />
                      </label>
                    </div>
                  </div>
                </div>
                <div className="cp-drawer-footer">
                  <button className="btn-ghost" onClick={() => setEmpDrawerOpen(false)}>Cancel</button>
                  <button className="btn-primary" onClick={saveEmp}>
                    {empEditing ? 'Save Changes' : 'Add Employee'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* ══════════════ TAB 5 — WAREHOUSES ══════════════ */}
        <div className={`cp-tab-content${activeTab === 5 ? ' active' : ''}`}>
          <div className="cp-wh-toolbar">
            <div className="cp-wh-search-wrap">
              <i className="fa-solid fa-magnifying-glass cp-wh-search-icon" />
              <input
                className="cp-wh-search"
                placeholder="Search warehouses…"
                value={whSearch}
                onChange={e => setWhSearch(e.target.value)}
              />
            </div>
            <button className="btn-primary" onClick={openNewWh}>
              <i className="fa-solid fa-plus" style={{ marginRight: 7 }} />Add Warehouse
            </button>
          </div>

          <div className="cp-wh-grid">
            {warehouses
              .filter(w => {
                const q = whSearch.toLowerCase();
                return !q || w.nameEn.toLowerCase().includes(q) || w.code.toLowerCase().includes(q) || w.city.toLowerCase().includes(q);
              })
              .map(w => (
                <div key={w.id} className={`cp-wh-card${w.active ? '' : ' cp-wh-card-inactive'}`}>
                  <div className="cp-wh-card-top">
                    <div className="cp-wh-card-icon"><i className="fa-solid fa-warehouse" /></div>
                    <div className="cp-wh-card-meta">
                      <div className="cp-wh-card-code">{w.code || '—'}</div>
                      <div className={`cp-wh-card-status ${w.active ? 'active' : 'inactive'}`}>{w.active ? 'Active' : 'Inactive'}</div>
                    </div>
                    <div className="cp-wh-card-actions">
                      <button className="cp-wh-action-btn" onClick={() => openEditWh(w)} title="Edit"><i className="fa-solid fa-pen" /></button>
                      <button className="cp-wh-action-btn danger" onClick={() => deleteWh(w.id)} title="Delete"><i className="fa-solid fa-trash" /></button>
                    </div>
                  </div>

                  <div className="cp-wh-card-name">{w.nameEn}</div>
                  <div className="cp-wh-card-type">{w.warehouseType || '—'}</div>

                  <div className="cp-wh-card-details">
                    <div className="cp-wh-detail-row">
                      <i className="fa-solid fa-code-branch cp-wh-detail-icon" />
                      <span>{whBranchLabel(w.branchId)}</span>
                    </div>
                    <div className="cp-wh-detail-row">
                      <i className="fa-solid fa-location-dot cp-wh-detail-icon" />
                      <span>{w.city}{w.address ? ` · ${w.address}` : ''}</span>
                    </div>
                    {w.keeper && (
                      <div className="cp-wh-detail-row">
                        <i className="fa-solid fa-user cp-wh-detail-icon" />
                        <span>{w.keeper}</span>
                      </div>
                    )}
                    {w.phone && (
                      <div className="cp-wh-detail-row">
                        <i className="fa-solid fa-phone cp-wh-detail-icon" />
                        <span>{w.phone}</span>
                      </div>
                    )}
                  </div>

                  <button className={`cp-wh-toggle-btn ${w.active ? 'active' : 'inactive'}`} onClick={() => toggleWhActive(w.id)}>
                    {w.active ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              ))}

            {warehouses.filter(w => {
              const q = whSearch.toLowerCase();
              return !q || w.nameEn.toLowerCase().includes(q) || w.code.toLowerCase().includes(q) || w.city.toLowerCase().includes(q);
            }).length === 0 && (
              <div className="cp-wh-empty">
                <i className="fa-solid fa-warehouse" style={{ fontSize: 32, color: '#d1d5db', marginBottom: 12 }} />
                <div>No warehouses found</div>
                <button className="btn-primary" style={{ marginTop: 12 }} onClick={openNewWh}>Add First Warehouse</button>
              </div>
            )}
          </div>

          {/* Warehouse Drawer */}
          {whDrawerOpen && (
            <>
              <div className="cp-drawer-backdrop" onClick={() => setWhDrawerOpen(false)} />
              <div className="cp-drawer">
                <div className="cp-drawer-header">
                  <span className="cp-drawer-title">{whEditing ? 'Edit Warehouse' : 'Add Warehouse'}</span>
                  <button className="cp-drawer-close" onClick={() => setWhDrawerOpen(false)}>×</button>
                </div>
                <div className="cp-drawer-body">
                  <div className="cp-drawer-section">Identity</div>
                  <div className="field-group">
                    <div className="field-row">
                      <label className="field-label">Code</label>
                      <input className="line-input" value={whForm.code} onChange={e => setWhForm(f => ({ ...f, code: e.target.value }))} placeholder="e.g. WH-RUH" />
                    </div>
                    <div className="field-row">
                      <label className="field-label">Name *</label>
                      <input className="line-input" value={whForm.nameEn} onChange={e => setWhForm(f => ({ ...f, nameEn: e.target.value }))} placeholder="Warehouse name" />
                    </div>
                    <div className="field-row">
                      <label className="field-label">Type</label>
                      <Dropdown options={WH_TYPES} value={whForm.warehouseType} onChange={v => setWhForm(f => ({ ...f, warehouseType: v }))} placeholder="Select type" />
                    </div>
                  </div>

                  <div className="cp-drawer-section">Branch Link</div>
                  <div className="field-group">
                    <div className="field-row">
                      <label className="field-label">Linked Branch</label>
                      <Dropdown
                        options={branches.map(b => b.name)}
                        value={branches.find(b => b.id === whForm.branchId)?.name || ''}
                        onChange={v => {
                          const found = branches.find(b => b.name === v);
                          setWhForm(f => ({ ...f, branchId: found ? found.id : '', city: found ? found.city : f.city }));
                        }}
                        placeholder="Select branch"
                      />
                      {branches.length <= 1 && (
                        <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 4 }}>Add more branches in the Banking &amp; Branches tab</div>
                      )}
                    </div>
                  </div>

                  <div className="cp-drawer-section">Location</div>
                  <div className="field-group">
                    <div className="field-row">
                      <label className="field-label">City</label>
                      <input className="line-input" value={whForm.city} onChange={e => setWhForm(f => ({ ...f, city: e.target.value }))} placeholder="City" />
                    </div>
                    <div className="field-row">
                      <label className="field-label">Address</label>
                      <input className="line-input" value={whForm.address} onChange={e => setWhForm(f => ({ ...f, address: e.target.value }))} placeholder="Street / area" />
                    </div>
                  </div>

                  <div className="cp-drawer-section">Operations</div>
                  <div className="field-group">
                    <div className="field-row">
                      <label className="field-label">Warehouse Keeper</label>
                      <input className="line-input" value={whForm.keeper} onChange={e => setWhForm(f => ({ ...f, keeper: e.target.value }))} placeholder="Responsible person" />
                    </div>
                    <div className="field-row">
                      <label className="field-label">Phone</label>
                      <input className="line-input" value={whForm.phone} onChange={e => setWhForm(f => ({ ...f, phone: e.target.value }))} placeholder="+966 xx xxx xxxx" />
                    </div>
                    <div className="field-row">
                      <label className="field-label">Active</label>
                      <label className="si-toggle">
                        <input type="checkbox" checked={whForm.active} onChange={e => setWhForm(f => ({ ...f, active: e.target.checked }))} />
                        <span className="si-toggle-slider" />
                      </label>
                    </div>
                  </div>
                </div>
                <div className="cp-drawer-footer">
                  <button className="btn-ghost" onClick={() => setWhDrawerOpen(false)}>Cancel</button>
                  <button className="btn-primary" onClick={saveWh}>{whEditing ? 'Save Changes' : 'Add Warehouse'}</button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* ══════════════ TAB 6 — APPROVALS ══════════════ */}
        <div className={`cp-tab-content${activeTab === 6 ? ' active' : ''}`}>
          {(() => {
            const activeEmployeeNames = employees.filter(e => e.active).map(e => e.nameEn);
            const approverPool = [apprPool1, apprPool2, apprPool3].filter(Boolean);
            const assignmentRows: { key: string; label: string; value: string; onChange: (v: string) => void }[] = [
              { key: 'so', label: 'Sales Order', value: assignSalesOrder, onChange: setAssignSalesOrder },
              { key: 'si', label: 'Sales Invoice', value: assignSalesInvoice, onChange: setAssignSalesInvoice },
              { key: 'cn', label: 'Credit Note', value: assignCreditNote, onChange: setAssignCreditNote },
              { key: 'po', label: 'Purchase Order', value: assignPurchaseOrder, onChange: setAssignPurchaseOrder },
              { key: 'grn', label: 'GRN', value: assignGRN, onChange: setAssignGRN },
              { key: 'pi', label: 'Purchase Invoice', value: assignPurchaseInvoice, onChange: setAssignPurchaseInvoice },
              { key: 'cl', label: 'Credit Limit Override', value: assignCreditLimit, onChange: setAssignCreditLimit },
            ];
            return (
              <div className="cp-grid">
                <div className="minimal-card" style={{ gridColumn: '1 / -1' }}>
                  <div className="section-heading">Approvers</div>
                  <p style={{ fontSize: 12.5, color: '#6b7280', margin: '0 0 16px' }}>
                    Pick up to 3 people from Team &amp; Org Chart who are allowed to approve documents, then assign one of them to each document type below.
                  </p>
                  <div className="field-group cols-3">
                    <div className="field-row">
                      <label className="field-label">Approver 1</label>
                      <Dropdown options={activeEmployeeNames} value={apprPool1} onChange={setApprPool1} placeholder={activeEmployeeNames.length ? 'Select team member' : 'Add people in Team & Org Chart first'} />
                    </div>
                    <div className="field-row">
                      <label className="field-label">Approver 2</label>
                      <Dropdown options={activeEmployeeNames} value={apprPool2} onChange={setApprPool2} placeholder={activeEmployeeNames.length ? 'Select team member' : 'Add people in Team & Org Chart first'} />
                    </div>
                    <div className="field-row">
                      <label className="field-label">Approver 3</label>
                      <Dropdown options={activeEmployeeNames} value={apprPool3} onChange={setApprPool3} placeholder={activeEmployeeNames.length ? 'Select team member' : 'Add people in Team & Org Chart first'} />
                    </div>
                  </div>
                </div>

                <div className="minimal-card" style={{ gridColumn: '1 / -1' }}>
                  <div className="section-heading">Assign by document type</div>
                  <div className="field-group cols-2">
                    {assignmentRows.map(row => (
                      <div className="field-row" key={row.key}>
                        <label className="field-label">{row.label}</label>
                        <Dropdown
                          options={approverPool}
                          value={row.value}
                          onChange={row.onChange}
                          placeholder={approverPool.length ? 'Select approver' : 'Set the 3 approvers above first'}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })()}
        </div>

      {/* ── Toast ── */}
      <div className={`cp-toast${showToastFlag ? ' show' : ''}`}>{toast}</div>

      {/* ── A4 Preview Modal ── */}
      {showA4 && (
        <div className="cp-modal-overlay" onClick={e => e.target === e.currentTarget && setShowA4(false)}>
          <div className="cp-modal cp-modal-print">
            {/* toolbar */}
            <div className="a4-toolbar">
              <button className="a4-tool-btn" onClick={() => window.print()}><i className="fas fa-print"/> Print</button>
              <button className="cp-modal-close" onClick={() => setShowA4(false)}>×</button>
            </div>

            {/* A4 sheet */}
            <div className="a4-sheet">

              {/* HEADER: logo left, bilingual name right */}
              <div className="a4-hdr">
                <div className="a4-hdr-names">
                  <div className="a4-hdr-en">{companyNameEn || 'Company Name'}</div>
                  {companyNameAr && <div className="a4-hdr-sep">|</div>}
                  {companyNameAr && <div className="a4-hdr-ar">{companyNameAr}</div>}
                </div>
                <div className="a4-hdr-right">
                  {logoUrl
                    ? <img src={logoUrl} alt="Logo" className="a4-logo-img"/>
                    : <div className="a4-logo-placeholder">{(companyNameEn||'?')[0]}</div>
                  }
                </div>
              </div>

              {/* reg numbers row */}
              <div className="a4-reg-row">
                {vatNumber && <span className="a4-pill">VAT {vatNumber}</span>}
                {crNumber  && <span className="a4-pill">CR {crNumber}</span>}
                {unifiedNumber && <span className="a4-pill">Unified {unifiedNumber}</span>}
              </div>

              <div className="a4-rule"/>

              {/* ADDRESS & CONTACT */}
              <div className="a4-sec">
                <div className="a4-sec-title"><i className="fas fa-map-marker-alt"/> Address &amp; contact</div>
                <div className="a4-grid3">
                  {buildingNo  && <div className="a4-field"><label>Building no.</label><span>{buildingNo}</span></div>}
                  {additionalNo && <div className="a4-field"><label>Additional no.</label><span>{additionalNo}</span></div>}
                  {street      && <div className="a4-field"><label>Street name</label><span>{street}</span></div>}
                  {district    && <div className="a4-field"><label>District</label><span>{district}</span></div>}
                  {city        && <div className="a4-field"><label>City</label><span>{city}</span></div>}
                  {postalCode  && <div className="a4-field"><label>Postal code</label><span>{postalCode}</span></div>}
                  {poBox       && <div className="a4-field"><label>P.O. Box</label><span>{poBox}</span></div>}
                  {phone       && <div className="a4-field"><label>Phone</label><span>{phone}</span></div>}
                  {phone2      && <div className="a4-field"><label>Phone 2</label><span>{phone2}</span></div>}
                  {fax         && <div className="a4-field"><label>Fax</label><span>{fax}</span></div>}
                  {email       && <div className="a4-field"><label>Email</label><span>{email}</span></div>}
                  {website     && <div className="a4-field"><label>Website</label><span>{website}</span></div>}
                </div>
              </div>

              {/* BANKING */}
              {banks.length > 0 && <>
                <div className="a4-rule"/>
                <div className="a4-sec">
                  <div className="a4-sec-title"><i className="fas fa-university"/> Banking</div>
                  {banks.map(b => (
                    <div key={b.id} className="a4-bank-row">
                      {b.name && <div className="a4-field"><label>Bank</label><span>{b.name}</span></div>}
                      {b.iban && <div className="a4-field"><label>IBAN</label><span style={{fontFamily:'monospace',fontSize:11}}>{b.iban}</span></div>}
                      {b.swift && <div className="a4-field"><label>SWIFT</label><span>{b.swift}</span></div>}
                      {b.currency && <div className="a4-field"><label>Currency</label><span>{b.currency}</span></div>}
                    </div>
                  ))}
                </div>
              </>}

              {/* BRANCHES */}
              {branches.length > 0 && <>
                <div className="a4-rule"/>
                <div className="a4-sec">
                  <div className="a4-sec-title"><i className="fas fa-building"/> Branches</div>
                  <div className="a4-grid3">
                    {branches.map(b => (
                      <div key={b.id} className="a4-field">
                        <label>{b.code} — {b.name}</label>
                        <span>{[b.city, b.costCenter].filter(Boolean).join(' · ') || '—'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </>}

              {/* ZATCA */}
              {(zatcaTaxpayerName || zatcaPhase) && <>
                <div className="a4-rule"/>
                <div className="a4-sec">
                  <div className="a4-sec-title"><i className="fas fa-certificate"/> ZATCA compliance</div>
                  <div className="a4-grid3">
                    {zatcaTaxpayerName && <div className="a4-field"><label>Taxpayer name</label><span>{zatcaTaxpayerName}</span></div>}
                    {zatcaPhase && <div className="a4-field"><label>Phase</label><span className="a4-zatca-badge">{zatcaPhase}</span></div>}
                  </div>
                </div>
              </>}

              {/* TERMS */}
              {customTerms && <>
                <div className="a4-rule"/>
                <div className="a4-sec">
                  <div className="a4-sec-title"><i className="fas fa-file-alt"/> Terms &amp; conditions</div>
                  <p style={{fontSize:11, margin:'4px 0', lineHeight:1.6}}>{customTerms}</p>
                </div>
              </>}

              {/* SIGNATORIES */}
              {(approver1Name || approver2Name) && <>
                <div className="a4-rule"/>
                <div className="a4-sec">
                  <div className="a4-sec-title"><i className="fas fa-pen-nib"/> Authorised signatories</div>
                  <div className="a4-sig-row">
                    {approver1Name && (
                      <div className="a4-sig-block">
                        <div className="a4-sig-space"/>
                        <div className="a4-sig-line">
                          <div className="a4-sig-name">{approver1Name}</div>
                          <div className="a4-sig-title">{approver1Title}</div>
                        </div>
                      </div>
                    )}
                    {approver2Name && (
                      <div className="a4-sig-block">
                        <div className="a4-sig-space"/>
                        <div className="a4-sig-line">
                          <div className="a4-sig-name">{approver2Name}</div>
                          <div className="a4-sig-title">{approver2Title}</div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </>}

              {/* PAGE FOOTER */}
              <div className="a4-footer">
                <span>Generated {new Date().toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'})} · Soudal ERP</span>
                <span>Page 1 of 1</span>
              </div>

            </div>{/* /a4-sheet */}
          </div>
        </div>
      )}
    </div>
  );
}
