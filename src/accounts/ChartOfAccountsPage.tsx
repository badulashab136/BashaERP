import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import './chartOfAccounts.css';

type Nature = 'Assets' | 'Liabilities' | 'Income' | 'Expenses';
type DrCr = 'Dr' | 'Cr';

interface AccountGroup {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  parentName: string;
  nature: Nature;
}

interface Ledger {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  groupId: string | null;
  tax: string;
  openingBalance: number;
  drcr: DrCr;
}

interface GroupRow {
  id: string;
  code: string;
  name_en: string;
  name_ar: string | null;
  parent_name: string;
  nature: string;
}
interface LedgerRow {
  id: string;
  code: string;
  name_en: string;
  name_ar: string | null;
  group_id: string | null;
  tax: string | null;
  opening_balance: number;
  drcr: string;
}

function rowToGroup(r: GroupRow): AccountGroup {
  return { id: r.id, code: r.code, nameEn: r.name_en, nameAr: r.name_ar || '', parentName: r.parent_name, nature: r.nature as Nature };
}
function rowToLedger(r: LedgerRow): Ledger {
  return {
    id: r.id,
    code: r.code,
    nameEn: r.name_en,
    nameAr: r.name_ar || '',
    groupId: r.group_id,
    tax: r.tax || '—',
    openingBalance: Number(r.opening_balance) || 0,
    drcr: (r.drcr as DrCr) || 'Dr',
  };
}

const DEFAULT_GROUPS: Array<Omit<AccountGroup, 'id'>> = [
  { code: '1000', nameEn: 'Fixed Assets', nameAr: 'الأصول الثابتة', parentName: 'Primary', nature: 'Assets' },
  { code: '1100', nameEn: 'Current Assets', nameAr: 'الأصول المتداولة', parentName: 'Primary', nature: 'Assets' },
  { code: '1110', nameEn: 'Stock-in-Hand', nameAr: 'المخزون السلعي', parentName: 'Current Assets', nature: 'Assets' },
  { code: '1120', nameEn: 'Sundry Debtors', nameAr: 'العملاء (المدينون)', parentName: 'Current Assets', nature: 'Assets' },
  { code: '1130', nameEn: 'Cash-in-Hand', nameAr: 'النقدية بالصندوق', parentName: 'Current Assets', nature: 'Assets' },
  { code: '1140', nameEn: 'Bank Accounts', nameAr: 'الحسابات البنكية', parentName: 'Current Assets', nature: 'Assets' },
  { code: '2000', nameEn: 'Capital Account', nameAr: 'رأس المال', parentName: 'Primary', nature: 'Liabilities' },
  { code: '2200', nameEn: 'Current Liabilities', nameAr: 'الالتزامات المتداولة', parentName: 'Primary', nature: 'Liabilities' },
  { code: '2210', nameEn: 'Sundry Creditors', nameAr: 'الموردون (الدائنون)', parentName: 'Current Liabilities', nature: 'Liabilities' },
  { code: '2220', nameEn: 'Duties & Taxes', nameAr: 'الرسوم والضرائب', parentName: 'Current Liabilities', nature: 'Liabilities' },
  { code: '3000', nameEn: 'Sales Accounts', nameAr: 'حسابات المبيعات', parentName: 'Primary', nature: 'Income' },
  { code: '4000', nameEn: 'Purchase Accounts', nameAr: 'حسابات المشتريات', parentName: 'Primary', nature: 'Expenses' },
  { code: '4100', nameEn: 'Direct Expenses', nameAr: 'المصاريف المباشرة', parentName: 'Primary', nature: 'Expenses' },
  { code: '4200', nameEn: 'Indirect Expenses', nameAr: 'المصاريف غير المباشرة', parentName: 'Primary', nature: 'Expenses' },
];

const DEFAULT_LEDGERS: Array<{
  code: string; nameEn: string; nameAr: string; groupNameEn: string; tax: string; openingBalance: number; drcr: DrCr;
}> = [
  { code: '1001', nameEn: 'Warehouse & Office Equipment', nameAr: 'معدات المستودع والمكتب', groupNameEn: 'Fixed Assets', tax: '—', openingBalance: 250000, drcr: 'Dr' },
  { code: '1111', nameEn: 'Main Warehouse Stock', nameAr: 'مخزون المستودع الرئيسي', groupNameEn: 'Stock-in-Hand', tax: '—', openingBalance: 420000, drcr: 'Dr' },
  { code: '1121', nameEn: 'Trade Debtors Control', nameAr: 'ذمم العملاء', groupNameEn: 'Sundry Debtors', tax: '—', openingBalance: 95000, drcr: 'Dr' },
  { code: '1131', nameEn: 'Cash in Hand (SAR)', nameAr: 'الصندوق الرئيسي', groupNameEn: 'Cash-in-Hand', tax: '—', openingBalance: 20000, drcr: 'Dr' },
  { code: '1141', nameEn: 'Al Rajhi Bank · SAR', nameAr: 'مصرف الراجحي · ريال', groupNameEn: 'Bank Accounts', tax: '—', openingBalance: 315000, drcr: 'Dr' },
  { code: '2001', nameEn: 'Share Capital', nameAr: 'رأس المال', groupNameEn: 'Capital Account', tax: '—', openingBalance: 900000, drcr: 'Cr' },
  { code: '2211', nameEn: 'Trade Creditors Control', nameAr: 'ذمم الموردين', groupNameEn: 'Sundry Creditors', tax: '—', openingBalance: 175000, drcr: 'Cr' },
  { code: '2221', nameEn: 'VAT Output 15%', nameAr: 'ضريبة مخرجات ١٥٪', groupNameEn: 'Duties & Taxes', tax: 'VAT Output 15%', openingBalance: 25000, drcr: 'Cr' },
  { code: '2222', nameEn: 'VAT Input 15%', nameAr: 'ضريبة مدخلات ١٥٪', groupNameEn: 'Duties & Taxes', tax: 'VAT Input 15%', openingBalance: 0, drcr: 'Dr' },
  { code: '3001', nameEn: 'Sales · KSA 15% VAT', nameAr: 'مبيعات محلية ١٥٪', groupNameEn: 'Sales Accounts', tax: 'VAT Output 15%', openingBalance: 0, drcr: 'Cr' },
  { code: '4001', nameEn: 'Purchases · Local & Import', nameAr: 'المشتريات', groupNameEn: 'Purchase Accounts', tax: 'VAT Input 15%', openingBalance: 0, drcr: 'Dr' },
  { code: '4101', nameEn: 'Freight & Customs Clearance', nameAr: 'الشحن والتخليص الجمركي', groupNameEn: 'Direct Expenses', tax: '—', openingBalance: 0, drcr: 'Dr' },
  { code: '4201', nameEn: 'Salaries & Rent Expenses', nameAr: 'الرواتب والإيجارات', groupNameEn: 'Indirect Expenses', tax: '—', openingBalance: 0, drcr: 'Dr' },
];

function fmt(n: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function badgeCls(nat: Nature): string {
  if (nat === 'Assets') return 'coa-b-assets';
  if (nat === 'Liabilities') return 'coa-b-liab';
  if (nat === 'Income') return 'coa-b-inc';
  return 'coa-b-exp';
}

interface LedgerForm {
  code: string;
  groupId: string;
  nameEn: string;
  nameAr: string;
  tax: string;
  opening: string;
  drcr: DrCr;
}
const BLANK_LEDGER_FORM: LedgerForm = { code: '', groupId: '', nameEn: '', nameAr: '', tax: '—', opening: '0.00', drcr: 'Dr' };

interface GroupForm {
  code: string;
  nameEn: string;
  nameAr: string;
  parentName: string;
  nature: Nature;
}
const BLANK_GROUP_FORM: GroupForm = { code: '', nameEn: '', nameAr: '', parentName: 'Primary', nature: 'Assets' };

interface ChartOfAccountsPageProps {
  companyId: string;
}

export function ChartOfAccountsPage({ companyId }: ChartOfAccountsPageProps) {
  const [groups, setGroups] = useState<AccountGroup[]>([]);
  const [ledgers, setLedgers] = useState<Ledger[]>([]);
  const [status, setStatus] = useState('Loading…');

  const [search, setSearch] = useState('');
  const [natureFilter, setNatureFilter] = useState<'All' | Nature>('All');
  const [groupFilter, setGroupFilter] = useState<'All' | string>('All');

  const [ledgerModalOpen, setLedgerModalOpen] = useState(false);
  const [ledgerEditId, setLedgerEditId] = useState<string | null>(null);
  const [ledgerForm, setLedgerForm] = useState<LedgerForm>(BLANK_LEDGER_FORM);

  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupEditId, setGroupEditId] = useState<string | null>(null);
  const [groupForm, setGroupForm] = useState<GroupForm>(BLANK_GROUP_FORM);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!supabase) {
        setStatus('Supabase not configured');
        return;
      }
      setStatus('Loading…');
      const { data: groupRows, error: gErr } = await supabase
        .from('account_groups')
        .select('*')
        .eq('company_id', companyId)
        .order('code');
      if (gErr) {
        if (!cancelled) setStatus('Could not load');
        return;
      }

      let finalGroupRows = groupRows as GroupRow[];
      if (finalGroupRows.length === 0) {
        const { data: inserted, error: seedErr } = await supabase
          .from('account_groups')
          .insert(DEFAULT_GROUPS.map((g) => ({
            company_id: companyId,
            code: g.code,
            name_en: g.nameEn,
            name_ar: g.nameAr,
            parent_name: g.parentName,
            nature: g.nature,
          })))
          .select('*');
        if (!seedErr && inserted) finalGroupRows = inserted as GroupRow[];
      }

      const { data: ledgerRows, error: lErr } = await supabase
        .from('ledgers')
        .select('*')
        .eq('company_id', companyId)
        .order('code');
      if (lErr) {
        if (!cancelled) setStatus('Could not load');
        return;
      }

      let finalLedgerRows = ledgerRows as LedgerRow[];
      if (finalLedgerRows.length === 0 && finalGroupRows.length > 0) {
        const byName = new Map(finalGroupRows.map((g) => [g.name_en, g.id]));
        const seedRows = DEFAULT_LEDGERS
          .filter((l) => byName.has(l.groupNameEn))
          .map((l) => ({
            company_id: companyId,
            code: l.code,
            name_en: l.nameEn,
            name_ar: l.nameAr,
            group_id: byName.get(l.groupNameEn) || null,
            tax: l.tax,
            opening_balance: l.openingBalance,
            drcr: l.drcr,
          }));
        if (seedRows.length) {
          const { data: insertedLedgers, error: seedLErr } = await supabase
            .from('ledgers')
            .insert(seedRows)
            .select('*');
          if (!seedLErr && insertedLedgers) finalLedgerRows = insertedLedgers as LedgerRow[];
        }
      }

      if (!cancelled) {
        setGroups(finalGroupRows.map(rowToGroup));
        setLedgers(finalLedgerRows.map(rowToLedger));
        setStatus('Balanced · متوازن');
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [companyId]);

  const groupById = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);

  const kpis = useMemo(() => {
    let dr = 0;
    let cr = 0;
    ledgers.forEach((l) => {
      if (l.drcr === 'Cr') cr += l.openingBalance;
      else dr += l.openingBalance;
    });
    const diff = Math.abs(dr - cr);
    return { groupsCount: groups.length, ledgersCount: ledgers.length, dr, cr, diff, balanced: diff < 0.01 };
  }, [groups, ledgers]);

  const q = search.trim().toLowerCase();

  const matchingLedgers = useMemo(() => {
    return ledgers.filter((l) => {
      const g = l.groupId ? groupById.get(l.groupId) : undefined;
      const lNat = g ? g.nature : 'Assets';
      const mq =
        !q ||
        l.code.toLowerCase().includes(q) ||
        l.nameEn.toLowerCase().includes(q) ||
        (l.nameAr || '').toLowerCase().includes(q) ||
        (g ? g.nameEn.toLowerCase().includes(q) : false);
      return mq && (natureFilter === 'All' || lNat === natureFilter) && (groupFilter === 'All' || l.groupId === groupFilter);
    });
  }, [ledgers, groupById, q, natureFilter, groupFilter]);

  type Row =
    | { kind: 'group'; group: AccountGroup; isSub: boolean; netStr: string }
    | { kind: 'ledger'; ledger: Ledger; isSub: boolean };

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    groups.forEach((g) => {
      if (natureFilter !== 'All' && g.nature !== natureFilter) return;
      if (groupFilter !== 'All' && g.id !== groupFilter) return;
      const kids = matchingLedgers.filter((l) => l.groupId === g.id);
      const gMatch =
        !q || g.code.toLowerCase().includes(q) || g.nameEn.toLowerCase().includes(q) || (g.nameAr || '').toLowerCase().includes(q);
      if (!kids.length && !gMatch) return;

      const isSub = g.parentName !== 'Primary';
      const net = kids.reduce((s, l) => s + (l.drcr === 'Cr' ? -l.openingBalance : l.openingBalance), 0);
      const netStr = net === 0 ? '—' : `${fmt(Math.abs(net))} ${net >= 0 ? 'Dr' : 'Cr'}`;

      out.push({ kind: 'group', group: g, isSub, netStr });
      kids.forEach((l) => out.push({ kind: 'ledger', ledger: l, isSub }));
    });
    return out;
  }, [groups, matchingLedgers, natureFilter, groupFilter, q]);

  function openCreateLedger() {
    setLedgerEditId(null);
    setLedgerForm({
      ...BLANK_LEDGER_FORM,
      code: String(4300 + ledgers.length),
      groupId: groups.find((g) => g.nameEn === 'Indirect Expenses')?.id || groups[0]?.id || '',
    });
    setLedgerModalOpen(true);
  }

  function openEditLedger(l: Ledger) {
    setLedgerEditId(l.id);
    setLedgerForm({
      code: l.code,
      groupId: l.groupId || '',
      nameEn: l.nameEn,
      nameAr: l.nameAr,
      tax: l.tax,
      opening: l.openingBalance.toFixed(2),
      drcr: l.drcr,
    });
    setLedgerModalOpen(true);
  }

  async function saveLedger() {
    if (!supabase) return;
    const code = ledgerForm.code.trim();
    const nameEn = ledgerForm.nameEn.trim();
    if (!code || !nameEn) return;
    const payload = {
      company_id: companyId,
      code,
      name_en: nameEn,
      name_ar: ledgerForm.nameAr.trim(),
      group_id: ledgerForm.groupId || null,
      tax: ledgerForm.tax,
      opening_balance: parseFloat(ledgerForm.opening) || 0,
      drcr: ledgerForm.drcr,
    };
    if (ledgerEditId) {
      const { error } = await supabase.from('ledgers').update(payload).eq('id', ledgerEditId);
      if (error) return;
      setLedgers((prev) => prev.map((l) => (l.id === ledgerEditId ? { ...l, ...rowToLedger({ id: ledgerEditId, ...payload } as LedgerRow) } : l)));
    } else {
      const { data, error } = await supabase.from('ledgers').insert(payload).select('*').single();
      if (error || !data) return;
      setLedgers((prev) => [...prev, rowToLedger(data as LedgerRow)]);
    }
    setLedgerModalOpen(false);
  }

  async function deleteLedger(id: string) {
    if (!supabase) return;
    if (!window.confirm('Delete this ledger? This cannot be undone.')) return;
    const { error } = await supabase.from('ledgers').delete().eq('id', id);
    if (error) return;
    setLedgers((prev) => prev.filter((l) => l.id !== id));
  }

  function openCreateGroup() {
    setGroupEditId(null);
    setGroupForm({ ...BLANK_GROUP_FORM, code: String(4300 + groups.length * 10) });
    setGroupModalOpen(true);
  }

  function openEditGroup(g: AccountGroup) {
    setGroupEditId(g.id);
    setGroupForm({ code: g.code, nameEn: g.nameEn, nameAr: g.nameAr, parentName: g.parentName, nature: g.nature });
    setGroupModalOpen(true);
  }

  async function saveGroup() {
    if (!supabase) return;
    const code = groupForm.code.trim();
    const nameEn = groupForm.nameEn.trim();
    if (!code || !nameEn) return;
    const payload = {
      company_id: companyId,
      code,
      name_en: nameEn,
      name_ar: groupForm.nameAr.trim(),
      parent_name: groupForm.parentName.trim() || 'Primary',
      nature: groupForm.nature,
    };
    if (groupEditId) {
      const { error } = await supabase.from('account_groups').update(payload).eq('id', groupEditId);
      if (error) return;
      setGroups((prev) => prev.map((g) => (g.id === groupEditId ? { ...g, ...rowToGroup({ id: groupEditId, ...payload } as GroupRow) } : g)));
    } else {
      const { data, error } = await supabase.from('account_groups').insert(payload).select('*').single();
      if (error || !data) return;
      setGroups((prev) => [...prev, rowToGroup(data as GroupRow)]);
    }
    setGroupModalOpen(false);
  }

  async function deleteGroup(g: AccountGroup) {
    if (!supabase) return;
    const hasChildren = ledgers.some((l) => l.groupId === g.id) || groups.some((other) => other.parentName === g.nameEn && other.id !== g.id);
    if (hasChildren) {
      window.alert('This group still has ledgers or sub-groups under it. Move or delete those first.');
      return;
    }
    if (!window.confirm(`Delete group "${g.nameEn}"? This cannot be undone.`)) return;
    const { error } = await supabase.from('account_groups').delete().eq('id', g.id);
    if (error) return;
    setGroups((prev) => prev.filter((x) => x.id !== g.id));
  }

  return (
    <div className="coa-page coa-embedded">
      <div className="coa-shell">
        <div className="coa-top-bar">
          <div className="coa-title-cluster">
            <strong style={{ color: 'var(--coa-primary)', fontSize: '12px' }}>Chart of Accounts · شجرة الحسابات</strong>
            <span className="coa-pill-status">{status}</span>
          </div>
          <div className="coa-action-cluster">
            <button type="button" className="coa-btn" onClick={openCreateGroup}>+ Group</button>
            <button type="button" className="coa-btn coa-primary" onClick={openCreateLedger}>+ Ledger</button>
          </div>
        </div>

        <div className="coa-workspace">
          <div className="coa-kpi-strip">
            <div className="coa-kpi-box">
              <span className="coa-kpi-label">Groups &amp; Ledgers</span>
              <span className="coa-kpi-val">{kpis.groupsCount} Groups · {kpis.ledgersCount} Ledgers</span>
              <span className="coa-kpi-sub" style={{ color: 'var(--coa-primary)' }}>TallyPrime Structure</span>
            </div>
            <div className="coa-kpi-box">
              <span className="coa-kpi-label">Opening Debit (Dr)</span>
              <span className="coa-kpi-val">SAR {fmt(kpis.dr)}</span>
              <span className="coa-kpi-sub" style={{ color: 'var(--coa-muted)' }}>Dr Balances</span>
            </div>
            <div className="coa-kpi-box">
              <span className="coa-kpi-label">Opening Credit (Cr)</span>
              <span className="coa-kpi-val">SAR {fmt(kpis.cr)}</span>
              <span className="coa-kpi-sub" style={{ color: 'var(--coa-muted)' }}>Cr Balances</span>
            </div>
            <div className="coa-kpi-box">
              <span className="coa-kpi-label">Trial Balance Diff</span>
              <span className="coa-kpi-val">SAR {fmt(kpis.diff)}</span>
              <span className="coa-kpi-sub" style={{ color: kpis.balanced ? 'var(--coa-success)' : 'var(--coa-warn)' }}>
                {kpis.balanced ? 'Dr = Cr' : 'Check Opening Balances'}
              </span>
            </div>
          </div>

          <div className="coa-filter-bar">
            <div className="coa-f-grp">
              <label className="coa-f-lbl"><span>Search Code, Ledger (EN / AR), or Group</span><span className="coa-ar">بحث</span></label>
              <input type="text" className="coa-u-in" placeholder="Type to filter..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="coa-f-grp">
              <label className="coa-f-lbl"><span>Nature</span><span className="coa-ar">الطبيعة</span></label>
              <select className="coa-u-sel" value={natureFilter} onChange={(e) => setNatureFilter(e.target.value as 'All' | Nature)}>
                <option value="All">All Natures</option>
                <option value="Assets">Assets · الأصول</option>
                <option value="Liabilities">Liabilities · الخصوم</option>
                <option value="Income">Income · الإيرادات</option>
                <option value="Expenses">Expenses · المصروفات</option>
              </select>
            </div>
            <div className="coa-f-grp">
              <label className="coa-f-lbl"><span>Under Group</span><span className="coa-ar">المجموعة</span></label>
              <select className="coa-u-sel" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
                <option value="All">All Groups</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>{g.code} · {g.nameEn}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="coa-sec-box">
            <div className="coa-sec-head">
              <span>TallyPrime Chart of Accounts (Groups &amp; Ledgers)</span>
              <span className="coa-ar">دليل الحسابات</span>
            </div>
            <table className="coa-c-table">
              <thead>
                <tr>
                  <th style={{ width: '9%' }}>Code</th>
                  <th style={{ width: '30%' }}>Account Group / Ledger (EN)</th>
                  <th style={{ width: '20%', textAlign: 'right' }}>الاسم بالعربي</th>
                  <th style={{ width: '10%' }}>Nature</th>
                  <th style={{ width: '9%' }}>ZATCA / Tax</th>
                  <th style={{ width: '11%', textAlign: 'right' }}>Opening (SAR)</th>
                  <th style={{ width: '11%', textAlign: 'center' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) =>
                  row.kind === 'group' ? (
                    <tr key={`g-${row.group.id}`} className={row.isSub ? 'coa-row-subgroup' : 'coa-row-group'}>
                      <td>{row.group.code}</td>
                      <td style={{ paddingLeft: row.isSub ? 20 : 8 }}>{row.isSub ? '↳ ' : ''}{row.group.nameEn}</td>
                      <td style={{ fontFamily: "'Cairo', sans-serif", textAlign: 'right' }}>{row.group.nameAr}</td>
                      <td><span className={`coa-nat-badge ${badgeCls(row.group.nature)}`}>{row.group.nature}</span></td>
                      <td style={{ fontSize: '9.5px', color: 'var(--coa-muted)' }}>Group</td>
                      <td style={{ textAlign: 'right' }}>{row.netStr}</td>
                      <td>
                        <div className="coa-row-actions">
                          <button type="button" className="coa-edit-btn" onClick={() => openEditGroup(row.group)} title="Edit group">✎</button>
                          <button type="button" className="coa-del-btn" onClick={() => deleteGroup(row.group)} title="Delete group">✕</button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    <tr
                      key={`l-${row.ledger.id}`}
                      className="coa-row-ledger coa-row-clickable"
                      onClick={() => openEditLedger(row.ledger)}
                    >
                      <td style={{ paddingLeft: 18, color: 'var(--coa-primary)', fontWeight: 700 }}>{row.ledger.code}</td>
                      <td style={{ paddingLeft: row.isSub ? 38 : 24 }}>• {row.ledger.nameEn}</td>
                      <td style={{ fontFamily: "'Cairo', sans-serif", textAlign: 'right', color: '#334155' }}>{row.ledger.nameAr}</td>
                      <td></td>
                      <td style={{ fontSize: '9.5px' }}>{row.ledger.tax}</td>
                      <td style={{ textAlign: 'right', fontWeight: 600, color: 'var(--coa-primary)' }}>
                        {row.ledger.openingBalance === 0 ? '0.00' : `${fmt(row.ledger.openingBalance)} ${row.ledger.drcr}`}
                      </td>
                      <td>
                        <div className="coa-row-actions">
                          <button
                            type="button"
                            className="coa-del-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteLedger(row.ledger.id);
                            }}
                            title="Delete ledger"
                          >
                            ✕
                          </button>
                        </div>
                      </td>
                    </tr>
                  ),
                )}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', color: 'var(--coa-muted)', padding: '14px' }}>
                      No matching groups or ledgers.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="coa-foot-bar">
          <span>Click any ledger row to edit · use ✕ to delete</span>
          <span>Base Currency: SAR · KSA 15% VAT</span>
        </div>
      </div>

      {ledgerModalOpen && (
        <div className="coa-modal-bg" onClick={(e) => e.target === e.currentTarget && setLedgerModalOpen(false)}>
          <div className="coa-modal-box">
            <div className="coa-sec-head" style={{ padding: '8px 12px', fontSize: '12px' }}>
              <span>{ledgerEditId ? `Edit Ledger · ${ledgerForm.code}` : 'Create Ledger · إنشاء حساب'}</span>
              <button
                type="button"
                onClick={() => setLedgerModalOpen(false)}
                style={{ border: 'none', background: 'none', color: 'var(--coa-primary)', fontWeight: 700, cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>
            <div className="coa-modal-body">
              <div className="coa-f-grp">
                <label className="coa-f-lbl"><span>Code *</span><span className="coa-ar">الرمز</span></label>
                <input
                  type="text"
                  className="coa-u-in"
                  style={{ fontWeight: 700, color: 'var(--coa-primary)' }}
                  value={ledgerForm.code}
                  onChange={(e) => setLedgerForm((f) => ({ ...f, code: e.target.value }))}
                />
              </div>
              <div className="coa-f-grp">
                <label className="coa-f-lbl"><span>Under Group *</span><span className="coa-ar">تحت مجموعة</span></label>
                <select
                  className="coa-u-sel"
                  value={ledgerForm.groupId}
                  onChange={(e) => setLedgerForm((f) => ({ ...f, groupId: e.target.value }))}
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>{g.code} · {g.nameEn}</option>
                  ))}
                </select>
              </div>
              <div className="coa-f-grp">
                <label className="coa-f-lbl"><span>Ledger Name (EN) *</span><span className="coa-ar">الاسم إنجليزي</span></label>
                <input
                  type="text"
                  className="coa-u-in"
                  value={ledgerForm.nameEn}
                  onChange={(e) => setLedgerForm((f) => ({ ...f, nameEn: e.target.value }))}
                />
              </div>
              <div className="coa-f-grp">
                <label className="coa-f-lbl"><span>Ledger Name (AR)</span><span className="coa-ar">الاسم عربي</span></label>
                <input
                  type="text"
                  className="coa-u-in coa-ar"
                  value={ledgerForm.nameAr}
                  onChange={(e) => setLedgerForm((f) => ({ ...f, nameAr: e.target.value }))}
                />
              </div>
              <div className="coa-f-grp">
                <label className="coa-f-lbl"><span>ZATCA / Tax Mapping</span><span className="coa-ar">الضريبة</span></label>
                <select
                  className="coa-u-sel"
                  value={ledgerForm.tax}
                  onChange={(e) => setLedgerForm((f) => ({ ...f, tax: e.target.value }))}
                >
                  <option value="—">None</option>
                  <option value="VAT Output 15%">VAT Output 15%</option>
                  <option value="VAT Input 15%">VAT Input 15%</option>
                  <option value="Zero-Rated 0%">Zero-Rated 0%</option>
                  <option value="Exempt">Exempt</option>
                </select>
              </div>
              <div className="coa-f-grp">
                <label className="coa-f-lbl"><span>Opening Balance &amp; Dr/Cr</span><span className="coa-ar">الرصيد الافتتاحي</span></label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="number"
                    className="coa-u-in coa-num"
                    step="0.01"
                    value={ledgerForm.opening}
                    onChange={(e) => setLedgerForm((f) => ({ ...f, opening: e.target.value }))}
                  />
                  <select
                    className="coa-u-sel"
                    style={{ width: 70, fontWeight: 700 }}
                    value={ledgerForm.drcr}
                    onChange={(e) => setLedgerForm((f) => ({ ...f, drcr: e.target.value as DrCr }))}
                  >
                    <option value="Dr">Dr</option>
                    <option value="Cr">Cr</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="coa-modal-foot">
              <button type="button" className="coa-btn" onClick={() => setLedgerModalOpen(false)}>Cancel</button>
              <button type="button" className="coa-btn coa-primary" onClick={saveLedger}>Save Ledger</button>
            </div>
          </div>
        </div>
      )}

      {groupModalOpen && (
        <div className="coa-modal-bg" onClick={(e) => e.target === e.currentTarget && setGroupModalOpen(false)}>
          <div className="coa-modal-box coa-modal-narrow">
            <div className="coa-sec-head" style={{ padding: '8px 12px', fontSize: '12px' }}>
              <span>{groupEditId ? `Edit Group · ${groupForm.code}` : 'Create Group · إنشاء مجموعة'}</span>
              <button
                type="button"
                onClick={() => setGroupModalOpen(false)}
                style={{ border: 'none', background: 'none', color: 'var(--coa-primary)', fontWeight: 700, cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>
            <div className="coa-modal-body">
              <div className="coa-f-grp">
                <label className="coa-f-lbl"><span>Group Code *</span></label>
                <input
                  type="text"
                  className="coa-u-in"
                  style={{ fontWeight: 700, color: 'var(--coa-primary)' }}
                  value={groupForm.code}
                  onChange={(e) => setGroupForm((f) => ({ ...f, code: e.target.value }))}
                />
              </div>
              <div className="coa-f-grp">
                <label className="coa-f-lbl"><span>Nature *</span></label>
                <select
                  className="coa-u-sel"
                  value={groupForm.nature}
                  onChange={(e) => setGroupForm((f) => ({ ...f, nature: e.target.value as Nature }))}
                >
                  <option value="Assets">Assets</option>
                  <option value="Liabilities">Liabilities</option>
                  <option value="Income">Income</option>
                  <option value="Expenses">Expenses</option>
                </select>
              </div>
              <div className="coa-f-grp">
                <label className="coa-f-lbl"><span>Group Name (EN) *</span></label>
                <input
                  type="text"
                  className="coa-u-in"
                  value={groupForm.nameEn}
                  onChange={(e) => setGroupForm((f) => ({ ...f, nameEn: e.target.value }))}
                />
              </div>
              <div className="coa-f-grp">
                <label className="coa-f-lbl"><span>Group Name (AR)</span></label>
                <input
                  type="text"
                  className="coa-u-in coa-ar"
                  value={groupForm.nameAr}
                  onChange={(e) => setGroupForm((f) => ({ ...f, nameAr: e.target.value }))}
                />
              </div>
              <div className="coa-f-grp coa-span-2">
                <label className="coa-f-lbl"><span>Parent Group</span></label>
                <input
                  type="text"
                  className="coa-u-in"
                  value={groupForm.parentName}
                  onChange={(e) => setGroupForm((f) => ({ ...f, parentName: e.target.value }))}
                />
              </div>
            </div>
            <div className="coa-modal-foot">
              <button type="button" className="coa-btn" onClick={() => setGroupModalOpen(false)}>Cancel</button>
              <button type="button" className="coa-btn coa-primary" onClick={saveGroup}>Save Group</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
