import { useEffect, useMemo, useState } from 'react';
import './VoucherFormPage.css';
import SearchableDropdown from '../components/SearchableDropdown';
import { loadApprovalRulesCache } from '../company/CompanyProfilePage';
import { useCompany } from '../company/CompanyContext';
import { useAuth } from '../auth/AuthProvider';
import { fetchMasterRows } from '../lib/masterRows';
import { getBanks, type Bank } from '../lib/db';
import { nextDocumentNumber } from '../lib/numbering';
import { supabase } from '../lib/supabase';
import {
  blankVoucher, blankVoucherLine, fetchVouchers, upsertVoucher, deleteVoucher, postVoucherBalances,
  fetchOutstandingDocs, type Voucher, type VoucherLine, type VoucherType, type PartyType, type VoucherMode,
  type OutstandingDoc,
} from '../lib/vouchers';

interface NameRef { id: string; name: string; }
interface AccountRef { id: string; name: string; code: string; }

function loadApproverNames(): string[] { return loadApprovalRulesCache().approvers; }
function money(n: number) { return (n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function todayStr() { return new Date().toISOString().slice(0, 10); }

interface VoucherFormPageProps {
  voucherType: VoucherType;
}

const PAYMENT_MODES: { value: string; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank Transfer' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'card', label: 'Card' },
];

export default function VoucherFormPage({ voucherType }: VoucherFormPageProps) {
  const { company } = useCompany();
  const { session } = useAuth();
  const companyId = company?.companyId || '';
  const userId = session?.user?.id || null;

  const isReceipt = voucherType === 'receipt';
  const title = isReceipt ? 'Receipt Voucher' : 'Payment Voucher';
  const partyLabel = isReceipt ? 'Received From' : 'Paid To';
  const docTypeKey = isReceipt ? 'receipt_voucher' : 'payment_voucher';
  const defaultPrefix = isReceipt ? 'RV-' : 'PV-';

  const [view, setView] = useState<'list' | 'form'>('list');
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [toast, setToast] = useState('');

  const [customers, setCustomers] = useState<NameRef[]>([]);
  const [suppliers, setSuppliers] = useState<NameRef[]>([]);
  const [accounts, setAccounts] = useState<AccountRef[]>([]);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [approverNames, setApproverNames] = useState<string[]>(loadApproverNames);

  const [form, setForm] = useState<Voucher>(() => blankVoucher(voucherType));
  const [outstanding, setOutstanding] = useState<OutstandingDoc[]>([]); // Single mode, header party
  const [lineOutstanding, setLineOutstanding] = useState<Record<string, OutstandingDoc[]>>({}); // Multiple mode, per line id
  const [confirmDelete, setConfirmDelete] = useState<Voucher | null>(null);

  function showToast(msg: string) { setToast(msg); setTimeout(() => setToast(''), 2800); }

  async function reload() {
    if (!companyId) return;
    setLoading(true);
    const { vouchers: rows, error } = await fetchVouchers(companyId, voucherType);
    setLoading(false);
    if (error) { showToast(`Could not load: ${error}`); return; }
    setVouchers(rows);
  }

  useEffect(() => { reload(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [companyId, voucherType]);

  useEffect(() => {
    if (!companyId) return;
    (async () => {
      const [custRes, supRes] = await Promise.all([
        fetchMasterRows<{ nameEn: string }>(companyId, 'customers'),
        fetchMasterRows<{ nameEn: string }>(companyId, 'suppliers'),
      ]);
      setCustomers(custRes.rows.map(r => ({ id: r.id, name: r.data.nameEn })).sort((a, b) => a.name.localeCompare(b.name)));
      setSuppliers(supRes.rows.map(r => ({ id: r.id, name: r.data.nameEn })).sort((a, b) => a.name.localeCompare(b.name)));
      if (supabase) {
        const { data } = await supabase.from('accounts').select('id, name_en, account_code')
          .eq('company_id', companyId).eq('active', true).order('account_code');
        setAccounts((data ?? []).map((a: { id: string; name_en: string; account_code: string | null }) =>
          ({ id: a.id, name: a.name_en, code: a.account_code || '' })));
      }
      setBanks(await getBanks(companyId));
      setApproverNames(loadApproverNames());
    })();
  }, [companyId]);

  function idByName(list: NameRef[], name: string) { return list.find(x => x.name === name)?.id || null; }
  function accIdByName(name: string) { return accounts.find(a => a.name === name)?.id || null; }

  function openNew() {
    setForm(blankVoucher(voucherType));
    setOutstanding([]);
    setLineOutstanding({});
    setView('form');
  }

  function openEdit(v: Voucher) {
    setForm(v);
    setView('form');
    if (v.mode === 'single' && v.partyId && (v.partyType === 'customer' || v.partyType === 'supplier')) {
      loadOutstandingForHeader(v.partyType, v.partyId, v.id);
    }
    if (v.mode === 'multiple') {
      v.lines.forEach(l => {
        if (l.partyId && (l.partyType === 'customer' || l.partyType === 'supplier')) loadOutstandingForLine(l.id, l.partyType, l.partyId, v.id);
      });
    }
  }

  async function loadOutstandingForHeader(partyType: 'customer' | 'supplier', partyId: string, excludeId?: string) {
    const docs = await fetchOutstandingDocs(companyId, partyType, partyId, excludeId);
    setOutstanding(docs);
  }
  async function loadOutstandingForLine(lineId: string, partyType: 'customer' | 'supplier', partyId: string, excludeId?: string) {
    const docs = await fetchOutstandingDocs(companyId, partyType, partyId, excludeId);
    setLineOutstanding(prev => ({ ...prev, [lineId]: docs }));
  }

  const locked = form.status === 'Approved' || form.status === 'Cancelled';

  // ── Single mode: party + bill-wise allocation ──────────────────────────────
  function setHeaderPartyType(pt: PartyType) {
    setForm(f => ({ ...f, partyType: pt, partyId: null, partyName: '', lines: [] }));
    setOutstanding([]);
  }
  function setHeaderParty(name: string) {
    if (form.partyType === 'other') {
      const id = accIdByName(name);
      setForm(f => ({ ...f, partyName: name, partyId: id, lines: id ? f.lines : [] }));
      return;
    }
    const list = form.partyType === 'customer' ? customers : suppliers;
    const id = idByName(list, name);
    setForm(f => ({ ...f, partyName: name, partyId: id, lines: [] }));
    setOutstanding([]);
    if (id && (form.partyType === 'customer' || form.partyType === 'supplier')) {
      loadOutstandingForHeader(form.partyType, id, form.id);
    }
  }
  function setAllocation(docId: string, docNumber: string, amount: number) {
    setForm(f => {
      const others = f.lines.filter(l => l.againstDocId !== docId);
      const next = amount > 0
        ? [...others, { ...blankVoucherLine(0), partyType: f.partyType as PartyType, partyId: f.partyId, partyName: f.partyName,
            againstDocType: (isReceipt ? 'sales_invoice' : 'purchase_invoice') as 'sales_invoice' | 'purchase_invoice',
            againstDocId: docId, againstDocNumber: docNumber, amount }]
        : others;
      return { ...f, lines: renumber(next) };
    });
  }
  function setOnAccountAmount(amount: number) {
    setForm(f => {
      const others = f.lines.filter(l => l.againstDocId !== null);
      const next = amount > 0
        ? [...others, { ...blankVoucherLine(0), partyType: f.partyType as PartyType, partyId: f.partyId, partyName: f.partyName, amount }]
        : others;
      return { ...f, lines: renumber(next) };
    });
  }
  function renumber(lines: VoucherLine[]): VoucherLine[] { return lines.map((l, i) => ({ ...l, lineNo: i + 1 })); }

  const allocatedTotal = useMemo(() => form.lines.reduce((s, l) => s + l.amount, 0), [form.lines]);
  const onAccountAmount = form.lines.find(l => l.againstDocId === null)?.amount || 0;

  // ── Multiple mode: free rows ────────────────────────────────────────────────
  function addRow() {
    setForm(f => ({ ...f, lines: [...f.lines, blankVoucherLine(f.lines.length + 1)] }));
  }
  function removeRow(id: string) {
    setForm(f => ({ ...f, lines: renumber(f.lines.filter(l => l.id !== id)) }));
    setLineOutstanding(prev => { const { [id]: _drop, ...rest } = prev; return rest; });
  }
  function updateRow(id: string, patch: Partial<VoucherLine>) {
    setForm(f => ({ ...f, lines: f.lines.map(l => l.id === id ? { ...l, ...patch } : l) }));
  }
  function setRowPartyType(id: string, pt: PartyType) {
    updateRow(id, { partyType: pt, partyId: null, partyName: '', accountId: null, accountName: '', againstDocId: null, againstDocNumber: null });
  }
  function setRowParty(id: string, name: string) {
    const line = form.lines.find(l => l.id === id);
    if (!line) return;
    if (line.partyType === 'other') {
      const accId = accIdByName(name);
      updateRow(id, { partyName: name, accountId: accId });
      return;
    }
    const list = line.partyType === 'customer' ? customers : suppliers;
    const pid = idByName(list, name);
    updateRow(id, { partyName: name, partyId: pid, againstDocId: null, againstDocNumber: null });
    if (pid && (line.partyType === 'customer' || line.partyType === 'supplier')) loadOutstandingForLine(id, line.partyType, pid, form.id);
  }
  function setRowAgainstDoc(id: string, docId: string) {
    const docs = lineOutstanding[id] || [];
    const doc = docs.find(d => d.id === docId);
    updateRow(id, {
      againstDocId: docId || null,
      againstDocNumber: doc?.docNumber || null,
      againstDocType: isReceipt ? 'sales_invoice' : 'purchase_invoice',
    });
  }

  const multipleTotal = useMemo(() => form.lines.reduce((s, l) => s + (l.amount || 0), 0), [form.lines]);
  const totalAmount = form.mode === 'single' ? allocatedTotal : multipleTotal;

  // ── Save / workflow ──────────────────────────────────────────────────────────
  function validate(forSubmit: boolean): string | null {
    if (totalAmount <= 0) return 'Enter at least one amount greater than zero.';
    if (form.cashBankType === 'bank' && !form.bankId) return 'Choose a bank account.';
    if (form.mode === 'single') {
      if (!form.partyId) return `Choose who the voucher is ${isReceipt ? 'received from' : 'paid to'}.`;
    } else {
      if (!form.lines.length) return 'Add at least one ledger line.';
      for (const l of form.lines) {
        if (l.amount <= 0) return `Line ${l.lineNo}: amount must be more than zero.`;
        if (l.partyType === 'other' ? !l.accountId : !l.partyId) return `Line ${l.lineNo}: choose a ledger.`;
      }
    }
    if (forSubmit && !form.voucherDate) return 'Choose a voucher date.';
    return null;
  }

  async function doSave(status: Voucher['status']) {
    const err = validate(status !== 'Draft');
    if (err) { showToast(err); return; }
    let v: Voucher = { ...form, status, amount: totalAmount };
    if (!v.voucherNumber && status !== 'Draft') {
      const n = await nextDocumentNumber(companyId, docTypeKey, defaultPrefix);
      if (n) v.voucherNumber = n;
    }
    if (!v.voucherNumber) v.voucherNumber = `${defaultPrefix}DRAFT-${v.id.slice(0, 6)}`;

    const wasApproved = form.postedAmount > 0;
    const willBeApproved = status === 'Approved';
    if (willBeApproved && !wasApproved) {
      await postVoucherBalances(companyId, v, false);
      v = { ...v, postedAmount: 1 };
    } else if (!willBeApproved && wasApproved) {
      await postVoucherBalances(companyId, v, true);
      v = { ...v, postedAmount: 0 };
    }
    if (status === 'Approved' && !v.approvedOn) v = { ...v, approvedOn: todayStr() };

    const saveErr = await upsertVoucher(companyId, userId, v);
    if (saveErr) { showToast(`Could not save: ${saveErr}`); return; }
    showToast(status === 'Approved' ? 'Voucher approved.' : status === 'Pending Approval' ? 'Submitted for approval.' : status === 'Cancelled' ? 'Voucher cancelled.' : 'Saved as draft.');
    setForm(v);
    await reload();
    setView('list');
  }

  async function doDelete(v: Voucher) {
    if (v.postedAmount > 0) { await postVoucherBalances(companyId, v, true); }
    const err = await deleteVoucher(v.id);
    if (err) { showToast(`Could not delete: ${err}`); return; }
    setConfirmDelete(null);
    showToast('Voucher deleted.');
    await reload();
  }

  const filtered = vouchers.filter(v => {
    const q = search.trim().toLowerCase();
    const matchQ = !q || v.voucherNumber.toLowerCase().includes(q) || v.partyName.toLowerCase().includes(q);
    const matchS = statusFilter === 'All' || v.status === statusFilter;
    return matchQ && matchS;
  });

  const approvalStep = form.status === 'Draft' ? 1 : form.status === 'Pending Approval' ? 2 : 3;

  // ───────────────────────────────────────────────────────────────────────────
  if (view === 'list') {
    return (
      <div className="vch-page">
        <div className="vch-header">
          <div>
            <div className="vch-title">{title}</div>
            <div className="vch-subtitle">{isReceipt ? 'Money received from customers or others' : 'Money paid to suppliers or others'}</div>
          </div>
          <div className="vch-header-actions">
            <button className="btn-primary" onClick={openNew}><i className="fa-solid fa-plus" /> New {title}</button>
          </div>
        </div>

        <div className="vch-toolbar">
          <div className="vch-search-wrap">
            <i className="fa-solid fa-magnifying-glass vch-search-icon" />
            <input className="vch-search" placeholder="Search voucher no. or party…" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <select className="vch-status-filter" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            {['All', 'Draft', 'Pending Approval', 'Approved', 'Cancelled'].map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>

        <div className="vch-table-wrap">
          <table className="vch-table">
            <thead>
              <tr>
                <th>Voucher No.</th><th>Date</th><th>{isReceipt ? 'Received From' : 'Paid To'}</th>
                <th>Mode</th><th>Amount</th><th>Status</th><th />
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={7} className="vch-empty-row">Loading…</td></tr>}
              {!loading && filtered.length === 0 && <tr><td colSpan={7} className="vch-empty-row">No {title.toLowerCase()}s yet.</td></tr>}
              {!loading && filtered.map(v => (
                <tr key={v.id}>
                  <td className="vch-cell-strong">{v.voucherNumber}</td>
                  <td>{v.voucherDate}</td>
                  <td>{v.mode === 'multiple' ? <span className="vch-cell-muted">Multiple</span> : (v.partyName || '—')}</td>
                  <td>{v.mode === 'single' ? 'Single' : 'Multiple'}</td>
                  <td>{money(v.amount)}</td>
                  <td><span className={`vch-status-badge vch-status-${v.status.toLowerCase().replace(/\s+/g, '-')}`}>{v.status}</span></td>
                  <td>
                    <div className="vch-row-actions">
                      <button className="vch-action-btn" onClick={() => openEdit(v)} title="Open"><i className="fa-solid fa-pen" /></button>
                      {v.status === 'Draft' && (
                        <button className="vch-action-btn danger" onClick={() => setConfirmDelete(v)} title="Delete"><i className="fa-solid fa-trash" /></button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {confirmDelete && (
          <div className="vch-confirm-overlay" onClick={() => setConfirmDelete(null)}>
            <div className="vch-confirm-box" onClick={e => e.stopPropagation()}>
              <div className="vch-confirm-title">Delete {confirmDelete.voucherNumber}?</div>
              <div className="vch-confirm-body">This cannot be undone.</div>
              <div className="vch-confirm-actions">
                <button className="btn-secondary" onClick={() => setConfirmDelete(null)}>Cancel</button>
                <button className="btn-danger" onClick={() => doDelete(confirmDelete)}>Delete</button>
              </div>
            </div>
          </div>
        )}
        {toast && <div className="vch-toast">{toast}</div>}
      </div>
    );
  }

  // ─── Form view ───────────────────────────────────────────────────────────
  const partyOptions = form.partyType === 'customer' ? customers.map(c => c.name)
    : form.partyType === 'supplier' ? suppliers.map(s => s.name)
    : accounts.map(a => a.name);

  return (
    <div className="vch-page vch-edit-view">
      <div className="vch-header">
        <div>
          <button className="vch-link-cancel" onClick={() => setView('list')}><i className="fa-solid fa-arrow-left" /> Back</button>
          <div className="vch-title" style={{ marginTop: 6 }}>{form.voucherNumber || `New ${title}`}</div>
          <div className="vch-subtitle">{form.voucherDate}</div>
        </div>
      </div>

      <div className="vch-mode-toggle">
        <button className={`vch-mode-btn${form.mode === 'single' ? ' active' : ''}`} disabled={locked}
          onClick={() => setForm(f => ({ ...f, mode: 'single' as VoucherMode, lines: [] }))}>
          <i className="fa-solid fa-user" /> Single
        </button>
        <button className={`vch-mode-btn${form.mode === 'multiple' ? ' active' : ''}`} disabled={locked}
          onClick={() => setForm(f => ({ ...f, mode: 'multiple' as VoucherMode, lines: [], partyId: null, partyName: '' }))}>
          <i className="fa-solid fa-users" /> Multiple
        </button>
      </div>

      <div className="minimal-card" style={{ marginBottom: 16 }}>
        <div className="section-heading">Voucher Details</div>
        <div className="field-group">
          <div>
            <div className="field-label">Voucher Number</div>
            <input className="line-input" value={form.voucherNumber} readOnly placeholder="Auto on save" />
          </div>
          <div>
            <div className="field-label">Voucher Date</div>
            <input className="line-input" type="date" value={form.voucherDate} disabled={locked}
              onChange={e => setForm(f => ({ ...f, voucherDate: e.target.value }))} />
          </div>
          <div>
            <div className="field-label">Cash / Bank</div>
            <select className="line-input" value={form.cashBankType} disabled={locked}
              onChange={e => setForm(f => ({ ...f, cashBankType: e.target.value as 'cash' | 'bank', bankId: e.target.value === 'cash' ? null : f.bankId, paymentMode: e.target.value === 'cash' ? 'cash' : f.paymentMode }))}>
              <option value="cash">Cash</option>
              <option value="bank">Bank</option>
            </select>
          </div>
          {form.cashBankType === 'bank' && (
            <div>
              <div className="field-label">Bank Account</div>
              <SearchableDropdown
                value={banks.find(b => b.id === form.bankId)?.account_label || banks.find(b => b.id === form.bankId)?.bank_name || ''}
                onChange={name => { const b = banks.find(bb => (bb.account_label || bb.bank_name) === name); setForm(f => ({ ...f, bankId: b?.id || null })); }}
                options={banks.map(b => b.account_label || b.bank_name)}
                allowFreeText={false} placeholder="Select bank account" disabled={locked}
              />
            </div>
          )}
          {form.cashBankType === 'bank' && (
            <div>
              <div className="field-label">Payment Mode</div>
              <select className="line-input" value={form.paymentMode} disabled={locked}
                onChange={e => setForm(f => ({ ...f, paymentMode: e.target.value as Voucher['paymentMode'] }))}>
                {PAYMENT_MODES.filter(m => m.value !== 'cash').map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </div>
          )}
          {(form.paymentMode === 'cheque' || form.paymentMode === 'bank_transfer' || form.paymentMode === 'card') && (
            <>
              <div>
                <div className="field-label">{form.paymentMode === 'cheque' ? 'Cheque No.' : 'Reference No.'}</div>
                <input className="line-input" value={form.referenceNo} disabled={locked}
                  onChange={e => setForm(f => ({ ...f, referenceNo: e.target.value }))} />
              </div>
              <div>
                <div className="field-label">{form.paymentMode === 'cheque' ? 'Cheque Date' : 'Reference Date'}</div>
                <input className="line-input" type="date" value={form.referenceDate} disabled={locked}
                  onChange={e => setForm(f => ({ ...f, referenceDate: e.target.value }))} />
              </div>
            </>
          )}
        </div>
        <div style={{ marginTop: 12 }}>
          <div className="field-label">Narration</div>
          <textarea className="vch-notes" value={form.narration} disabled={locked}
            onChange={e => setForm(f => ({ ...f, narration: e.target.value }))} placeholder="Short note for this voucher…" />
        </div>
      </div>

      {form.mode === 'single' ? (
        <div className="minimal-card" style={{ marginBottom: 16 }}>
          <div className="section-heading">{partyLabel}</div>
          <div className="field-group">
            <div>
              <div className="field-label">Ledger Type</div>
              <select className="line-input" value={form.partyType} disabled={locked}
                onChange={e => setHeaderPartyType(e.target.value as PartyType)}>
                <option value="customer">Customer</option>
                <option value="supplier">Supplier</option>
                <option value="other">Other Ledger</option>
              </select>
            </div>
            <div>
              <div className="field-label">{form.partyType === 'other' ? 'Account' : form.partyType === 'customer' ? 'Customer' : 'Supplier'}</div>
              <SearchableDropdown value={form.partyName} onChange={setHeaderParty} options={partyOptions}
                allowFreeText={false} placeholder={`Select ${form.partyType === 'other' ? 'account' : form.partyType}`} disabled={locked} />
            </div>
          </div>

          {form.partyType !== 'other' && form.partyId && (
            <div className="vch-lines-table-wrap" style={{ marginTop: 14 }}>
              <table className="vch-lines-table">
                <thead><tr><th>Invoice</th><th>Date</th><th style={{ textAlign: 'right' }}>Balance Due</th><th style={{ textAlign: 'right' }}>Allocate</th></tr></thead>
                <tbody>
                  {outstanding.map(d => {
                    const current = form.lines.find(l => l.againstDocId === d.id)?.amount || 0;
                    return (
                      <tr key={d.id}>
                        <td>{d.docNumber}</td>
                        <td>{d.docDate}</td>
                        <td style={{ textAlign: 'right' }}>{money(d.balanceDue)}</td>
                        <td style={{ textAlign: 'right' }}>
                          <input className="vch-mini-input" type="number" min={0} max={d.balanceDue} disabled={locked}
                            value={current || ''} placeholder="0.00"
                            onChange={e => setAllocation(d.id, d.docNumber, Math.min(Number(e.target.value) || 0, d.balanceDue))} />
                        </td>
                      </tr>
                    );
                  })}
                  {outstanding.length === 0 && <tr><td colSpan={4} className="vch-empty-row">No outstanding invoices for this {form.partyType}.</td></tr>}
                  <tr>
                    <td colSpan={3} className="vch-cell-strong">On Account (not against a specific invoice)</td>
                    <td style={{ textAlign: 'right' }}>
                      <input className="vch-mini-input" type="number" min={0} disabled={locked}
                        value={onAccountAmount || ''} placeholder="0.00"
                        onChange={e => setOnAccountAmount(Number(e.target.value) || 0)} />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="minimal-card" style={{ marginBottom: 16 }}>
          <div className="section-heading">Ledger Allocation</div>
          <div className="vch-lines-table-wrap">
            <table className="vch-lines-table">
              <thead><tr><th>Ledger Type</th><th>Party / Account</th><th>Against Invoice</th><th style={{ textAlign: 'right' }}>Amount</th><th>Notes</th><th /></tr></thead>
              <tbody>
                {form.lines.map(l => {
                  const docs = lineOutstanding[l.id] || [];
                  const opts = l.partyType === 'customer' ? customers.map(c => c.name) : l.partyType === 'supplier' ? suppliers.map(s => s.name) : accounts.map(a => a.name);
                  return (
                    <tr key={l.id}>
                      <td style={{ minWidth: 120 }}>
                        <select className="line-input" value={l.partyType} disabled={locked} onChange={e => setRowPartyType(l.id, e.target.value as PartyType)}>
                          <option value="customer">Customer</option>
                          <option value="supplier">Supplier</option>
                          <option value="other">Other Ledger</option>
                        </select>
                      </td>
                      <td style={{ minWidth: 180 }}>
                        <SearchableDropdown value={l.partyName} onChange={name => setRowParty(l.id, name)} options={opts}
                          allowFreeText={false} placeholder="Select" disabled={locked} />
                      </td>
                      <td style={{ minWidth: 160 }}>
                        {l.partyType !== 'other' && l.partyId ? (
                          <select className="line-input" value={l.againstDocId || ''} disabled={locked}
                            onChange={e => setRowAgainstDoc(l.id, e.target.value)}>
                            <option value="">On account</option>
                            {docs.map(d => <option key={d.id} value={d.id}>{d.docNumber} ({money(d.balanceDue)})</option>)}
                          </select>
                        ) : <span className="vch-cell-muted">—</span>}
                      </td>
                      <td style={{ textAlign: 'right', minWidth: 110 }}>
                        <input className="vch-mini-input" type="number" min={0} disabled={locked} value={l.amount || ''}
                          placeholder="0.00" onChange={e => updateRow(l.id, { amount: Number(e.target.value) || 0 })} />
                      </td>
                      <td style={{ minWidth: 140 }}>
                        <input className="vch-mini-input" style={{ textAlign: 'left' }} disabled={locked} value={l.notes}
                          onChange={e => updateRow(l.id, { notes: e.target.value })} />
                      </td>
                      <td>
                        {!locked && <button className="vch-action-btn danger" onClick={() => removeRow(l.id)}><i className="fa-solid fa-trash" /></button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!locked && (
            <button className="btn-secondary" style={{ marginTop: 10 }} onClick={addRow}><i className="fa-solid fa-plus" /> Add Row</button>
          )}
        </div>
      )}

      <div className="vch-totals">
        <div className="vch-totals-row vch-totals-grand"><span>Total Amount</span><span>{money(totalAmount)}</span></div>
      </div>

      <div className="minimal-card" style={{ marginTop: 16 }}>
        <div className="section-heading">Approval</div>
        <div className="field-group">
          <div>
            <div className="field-label">Approver</div>
            <SearchableDropdown value={form.approverName} onChange={v => setForm(f => ({ ...f, approverName: v }))}
              options={approverNames} allowFreeText={false}
              placeholder={approverNames.length ? 'Select approver' : 'Set approvers in Company Profile → Approvals'} disabled={locked} />
          </div>
        </div>

        <div className="vch-approval-track">
          <div className="vch-approval-step">
            <div className="vch-approval-dot done"><i className="fa-solid fa-check" /></div>
            <div className="vch-approval-label">Created</div>
            <div className="vch-approval-sub">{form.voucherDate}</div>
          </div>
          <div className={`vch-approval-line${approvalStep >= 2 ? ' done' : ''}`} />
          <div className="vch-approval-step">
            <div className={`vch-approval-dot${approvalStep >= 2 ? ' active' : ''}`}>2</div>
            <div className="vch-approval-label">Pending Approval</div>
            <div className="vch-approval-sub">{form.approverName || '—'}</div>
          </div>
          <div className={`vch-approval-line${approvalStep >= 3 ? ' done' : ''}`} />
          <div className="vch-approval-step">
            <div className={`vch-approval-dot${approvalStep >= 3 ? ' done' : ''}`}>{approvalStep >= 3 ? <i className="fa-solid fa-check" /> : '3'}</div>
            <div className="vch-approval-label">{form.status === 'Cancelled' ? 'Cancelled' : 'Approved'}</div>
            <div className="vch-approval-sub">{form.approvedOn || '—'}</div>
          </div>
        </div>

        {form.status === 'Draft' && (
          <div className="vch-approval-actions">
            <button className="btn-secondary" onClick={() => doSave('Draft')}>Save as Draft</button>
            <button className="btn-primary" onClick={() => doSave('Pending Approval')}>Submit for Approval</button>
          </div>
        )}
        {form.status === 'Pending Approval' && (
          <div className="vch-approval-actions">
            <button className="btn-secondary" onClick={() => doSave('Draft')}>Send Back to Draft</button>
            <button className="btn-primary" onClick={() => doSave('Approved')}>Approve</button>
          </div>
        )}
        {form.status === 'Approved' && (
          <div className="vch-approval-actions">
            <button className="btn-danger" onClick={() => doSave('Cancelled')}>Cancel Voucher</button>
          </div>
        )}
      </div>

      {toast && <div className="vch-toast">{toast}</div>}
    </div>
  );
}
