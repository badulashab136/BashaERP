import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useCompany } from '../company/CompanyContext';
import { nextDocumentNumber } from '../lib/numbering';
import './AccountsPage.css';

// ── Tally Groups ───────────────────────────────────────────────────────────────
const TALLY_GROUPS = [
  'Capital Account', 'Reserves & Surplus', 'Loans (Liability)',
  'Current Liabilities', 'Fixed Assets', 'Investments',
  'Current Assets', 'Misc. Expenses (Asset)',
  'Sales Accounts', 'Purchase Accounts', 'Direct Income',
  'Indirect Income', 'Direct Expenses', 'Indirect Expenses',
  'Bank Accounts', 'Cash-in-Hand', 'Sundry Debtors', 'Sundry Creditors',
  'Stock-in-Hand', 'Duties & Taxes', 'Provisions',
  'Suspense Account', 'Branch / Divisions', 'Primary',
];

const ACCOUNT_TYPES = ['Asset', 'Liability', 'Equity', 'Income', 'Expense'] as const;
type AccountType = typeof ACCOUNT_TYPES[number];

// Sensible default type per Tally group, so existing/new accounts aren't left blank.
function defaultTypeForGroup(group: string): AccountType {
  const g = group.toLowerCase();
  if (g.includes('capital') || g.includes('reserves')) return 'Equity';
  if (g.includes('income')) return 'Income';
  if (g.includes('expense') || g.includes('purchase')) return 'Expense';
  if (g.includes('loan') || g.includes('liabilit') || g.includes('creditor') || g.includes('duties') || g.includes('provision')) return 'Liability';
  return 'Asset';
}

type Account = {
  id: string;
  name: string;
  nameAr: string;
  group: string;
  accountType: AccountType;
  parentId: string; // dbId of parent account, or '' for none
  openingBal: number;
  drCr: 'Dr' | 'Cr';
  notes: string;
  dbId?: string; // the real `accounts` table's row id, once synced (undefined = not yet synced)
};

/* The real `accounts` table has no dr_cr or notes column, so the sign of
   opening_balance carries Dr/Cr (negative = Cr) and `notes` stays local-only
   until those columns exist. account_type and parent_id, however, are real
   columns that were simply unused by this page until now. */
interface AccountRow { id: string; account_code: string | null; name_en: string; name_ar: string | null; account_group: string | null; account_type: string | null; parent_id: string | null; opening_balance: number | null }

function rowToAccount(r: AccountRow, existingNotes: string): Account {
  const bal = r.opening_balance ?? 0;
  const group = r.account_group || TALLY_GROUPS[0];
  return {
    id: r.account_code || r.id,
    dbId: r.id,
    name: r.name_en,
    nameAr: r.name_ar || '',
    group,
    accountType: (ACCOUNT_TYPES as readonly string[]).includes(r.account_type || '') ? (r.account_type as AccountType) : defaultTypeForGroup(group),
    parentId: r.parent_id || '',
    openingBal: Math.abs(bal),
    drCr: bal < 0 ? 'Cr' : 'Dr',
    notes: existingNotes,
  };
}

const STORAGE_KEY = 'ksa_erp_accounts_v1';

const SEED: Account[] = [
  { id: 'ACC-001', name: 'Cash',           nameAr: 'النقدية',         group: 'Cash-in-Hand',      accountType: 'Asset',     parentId: '', openingBal: 0,    drCr: 'Dr', notes: '' },
  { id: 'ACC-002', name: 'Bank - Al Rajhi', nameAr: 'بنك الراجحي',    group: 'Bank Accounts',     accountType: 'Asset',     parentId: '', openingBal: 0,    drCr: 'Dr', notes: '' },
  { id: 'ACC-003', name: 'Trade Debtors',  nameAr: 'مدينون تجاريون', group: 'Sundry Debtors',    accountType: 'Asset',     parentId: '', openingBal: 0,    drCr: 'Dr', notes: '' },
  { id: 'ACC-004', name: 'Trade Creditors',nameAr: 'دائنون تجاريون', group: 'Sundry Creditors',  accountType: 'Liability', parentId: '', openingBal: 0,    drCr: 'Cr', notes: '' },
  { id: 'ACC-005', name: 'VAT Payable',    nameAr: 'ضريبة القيمة المضافة المستحقة', group: 'Duties & Taxes', accountType: 'Liability', parentId: '', openingBal: 0, drCr: 'Cr', notes: '' },
  { id: 'ACC-006', name: 'Sales',          nameAr: 'المبيعات',        group: 'Sales Accounts',    accountType: 'Income',    parentId: '', openingBal: 0,    drCr: 'Cr', notes: '' },
  { id: 'ACC-007', name: 'Purchases',      nameAr: 'المشتريات',       group: 'Purchase Accounts', accountType: 'Expense',   parentId: '', openingBal: 0,    drCr: 'Dr', notes: '' },
];

function newId(list: Account[]) {
  const nums = list.map(a => parseInt(a.id.replace('ACC-', ''), 10)).filter(n => !isNaN(n));
  return `ACC-${String((nums.length ? Math.max(...nums) : 0) + 1).padStart(3, '0')}`;
}

function load(): Account[] {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') || SEED; }
  catch { return SEED; }
}

const EMPTY_FORM = (): Omit<Account, 'id'> => ({
  name: '', nameAr: '', group: TALLY_GROUPS[0], accountType: defaultTypeForGroup(TALLY_GROUPS[0]), parentId: '', openingBal: 0, drCr: 'Dr', notes: '',
});

// ── Dropdown ───────────────────────────────────────────────────────────────────
function AccDropdown({
  value, options, onChange, placeholder,
}: { value: string; options: string[]; onChange: (v: string) => void; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  return (
    <div className="acc-dd" ref={ref}>
      <div className={`acc-dd-trigger${open ? ' open' : ''}`} onClick={() => setOpen(o => !o)}>
        <span className={value ? '' : 'placeholder'}>{value || placeholder || 'Select…'}</span>
        <i className="fas fa-chevron-down" />
      </div>
      {open && (
        <div className="acc-dd-menu">
          {options.map(opt => (
            <div
              key={opt}
              className={`acc-dd-item${value === opt ? ' selected' : ''}`}
              onClick={() => { onChange(opt); setOpen(false); }}
            >{opt}</div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Toast ──────────────────────────────────────────────────────────────────────
function useToast() {
  const [msg, setMsg] = useState('');
  const show = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 2600); };
  const el = msg ? <div className="acc-toast">{msg}</div> : null;
  return { show, el };
}

// ── Main Page ──────────────────────────────────────────────────────────────────
export default function AccountsPage() {
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;
  const [accounts, setAccounts] = useState<Account[]>(load);
  const [form, setForm] = useState(EMPTY_FORM());
  const [editId, setEditId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Account | null>(null);
  const toast = useToast();

  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(accounts)); }, [accounts]);

  // Real data lives in the `accounts` table, scoped to the open company.
  useEffect(() => {
    if (!supabase || !companyId) return;
    let active = true;
    (async () => {
      const { data, error } = await supabase!.from('accounts').select('id, account_code, name_en, name_ar, account_group, account_type, parent_id, opening_balance').eq('company_id', companyId);
      if (!active || error || !data || data.length === 0) return;
      setAccounts((prev) => {
        const notesByCode = new Map(prev.map((a) => [a.id, a.notes]));
        return (data as AccountRow[]).map((r) => rowToAccount(r, notesByCode.get(r.account_code || r.id) || ''));
      });
    })();
    return () => { active = false; };
  }, [companyId]);

  const filtered = accounts.filter(a =>
    !search || a.name.toLowerCase().includes(search.toLowerCase()) ||
    a.nameAr.includes(search) || a.group.toLowerCase().includes(search.toLowerCase())
  );

  function openAdd() {
    setEditId(null);
    setForm(EMPTY_FORM());
    setDrawerOpen(true);
  }

  function openEdit(acc: Account) {
    setEditId(acc.id);
    setForm({ name: acc.name, nameAr: acc.nameAr, group: acc.group, accountType: acc.accountType, parentId: acc.parentId, openingBal: acc.openingBal, drCr: acc.drCr, notes: acc.notes });
    setDrawerOpen(true);
  }

  function closeDrawer() { setDrawerOpen(false); }

  function f(key: keyof Omit<Account, 'id'>, val: string | number) {
    setForm(p => ({ ...p, [key]: val }));
  }

  function signedBalance(a: Omit<Account, 'id'>) { return a.drCr === 'Cr' ? -Math.abs(a.openingBal) : Math.abs(a.openingBal); }

  async function syncAccount(id: string, dbId: string | undefined, a: Omit<Account, 'id'>): Promise<string | undefined> {
    if (!supabase || !companyId) return dbId;
    const payload = { company_id: companyId, account_code: id, name_en: a.name, name_ar: a.nameAr || null, account_group: a.group, account_type: a.accountType, parent_id: a.parentId || null, opening_balance: signedBalance(a) };
    if (dbId) {
      const { error } = await supabase.from('accounts').update(payload).eq('id', dbId);
      if (error) toast.show(`Saved locally, but could not sync: ${error.message}`);
      return dbId;
    }
    const { data, error } = await supabase.from('accounts').insert(payload).select('id').single();
    if (error) { toast.show(`Saved locally, but could not sync: ${error.message}`); return undefined; }
    return data?.id;
  }

  async function save() {
    if (!form.name.trim()) { toast.show('Account name is required'); return; }
    if (editId) {
      const existing = accounts.find((a) => a.id === editId);
      setAccounts(prev => prev.map(a => a.id === editId ? { ...a, ...form } : a));
      toast.show('Account updated');
      void syncAccount(editId, existing?.dbId, form);
    } else {
      // A gapless number from the DB when we can get one (safe under concurrent users);
      // otherwise fall back to the old client-side max+1 scan.
      const id = (companyId && await nextDocumentNumber(companyId, 'account', 'ACC-')) || newId(accounts);
      setAccounts(prev => [...prev, { id, ...form }]);
      toast.show(`${form.name} added`);
      void syncAccount(id, undefined, form).then((dbId) => {
        if (dbId) setAccounts((prev) => prev.map((a) => a.id === id ? { ...a, dbId } : a));
      });
    }
    closeDrawer();
  }

  function confirmDelete(acc: Account) { setDeleteTarget(acc); }
  function doDelete() {
    if (!deleteTarget) return;
    setAccounts(prev => prev.filter(a => a.id !== deleteTarget.id));
    toast.show(`${deleteTarget.name} deleted`);
    if (supabase && deleteTarget.dbId) void supabase.from('accounts').delete().eq('id', deleteTarget.dbId);
    setDeleteTarget(null);
  }

  function parentLabel(parentId: string) {
    const p = accounts.find(a => a.dbId === parentId);
    return p ? `${p.id} ${p.name}` : '';
  }

  function exportCSV() {
    const hdr = ['ID', 'Name', 'Name (AR)', 'Group', 'Type', 'Parent', 'Opening Bal', 'Dr/Cr', 'Notes'];
    const rows = accounts.map(a => [a.id, a.name, a.nameAr, a.group, a.accountType, parentLabel(a.parentId), a.openingBal, a.drCr, a.notes].map(v => `"${v}"`).join(','));
    const blob = new Blob([[hdr.join(','), ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'chart-of-accounts.csv'; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="acc-page">
      {toast.el}

      {/* Header */}
      <div className="acc-header">
        <div className="acc-header-left">
          <h1 className="acc-title">Chart of Accounts</h1>
          <p className="acc-subtitle">دليل الحسابات · {accounts.length} ledgers</p>
        </div>
        <div className="acc-header-actions">
          <button className="acc-btn-secondary" onClick={exportCSV}>
            <i className="fas fa-download" /> Export CSV
          </button>
          <button className="acc-btn-primary" onClick={openAdd}>
            <i className="fas fa-plus" /> New Account
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="acc-toolbar">
        <div className="acc-search-box">
          <i className="fas fa-search" />
          <input
            type="text"
            placeholder="Search by name or group…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          {search && <i className="fas fa-times acc-clear" onClick={() => setSearch('')} />}
        </div>
        <span className="acc-count">{filtered.length} of {accounts.length}</span>
      </div>

      {/* Table */}
      <div className="acc-table-wrap">
        <table className="acc-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Account Name</th>
              <th>اسم الحساب</th>
              <th>Group</th>
              <th>Type</th>
              <th>Parent</th>
              <th style={{ textAlign: 'right' }}>Opening Bal</th>
              <th>Dr/Cr</th>
              <th>Notes</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr><td colSpan={10} className="acc-empty">No accounts found</td></tr>
            )}
            {filtered.map(acc => (
              <tr key={acc.id}>
                <td><span className="acc-id-badge">{acc.id}</span></td>
                <td className="acc-name-cell">{acc.name}</td>
                <td className="acc-ar-cell">{acc.nameAr}</td>
                <td><span className="acc-group-tag">{acc.group}</span></td>
                <td><span className="acc-group-tag">{acc.accountType}</span></td>
                <td className="acc-notes-cell">{acc.parentId ? parentLabel(acc.parentId) : <span className="acc-zero">—</span>}</td>
                <td style={{ textAlign: 'right' }}>
                  {acc.openingBal !== 0
                    ? acc.openingBal.toLocaleString('en-US', { minimumFractionDigits: 2 })
                    : <span className="acc-zero">—</span>}
                </td>
                <td><span className={`acc-drcr${acc.drCr === 'Dr' ? ' dr' : ' cr'}`}>{acc.drCr}</span></td>
                <td className="acc-notes-cell">{acc.notes || <span className="acc-zero">—</span>}</td>
                <td className="acc-actions">
                  <button className="acc-icon-btn" title="Edit" onClick={() => openEdit(acc)}>
                    <i className="fas fa-pen" />
                  </button>
                  <button className="acc-icon-btn danger" title="Delete" onClick={() => confirmDelete(acc)}>
                    <i className="fas fa-trash" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Slide-over Drawer */}
      {drawerOpen && (
        <>
          <div className="acc-backdrop" onClick={closeDrawer} />
          <div className="acc-drawer">
            <div className="acc-drawer-header">
              <h2>{editId ? 'Edit Account' : 'New Account'}</h2>
              <button className="acc-close-btn" onClick={closeDrawer}><i className="fas fa-times" /></button>
            </div>
            <div className="acc-drawer-body">

              <label className="acc-label">Account Name (EN) *</label>
              <input
                className="line-input"
                type="text"
                placeholder="e.g. Trade Debtors"
                value={form.name}
                onChange={e => f('name', e.target.value)}
              />

              <label className="acc-label">اسم الحساب (AR)</label>
              <input
                className="line-input"
                type="text"
                dir="rtl"
                placeholder="مدينون تجاريون"
                value={form.nameAr}
                onChange={e => f('nameAr', e.target.value)}
              />

              <label className="acc-label">Group</label>
              <AccDropdown
                value={form.group}
                options={TALLY_GROUPS}
                onChange={v => f('group', v)}
              />

              <div className="acc-row-2">
                <div>
                  <label className="acc-label">Account Type</label>
                  <AccDropdown
                    value={form.accountType}
                    options={[...ACCOUNT_TYPES]}
                    onChange={v => f('accountType', v)}
                  />
                </div>
                <div>
                  <label className="acc-label">Parent Account</label>
                  <AccDropdown
                    value={form.parentId ? parentLabel(form.parentId) : ''}
                    options={['(None)', ...accounts.filter(a => a.id !== editId && a.dbId).map(a => `${a.id} ${a.name}`)]}
                    placeholder="(None)"
                    onChange={(v) => {
                      if (v === '(None)') { f('parentId', ''); return; }
                      const match = accounts.find(a => `${a.id} ${a.name}` === v);
                      f('parentId', match?.dbId || '');
                    }}
                  />
                </div>
              </div>

              <div className="acc-row-2">
                <div>
                  <label className="acc-label">Opening Balance</label>
                  <input
                    className="line-input"
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.openingBal}
                    onChange={e => f('openingBal', parseFloat(e.target.value) || 0)}
                  />
                </div>
                <div>
                  <label className="acc-label">Dr / Cr</label>
                  <div className="acc-drcr-toggle">
                    <button
                      className={`acc-drcr-btn${form.drCr === 'Dr' ? ' active-dr' : ''}`}
                      onClick={() => f('drCr', 'Dr')}
                      type="button"
                    >Dr</button>
                    <button
                      className={`acc-drcr-btn${form.drCr === 'Cr' ? ' active-cr' : ''}`}
                      onClick={() => f('drCr', 'Cr')}
                      type="button"
                    >Cr</button>
                  </div>
                </div>
              </div>

              <label className="acc-label">Notes</label>
              <input
                className="line-input"
                type="text"
                placeholder="Optional note"
                value={form.notes}
                onChange={e => f('notes', e.target.value)}
              />

            </div>
            <div className="acc-drawer-footer">
              <button className="acc-btn-secondary" onClick={closeDrawer}>Cancel</button>
              <button className="acc-btn-primary" onClick={save}>
                {editId ? 'Save Changes' : 'Add Account'}
              </button>
            </div>
          </div>
        </>
      )}

      {/* Delete confirm */}
      {deleteTarget && (
        <>
          <div className="acc-backdrop" onClick={() => setDeleteTarget(null)} />
          <div className="acc-confirm">
            <p>Delete <strong>{deleteTarget.name}</strong>?</p>
            <div className="acc-confirm-btns">
              <button className="acc-btn-secondary" onClick={() => setDeleteTarget(null)}>Cancel</button>
              <button className="acc-btn-danger" onClick={doDelete}>Delete</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
