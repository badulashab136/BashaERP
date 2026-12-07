import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import './businessMasters.css';

type Nature = 'Assets' | 'Liabilities' | 'Income' | 'Expenses';
type DrCr = 'Dr' | 'Cr';
type Tab = 'ledger' | 'stock' | 'costcenter';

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

  const [search, setSearch] = useState('');
  const [filterGroup, setFilterGroup] = useState('All');
  const [filterNature, setFilterNature] = useState<'All' | Nature>('All');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!supabase) {
        setLoading(false);
        return;
      }
      const { data: groupRows } = await supabase
        .from('account_groups')
        .select('id, name_en, nature')
        .eq('company_id', companyId)
        .order('code');
      const gList: GroupLite[] = (groupRows || []).map((g: { id: string; name_en: string; nature: string }) => ({
        id: g.id,
        nameEn: g.name_en,
        nature: g.nature as Nature,
      }));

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
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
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

  if (loading) return <p className="empty">Loading…</p>;

  return (
    <>
      <div className="bm-sec-box">
        <div className="bm-sec-head">
          <span>Ledger Directory ({filteredLedgers.length} Accounts)</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontWeight: 500, color: 'var(--bm-muted)', fontSize: '9.5px' }}>{audit}</span>
            <button type="button" className="bm-btn bm-primary bm-xs" onClick={newLedger}>+ New Ledger</button>
          </div>
        </div>
        <div className="bm-filter-row">
          <div className="bm-f-grp">
            <label className="bm-f-lbl"><span>Search Code, Name (EN/AR), VAT, CR, or Site</span><span className="bm-ar">بحث</span></label>
            <input type="text" className="bm-u-in" placeholder="Search..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="bm-f-grp">
            <label className="bm-f-lbl"><span>Under Group</span><span className="bm-ar">المجموعة</span></label>
            <select className="bm-u-sel" value={filterGroup} onChange={(e) => setFilterGroup(e.target.value)}>
              <option value="All">All Groups</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>{g.nameEn}</option>
              ))}
            </select>
          </div>
          <div className="bm-f-grp">
            <label className="bm-f-lbl"><span>Nature</span><span className="bm-ar">الطبيعة</span></label>
            <select className="bm-u-sel" value={filterNature} onChange={(e) => setFilterNature(e.target.value as 'All' | Nature)}>
              <option value="All">All</option>
              <option value="Assets">Assets</option>
              <option value="Liabilities">Liabilities</option>
              <option value="Income">Income</option>
              <option value="Expenses">Expenses</option>
            </select>
          </div>
        </div>
        <div style={{ maxHeight: 150, overflowY: 'auto' }}>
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
      <div className="bm-grid-2">
        <div className="bm-sec-box">
          <div className="bm-sec-head">
            <span>Core Ledger Details</span>
            <span className="bm-ar">بيانات الحساب</span>
          </div>
          <div className="bm-sec-body">
            <div className="bm-f-grid-3" style={{ marginBottom: 8 }}>
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>Ledger Code *</span><span className="bm-ar">الرمز</span></label>
                <input
                  type="text"
                  className="bm-u-in"
                  style={{ fontWeight: 700, color: 'var(--bm-primary)' }}
                  value={form.code}
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                />
              </div>
              <div className="bm-f-grp bm-span-2">
                <label className="bm-f-lbl"><span>Under Group *</span><span className="bm-ar">تحت مجموعة</span></label>
                <select className="bm-u-sel" value={form.groupId} onChange={(e) => onGroupChange(e.target.value)}>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>{g.nameEn} ({g.nature})</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="bm-f-grid-2" style={{ marginBottom: 8 }}>
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>Ledger Name (EN) *</span><span className="bm-ar">الاسم إنجليزي</span></label>
                <input type="text" className="bm-u-in" value={form.nameEn} onChange={(e) => setForm((f) => ({ ...f, nameEn: e.target.value }))} />
              </div>
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>Ledger Name (AR)</span><span className="bm-ar">الاسم عربي</span></label>
                <input type="text" className="bm-u-in bm-ar" value={form.nameAr} onChange={(e) => setForm((f) => ({ ...f, nameAr: e.target.value }))} />
              </div>
            </div>

            <div className="bm-f-grid-3">
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>Opening Balance (SAR)</span><span className="bm-ar">الرصيد الافتتاحي</span></label>
                <input
                  type="number"
                  className="bm-u-in bm-num"
                  step="0.01"
                  style={{ fontWeight: 700, color: 'var(--bm-primary)' }}
                  value={form.openingBalance}
                  onChange={(e) => setForm((f) => ({ ...f, openingBalance: parseFloat(e.target.value) || 0 }))}
                />
              </div>
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>Dr / Cr</span><span className="bm-ar">مدين / دائن</span></label>
                <select className="bm-u-sel" style={{ fontWeight: 700 }} value={form.drcr} onChange={(e) => setForm((f) => ({ ...f, drcr: e.target.value as DrCr }))}>
                  <option value="Dr">Dr (Debit)</option>
                  <option value="Cr">Cr (Credit)</option>
                </select>
              </div>
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>Category / Segment</span><span className="bm-ar">التصنيف</span></label>
                <input
                  type="text"
                  className="bm-u-in"
                  placeholder="e.g. Contractor / Import"
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="bm-sec-box">
          <div className="bm-sec-head">
            <span>TallyPrime &amp; KSA VAT Controls</span>
            <span className="bm-ar">خيارات الضريبة والحساب</span>
          </div>
          <div className="bm-sec-body">
            <div className="bm-f-grid-2" style={{ marginBottom: 6 }}>
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>VAT / Tax Classification</span><span className="bm-ar">التصنيف الضريبي</span></label>
                <select className="bm-u-sel" value={form.taxClass} onChange={(e) => setForm((f) => ({ ...f, taxClass: e.target.value }))}>
                  <option value="Not Applicable">Not Applicable</option>
                  <option value="VAT Output 15% (Sales)">VAT Output 15% (Sales)</option>
                  <option value="VAT Input 15% (Purchases)">VAT Input 15% (Purchases)</option>
                  <option value="Zero-Rated Supply (0%)">Zero-Rated Supply (0%)</option>
                  <option value="Exempt Supply">Exempt Supply</option>
                  <option value="RCM Import VAT">RCM Import VAT</option>
                </select>
              </div>
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>Default VAT %</span><span className="bm-ar">الضريبة</span></label>
                <select className="bm-u-sel" value={form.vatRate} onChange={(e) => setForm((f) => ({ ...f, vatRate: parseFloat(e.target.value) || 0 }))}>
                  <option value={15}>15% (KSA Standard)</option>
                  <option value={0}>0%</option>
                </select>
              </div>
            </div>
            <div className="bm-tgl-row">
              <span>Maintain Balances Bill-by-Bill</span>
              <label className="bm-sw">
                <input type="checkbox" checked={form.billByBill} onChange={(e) => setForm((f) => ({ ...f, billByBill: e.target.checked }))} />
                <span className="bm-sl"></span>
              </label>
            </div>
            <div className="bm-tgl-row">
              <span>Cost Centers Applicable</span>
              <label className="bm-sw">
                <input type="checkbox" checked={form.trackCostCenter} onChange={(e) => setForm((f) => ({ ...f, trackCostCenter: e.target.checked }))} />
                <span className="bm-sl"></span>
              </label>
            </div>
            <div className="bm-tgl-row">
              <span>Active Ledger</span>
              <label className="bm-sw">
                <input type="checkbox" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} />
                <span className="bm-sl"></span>
              </label>
            </div>
          </div>
        </div>
      </div>

      {isParty && (
        <div className="bm-sec-box">
          <div className="bm-sec-head">
            <span>{selectedGroup?.nameEn === 'Sundry Debtors' ? 'Sundry Debtors (Customer)' : 'Sundry Creditors (Supplier)'} · Full Tax, Credit &amp; Banking Details</span>
            <span className="bm-ar">بيانات العميل / المورد التفصيلية</span>
          </div>
          <div className="bm-sec-body">
            <div className="bm-f-grid-4" style={{ marginBottom: 8 }}>
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>KSA VAT No. (15-Digit)</span><span className="bm-ar">الرقم الضريبي</span></label>
                <input type="text" className="bm-u-in" maxLength={15} placeholder="3XXXXXXXXXXXXXX" style={{ fontWeight: 600 }} value={form.vatNo} onChange={(e) => setForm((f) => ({ ...f, vatNo: e.target.value }))} />
              </div>
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>CR Number (10-Digit)</span><span className="bm-ar">السجل التجاري</span></label>
                <input type="text" className="bm-u-in" maxLength={10} placeholder="10-digit CR" value={form.crNo} onChange={(e) => setForm((f) => ({ ...f, crNo: e.target.value }))} />
              </div>
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>700-Unified / Tax ID</span><span className="bm-ar">الرقم الموحد</span></label>
                <input type="text" className="bm-u-in" placeholder="700... or Foreign Tax ID" value={form.u700} onChange={(e) => setForm((f) => ({ ...f, u700: e.target.value }))} />
              </div>
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>SPL Short Address</span><span className="bm-ar">العنوان المختصر</span></label>
                <input type="text" className="bm-u-in" maxLength={8} placeholder="e.g. YNBM2210" value={form.spl} onChange={(e) => setForm((f) => ({ ...f, spl: e.target.value }))} />
              </div>

              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>Payment Terms</span><span className="bm-ar">شروط الدفع</span></label>
                <select className="bm-u-sel" value={form.paymentTerms} onChange={(e) => setForm((f) => ({ ...f, paymentTerms: e.target.value }))}>
                  <option value="Cash / Immediate">Cash / Immediate</option>
                  <option value="Net 15 Days">Net 15 Days</option>
                  <option value="Net 30 Days">Net 30 Days</option>
                  <option value="Net 45 Days">Net 45 Days</option>
                  <option value="Net 60 Days">Net 60 Days</option>
                  <option value="LC / TT Import">LC / TT Import</option>
                </select>
              </div>
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>Credit Limit (SAR)</span><span className="bm-ar">الحد الائتماني</span></label>
                <input type="number" className="bm-u-in bm-num" step="0.01" value={form.creditLimit} onChange={(e) => setForm((f) => ({ ...f, creditLimit: parseFloat(e.target.value) || 0 }))} />
              </div>
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>Credit Days</span><span className="bm-ar">أيام الائتمان</span></label>
                <input type="number" className="bm-u-in bm-num" value={form.creditDays} onChange={(e) => setForm((f) => ({ ...f, creditDays: parseInt(e.target.value, 10) || 0 }))} />
              </div>
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>Default Currency</span><span className="bm-ar">العملة</span></label>
                <select className="bm-u-sel" style={{ fontWeight: 700, color: 'var(--bm-primary)' }} value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}>
                  <option value="SAR">SAR · Saudi Riyal</option>
                  <option value="USD">USD · US Dollar</option>
                  <option value="EUR">EUR · Euro</option>
                </select>
              </div>

              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>Bank Name</span><span className="bm-ar">اسم البنك</span></label>
                <input type="text" className="bm-u-in" placeholder="e.g. Al Rajhi / SNB" value={form.bankName} onChange={(e) => setForm((f) => ({ ...f, bankName: e.target.value }))} />
              </div>
              <div className="bm-f-grp bm-span-2">
                <label className="bm-f-lbl"><span>IBAN / Bank Account No.</span><span className="bm-ar">الآيبان / الحساب</span></label>
                <input type="text" className="bm-u-in" style={{ fontFamily: 'monospace' }} placeholder="SA... or International IBAN/SWIFT" value={form.iban} onChange={(e) => setForm((f) => ({ ...f, iban: e.target.value }))} />
              </div>
              <div className="bm-f-grp">
                <label className="bm-f-lbl"><span>Account Manager / Buyer</span><span className="bm-ar">المسؤول</span></label>
                <input type="text" className="bm-u-in" placeholder="Sales / Procurement contact" value={form.accountOwner} onChange={(e) => setForm((f) => ({ ...f, accountOwner: e.target.value }))} />
              </div>
            </div>
          </div>
        </div>
      )}

      {isParty && (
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
    </>
  );
}

function StockMasterTab() {
  return (
    <div className="bm-sec-box">
      <div className="bm-placeholder">
        Stock Master is coming soon — share the mockup for this tab and it'll be built the same way as Ledger Master.
      </div>
    </div>
  );
}

function CostCenterTab() {
  return (
    <div className="bm-sec-box">
      <div className="bm-placeholder">
        Cost Center is coming soon — share the mockup for this tab and it'll be built the same way as Ledger Master.
      </div>
    </div>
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
          <button type="button" className={`bm-tab-btn${tab === 'costcenter' ? ' bm-active' : ''}`} onClick={() => setTab('costcenter')}>Cost Center</button>
        </div>

        <div className="bm-workspace">
          {tab === 'ledger' && <LedgerMasterTab companyId={companyId} />}
          {tab === 'stock' && <StockMasterTab />}
          {tab === 'costcenter' && <CostCenterTab />}
        </div>
      </div>
    </div>
  );
}
