import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { ManagedDropdown } from '../components/ManagedDropdown';
import './businessMasters.css';

type Nature = 'Assets' | 'Liabilities' | 'Income' | 'Expenses';
type DrCr = 'Dr' | 'Cr';
type Tab = 'ledger' | 'stock';

interface GroupLite {
  id: string;
  nameEn: string;
  nature: Nature;
}

interface LedgerAddress {
  id?: string;
  type: string;
  siteName: string;
  street: string;
  city: string;
  contact: string;
  email: string;
  isDefault: boolean;
}

interface LedgerFull {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  groupId: string;
  openingBalance: number;
  drcr: DrCr;
  category: string;
  taxClass: string;
  vatRate: number;
  billByBill: boolean;
  trackCostCenter: boolean;
  active: boolean;
  vatNo: string;
  crNo: string;
  u700: string;
  spl: string;
  paymentTerms: string;
  creditLimit: number;
  creditDays: number;
  currency: string;
  bankName: string;
  iban: string;
  accountOwner: string;
  // Supplier-only (shown when the group is Sundry Creditors)
  supplierType: string;
  buildingNo: string;
  streetName: string;
  district: string;
  city: string;
  postalCode: string;
  additionalNo: string;
  vatVerifiedOn: string;
  saberSupplierId: string;
  certificationBody: string;
  country: string;
  incoterms: string;
  portOfLoading: string;
  portOfDischarge: string;
  shippingMode: string;
  leadTimeDays: number;
  clearingAgent: string;
  swiftBic: string;
  bankAddress: string;
  beneficiaryAddress: string;
  crExpiry: string;
  vatCertExpiry: string;
  supplierStatus: string;
  statusReason: string;
  defaultPurchaseLedger: string;
  defaultCostCenter: string;
  supplierNotes: string;
  addresses: LedgerAddress[];
}

interface LedgerRow {
  id: string;
  code: string;
  name_en: string;
  name_ar: string | null;
  group_id: string | null;
  opening_balance: number;
  drcr: string;
  category: string | null;
  tax: string | null;
  vat_rate: number;
  bill_by_bill: boolean;
  track_cost_center: boolean;
  active: boolean;
  vat_no: string | null;
  cr_no: string | null;
  u700: string | null;
  spl: string | null;
  payment_terms: string | null;
  credit_limit: number;
  credit_days: number;
  currency: string;
  bank_name: string | null;
  iban: string | null;
  account_owner: string | null;
  country: string | null;
  incoterms: string | null;
  port_of_loading: string | null;
  port_of_discharge: string | null;
  shipping_mode: string | null;
  lead_time_days: number | null;
  clearing_agent: string | null;
  swift_bic: string | null;
  bank_address: string | null;
  beneficiary_address: string | null;
  cr_expiry: string | null;
  vat_cert_expiry: string | null;
  supplier_status: string | null;
  status_reason: string | null;
  default_purchase_ledger: string | null;
  default_cost_center: string | null;
  supplier_notes: string | null;
  supplier_type: string | null;
  building_no: string | null;
  street_name: string | null;
  district: string | null;
  city: string | null;
  postal_code: string | null;
  additional_no: string | null;
  vat_verified_on: string | null;
  saber_supplier_id: string | null;
  certification_body: string | null;
}

interface AddressRow {
  id: string;
  ledger_id: string;
  type: string;
  site_name: string | null;
  street: string | null;
  city: string | null;
  contact: string | null;
  email: string | null;
  is_default: boolean;
}

function rowToLedger(r: LedgerRow, addresses: LedgerAddress[]): LedgerFull {
  return {
    id: r.id,
    code: r.code,
    nameEn: r.name_en,
    nameAr: r.name_ar || '',
    groupId: r.group_id || '',
    openingBalance: Number(r.opening_balance) || 0,
    drcr: (r.drcr as DrCr) || 'Dr',
    category: r.category || '',
    taxClass: r.tax || 'Not Applicable',
    vatRate: Number(r.vat_rate ?? 15),
    billByBill: Boolean(r.bill_by_bill),
    trackCostCenter: Boolean(r.track_cost_center),
    active: r.active !== false,
    vatNo: r.vat_no || '',
    crNo: r.cr_no || '',
    u700: r.u700 || '',
    spl: r.spl || '',
    paymentTerms: r.payment_terms || 'Net 30 Days',
    creditLimit: Number(r.credit_limit) || 0,
    creditDays: Number(r.credit_days) || 30,
    currency: r.currency || 'SAR',
    bankName: r.bank_name || '',
    iban: r.iban || '',
    accountOwner: r.account_owner || '',
    supplierType: r.supplier_type || (r.currency && r.currency !== 'SAR' ? 'Import' : 'Local'),
    buildingNo: r.building_no || '',
    streetName: r.street_name || '',
    district: r.district || '',
    city: r.city || '',
    postalCode: r.postal_code || '',
    additionalNo: r.additional_no || '',
    vatVerifiedOn: r.vat_verified_on || '',
    saberSupplierId: r.saber_supplier_id || '',
    certificationBody: r.certification_body || '',
    country: r.country || '',
    incoterms: r.incoterms || '',
    portOfLoading: r.port_of_loading || '',
    portOfDischarge: r.port_of_discharge || '',
    shippingMode: r.shipping_mode || '',
    leadTimeDays: Number(r.lead_time_days) || 0,
    clearingAgent: r.clearing_agent || '',
    swiftBic: r.swift_bic || '',
    bankAddress: r.bank_address || '',
    beneficiaryAddress: r.beneficiary_address || '',
    crExpiry: r.cr_expiry || '',
    vatCertExpiry: r.vat_cert_expiry || '',
    supplierStatus: r.supplier_status || 'Approved',
    statusReason: r.status_reason || '',
    defaultPurchaseLedger: r.default_purchase_ledger || '',
    defaultCostCenter: r.default_cost_center || '',
    supplierNotes: r.supplier_notes || '',
    addresses: addresses.length
      ? addresses
      : [{ type: 'Head Office', siteName: 'Main Address', street: '', city: '', contact: '', email: '', isDefault: true }],
  };
}

function addressRowToAddress(r: AddressRow): LedgerAddress {
  return {
    id: r.id,
    type: r.type,
    siteName: r.site_name || '',
    street: r.street || '',
    city: r.city || '',
    contact: r.contact || '',
    email: r.email || '',
    isDefault: r.is_default,
  };
}

function fmt(n: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function blankForm(code: string, defaultGroupId: string): LedgerFull {
  return {
    id: '',
    code,
    nameEn: '',
    nameAr: '',
    groupId: defaultGroupId,
    openingBalance: 0,
    drcr: 'Dr',
    category: '',
    taxClass: 'Not Applicable',
    vatRate: 15,
    billByBill: true,
    trackCostCenter: false,
    active: true,
    vatNo: '',
    crNo: '',
    u700: '',
    spl: '',
    paymentTerms: 'Net 30 Days',
    creditLimit: 0,
    creditDays: 30,
    currency: 'SAR',
    bankName: '',
    iban: '',
    accountOwner: '',
    supplierType: 'Local',
    buildingNo: '', streetName: '', district: '', city: '', postalCode: '', additionalNo: '',
    vatVerifiedOn: '', saberSupplierId: '', certificationBody: '',
    country: '',
    incoterms: '',
    portOfLoading: '',
    portOfDischarge: '',
    shippingMode: '',
    leadTimeDays: 0,
    clearingAgent: '',
    swiftBic: '',
    bankAddress: '',
    beneficiaryAddress: '',
    crExpiry: '',
    vatCertExpiry: '',
    supplierStatus: 'Approved',
    statusReason: '',
    defaultPurchaseLedger: '',
    defaultCostCenter: '',
    supplierNotes: '',
    addresses: [
      { type: 'Head Office', siteName: '', street: '', city: '', contact: '', email: '', isDefault: true },
      { type: 'Delivery', siteName: '', street: '', city: '', contact: '', email: '', isDefault: false },
    ],
  };
}

interface LedgerMasterTabProps {
  companyId: string;
}

function LedgerMasterTab({ companyId }: LedgerMasterTabProps) {
  const [groups, setGroups] = useState<GroupLite[]>([]);
  const [ledgers, setLedgers] = useState<LedgerFull[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<LedgerFull>(blankForm('', ''));
  const [badge, setBadge] = useState<{ text: string; saved: boolean }>({ text: 'New Ledger', saved: false });
  const [audit, setAudit] = useState('Ready · TallyPrime Ledger Master');
  const [modalOpen, setModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('general');
  type Attachment = { id: string; kind: string | null; file_name: string; storage_path: string; expires_on: string | null; uploaded_at: string };
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachBusy, setAttachBusy] = useState(false);
  const [attachError, setAttachError] = useState('');
  const [attachKind, setAttachKind] = useState('Trade Licence');
  const [attachExpiry, setAttachExpiry] = useState('');

  const [search, setSearch] = useState('');
  const [filterGroup, setFilterGroup] = useState('All');
  const [filterNature, setFilterNature] = useState<'All' | Nature>('All');

  const [groupQuickOpen, setGroupQuickOpen] = useState(false);
  const [groupQuickEditId, setGroupQuickEditId] = useState<string | null>(null);
  const [groupQuickForm, setGroupQuickForm] = useState({ code: '', nameEn: '', nameAr: '', parentName: 'Primary', nature: 'Assets' as Nature });

  async function fetchGroups(): Promise<GroupLite[]> {
    if (!supabase) return [];
    const { data: groupRows } = await supabase
      .from('account_groups')
      .select('id, name_en, nature')
      .eq('company_id', companyId)
      .order('code');
    return (groupRows || []).map((g: { id: string; name_en: string; nature: string }) => ({
      id: g.id,
      nameEn: g.name_en,
      nature: g.nature as Nature,
    }));
  }

  async function reloadGroups() {
    setGroups(await fetchGroups());
  }

  function openGroupQuickNew() {
    setGroupQuickEditId(null);
    setGroupQuickForm({ code: String(4300 + groups.length * 10), nameEn: '', nameAr: '', parentName: 'Primary', nature: 'Assets' });
    setGroupQuickOpen(true);
  }

  async function openGroupQuickEdit(id: string) {
    if (!supabase) return;
    const { data } = await supabase.from('account_groups').select('*').eq('id', id).single();
    if (!data) return;
    const g = data as { code: string; name_en: string; name_ar: string | null; parent_name: string; nature: string };
    setGroupQuickEditId(id);
    setGroupQuickForm({ code: g.code, nameEn: g.name_en, nameAr: g.name_ar || '', parentName: g.parent_name || 'Primary', nature: g.nature as Nature });
    setGroupQuickOpen(true);
  }

  async function saveGroupQuick() {
    if (!supabase) return;
    const code = groupQuickForm.code.trim();
    const nameEn = groupQuickForm.nameEn.trim();
    if (!code || !nameEn) {
      window.alert('Please enter a code and name for the group.');
      return;
    }
    const payload = {
      company_id: companyId,
      code,
      name_en: nameEn,
      name_ar: groupQuickForm.nameAr.trim(),
      parent_name: groupQuickForm.parentName.trim() || 'Primary',
      nature: groupQuickForm.nature,
    };
    if (groupQuickEditId) {
      await supabase.from('account_groups').update(payload).eq('id', groupQuickEditId);
    } else {
      const { data } = await supabase.from('account_groups').insert(payload).select('id').single();
      if (data) setForm((f) => ({ ...f, groupId: (data as { id: string }).id }));
    }
    setGroupQuickOpen(false);
    await reloadGroups();
  }

  async function deleteGroupQuick(id: string) {
    if (!supabase) return;
    if (ledgers.some((l) => l.groupId === id)) {
      window.alert('This group still has ledgers under it. Move or delete those first.');
      return;
    }
    if (!window.confirm('Delete this group? This cannot be undone.')) return;
    const { error } = await supabase.from('account_groups').delete().eq('id', id);
    if (error) {
      window.alert('Could not delete this group — it may still be referenced elsewhere.');
      return;
    }
    await reloadGroups();
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!supabase) {
        setLoading(false);
        return;
      }
      const gList = await fetchGroups();

      const { data: ledgerRows } = await supabase
        .from('ledgers')
        .select('*')
        .eq('company_id', companyId)
        .order('code');
      const lRows = (ledgerRows || []) as LedgerRow[];

      const ids = lRows.map((r) => r.id);
      let addrRows: AddressRow[] = [];
      if (ids.length) {
        const { data: addrData } = await supabase.from('ledger_addresses').select('*').in('ledger_id', ids);
        addrRows = (addrData || []) as AddressRow[];
      }
      const addrByLedger = new Map<string, LedgerAddress[]>();
      addrRows.forEach((a) => {
        const list = addrByLedger.get(a.ledger_id) || [];
        list.push(addressRowToAddress(a));
        addrByLedger.set(a.ledger_id, list);
      });

      const full = lRows.map((r) => rowToLedger(r, addrByLedger.get(r.id) || []));

      if (!cancelled) {
        setGroups(gList);
        setLedgers(full);
        setLoading(false);
        if (full.length) {
          loadLedgerInto(full[0], false);
        } else {
          setForm(blankForm('LDG-101', gList.find((g) => g.nameEn === 'Sundry Debtors')?.id || gList[0]?.id || ''));
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  function loadLedgerInto(l: LedgerFull, openModal = true) {
    setSelectedId(l.id);
    setForm({ ...l, addresses: l.addresses.map((a) => ({ ...a })) });
    setBadge({ text: `Editing · ${l.code}`, saved: false });
    if (openModal) setModalOpen(true);
  }

  function newLedger() {
    setSelectedId(null);
    setBadge({ text: 'New Ledger', saved: false });
    setForm(blankForm(`LDG-${100 + ledgers.length + 1}`, groups.find((g) => g.nameEn === 'Sundry Debtors')?.id || groups[0]?.id || ''));
    setActiveTab('general');
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
  }

  // --- Supplier attachments (private 'supplier-docs' bucket) ---
  // Files live at <company_id>/<ledger_id>/<timestamp>-<name>, which is what
  // the storage policies check, and the row in ledger_attachments carries the
  // metadata so the list works without hitting storage.
  async function loadAttachments(ledgerId: string) {
    if (!supabase || !ledgerId) { setAttachments([]); return; }
    const { data, error } = await supabase
      .from('ledger_attachments')
      .select('id, kind, file_name, storage_path, expires_on, uploaded_at')
      .eq('ledger_id', ledgerId)
      .order('uploaded_at', { ascending: false });
    if (!error) setAttachments((data || []) as Attachment[]);
  }

  async function uploadAttachment(file: File) {
    if (!supabase || !companyId || !selectedId) return;
    setAttachBusy(true);
    setAttachError('');
    const safe = file.name.replace(/[^A-Za-z0-9._-]/g, '_');
    const path = `${companyId}/${selectedId}/${Date.now()}-${safe}`;
    const up = await supabase.storage.from('supplier-docs').upload(path, file);
    if (up.error) {
      setAttachBusy(false);
      setAttachError(up.error.message);
      return;
    }
    const ins = await supabase.from('ledger_attachments').insert({
      company_id: companyId,
      ledger_id: selectedId,
      kind: attachKind || null,
      file_name: file.name,
      storage_path: path,
      expires_on: attachExpiry || null,
    });
    setAttachBusy(false);
    if (ins.error) {
      setAttachError(ins.error.message);
      // Don't leave a file behind that no row points at.
      await supabase.storage.from('supplier-docs').remove([path]);
      return;
    }
    setAttachExpiry('');
    loadAttachments(selectedId);
  }

  async function openAttachment(a: Attachment) {
    if (!supabase) return;
    // The bucket is private, so a short-lived signed URL is the only way in.
    const { data, error } = await supabase.storage.from('supplier-docs').createSignedUrl(a.storage_path, 60);
    if (error || !data) { setAttachError(error?.message || 'Could not open that file'); return; }
    window.open(data.signedUrl, '_blank', 'noopener');
  }

  async function deleteAttachment(a: Attachment) {
    if (!supabase || !selectedId) return;
    setAttachBusy(true);
    await supabase.storage.from('supplier-docs').remove([a.storage_path]);
    const { error } = await supabase.from('ledger_attachments').delete().eq('id', a.id);
    setAttachBusy(false);
    if (error) { setAttachError(error.message); return; }
    loadAttachments(selectedId);
  }

  function onGroupChange(groupId: string) {
    const g = groups.find((x) => x.id === groupId);
    setForm((f) => {
      const next = { ...f, groupId };
      if (g && (g.nameEn === 'Sundry Debtors' || g.nameEn === 'Sundry Creditors') && !selectedId) {
        next.billByBill = true;
        next.drcr = g.nature === 'Liabilities' ? 'Cr' : 'Dr';
      }
      return next;
    });
  }

  function addAddressRow() {
    setForm((f) => ({
      ...f,
      addresses: [...f.addresses, { type: 'Delivery', siteName: '', street: '', city: '', contact: '', email: '', isDefault: f.addresses.length === 0 }],
    }));
  }

  function updateAddress(i: number, patch: Partial<LedgerAddress>) {
    setForm((f) => ({ ...f, addresses: f.addresses.map((a, idx) => (idx === i ? { ...a, ...patch } : a)) }));
  }

  function removeAddressRow(i: number) {
    setForm((f) => (f.addresses.length > 1 ? { ...f, addresses: f.addresses.filter((_, idx) => idx !== i) } : f));
  }

  function setDefaultAddress(i: number) {
    setForm((f) => ({ ...f, addresses: f.addresses.map((a, idx) => ({ ...a, isDefault: idx === i })) }));
  }

  async function saveLedger() {
    if (!supabase) return;
    const code = form.code.trim();
    const nameEn = form.nameEn.trim();
    if (!code || !nameEn) return;
    // Resolved here rather than from render scope, so saving never depends on
    // where the derived flag happens to sit in the component body.
    const isSupplier = groups.find((g) => g.id === form.groupId)?.nameEn === 'Sundry Creditors';

    const payload = {
      company_id: companyId,
      code,
      name_en: nameEn,
      name_ar: form.nameAr.trim(),
      group_id: form.groupId || null,
      opening_balance: form.openingBalance,
      drcr: form.drcr,
      category: form.category.trim(),
      tax: form.taxClass,
      vat_rate: form.vatRate,
      bill_by_bill: form.billByBill,
      track_cost_center: form.trackCostCenter,
      active: form.active,
      vat_no: form.vatNo.trim(),
      cr_no: form.crNo.trim(),
      u700: form.u700.trim(),
      spl: form.spl.trim().toUpperCase(),
      payment_terms: form.paymentTerms,
      credit_limit: form.creditLimit,
      credit_days: form.creditDays,
      currency: form.currency,
      bank_name: form.bankName.trim(),
      iban: form.iban.trim(),
      account_owner: form.accountOwner.trim(),
      // Supplier-only fields. Saved as null for anything that is not a
      // Sundry Creditor, so a ledger that changes group doesn't keep stale
      // trade data.
      supplier_type: isSupplier ? form.supplierType : null,
      building_no: isSupplier ? form.buildingNo.trim() || null : null,
      street_name: isSupplier ? form.streetName.trim() || null : null,
      district: isSupplier ? form.district.trim() || null : null,
      city: isSupplier ? form.city.trim() || null : null,
      postal_code: isSupplier ? form.postalCode.trim() || null : null,
      additional_no: isSupplier ? form.additionalNo.trim() || null : null,
      vat_verified_on: isSupplier ? form.vatVerifiedOn || null : null,
      saber_supplier_id: isSupplier ? form.saberSupplierId.trim() || null : null,
      certification_body: isSupplier ? form.certificationBody.trim() || null : null,
      country: isSupplier ? form.country.trim() || null : null,
      incoterms: isSupplier ? form.incoterms || null : null,
      port_of_loading: isSupplier ? form.portOfLoading.trim() || null : null,
      port_of_discharge: isSupplier ? form.portOfDischarge.trim() || null : null,
      shipping_mode: isSupplier ? form.shippingMode || null : null,
      lead_time_days: isSupplier ? form.leadTimeDays || null : null,
      clearing_agent: isSupplier ? form.clearingAgent.trim() || null : null,
      swift_bic: isSupplier ? form.swiftBic.trim().toUpperCase() || null : null,
      bank_address: isSupplier ? form.bankAddress.trim() || null : null,
      beneficiary_address: isSupplier ? form.beneficiaryAddress.trim() || null : null,
      cr_expiry: isSupplier ? form.crExpiry || null : null,
      vat_cert_expiry: isSupplier ? form.vatCertExpiry || null : null,
      supplier_status: isSupplier ? form.supplierStatus || null : null,
      status_reason: isSupplier ? form.statusReason.trim() || null : null,
      default_purchase_ledger: isSupplier ? form.defaultPurchaseLedger.trim() || null : null,
      default_cost_center: isSupplier ? form.defaultCostCenter.trim() || null : null,
      supplier_notes: isSupplier ? form.supplierNotes.trim() || null : null,
    };

    let ledgerId = selectedId;
    if (ledgerId) {
      const { error } = await supabase.from('ledgers').update(payload).eq('id', ledgerId);
      if (error) return;
    } else {
      const { data, error } = await supabase.from('ledgers').insert(payload).select('id').single();
      if (error || !data) return;
      ledgerId = (data as { id: string }).id;
    }

    // Replace addresses: delete all existing for this ledger, then insert the current set.
    await supabase.from('ledger_addresses').delete().eq('ledger_id', ledgerId);
    const addrRows = form.addresses
      .filter((a) => a.siteName.trim() || a.street.trim() || a.city.trim())
      .map((a) => ({
        ledger_id: ledgerId,
        type: a.type,
        site_name: a.siteName.trim() || null,
        street: a.street.trim() || null,
        city: a.city.trim() || null,
        contact: a.contact.trim() || null,
        email: a.email.trim() || null,
        is_default: a.isDefault,
      }));
    let savedAddresses: LedgerAddress[] = [];
    if (addrRows.length) {
      const { data: insertedAddr } = await supabase.from('ledger_addresses').insert(addrRows).select('*');
      savedAddresses = ((insertedAddr || []) as AddressRow[]).map(addressRowToAddress);
    }

    const savedLedger: LedgerFull = { ...form, id: ledgerId as string, addresses: savedAddresses.length ? savedAddresses : form.addresses };
    setLedgers((prev) => {
      const idx = prev.findIndex((l) => l.id === ledgerId);
      if (idx !== -1) {
        const next = [...prev];
        next[idx] = savedLedger;
        return next;
      }
      return [savedLedger, ...prev];
    });
    setSelectedId(ledgerId);
    setForm(savedLedger);
    setBadge({ text: `Saved · ${savedLedger.code}`, saved: true });
    setAudit(`Saved ${savedLedger.code} (${savedLedger.nameEn}) at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
    setModalOpen(false);
  }

  async function deleteLedger(l: LedgerFull) {
    if (!supabase) return;
    if (!window.confirm(`Delete ledger "${l.nameEn}"? This cannot be undone.`)) return;
    const { error } = await supabase.from('ledgers').delete().eq('id', l.id);
    if (error) return;
    setLedgers((prev) => prev.filter((x) => x.id !== l.id));
    if (selectedId === l.id) newLedger();
  }

  const groupById = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);
  const q = search.trim().toLowerCase();

  const filteredLedgers = useMemo(() => {
    return ledgers.filter((l) => {
      const g = groupById.get(l.groupId);
      const lNat = g ? g.nature : 'Assets';
      const addrText = l.addresses.map((a) => `${a.type} ${a.siteName} ${a.city} ${a.street}`).join(' ').toLowerCase();
      const mq =
        !q ||
        l.code.toLowerCase().includes(q) ||
        l.nameEn.toLowerCase().includes(q) ||
        l.nameAr.toLowerCase().includes(q) ||
        l.vatNo.toLowerCase().includes(q) ||
        l.crNo.toLowerCase().includes(q) ||
        addrText.includes(q);
      return mq && (filterGroup === 'All' || l.groupId === filterGroup) && (filterNature === 'All' || lNat === filterNature);
    });
  }, [ledgers, groupById, q, filterGroup, filterNature]);

  const selectedGroup = groupById.get(form.groupId);
  const isParty = selectedGroup?.nameEn === 'Sundry Debtors' || selectedGroup?.nameEn === 'Sundry Creditors';
  const isSupplier = selectedGroup?.nameEn === 'Sundry Creditors';
  // Local vs Import is chosen explicitly, not inferred from currency: a GCC
  // supplier can invoice in SAR and still be an import. A local supplier
  // carries KSA VAT registration; an import supplier carries its own
  // country's tax id instead.
  const isImportSupplier = isSupplier && form.supplierType === 'Import';

  // A lapsed CR or VAT certificate is a real problem: you cannot lawfully
  // transact against it and an input VAT claim can be rejected. Warn from 30
  // days out so there is time to chase the supplier for a renewal.
  const expiryState = (iso: string): { tone: 'expired' | 'soon' | 'ok'; text: string } | null => {
    if (!iso) return null;
    const when = new Date(`${iso}T00:00:00`);
    if (Number.isNaN(when.getTime())) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const days = Math.round((when.getTime() - today.getTime()) / 86400000);
    if (days < 0) return { tone: 'expired', text: `Expired ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ago` };
    if (days === 0) return { tone: 'expired', text: 'Expires today' };
    if (days <= 30) return { tone: 'soon', text: `Expires in ${days} day${days === 1 ? '' : 's'}` };
    return { tone: 'ok', text: `Valid for ${days} days` };
  };

  const crExpiryState = isSupplier ? expiryState(form.crExpiry) : null;
  const vatExpiryState = isSupplier ? expiryState(form.vatCertExpiry) : null;
  const hasLapsedDoc =
    crExpiryState?.tone === 'expired' || vatExpiryState?.tone === 'expired';
  const hasExpiringDoc =
    crExpiryState?.tone === 'soon' || vatExpiryState?.tone === 'soon';

  // ZATCA rule BR-KSA-40: a KSA VAT registration number is exactly 15 digits
  // and both the first and last digit are 3. A 10-digit number is a CR.
  const vatError = (() => {
    const v = form.vatNo.trim();
    if (!v || isImportSupplier) return '';
    if (!/^\d+$/.test(v)) return 'Digits only — no letters or spaces';
    if (v.length === 10) return 'That looks like a CR number, not a VAT number';
    if (v.length !== 15) return `Must be exactly 15 digits (currently ${v.length})`;
    if (v[0] !== '3' || v[14] !== '3') return 'Must start and end with 3';
    return '';
  })();

  // The modal is tabbed. Which tabs exist depends on the group: a plain
  // ledger has only General, a customer gains the party tabs, and a supplier
  // also gets Trade & Shipping.
  const modalTabs = useMemo(() => {
    const t: { id: string; label: string }[] = [{ id: 'general', label: 'General' }];
    if (isParty) {
      t.push({ id: 'identity', label: 'Identity & Compliance' });
      t.push({ id: 'credit', label: 'Credit & Banking' });
    }
    if (isSupplier) t.push({ id: 'trade', label: 'Trade & Shipping' });
    if (isParty) t.push({ id: 'addresses', label: 'Addresses' });
    if (isSupplier) t.push({ id: 'documents', label: 'Documents' });
    return t;
  }, [isParty, isSupplier]);

  useEffect(() => {
    if (activeTab === 'documents' && selectedId) loadAttachments(selectedId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, selectedId]);

  // Changing the group can remove the tab you are standing on.
  useEffect(() => {
    if (!modalTabs.some((t) => t.id === activeTab)) setActiveTab('general');
  }, [modalTabs, activeTab]);

  if (loading) return <p className="empty">Loading…</p>;

  return (
    <>
      <div className="bm-sec-box bm-dir-box">
        <div className="bm-sec-head">
          <span>Ledger Directory ({filteredLedgers.length} Accounts)</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontWeight: 500, color: 'var(--bm-muted)', fontSize: '9.5px' }}>{audit}</span>
            <button type="button" className="bm-btn bm-primary" onClick={newLedger}>+ New Ledger</button>
          </div>
        </div>
        <div className="bm-filter-row">
          <label className="bm-f-grp">
            <span className="bm-f-lbl"><span>Search Code, Name (EN/AR), VAT, CR, or Site</span><span className="bm-ar">بحث</span></span>
            <input type="text" className="bm-u-in" placeholder="Search..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <label className="bm-f-grp">
            <span className="bm-f-lbl"><span>Under Group</span><span className="bm-ar">المجموعة</span></span>
            <select className="bm-u-sel" value={filterGroup} onChange={(e) => setFilterGroup(e.target.value)}>
              <option value="All">All Groups</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>{g.nameEn}</option>
              ))}
            </select>
          </label>
          <label className="bm-f-grp">
            <span className="bm-f-lbl"><span>Nature</span><span className="bm-ar">الطبيعة</span></span>
            <select className="bm-u-sel" value={filterNature} onChange={(e) => setFilterNature(e.target.value as 'All' | Nature)}>
              <option value="All">All</option>
              <option value="Assets">Assets</option>
              <option value="Liabilities">Liabilities</option>
              <option value="Income">Income</option>
              <option value="Expenses">Expenses</option>
            </select>
          </label>
        </div>
        <div className="bm-dir-table-wrap">
          <table className="bm-l-table">
            <thead>
              <tr>
                <th style={{ width: '9%' }}>Code</th>
                <th style={{ width: '22%' }}>Ledger Name (EN)</th>
                <th style={{ width: '16%', textAlign: 'right' }}>الاسم بالعربي</th>
                <th style={{ width: '15%' }}>Under Group</th>
                <th style={{ width: '13%' }}>VAT / Tax ID</th>
                <th style={{ width: '15%', textAlign: 'right' }}>Opening Bal</th>
                <th style={{ width: '10%', textAlign: 'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredLedgers.map((l) => (
                <tr
                  key={l.id}
                  className={`bm-ledger-row${selectedId === l.id ? ' bm-selected' : ''}`}
                  onClick={() => loadLedgerInto(l)}
                >
                  <td style={{ fontWeight: 700, color: 'var(--bm-primary)' }}>{l.code}</td>
                  <td style={{ fontWeight: 600 }}>{l.nameEn}</td>
                  <td style={{ fontFamily: "'Cairo', sans-serif", textAlign: 'right' }}>{l.nameAr}</td>
                  <td>{groupById.get(l.groupId)?.nameEn || '—'}</td>
                  <td style={{ fontFamily: 'monospace', fontSize: '10px' }}>{l.vatNo || '—'}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--bm-primary)' }}>{fmt(l.openingBalance)} {l.drcr}</td>
                  <td>
                    <div className="bm-row-actions">
                      <button
                        type="button"
                        className="bm-del-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteLedger(l);
                        }}
                        title="Delete ledger"
                      >
                        ✕
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredLedgers.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: 'var(--bm-muted)', padding: '14px' }}>No matching ledgers.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="bm-modal-bg" onClick={(e) => e.target === e.currentTarget && closeModal()}>
          <div className="bm-modal-box">
            <div className="bm-modal-head">
              <span>{selectedId ? `Ledger Alteration · ${form.code}` : 'Ledger Creation (TallyPrime)'}</span>
              <button type="button" className="bm-modal-close" onClick={closeModal}>✕</button>
            </div>
            <div className="bm-modal-body">
      {/* Identity strip — stays visible on every tab so you always know
          which ledger you are editing. */}
      <div className="bm-idstrip">
        <span className="bm-idstrip-code">{form.code || 'New'}</span>
        <span className="bm-idstrip-sep">|</span>
        <span className="bm-idstrip-name">{form.nameEn || 'Unnamed ledger'}</span>
        <span className="bm-idstrip-sep">|</span>
        <span className="bm-idstrip-group">{selectedGroup?.nameEn || 'No group'}</span>
        {isParty && <span className="bm-idstrip-cur">{form.currency}</span>}
        {isSupplier && (
          <span className={`bm-idstrip-status bm-st-${form.supplierStatus.replace(/\s+/g, '-').toLowerCase()}`}>{form.supplierStatus}</span>
        )}
        {!form.active && <span className="bm-idstrip-inactive">Inactive</span>}
        {hasLapsedDoc && <span className="bm-idstrip-expiry bm-exp-expired">Documents expired</span>}
        {!hasLapsedDoc && hasExpiringDoc && <span className="bm-idstrip-expiry bm-exp-soon">Documents expiring</span>}
      </div>

      <div className="bm-tabs" role="tablist">
        {modalTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={activeTab === t.id}
            className={`bm-tab${activeTab === t.id ? ' bm-tab-on' : ''}`}
            onClick={() => setActiveTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'general' && (
        <div className="bm-grid-2">
          <div className="bm-sec-box">
            <div className="bm-sec-head">
              <span>Identification</span>
              <span className="bm-ar">بيانات الحساب</span>
            </div>
            <div className="bm-sec-body">
              <div className="bm-f-grid-2" style={{ marginBottom: 8 }}>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Ledger Code *</span><span className="bm-ar">الرمز</span></span>
                  <input
                    type="text"
                    className="bm-u-in"
                    style={{ fontWeight: 700, color: 'var(--bm-primary)' }}
                    value={form.code}
                    onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                  />
                </label>
                <div className="bm-f-grp">
                  <label className="bm-f-lbl"><span>Under Group *</span><span className="bm-ar">تحت مجموعة</span></label>
                  <ManagedDropdown
                    value={form.groupId}
                    options={groups.map((g) => ({ id: g.id, label: g.nameEn, sublabel: g.nature }))}
                    placeholder="Select group…"
                    onChange={onGroupChange}
                    onAddNew={openGroupQuickNew}
                    addLabel="+ Add New Group"
                    onEdit={openGroupQuickEdit}
                    onDelete={deleteGroupQuick}
                    underlineClass="bm-u-in"
                  />
                </div>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Ledger Name (EN) *</span><span className="bm-ar">الاسم إنجليزي</span></span>
                  <input type="text" className="bm-u-in" placeholder="e.g. Soudal NV" value={form.nameEn} onChange={(e) => setForm((f) => ({ ...f, nameEn: e.target.value }))} />
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Ledger Name (AR)</span><span className="bm-ar">الاسم عربي</span></span>
                  <input type="text" className="bm-u-in bm-ar" placeholder="اسم المورد" value={form.nameAr} onChange={(e) => setForm((f) => ({ ...f, nameAr: e.target.value }))} />
                </label>
              </div>

              <div className="bm-f-grid-2">
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Opening Balance (SAR)</span><span className="bm-ar">الرصيد الافتتاحي</span></span>
                  <input
                    type="number"
                    className="bm-u-in bm-num"
                    step="0.01"
                    style={{ fontWeight: 700, color: 'var(--bm-primary)' }}
                    value={form.openingBalance}
                    onChange={(e) => setForm((f) => ({ ...f, openingBalance: parseFloat(e.target.value) || 0 }))}
                  />
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Dr / Cr</span><span className="bm-ar">مدين / دائن</span></span>
                  <select className="bm-u-sel" style={{ fontWeight: 700 }} value={form.drcr} onChange={(e) => setForm((f) => ({ ...f, drcr: e.target.value as DrCr }))}>
                    <option value="Dr">Dr (Debit)</option>
                    <option value="Cr">Cr (Credit)</option>
                  </select>
                </label>
              </div>
            </div>
          </div>

          <div className="bm-sec-box">
            <div className="bm-sec-head">
              <span>Classification &amp; Status</span>
              <span className="bm-ar">التصنيف والحالة</span>
            </div>
            <div className="bm-sec-body">
              {isSupplier && (
                <label className="bm-f-grp" style={{ marginBottom: 10 }}>
                  <span className="bm-f-lbl"><span>Supplier Type *</span><span className="bm-ar">نوع المورد</span></span>
                  <select
                    className="bm-u-sel"
                    style={{ fontWeight: 700, color: form.supplierType === 'Import' ? '#b45309' : 'var(--bm-primary)' }}
                    value={form.supplierType}
                    onChange={(e) => setForm((f) => ({ ...f, supplierType: e.target.value }))}
                  >
                    <option value="Local">Local · KSA VAT registered</option>
                    <option value="Import">Import · foreign supplier</option>
                  </select>
                  <span className="bm-f-hint">
                    {form.supplierType === 'Import'
                      ? 'Identity tab asks for country and foreign TIN; Trade & Shipping applies; import VAT is paid at customs.'
                      : 'Identity tab asks for the 15-digit KSA VAT number, CR and national address.'}
                  </span>
                </label>
              )}
              <label className="bm-f-grp" style={{ marginBottom: 10 }}>
                <span className="bm-f-lbl"><span>Category / Segment</span><span className="bm-ar">التصنيف</span></span>
                <input
                  type="text"
                  className="bm-u-in"
                  placeholder="e.g. Contractor / Import"
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                />
              </label>

              {isParty && (
                <div className="bm-cur-box">
                  <label className="bm-f-grp">
                    <span className="bm-f-lbl"><span>Default Currency</span><span className="bm-ar">العملة</span></span>
                    <select className="bm-u-sel bm-cur-sel" value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}>
                      <option value="SAR">SAR · Saudi Riyal</option>
                      <option value="USD">USD · US Dollar</option>
                      <option value="EUR">EUR · Euro</option>
                    </select>
                  </label>
                  {isSupplier && form.currency !== 'SAR' && (
                    <div className="bm-cur-note">
                      Not SAR, so every PO for this supplier shows dual pricing and an FX rate.
                      {form.supplierType === 'Local' && ' This supplier is marked Local, so VAT still applies — check that is right.'}
                    </div>
                  )}
                </div>
              )}

              {isSupplier && (
                <div className="bm-f-grid-2" style={{ marginTop: 10 }}>
                  <label className="bm-f-grp">
                    <span className="bm-f-lbl"><span>Supplier Status</span><span className="bm-ar">حالة المورد</span></span>
                    <select className="bm-u-sel" style={{ fontWeight: 700 }} value={form.supplierStatus} onChange={(e) => setForm((f) => ({ ...f, supplierStatus: e.target.value }))}>
                      <option value="Approved">Approved</option>
                      <option value="On Hold">On Hold</option>
                      <option value="Blocked">Blocked</option>
                    </select>
                  </label>
                  <label className="bm-f-grp">
                    <span className="bm-f-lbl"><span>Status Reason</span><span className="bm-ar">السبب</span></span>
                    <input type="text" className="bm-u-in" placeholder="Required if not Approved" value={form.statusReason} onChange={(e) => setForm((f) => ({ ...f, statusReason: e.target.value }))} />
                  </label>
                </div>
              )}

              <div className="bm-tgl-row" style={{ marginTop: 10 }}>
                <span>Active Ledger</span>
                <label className="bm-sw">
                  <input type="checkbox" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} />
                  <span className="bm-sl"></span>
                </label>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'identity' && (
        <div className="bm-sec-box">
          <div className="bm-sec-head">
            <span>{isImportSupplier ? 'Foreign Tax Identity' : 'KSA Tax Registration'}</span>
            <span className="bm-ar">التسجيل الضريبي والامتثال</span>
          </div>
          <div className="bm-sec-body">
            {isSupplier && (
              <div className={`bm-type-banner${isImportSupplier ? ' bm-type-import' : ''}`}>
                <strong>{isImportSupplier ? 'Import supplier' : 'Local (KSA) supplier'}</strong>
                <span>
                  {isImportSupplier
                    ? 'Not KSA VAT-registered, so no 15-digit VAT number. Import VAT is paid to customs on the declaration.'
                    : 'KSA VAT-registered. The 15-digit number is what your input VAT claim rests on.'}
                </span>
                <span className="bm-type-hint">Set by Supplier Type on the General tab</span>
              </div>
            )}

            {isImportSupplier ? (
              <div className="bm-f-grid-4" style={{ marginBottom: 8 }}>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Country *</span><span className="bm-ar">الدولة</span></span>
                  <input type="text" className="bm-u-in" placeholder="e.g. Belgium" style={{ fontWeight: 600 }} value={form.country} onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))} />
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Foreign Tax ID / TIN</span><span className="bm-ar">الرقم الضريبي الأجنبي</span></span>
                  <input type="text" className="bm-u-in" placeholder="e.g. BE0123456789" style={{ fontWeight: 600 }} value={form.u700} onChange={(e) => setForm((f) => ({ ...f, u700: e.target.value }))} />
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Company Reg. No.</span><span className="bm-ar">رقم التسجيل</span></span>
                  <input type="text" className="bm-u-in" placeholder="Their own registry number" value={form.crNo} onChange={(e) => setForm((f) => ({ ...f, crNo: e.target.value }))} />
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Registered Address</span><span className="bm-ar">العنوان المسجل</span></span>
                  <input type="text" className="bm-u-in" placeholder="Street, city, country" value={form.beneficiaryAddress} onChange={(e) => setForm((f) => ({ ...f, beneficiaryAddress: e.target.value }))} />
                </label>
              </div>
            ) : (
              <div className="bm-f-grid-4" style={{ marginBottom: 8 }}>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>KSA VAT No. (15-Digit)</span><span className="bm-ar">الرقم الضريبي</span></span>
                  <input
                    type="text"
                    className={`bm-u-in${vatError ? ' bm-in-error' : ''}`}
                    maxLength={15}
                    placeholder="3XXXXXXXXXXXXX3"
                    style={{ fontWeight: 600 }}
                    value={form.vatNo}
                    onChange={(e) => setForm((f) => ({ ...f, vatNo: e.target.value }))}
                  />
                  {vatError && <span className="bm-f-err">{vatError}</span>}
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>CR Number (10-Digit)</span><span className="bm-ar">السجل التجاري</span></span>
                  <input type="text" className="bm-u-in" maxLength={10} placeholder="10-digit CR" value={form.crNo} onChange={(e) => setForm((f) => ({ ...f, crNo: e.target.value }))} />
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>700-Unified / Tax ID</span><span className="bm-ar">الرقم الموحد</span></span>
                  <input type="text" className="bm-u-in" placeholder="700..." value={form.u700} onChange={(e) => setForm((f) => ({ ...f, u700: e.target.value }))} />
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>SPL Short Address</span><span className="bm-ar">العنوان المختصر</span></span>
                  <input type="text" className="bm-u-in" maxLength={8} placeholder="e.g. YNBM2210" value={form.spl} onChange={(e) => setForm((f) => ({ ...f, spl: e.target.value.toUpperCase() }))} />
                </label>
              </div>
            )}

            {isSupplier && !isImportSupplier && (
              <>
                <div className="bm-sub-head">National Address · العنوان الوطني</div>
                <div className="bm-f-grid-4" style={{ marginBottom: 8 }}>
                  <label className="bm-f-grp">
                    <span className="bm-f-lbl"><span>Building No.</span><span className="bm-ar">رقم المبنى</span></span>
                    <input type="text" className="bm-u-in" maxLength={4} placeholder="4 digits" value={form.buildingNo} onChange={(e) => setForm((f) => ({ ...f, buildingNo: e.target.value }))} />
                  </label>
                  <label className="bm-f-grp">
                    <span className="bm-f-lbl"><span>Street</span><span className="bm-ar">الشارع</span></span>
                    <input type="text" className="bm-u-in" value={form.streetName} onChange={(e) => setForm((f) => ({ ...f, streetName: e.target.value }))} />
                  </label>
                  <label className="bm-f-grp">
                    <span className="bm-f-lbl"><span>District</span><span className="bm-ar">الحي</span></span>
                    <input type="text" className="bm-u-in" value={form.district} onChange={(e) => setForm((f) => ({ ...f, district: e.target.value }))} />
                  </label>
                  <label className="bm-f-grp">
                    <span className="bm-f-lbl"><span>City</span><span className="bm-ar">المدينة</span></span>
                    <input type="text" className="bm-u-in" value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} />
                  </label>
                  <label className="bm-f-grp">
                    <span className="bm-f-lbl"><span>Postal Code</span><span className="bm-ar">الرمز البريدي</span></span>
                    <input type="text" className="bm-u-in" maxLength={5} placeholder="5 digits" value={form.postalCode} onChange={(e) => setForm((f) => ({ ...f, postalCode: e.target.value }))} />
                  </label>
                  <label className="bm-f-grp">
                    <span className="bm-f-lbl"><span>Additional No.</span><span className="bm-ar">الرقم الإضافي</span></span>
                    <input type="text" className="bm-u-in" maxLength={4} placeholder="4 digits" value={form.additionalNo} onChange={(e) => setForm((f) => ({ ...f, additionalNo: e.target.value }))} />
                  </label>
                  <label className="bm-f-grp bm-span-2">
                    <span className="bm-f-lbl"><span>VAT Number Verified On</span><span className="bm-ar">تاريخ التحقق</span></span>
                    <input type="date" className="bm-u-in" value={form.vatVerifiedOn} onChange={(e) => setForm((f) => ({ ...f, vatVerifiedOn: e.target.value }))} />
                    <span className="bm-f-hint">
                      {form.vatVerifiedOn
                        ? 'Checked against the ZATCA taxpayer lookup on this date.'
                        : 'Not yet checked against the ZATCA taxpayer lookup — an unverified number can cost you the input VAT claim.'}
                    </span>
                  </label>
                </div>
              </>
            )}

            {isSupplier && (
              <div className="bm-f-grid-4">
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>CR Expiry</span><span className="bm-ar">انتهاء السجل</span></span>
                  <input
                    type="date"
                    className={`bm-u-in${crExpiryState && crExpiryState.tone !== 'ok' ? ' bm-in-error' : ''}`}
                    value={form.crExpiry}
                    onChange={(e) => setForm((f) => ({ ...f, crExpiry: e.target.value }))}
                  />
                  {crExpiryState && <span className={`bm-exp-note bm-exp-${crExpiryState.tone}`}>{crExpiryState.text}</span>}
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>VAT Cert. Expiry</span><span className="bm-ar">انتهاء الشهادة</span></span>
                  <input
                    type="date"
                    className={`bm-u-in${vatExpiryState && vatExpiryState.tone !== 'ok' ? ' bm-in-error' : ''}`}
                    value={form.vatCertExpiry}
                    onChange={(e) => setForm((f) => ({ ...f, vatCertExpiry: e.target.value }))}
                  />
                  {vatExpiryState && <span className={`bm-exp-note bm-exp-${vatExpiryState.tone}`}>{vatExpiryState.text}</span>}
                </label>
                <label className="bm-f-grp bm-span-2">
                  <span className="bm-f-lbl"><span>Internal Notes</span><span className="bm-ar">ملاحظات داخلية</span></span>
                  <input type="text" className="bm-u-in" placeholder="Not shown on documents" value={form.supplierNotes} onChange={(e) => setForm((f) => ({ ...f, supplierNotes: e.target.value }))} />
                </label>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'credit' && (
        <>
          <div className="bm-sec-box">
            <div className="bm-sec-head">
              <span>Credit &amp; Payment</span>
              <span className="bm-ar">الائتمان والدفع</span>
            </div>
            <div className="bm-sec-body">
              <div className="bm-f-grid-3">
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Payment Terms</span><span className="bm-ar">شروط الدفع</span></span>
                  <select className="bm-u-sel" value={form.paymentTerms} onChange={(e) => setForm((f) => ({ ...f, paymentTerms: e.target.value }))}>
                    <option value="Cash / Immediate">Cash / Immediate</option>
                    <option value="Net 15 Days">Net 15 Days</option>
                    <option value="Net 30 Days">Net 30 Days</option>
                    <option value="Net 45 Days">Net 45 Days</option>
                    <option value="Net 60 Days">Net 60 Days</option>
                    <option value="LC / TT Import">LC / TT Import</option>
                  </select>
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Credit Limit ({form.currency})</span><span className="bm-ar">الحد الائتماني</span></span>
                  <input type="number" className="bm-u-in bm-num" step="0.01" value={form.creditLimit} onChange={(e) => setForm((f) => ({ ...f, creditLimit: parseFloat(e.target.value) || 0 }))} />
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Credit Days</span><span className="bm-ar">أيام الائتمان</span></span>
                  <input type="number" className="bm-u-in bm-num" value={form.creditDays} onChange={(e) => setForm((f) => ({ ...f, creditDays: parseInt(e.target.value, 10) || 0 }))} />
                </label>
              </div>
            </div>
          </div>

          <div className="bm-sec-box">
            <div className="bm-sec-head">
              <span>Beneficiary Bank Account</span>
              <span className="bm-ar">بيانات الحساب البنكي</span>
            </div>
            <div className="bm-sec-body">
              <div className="bm-f-grid-4" style={{ marginBottom: 8 }}>
                <label className="bm-f-grp bm-span-2">
                  <span className="bm-f-lbl"><span>Bank Name</span><span className="bm-ar">اسم البنك</span></span>
                  <input type="text" className="bm-u-in" placeholder="e.g. KBC Bank NV" value={form.bankName} onChange={(e) => setForm((f) => ({ ...f, bankName: e.target.value }))} />
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Account Owner</span><span className="bm-ar">صاحب الحساب</span></span>
                  <input type="text" className="bm-u-in" placeholder="Beneficiary name" value={form.accountOwner} onChange={(e) => setForm((f) => ({ ...f, accountOwner: e.target.value }))} />
                </label>
                {isSupplier && (
                  <label className="bm-f-grp">
                    <span className="bm-f-lbl"><span>SWIFT / BIC</span><span className="bm-ar">سويفت</span></span>
                    <input type="text" className="bm-u-in" maxLength={11} placeholder="e.g. KREDBEBB" style={{ textTransform: 'uppercase' }} value={form.swiftBic} onChange={(e) => setForm((f) => ({ ...f, swiftBic: e.target.value }))} />
                  </label>
                )}
                <div className={`bm-f-grp${isSupplier ? '' : ' bm-span-2'}`}>
                  <label className="bm-f-lbl"><span>IBAN</span><span className="bm-ar">الآيبان</span></label>
                  <input type="text" className="bm-u-in" placeholder="SA.. / BE.." value={form.iban} onChange={(e) => setForm((f) => ({ ...f, iban: e.target.value }))} />
                </div>
              </div>

              {isSupplier && (
                <div className="bm-f-grid-2">
                  <label className="bm-f-grp">
                    <span className="bm-f-lbl"><span>Bank Address</span><span className="bm-ar">عنوان البنك</span></span>
                    <input type="text" className="bm-u-in" placeholder="Street, city, country" value={form.bankAddress} onChange={(e) => setForm((f) => ({ ...f, bankAddress: e.target.value }))} />
                  </label>
                  <label className="bm-f-grp">
                    <span className="bm-f-lbl"><span>Beneficiary Address</span><span className="bm-ar">عنوان المستفيد</span></span>
                    <input type="text" className="bm-u-in" placeholder="Street, city, country" value={form.beneficiaryAddress} onChange={(e) => setForm((f) => ({ ...f, beneficiaryAddress: e.target.value }))} />
                  </label>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {activeTab === 'trade' && (
        <>
          <div className="bm-sec-box">
            <div className="bm-sec-head">
              <span>Trade Terms</span>
              <span className="bm-ar">الشروط التجارية</span>
            </div>
            <div className="bm-sec-body">
              <div className="bm-f-grid-4">
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Incoterms</span><span className="bm-ar">شروط التسليم</span></span>
                  <select className="bm-u-sel" value={form.incoterms} onChange={(e) => setForm((f) => ({ ...f, incoterms: e.target.value }))}>
                    <option value="">— Not set —</option>
                    <option value="EXW">EXW · Ex Works</option>
                    <option value="FOB">FOB · Free On Board</option>
                    <option value="CFR">CFR · Cost &amp; Freight</option>
                    <option value="CIF">CIF · Cost, Insurance &amp; Freight</option>
                    <option value="DAP">DAP · Delivered At Place</option>
                    <option value="DDP">DDP · Delivered Duty Paid</option>
                  </select>
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Shipping Mode</span><span className="bm-ar">طريقة الشحن</span></span>
                  <select className="bm-u-sel" value={form.shippingMode} onChange={(e) => setForm((f) => ({ ...f, shippingMode: e.target.value }))}>
                    <option value="">— Not set —</option>
                    <option value="Sea">Sea</option>
                    <option value="Air">Air</option>
                    <option value="Land">Land</option>
                    <option value="Courier">Courier</option>
                  </select>
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Lead Time (Days)</span><span className="bm-ar">مدة التوريد</span></span>
                  <input type="number" className="bm-u-in bm-num" value={form.leadTimeDays || ''} placeholder="0" onChange={(e) => setForm((f) => ({ ...f, leadTimeDays: parseInt(e.target.value, 10) || 0 }))} />
                </label>
              </div>
            </div>
          </div>

          <div className="bm-sec-box">
            <div className="bm-sec-head">
              <span>Routing, Clearance &amp; Posting Defaults</span>
              <span className="bm-ar">الشحن والتخليص</span>
            </div>
            <div className="bm-sec-body">
              <div className="bm-f-grid-3" style={{ marginBottom: 8 }}>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Port of Loading</span><span className="bm-ar">ميناء الشحن</span></span>
                  <input type="text" className="bm-u-in" placeholder="e.g. Antwerp" value={form.portOfLoading} onChange={(e) => setForm((f) => ({ ...f, portOfLoading: e.target.value }))} />
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Port of Discharge</span><span className="bm-ar">ميناء الوصول</span></span>
                  <input type="text" className="bm-u-in" placeholder="e.g. Jeddah Islamic Port" value={form.portOfDischarge} onChange={(e) => setForm((f) => ({ ...f, portOfDischarge: e.target.value }))} />
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Clearing Agent</span><span className="bm-ar">المخلص الجمركي</span></span>
                  <input type="text" className="bm-u-in" placeholder="Customs broker" value={form.clearingAgent} onChange={(e) => setForm((f) => ({ ...f, clearingAgent: e.target.value }))} />
                </label>
              </div>
              <div className="bm-sub-head">SABER / SALEEM Conformity · شهادات المطابقة</div>
              <div className="bm-f-grid-2" style={{ marginBottom: 8 }}>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>SABER Supplier ID</span><span className="bm-ar">معرف سابر</span></span>
                  <input type="text" className="bm-u-in" placeholder="Their SABER profile, if any" value={form.saberSupplierId} onChange={(e) => setForm((f) => ({ ...f, saberSupplierId: e.target.value }))} />
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Certification Body</span><span className="bm-ar">جهة المطابقة</span></span>
                  <input type="text" className="bm-u-in" placeholder="e.g. TUV, SGS, Intertek" value={form.certificationBody} onChange={(e) => setForm((f) => ({ ...f, certificationBody: e.target.value }))} />
                  <span className="bm-f-hint">Product certificates (HS code, PCoC) live on the item; the shipment certificate goes on the GIT.</span>
                </label>
              </div>

              <div className="bm-f-grid-2">
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Default Purchase Ledger</span><span className="bm-ar">حساب المشتريات</span></span>
                  <input type="text" className="bm-u-in" placeholder="Select ledger" value={form.defaultPurchaseLedger} onChange={(e) => setForm((f) => ({ ...f, defaultPurchaseLedger: e.target.value }))} />
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl"><span>Default Cost Centre</span><span className="bm-ar">مركز التكلفة</span></span>
                  <input type="text" className="bm-u-in" placeholder="Select cost centre" value={form.defaultCostCenter} onChange={(e) => setForm((f) => ({ ...f, defaultCostCenter: e.target.value }))} />
                </label>
              </div>
            </div>
          </div>
        </>
      )}

      {activeTab === 'documents' && (
        <div className="bm-sec-box">
          <div className="bm-sec-head">
            <span>Supplier Documents</span>
            <span className="bm-ar">مستندات المورد</span>
          </div>
          <div className="bm-sec-body">
            {!selectedId ? (
              <div className="bm-empty-note">Save the ledger first — documents attach to a saved supplier.</div>
            ) : (
              <>
                <div className="bm-f-grid-4" style={{ marginBottom: 10, alignItems: 'end' }}>
                  <label className="bm-f-grp">
                    <span className="bm-f-lbl"><span>Document Type</span><span className="bm-ar">نوع المستند</span></span>
                    <select className="bm-u-sel" value={attachKind} onChange={(e) => setAttachKind(e.target.value)}>
                      <option>Trade Licence</option>
                      <option>CR Certificate</option>
                      <option>VAT Certificate</option>
                      <option>Bank Letter</option>
                      <option>Quality Certificate</option>
                      <option>SABER PCoC</option>
                      <option>Other</option>
                    </select>
                  </label>
                  <label className="bm-f-grp">
                    <span className="bm-f-lbl"><span>Expires On</span><span className="bm-ar">تاريخ الانتهاء</span></span>
                    <input type="date" className="bm-u-in" value={attachExpiry} onChange={(e) => setAttachExpiry(e.target.value)} />
                  </label>
                  <div className="bm-f-grp bm-span-2">
                    <span className="bm-f-lbl"><span>Upload</span><span className="bm-ar">رفع ملف</span></span>
                    <input
                      type="file"
                      className="bm-file-in"
                      disabled={attachBusy}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) uploadAttachment(f);
                        e.target.value = '';
                      }}
                    />
                    <span className="bm-f-hint">Stored privately; links are signed and expire after a minute.</span>
                  </div>
                </div>

                {attachError && <div className="bm-attach-error">{attachError}</div>}

                {attachments.length === 0 ? (
                  <div className="bm-empty-note">No documents uploaded for this supplier yet.</div>
                ) : (
                  <table className="bm-attach-table">
                    <thead>
                      <tr><th>Type</th><th>File</th><th>Expires</th><th>Uploaded</th><th /></tr>
                    </thead>
                    <tbody>
                      {attachments.map((a) => {
                        const exp = expiryState(a.expires_on || '');
                        return (
                          <tr key={a.id}>
                            <td>{a.kind || '—'}</td>
                            <td>
                              <button type="button" className="bm-link-btn" onClick={() => openAttachment(a)}>{a.file_name}</button>
                            </td>
                            <td>
                              {a.expires_on
                                ? <span className={`bm-exp-${exp ? exp.tone : 'ok'}`}>{a.expires_on.split('-').reverse().join('-')}</span>
                                : '—'}
                            </td>
                            <td>{a.uploaded_at.slice(0, 10).split('-').reverse().join('-')}</td>
                            <td style={{ textAlign: 'right' }}>
                              <button type="button" className="bm-del-btn" disabled={attachBusy} onClick={() => deleteAttachment(a)}>Remove</button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {activeTab === 'addresses' && (
            <div className="bm-sec-box">
              <div className="bm-sec-head">
                <span>Multiple Addresses &amp; Contacts (Head Office · Factory · Site · Project · Delivery)</span>
                <button type="button" className="bm-btn bm-primary bm-xs" onClick={addAddressRow}>+ Add Address / Site</button>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table className="bm-l-table">
                  <thead>
                    <tr>
                      <th style={{ width: '13%' }}>Location Type</th>
                      <th style={{ width: '17%' }}>Site / Project Name</th>
                      <th style={{ width: '24%' }}>Street / Building / SPL</th>
                      <th style={{ width: '11%' }}>City</th>
                      <th style={{ width: '16%' }}>Contact Person &amp; Phone</th>
                      <th style={{ width: '12%' }}>Email</th>
                      <th style={{ width: '4%', textAlign: 'center' }}>Def</th>
                      <th style={{ width: '3%' }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {form.addresses.map((a, i) => (
                      <tr key={a.id || `new-${i}`}>
                        <td>
                          <select className="bm-u-sel" style={{ fontWeight: 600 }} value={a.type} onChange={(e) => updateAddress(i, { type: e.target.value })}>
                            <option value="Head Office">Head Office</option>
                            <option value="Factory">Factory</option>
                            <option value="Site">Site</option>
                            <option value="Project">Project</option>
                            <option value="Project / Site">Project / Site</option>
                            <option value="Delivery">Delivery</option>
                          </select>
                        </td>
                        <td><input type="text" className="bm-u-in" placeholder="e.g. Yanbu Plant / Site A" value={a.siteName} onChange={(e) => updateAddress(i, { siteName: e.target.value })} /></td>
                        <td><input type="text" className="bm-u-in" placeholder="Street, Bldg, SPL..." value={a.street} onChange={(e) => updateAddress(i, { street: e.target.value })} /></td>
                        <td><input type="text" className="bm-u-in" placeholder="City" value={a.city} onChange={(e) => updateAddress(i, { city: e.target.value })} /></td>
                        <td><input type="text" className="bm-u-in" placeholder="Name · +966..." value={a.contact} onChange={(e) => updateAddress(i, { contact: e.target.value })} /></td>
                        <td><input type="text" className="bm-u-in" placeholder="email@domain.com" value={a.email} onChange={(e) => updateAddress(i, { email: e.target.value })} /></td>
                        <td style={{ textAlign: 'center' }}>
                          <input type="radio" name="defAddrRadio" checked={a.isDefault} onChange={() => setDefaultAddress(i)} />
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            onClick={() => removeAddressRow(i)}
                            style={{ border: 'none', background: 'none', color: 'var(--bm-danger)', cursor: 'pointer' }}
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
      
      )}

            </div>
            <div className="bm-modal-foot">
              <span className={`bm-pill-status${badge.saved ? ' bm-saved' : ''}`}>{badge.text}</span>
              <div className="bm-action-cluster">
                <button type="button" className="bm-btn" onClick={closeModal}>Cancel</button>
                <button type="button" className="bm-btn bm-primary" onClick={saveLedger}>Save Ledger</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {groupQuickOpen && (
        <div className="bm-modal-bg" style={{ zIndex: 1100 }} onClick={(e) => e.target === e.currentTarget && setGroupQuickOpen(false)}>
          <div className="bm-modal-box" style={{ width: 460 }}>
            <div className="bm-modal-head">
              <span>{groupQuickEditId ? 'Edit Account Group' : 'New Account Group'}</span>
              <button type="button" className="bm-modal-close" onClick={() => setGroupQuickOpen(false)}>✕</button>
            </div>
            <div className="bm-modal-body">
              <div className="bm-grid-2">
                <label className="bm-f-grp">
                  <span className="bm-f-lbl">Code</span>
                  <input className="bm-u-in" value={groupQuickForm.code} onChange={(e) => setGroupQuickForm((f) => ({ ...f, code: e.target.value }))} />
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl">Nature</span>
                  <select className="bm-u-sel" value={groupQuickForm.nature} onChange={(e) => setGroupQuickForm((f) => ({ ...f, nature: e.target.value as Nature }))}>
                    <option value="Assets">Assets</option>
                    <option value="Liabilities">Liabilities</option>
                    <option value="Income">Income</option>
                    <option value="Expenses">Expenses</option>
                  </select>
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl">Name (EN)</span>
                  <input className="bm-u-in" value={groupQuickForm.nameEn} onChange={(e) => setGroupQuickForm((f) => ({ ...f, nameEn: e.target.value }))} />
                </label>
                <label className="bm-f-grp">
                  <span className="bm-f-lbl">Name (AR)</span>
                  <input className="bm-u-in bm-ar" value={groupQuickForm.nameAr} onChange={(e) => setGroupQuickForm((f) => ({ ...f, nameAr: e.target.value }))} />
                </label>
                <label className="bm-f-grp bm-span-2">
                  <span className="bm-f-lbl">Parent Group</span>
                  <input className="bm-u-in" value={groupQuickForm.parentName} onChange={(e) => setGroupQuickForm((f) => ({ ...f, parentName: e.target.value }))} />
                </label>
              </div>
            </div>
            <div className="bm-modal-foot">
              <span />
              <div className="bm-action-cluster">
                <button type="button" className="bm-btn" onClick={() => setGroupQuickOpen(false)}>Cancel</button>
                <button type="button" className="bm-btn bm-primary" onClick={saveGroupQuick}>Save Group</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

const STOCK_GROUPS = [
  'Sealants & Adhesives',
  'PU Foams & Construction',
  'Safety & PPE Supplies',
  'Tools & Hardware',
  'Chemicals & Solvents',
];

type ValMethod = 'Weighted Average' | 'FIFO' | 'Standard Cost';

interface StockGodownRow {
  id?: string;
  name: string;
  batch: string;
  expiry: string;
  qty: number;
  rate: number;
}

interface StockItemFull {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  group: string;
  category: string;
  unit: string;
  altUnit: string;
  convFactor: number;
  hsCode: string;
  cost: number;
  price: number;
  openingQty: number;
  valMethod: ValMethod;
  vatRate: number;
  reorderLevel: number;
  defaultGodown: string;
  trackBatch: boolean;
  allowNegativeStock: boolean;
  active: boolean;
  godowns: StockGodownRow[];
}

interface StockItemRow {
  id: string;
  code: string;
  name_en: string;
  name_ar: string | null;
  stock_group: string | null;
  category: string | null;
  unit: string;
  alt_unit: string | null;
  conv_factor: number;
  hs_code: string | null;
  cost: number;
  price: number;
  opening_qty: number;
  val_method: string;
  vat_rate: number;
  reorder_level: number;
  default_godown: string;
  track_batch: boolean;
  allow_negative_stock: boolean;
  active: boolean;
}

interface StockGodownDbRow {
  id: string;
  stock_item_id: string;
  name: string | null;
  batch: string | null;
  expiry: string | null;
  qty: number;
  rate: number;
}

function rowToStockItem(r: StockItemRow, godowns: StockGodownRow[]): StockItemFull {
  return {
    id: r.id,
    code: r.code,
    nameEn: r.name_en,
    nameAr: r.name_ar || '',
    group: r.stock_group || STOCK_GROUPS[0],
    category: r.category || '',
    unit: r.unit || 'PCS',
    altUnit: r.alt_unit || '',
    convFactor: Number(r.conv_factor) || 1,
    hsCode: r.hs_code || '',
    cost: Number(r.cost) || 0,
    price: Number(r.price) || 0,
    openingQty: Number(r.opening_qty) || 0,
    valMethod: (r.val_method as ValMethod) || 'Weighted Average',
    vatRate: Number(r.vat_rate ?? 15),
    reorderLevel: Number(r.reorder_level) || 0,
    defaultGodown: r.default_godown || 'Main Warehouse',
    trackBatch: Boolean(r.track_batch),
    allowNegativeStock: Boolean(r.allow_negative_stock),
    active: r.active !== false,
    godowns: godowns.length ? godowns : [{ name: r.default_godown || 'Main Warehouse', batch: '', expiry: '', qty: Number(r.opening_qty) || 0, rate: Number(r.cost) || 0 }],
  };
}

function godownDbRowToRow(r: StockGodownDbRow): StockGodownRow {
  return { id: r.id, name: r.name || '', batch: r.batch || '', expiry: r.expiry || '', qty: Number(r.qty) || 0, rate: Number(r.rate) || 0 };
}

const DEFAULT_STOCK_ITEMS: Array<Omit<StockItemFull, 'id'>> = [
  {
    code: 'ITM-1001',
    nameEn: 'Silirub N Neutral Silicone White 300ml',
    nameAr: 'سيليكون نيوترال أبيض ٣٠٠ مل',
    group: 'Sealants & Adhesives',
    category: 'Soudal',
    unit: 'PCS',
    altUnit: 'CTN',
    convFactor: 24,
    hsCode: '3214.10.00',
    cost: 11.5,
    price: 16.0,
    openingQty: 1200,
    valMethod: 'Weighted Average',
    vatRate: 15,
    reorderLevel: 250,
    defaultGodown: 'Main Warehouse',
    trackBatch: true,
    allowNegativeStock: false,
    active: true,
    godowns: [
      { name: 'Main Warehouse', batch: 'B-2026-09', expiry: '2027-09-30', qty: 900, rate: 11.5 },
      { name: 'Jeddah Godown', batch: 'B-2026-10', expiry: '2027-10-15', qty: 300, rate: 11.5 },
    ],
  },
  {
    code: 'ITM-1002',
    nameEn: 'Soudatherm PU Gun Foam 750ml',
    nameAr: 'فوم بولي يوريثان ٧٥٠ مل',
    group: 'PU Foams & Construction',
    category: 'Soudal',
    unit: 'PCS',
    altUnit: 'CTN',
    convFactor: 12,
    hsCode: '3909.50.00',
    cost: 18.0,
    price: 25.0,
    openingQty: 600,
    valMethod: 'Weighted Average',
    vatRate: 15,
    reorderLevel: 150,
    defaultGodown: 'Main Warehouse',
    trackBatch: true,
    allowNegativeStock: false,
    active: true,
    godowns: [{ name: 'Main Warehouse', batch: 'PU-881', expiry: '2027-08-20', qty: 600, rate: 18.0 }],
  },
  {
    code: 'ITM-1003',
    nameEn: 'Nitrile Coated Safety Gloves (12 Pairs/Box)',
    nameAr: 'قفازات أمان نيتريل ١٢ زوج',
    group: 'Safety & PPE Supplies',
    category: 'ProSafe',
    unit: 'BOX',
    altUnit: 'CTN',
    convFactor: 10,
    hsCode: '6116.10.00',
    cost: 25.0,
    price: 35.0,
    openingQty: 200,
    valMethod: 'FIFO',
    vatRate: 15,
    reorderLevel: 50,
    defaultGodown: 'Main Warehouse',
    trackBatch: false,
    allowNegativeStock: false,
    active: true,
    godowns: [{ name: 'Main Warehouse', batch: '', expiry: '', qty: 200, rate: 25.0 }],
  },
];

function blankStockForm(code: string): StockItemFull {
  return {
    id: '',
    code,
    nameEn: '',
    nameAr: '',
    group: STOCK_GROUPS[0],
    category: '',
    unit: 'PCS',
    altUnit: '',
    convFactor: 1,
    hsCode: '',
    cost: 0,
    price: 0,
    openingQty: 0,
    valMethod: 'Weighted Average',
    vatRate: 15,
    reorderLevel: 0,
    defaultGodown: 'Main Warehouse',
    trackBatch: false,
    allowNegativeStock: false,
    active: true,
    godowns: [{ name: 'Main Warehouse', batch: '', expiry: '', qty: 0, rate: 0 }],
  };
}

interface StockMasterTabProps {
  companyId: string;
}

function StockMasterTab({ companyId }: StockMasterTabProps) {
  const [items, setItems] = useState<StockItemFull[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<StockItemFull>(blankStockForm(''));
  const [badge, setBadge] = useState<{ text: string; saved: boolean }>({ text: 'New Item', saved: false });
  const [audit, setAudit] = useState('Ready · TallyPrime Stock Item Master');
  const [modalOpen, setModalOpen] = useState(false);

  const [search, setSearch] = useState('');
  const [filterGroup, setFilterGroup] = useState('All');
  const [filterVal, setFilterVal] = useState<'All' | ValMethod>('All');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!supabase) {
        setLoading(false);
        return;
      }
      const { data: itemRows } = await supabase.from('stock_items').select('*').eq('company_id', companyId).order('code');
      let iRows = (itemRows || []) as StockItemRow[];

      if (iRows.length === 0) {
        const seedPayload = DEFAULT_STOCK_ITEMS.map((it) => ({
          company_id: companyId,
          code: it.code,
          name_en: it.nameEn,
          name_ar: it.nameAr,
          stock_group: it.group,
          category: it.category,
          unit: it.unit,
          alt_unit: it.altUnit,
          conv_factor: it.convFactor,
          hs_code: it.hsCode,
          cost: it.cost,
          price: it.price,
          opening_qty: it.openingQty,
          val_method: it.valMethod,
          vat_rate: it.vatRate,
          reorder_level: it.reorderLevel,
          default_godown: it.defaultGodown,
          track_batch: it.trackBatch,
          allow_negative_stock: it.allowNegativeStock,
          active: it.active,
        }));
        const { data: inserted } = await supabase.from('stock_items').insert(seedPayload).select('*');
        iRows = (inserted || []) as StockItemRow[];
        if (iRows.length) {
          const godownPayload = iRows.flatMap((row, idx) => {
            const seedGodowns = DEFAULT_STOCK_ITEMS[idx]?.godowns || [];
            return seedGodowns.map((g) => ({
              stock_item_id: row.id,
              name: g.name,
              batch: g.batch || null,
              expiry: g.expiry || null,
              qty: g.qty,
              rate: g.rate,
            }));
          });
          if (godownPayload.length) {
            await supabase.from('stock_item_godowns').insert(godownPayload);
          }
        }
      }

      const ids = iRows.map((r) => r.id);
      let godownRows: StockGodownDbRow[] = [];
      if (ids.length) {
        const { data: godownData } = await supabase.from('stock_item_godowns').select('*').in('stock_item_id', ids);
        godownRows = (godownData || []) as StockGodownDbRow[];
      }
      const godownsByItem = new Map<string, StockGodownRow[]>();
      godownRows.forEach((g) => {
        const list = godownsByItem.get(g.stock_item_id) || [];
        list.push(godownDbRowToRow(g));
        godownsByItem.set(g.stock_item_id, list);
      });

      const full = iRows.map((r) => rowToStockItem(r, godownsByItem.get(r.id) || []));

      if (!cancelled) {
        setItems(full);
        setLoading(false);
        if (full.length) {
          loadItemInto(full[0], false);
        } else {
          setForm(blankStockForm('ITM-1001'));
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  function loadItemInto(it: StockItemFull, openModal = true) {
    setSelectedId(it.id);
    setForm({ ...it, godowns: it.godowns.map((g) => ({ ...g })) });
    setBadge({ text: `Editing · ${it.code}`, saved: false });
    if (openModal) setModalOpen(true);
  }

  function newItem() {
    setSelectedId(null);
    setBadge({ text: 'New Item', saved: false });
    setForm(blankStockForm(`ITM-${1004 + items.length}`));
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
  }

  function updateGodownRow(i: number, patch: Partial<StockGodownRow>) {
    setForm((f) => {
      const godowns = f.godowns.map((g, idx) => (idx === i ? { ...g, ...patch } : g));
      const openingQty = patch.qty !== undefined ? godowns.reduce((acc, g) => acc + (Number(g.qty) || 0), 0) : f.openingQty;
      return { ...f, godowns, openingQty };
    });
  }

  function addGodownRow() {
    setForm((f) => ({ ...f, godowns: [...f.godowns, { name: 'Main Warehouse', batch: '', expiry: '', qty: 0, rate: f.cost }] }));
  }

  function removeGodownRow(i: number) {
    setForm((f) => {
      if (f.godowns.length <= 1) return f;
      const godowns = f.godowns.filter((_, idx) => idx !== i);
      const openingQty = godowns.reduce((acc, g) => acc + (Number(g.qty) || 0), 0);
      return { ...f, godowns, openingQty };
    });
  }

  async function saveItem() {
    if (!supabase) return;
    const code = form.code.trim();
    const nameEn = form.nameEn.trim();
    if (!code || !nameEn) return;

    const payload = {
      company_id: companyId,
      code,
      name_en: nameEn,
      name_ar: form.nameAr.trim(),
      stock_group: form.group,
      category: form.category.trim(),
      unit: form.unit,
      alt_unit: form.altUnit.trim().toUpperCase(),
      conv_factor: form.convFactor,
      hs_code: form.hsCode.trim(),
      cost: form.cost,
      price: form.price,
      opening_qty: form.openingQty,
      val_method: form.valMethod,
      vat_rate: form.vatRate,
      reorder_level: form.reorderLevel,
      default_godown: form.defaultGodown.trim() || 'Main Warehouse',
      track_batch: form.trackBatch,
      allow_negative_stock: form.allowNegativeStock,
      active: form.active,
    };

    let itemId = selectedId;
    if (itemId) {
      const { error } = await supabase.from('stock_items').update(payload).eq('id', itemId);
      if (error) return;
    } else {
      const { data, error } = await supabase.from('stock_items').insert(payload).select('id').single();
      if (error || !data) return;
      itemId = (data as { id: string }).id;
    }

    await supabase.from('stock_item_godowns').delete().eq('stock_item_id', itemId);
    const godownRows = form.godowns
      .filter((g) => g.name.trim() || g.qty)
      .map((g) => ({
        stock_item_id: itemId,
        name: g.name.trim() || null,
        batch: g.batch.trim() || null,
        expiry: g.expiry || null,
        qty: g.qty,
        rate: g.rate,
      }));
    let savedGodowns: StockGodownRow[] = [];
    if (godownRows.length) {
      const { data: insertedGodowns } = await supabase.from('stock_item_godowns').insert(godownRows).select('*');
      savedGodowns = ((insertedGodowns || []) as StockGodownDbRow[]).map(godownDbRowToRow);
    }

    const savedItem: StockItemFull = { ...form, id: itemId as string, godowns: savedGodowns.length ? savedGodowns : form.godowns };
    setItems((prev) => {
      const idx = prev.findIndex((it) => it.id === itemId);
      if (idx !== -1) {
        const next = [...prev];
        next[idx] = savedItem;
        return next;
      }
      return [savedItem, ...prev];
    });
    setSelectedId(itemId);
    setForm(savedItem);
    setBadge({ text: `Saved · ${savedItem.code}`, saved: true });
    setAudit(`Saved ${savedItem.code} (${savedItem.nameEn}) at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
    setModalOpen(false);
  }

  async function deleteItem(it: StockItemFull) {
    if (!supabase) return;
    if (!window.confirm(`Delete stock item "${it.nameEn}"? This cannot be undone.`)) return;
    const { error } = await supabase.from('stock_items').delete().eq('id', it.id);
    if (error) return;
    setItems((prev) => prev.filter((x) => x.id !== it.id));
    if (selectedId === it.id) newItem();
  }

  const q = search.trim().toLowerCase();
  const filteredItems = useMemo(() => {
    return items.filter((it) => {
      const mq =
        !q ||
        it.code.toLowerCase().includes(q) ||
        it.nameEn.toLowerCase().includes(q) ||
        it.nameAr.toLowerCase().includes(q) ||
        it.hsCode.toLowerCase().includes(q) ||
        it.group.toLowerCase().includes(q);
      return mq && (filterGroup === 'All' || it.group === filterGroup) && (filterVal === 'All' || it.valMethod === filterVal);
    });
  }, [items, q, filterGroup, filterVal]);

  const openingValue = (form.openingQty || 0) * (form.cost || 0);

  if (loading) return <p className="empty">Loading…</p>;

  return (
    <>
      <div className="bm-sec-box bm-dir-box">
        <div className="bm-sec-head">
          <span>Stock Item Master Directory ({filteredItems.length} Items)</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontWeight: 500, color: 'var(--bm-muted)', fontSize: '9.5px' }}>{audit}</span>
            <button type="button" className="bm-btn bm-primary" onClick={newItem}>+ New Item</button>
          </div>
        </div>
        <div className="bm-filter-row">
          <label className="bm-f-grp">
            <span className="bm-f-lbl"><span>Search SKU / Item Code, Name (EN/AR), Group, or HS Code</span><span className="bm-ar">بحث</span></span>
            <input type="text" className="bm-u-in" placeholder="Search stock item..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <label className="bm-f-grp">
            <span className="bm-f-lbl"><span>Stock Group</span><span className="bm-ar">مجموعة الصنف</span></span>
            <select className="bm-u-sel" value={filterGroup} onChange={(e) => setFilterGroup(e.target.value)}>
              <option value="All">All Groups</option>
              {STOCK_GROUPS.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </label>
          <label className="bm-f-grp">
            <span className="bm-f-lbl"><span>Valuation Method</span><span className="bm-ar">طريقة التقييم</span></span>
            <select className="bm-u-sel" value={filterVal} onChange={(e) => setFilterVal(e.target.value as 'All' | ValMethod)}>
              <option value="All">All</option>
              <option value="Weighted Average">Weighted Average</option>
              <option value="FIFO">FIFO</option>
              <option value="Standard Cost">Standard Cost</option>
            </select>
          </label>
        </div>
        <div className="bm-dir-table-wrap">
          <table className="bm-l-table">
            <thead>
              <tr>
                <th style={{ width: '11%' }}>SKU / Code</th>
                <th style={{ width: '24%' }}>Stock Item Name (EN)</th>
                <th style={{ width: '17%', textAlign: 'right' }}>اسم الصنف بالعربي</th>
                <th style={{ width: '14%' }}>Stock Group</th>
                <th style={{ width: '6%' }}>Unit</th>
                <th style={{ width: '9%', textAlign: 'right' }}>Cost (SAR)</th>
                <th style={{ width: '11%', textAlign: 'right' }}>Opening Qty</th>
                <th style={{ width: '8%', textAlign: 'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map((it) => (
                <tr key={it.id} className={`bm-ledger-row${selectedId === it.id ? ' bm-selected' : ''}`} onClick={() => loadItemInto(it)}>
                  <td style={{ fontWeight: 700, color: 'var(--bm-primary)' }}>{it.code}</td>
                  <td style={{ fontWeight: 600 }}>{it.nameEn}</td>
                  <td style={{ fontFamily: "'Cairo', sans-serif", textAlign: 'right' }}>{it.nameAr}</td>
                  <td>{it.group}</td>
                  <td>{it.unit}</td>
                  <td style={{ textAlign: 'right' }}>{fmt(it.cost)}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--bm-primary)' }}>{it.openingQty.toLocaleString('en-US')} {it.unit}</td>
                  <td>
                    <div className="bm-row-actions">
                      <button
                        type="button"
                        className="bm-del-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteItem(it);
                        }}
                        title="Delete stock item"
                      >
                        ✕
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredItems.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', color: 'var(--bm-muted)', padding: '14px' }}>No matching stock items.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="bm-modal-bg" onClick={(e) => e.target === e.currentTarget && closeModal()}>
          <div className="bm-modal-box">
            <div className="bm-modal-head">
              <span>{selectedId ? `Stock Item Alteration · ${form.code}` : 'Stock Item Creation (TallyPrime)'}</span>
              <button type="button" className="bm-modal-close" onClick={closeModal}>✕</button>
            </div>
            <div className="bm-modal-body">
              <div className="bm-grid-2">
                <div className="bm-sec-box">
                  <div className="bm-sec-head">
                    <span>Identity, UOM &amp; Pricing</span>
                    <span className="bm-ar">بيانات الصنف والوحدات</span>
                  </div>
                  <div className="bm-sec-body">
                    <div className="bm-f-grid-3" style={{ marginBottom: 8 }}>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>Item Code / SKU *</span><span className="bm-ar">رمز الصنف</span></span>
                        <input type="text" className="bm-u-in" style={{ fontWeight: 700, color: 'var(--bm-primary)' }} value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} />
                      </label>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>Stock Group *</span><span className="bm-ar">المجموعة</span></span>
                        <select className="bm-u-sel" value={form.group} onChange={(e) => setForm((f) => ({ ...f, group: e.target.value }))}>
                          {STOCK_GROUPS.map((g) => (
                            <option key={g} value={g}>{g}</option>
                          ))}
                        </select>
                      </label>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>Category / Brand</span><span className="bm-ar">العلامة التجارية</span></span>
                        <input type="text" className="bm-u-in" placeholder="e.g. Soudal / Safety" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))} />
                      </label>
                    </div>

                    <div className="bm-f-grid-2" style={{ marginBottom: 8 }}>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>Item Name (English) *</span><span className="bm-ar">اسم الصنف إنجليزي</span></span>
                        <input type="text" className="bm-u-in" value={form.nameEn} onChange={(e) => setForm((f) => ({ ...f, nameEn: e.target.value }))} />
                      </label>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>Item Name (Arabic)</span><span className="bm-ar">اسم الصنف عربي</span></span>
                        <input type="text" className="bm-u-in bm-ar" value={form.nameAr} onChange={(e) => setForm((f) => ({ ...f, nameAr: e.target.value }))} />
                      </label>
                    </div>

                    <div className="bm-f-grid-4" style={{ marginBottom: 8 }}>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>Base UOM *</span><span className="bm-ar">الوحدة</span></span>
                        <select className="bm-u-sel" style={{ fontWeight: 700 }} value={form.unit} onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}>
                          <option value="PCS">PCS</option>
                          <option value="BOX">BOX</option>
                          <option value="CTN">CTN</option>
                          <option value="KG">KG</option>
                          <option value="LTR">LTR</option>
                          <option value="MTR">MTR</option>
                        </select>
                      </label>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>Alt. UOM</span><span className="bm-ar">وحدة بديلة</span></span>
                        <input type="text" className="bm-u-in" placeholder="e.g. CTN" value={form.altUnit} onChange={(e) => setForm((f) => ({ ...f, altUnit: e.target.value }))} />
                      </label>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>Conv. Factor</span><span className="bm-ar">معامل التحويل</span></span>
                        <input type="number" className="bm-u-in bm-num" step="0.01" value={form.convFactor} onChange={(e) => setForm((f) => ({ ...f, convFactor: parseFloat(e.target.value) || 1 }))} />
                      </label>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>HS Code (ZATCA)</span><span className="bm-ar">الرمز الجمركي</span></span>
                        <input type="text" className="bm-u-in" placeholder="e.g. 3214.10.00" value={form.hsCode} onChange={(e) => setForm((f) => ({ ...f, hsCode: e.target.value }))} />
                      </label>
                    </div>

                    <div className="bm-f-grid-4">
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>Standard Cost (SAR)</span><span className="bm-ar">التكلفة</span></span>
                        <input type="number" className="bm-u-in bm-num" step="0.01" value={form.cost} onChange={(e) => setForm((f) => ({ ...f, cost: parseFloat(e.target.value) || 0 }))} />
                      </label>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>Selling Price (SAR)</span><span className="bm-ar">سعر البيع</span></span>
                        <input type="number" className="bm-u-in bm-num" step="0.01" value={form.price} onChange={(e) => setForm((f) => ({ ...f, price: parseFloat(e.target.value) || 0 }))} />
                      </label>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>Opening Qty</span><span className="bm-ar">الكمية الافتتاحية</span></span>
                        <input type="number" className="bm-u-in bm-num" step="0.01" style={{ fontWeight: 700, color: 'var(--bm-primary)' }} value={form.openingQty} onChange={(e) => setForm((f) => ({ ...f, openingQty: parseFloat(e.target.value) || 0 }))} />
                      </label>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>Opening Value (SAR)</span><span className="bm-ar">القيمة الافتتاحية</span></span>
                        <input type="text" className="bm-u-in bm-num" readOnly value={fmt(openingValue)} style={{ fontWeight: 700, color: 'var(--bm-primary)' }} />
                      </label>
                    </div>
                  </div>
                </div>

                <div className="bm-sec-box">
                  <div className="bm-sec-head">
                    <span>Valuation, VAT &amp; Inventory Controls</span>
                    <span className="bm-ar">التقييم والضريبة والمخزون</span>
                  </div>
                  <div className="bm-sec-body">
                    <div className="bm-f-grid-2" style={{ marginBottom: 6 }}>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>Costing Method</span><span className="bm-ar">طريقة التكلفة</span></span>
                        <select className="bm-u-sel" value={form.valMethod} onChange={(e) => setForm((f) => ({ ...f, valMethod: e.target.value as ValMethod }))}>
                          <option value="Weighted Average">Weighted Average</option>
                          <option value="FIFO">FIFO</option>
                          <option value="Standard Cost">Standard Cost</option>
                        </select>
                      </label>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>KSA VAT Rate</span><span className="bm-ar">نسبة الضريبة</span></span>
                        <select className="bm-u-sel" style={{ fontWeight: 700 }} value={form.vatRate} onChange={(e) => setForm((f) => ({ ...f, vatRate: parseFloat(e.target.value) || 0 }))}>
                          <option value={15}>15% (Standard VAT)</option>
                          <option value={0}>0% (Zero-Rated / Export)</option>
                        </select>
                      </label>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>Reorder Level</span><span className="bm-ar">حد إعادة الطلب</span></span>
                        <input type="number" className="bm-u-in bm-num" value={form.reorderLevel} onChange={(e) => setForm((f) => ({ ...f, reorderLevel: parseFloat(e.target.value) || 0 }))} />
                      </label>
                      <label className="bm-f-grp">
                        <span className="bm-f-lbl"><span>Default Godown</span><span className="bm-ar">المستودع الافتراضي</span></span>
                        <input type="text" className="bm-u-in" value={form.defaultGodown} onChange={(e) => setForm((f) => ({ ...f, defaultGodown: e.target.value }))} />
                      </label>
                    </div>

                    <div className="bm-tgl-row">
                      <span>Track Batch &amp; Expiry Dates</span>
                      <label className="bm-sw">
                        <input type="checkbox" checked={form.trackBatch} onChange={(e) => setForm((f) => ({ ...f, trackBatch: e.target.checked }))} />
                        <span className="bm-sl"></span>
                      </label>
                    </div>
                    <div className="bm-tgl-row">
                      <span>Allow Negative Stock</span>
                      <label className="bm-sw">
                        <input type="checkbox" checked={form.allowNegativeStock} onChange={(e) => setForm((f) => ({ ...f, allowNegativeStock: e.target.checked }))} />
                        <span className="bm-sl"></span>
                      </label>
                    </div>
                    <div className="bm-tgl-row">
                      <span>Active Stock Item</span>
                      <label className="bm-sw">
                        <input type="checkbox" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} />
                        <span className="bm-sl"></span>
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bm-sec-box">
                <div className="bm-sec-head">
                  <span>Godown / Warehouse Opening Stock Allocation</span>
                  <button type="button" className="bm-btn bm-primary bm-xs" onClick={addGodownRow}>+ Add Godown</button>
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table className="bm-l-table">
                    <thead>
                      <tr>
                        <th style={{ width: '28%' }}>Godown / Warehouse</th>
                        <th style={{ width: '18%' }}>Batch / Lot No.</th>
                        <th style={{ width: '16%' }}>Expiry Date</th>
                        <th style={{ width: '14%', textAlign: 'right' }}>Qty</th>
                        <th style={{ width: '14%', textAlign: 'right' }}>Rate (SAR)</th>
                        <th style={{ width: '10%', textAlign: 'center' }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {form.godowns.map((g, i) => (
                        <tr key={g.id || `new-${i}`}>
                          <td><input type="text" className="bm-u-in" placeholder="Godown name" value={g.name} onChange={(e) => updateGodownRow(i, { name: e.target.value })} /></td>
                          <td><input type="text" className="bm-u-in" placeholder="Batch #" value={g.batch} onChange={(e) => updateGodownRow(i, { batch: e.target.value })} /></td>
                          <td><input type="date" className="bm-u-in" value={g.expiry} onChange={(e) => updateGodownRow(i, { expiry: e.target.value })} /></td>
                          <td><input type="number" className="bm-u-in bm-num" step="0.01" value={g.qty} onChange={(e) => updateGodownRow(i, { qty: parseFloat(e.target.value) || 0 })} /></td>
                          <td><input type="number" className="bm-u-in bm-num" step="0.01" value={g.rate} onChange={(e) => updateGodownRow(i, { rate: parseFloat(e.target.value) || 0 })} /></td>
                          <td style={{ textAlign: 'center' }}>
                            <button type="button" onClick={() => removeGodownRow(i)} style={{ border: 'none', background: 'none', color: 'var(--bm-danger)', cursor: 'pointer' }}>✕</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
            <div className="bm-modal-foot">
              <span className={`bm-pill-status${badge.saved ? ' bm-saved' : ''}`}>{badge.text}</span>
              <div className="bm-action-cluster">
                <button type="button" className="bm-btn" onClick={closeModal}>Cancel</button>
                <button type="button" className="bm-btn bm-primary" onClick={saveItem}>Save Stock Item</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

interface BusinessMastersPageProps {
  companyId: string;
}

export function BusinessMastersPage({ companyId }: BusinessMastersPageProps) {
  const [tab, setTab] = useState<Tab>('ledger');

  return (
    <div className="bm-page bm-embedded">
      <div className="bm-shell">
        <div className="bm-top-bar">
          <div className="bm-title-cluster">
            <span className="bm-title-en">Business Masters</span>
            <span style={{ color: '#94a3b8' }}>·</span>
            <span className="bm-title-ar">بيانات الأعمال</span>
          </div>
        </div>

        <div className="bm-tab-bar">
          <button type="button" className={`bm-tab-btn${tab === 'ledger' ? ' bm-active' : ''}`} onClick={() => setTab('ledger')}>Ledger Master</button>
          <button type="button" className={`bm-tab-btn${tab === 'stock' ? ' bm-active' : ''}`} onClick={() => setTab('stock')}>Stock Master</button>
        </div>

        <div className="bm-workspace">
          {tab === 'ledger' && <LedgerMasterTab companyId={companyId} />}
          {tab === 'stock' && <StockMasterTab companyId={companyId} />}
        </div>

        <div className="bm-foot-bar">
          <span>Ready · TallyPrime Business Masters</span>
          <span>Synced with Supabase</span>
        </div>
      </div>
    </div>
  );
}
