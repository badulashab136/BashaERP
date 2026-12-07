import { useEffect, useMemo, useState } from 'react';
import './CustomerStatementPage.css';
import SearchableDropdown from '../components/SearchableDropdown';
import { useCompany } from '../company/CompanyContext';
import { useAuth } from '../auth/AuthProvider';
import { fetchSalesDocuments, type SalesDocRow } from '../lib/salesDocuments';
import { fetchUserProfile } from '../lib/userProfiles';

/* ─── Customer Statement — one customer's Approved/Paid Sales Invoices (+)
   and Credit Notes (-) in date order, with a running balance. Read-only,
   computed straight from `sales_documents` — no separate ledger table. ─── */

const CUSTOMER_STORAGE = 'ksa_erp_customers_v1';
interface CustomerRef { id: string; nameEn: string; salesman: string; balance: number; creditLimit: number; manualStatus: string; segment?: string; vat?: string; city?: string }
function loadCustomerRefs(): CustomerRef[] {
  try {
    const raw = localStorage.getItem(CUSTOMER_STORAGE);
    const data = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(data)) return [];
    return data.map((c: any) => ({
      id: c.id, nameEn: c.nameEn, salesman: c.salesman || '', balance: c.balance || 0,
      creditLimit: c.creditLimit || 0, manualStatus: c.manualStatus || 'Active',
      segment: c.segment || '', vat: c.vat || '', city: c.city || '',
    }));
  } catch { return []; }
}

/** Mirrors Customer Master's own systemStatus logic (credit-exceeded overrides
   the manual status) so the ledger shows the same Active/On Hold/Inactive
   state staff would see if they opened the customer record itself. */
function systemStatusFor(c: CustomerRef): { label: string; type: 'green' | 'red' } {
  if (c.creditLimit > 0 && c.balance > c.creditLimit) return { label: 'ON HOLD (LIMIT EXCEEDED)', type: 'red' };
  if (c.manualStatus === 'Active') return { label: 'ACTIVE', type: 'green' };
  if (c.manualStatus === 'On Hold') return { label: 'ON HOLD (MANUAL)', type: 'red' };
  return { label: 'INACTIVE', type: 'red' };
}

interface Line { itemId?: string; qty: number; price: number; discPct?: number; vatPct?: number }
function lineGross(l: Line) { return (l.qty || 0) * (l.price || 0); }
function lineTaxable(l: Line) { return lineGross(l) * (1 - (l.discPct || 0) / 100); }
function lineVat(l: Line) { return lineTaxable(l) * ((l.vatPct ?? 0) / 100); }
function docTotal(lines: unknown[]) {
  return (lines as Line[]).reduce((s, l) => l.itemId ? s + lineTaxable(l) + lineVat(l) : s, 0);
}

interface StatementEntry {
  id: string; date: string; docNumber: string; type: 'Invoice' | 'Credit Note';
  amount: number; // signed: invoice +, credit note -
  status: string;
}

function fmt(n: number) { return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

export default function CustomerStatementPage() {
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;
  const { session } = useAuth();
  const isSalesman = company?.role === 'sales';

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

  const [allCustomers] = useState<CustomerRef[]>(loadCustomerRefs);
  const customers = isSalesman
    ? allCustomers.filter(c => mySalesmanEmployeeId && c.salesman === mySalesmanEmployeeId)
    : allCustomers;

  const [customerId, setCustomerId] = useState('');
  const customer = customers.find(c => c.id === customerId) || null;

  const [invoices, setInvoices] = useState<SalesDocRow[]>([]);
  const [creditNotes, setCreditNotes] = useState<SalesDocRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      setLoading(true);
      const [si, cn] = await Promise.all([
        fetchSalesDocuments(companyId, 'sales_invoice'),
        fetchSalesDocuments(companyId, 'credit_note'),
      ]);
      if (!active) return;
      setInvoices(si);
      setCreditNotes(cn);
      setLoading(false);
    })();
    return () => { active = false; };
  }, [companyId]);

  const entries = useMemo<StatementEntry[]>(() => {
    if (!customer) return [];
    const inScope = (r: SalesDocRow) => (r.customer_id === customer.id || r.customer_name === customer.nameEn)
      && (r.status === 'Approved' || r.status === 'Paid');
    const invEntries: StatementEntry[] = invoices.filter(inScope).map(r => ({
      id: r.id, date: r.doc_date, docNumber: r.doc_number, type: 'Invoice', amount: docTotal(r.lines), status: r.status,
    }));
    const cnEntries: StatementEntry[] = creditNotes.filter(inScope).map(r => ({
      id: r.id, date: r.doc_date, docNumber: r.doc_number, type: 'Credit Note', amount: -docTotal(r.lines), status: r.status,
    }));
    return [...invEntries, ...cnEntries].sort((a, b) => a.date.localeCompare(b.date) || a.docNumber.localeCompare(b.docNumber));
  }, [customer, invoices, creditNotes]);

  let running = 0;
  const rows = entries.map(e => { running += e.amount; return { ...e, running }; });
  const closingBalance = rows.length ? rows[rows.length - 1].running : 0;

  return (
    <div className="stmt-page">
      <div className="stmt-header">
        <div>
          <h1 className="stmt-title">Customer Statement</h1>
          <p className="stmt-subtitle">كشف حساب العميل · Approved and Paid invoices and credit notes, with a running balance</p>
        </div>
      </div>

      <div className="stmt-picker">
        <label className="stmt-picker-label">Customer</label>
        <SearchableDropdown
          options={customers.map(c => c.nameEn)}
          getMeta={opt => {
            const c = customers.find(x => x.nameEn === opt);
            if (!c) return undefined;
            return {
              badge: c.segment || undefined,
              sublabel: [c.vat ? `VAT: ${c.vat}` : '', c.city].filter(Boolean).join(' · '),
            };
          }}
          value={customer?.nameEn || ''}
          onChange={(name) => setCustomerId(customers.find(c => c.nameEn === name)?.id || '')}
          placeholder="Select a customer…"
        />
        {customer && (() => {
          const s = systemStatusFor(customer);
          return <span className={`stmt-status-badge stmt-status-${s.type}`}>{s.label}</span>;
        })()}
      </div>

      {isSalesman && customers.length === 0 && (
        <p className="stmt-hint">Your account isn't linked to a salesman record yet, or you have no customers — ask an admin to link you on the Team &amp; Roles page.</p>
      )}

      {customer && (
        <>
          {loading ? (
            <p className="stmt-loading">Loading…</p>
          ) : (
            <>
              <table className="stmt-table">
                <thead>
                  <tr>
                    <th>Date</th><th>Document</th><th>Type</th><th style={{ textAlign: 'right' }}>Amount</th><th style={{ textAlign: 'right' }}>Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.id}>
                      <td>{r.date}</td>
                      <td>{r.docNumber}</td>
                      <td><span className={`stmt-type-badge ${r.type === 'Invoice' ? 'inv' : 'cn'}`}>{r.type}</span></td>
                      <td style={{ textAlign: 'right' }} className={r.amount >= 0 ? 'stmt-pos' : 'stmt-neg'}>
                        {r.amount >= 0 ? '' : '-'}SAR {fmt(Math.abs(r.amount))}
                      </td>
                      <td style={{ textAlign: 'right' }}>SAR {fmt(r.running)}</td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr><td colSpan={5} className="stmt-empty">No Approved or Paid invoices or credit notes for this customer yet.</td></tr>
                  )}
                </tbody>
              </table>
              <div className="stmt-closing">
                <span>Closing balance</span>
                <strong>SAR {fmt(closingBalance)}</strong>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
