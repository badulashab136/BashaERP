import { useEffect, useMemo, useState } from 'react';
import './ARAPAgingPage.css';
import { useCompany } from '../company/CompanyContext';
import { fetchSalesDocuments } from '../lib/salesDocuments';
import { fetchPurchaseDocuments } from '../lib/purchaseDocuments';

/* ─── AR / AP Aging — a read-only report computed directly from Sales
   Invoices (per customer) and Purchase Invoices (per supplier) that are
   Approved but not yet Paid, bucketed by days overdue against each
   document's due date. No new tables, no posting engine: the outstanding
   amount is the same taxable+VAT total each invoice page already shows. ─── */

interface Line { itemId?: string; qty: number; price: number; discPct?: number; vatPct?: number }
function lineGross(l: Line) { return (l.qty || 0) * (l.price || 0); }
function lineTaxable(l: Line) { return lineGross(l) * (1 - (l.discPct || 0) / 100); }
function lineVat(l: Line) { return lineTaxable(l) * ((l.vatPct ?? 0) / 100); }
function invoiceTotal(lines: Line[]) { return lines.reduce((s, l) => l.itemId ? s + lineTaxable(l) + lineVat(l) : s, 0); }

type Bucket = 'current' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90_plus';
const BUCKET_DEFS: { key: Bucket; label: string }[] = [
  { key: 'current', label: 'Not Late' },
  { key: 'd1_30', label: '1-30 Days Late' },
  { key: 'd31_60', label: '31-60 Days Late' },
  { key: 'd61_90', label: '61-90 Days Late' },
  { key: 'd90_plus', label: '90+ Days Late' },
];
/** Worst (highest) non-zero bucket for a party row — drives both the row tint
 *  and which severity class a summary card gets. */
function worstBucket(buckets: Record<Bucket, number>): Bucket {
  if (buckets.d90_plus > 0.004) return 'd90_plus';
  if (buckets.d61_90 > 0.004) return 'd61_90';
  if (buckets.d31_60 > 0.004) return 'd31_60';
  if (buckets.d1_30 > 0.004) return 'd1_30';
  return 'current';
}
const BUCKET_ROW_CLASS: Record<Bucket, string> = {
  current: '', d1_30: 'arap-row-info', d31_60: 'arap-row-warning',
  d61_90: 'arap-row-danger', d90_plus: 'arap-row-danger',
};
const BUCKET_CARD_CLASS: Record<Bucket, string> = {
  current: '', d1_30: 'arap-summary-info', d31_60: 'arap-summary-warning',
  d61_90: 'arap-summary-danger', d90_plus: 'arap-summary-danger',
};

function daysOverdue(dueDate: string | null, asOf: Date): number {
  if (!dueDate) return 0;
  const due = new Date(dueDate + 'T00:00:00');
  return Math.floor((asOf.getTime() - due.getTime()) / 86400000);
}

function bucketFor(days: number): Bucket {
  if (days <= 0) return 'current';
  if (days <= 30) return 'd1_30';
  if (days <= 60) return 'd31_60';
  if (days <= 90) return 'd61_90';
  return 'd90_plus';
}

interface PartyRow {
  partyId: string;
  partyName: string;
  buckets: Record<Bucket, number>;
  total: number;
  oldestDays: number;
  invoiceCount: number;
}

function rollUp(docs: { id: string; name: string; dueDate: string | null; amount: number }[], asOf: Date): PartyRow[] {
  const byParty = new Map<string, PartyRow>();
  for (const d of docs) {
    if (d.amount <= 0.004) continue; // fully settled / zero-value — nothing outstanding
    const key = d.id || d.name;
    const row = byParty.get(key) || {
      partyId: key, partyName: d.name,
      buckets: { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 },
      total: 0, oldestDays: 0, invoiceCount: 0,
    };
    const days = daysOverdue(d.dueDate, asOf);
    row.buckets[bucketFor(days)] += d.amount;
    row.total += d.amount;
    row.oldestDays = Math.max(row.oldestDays, days);
    row.invoiceCount += 1;
    byParty.set(key, row);
  }
  return Array.from(byParty.values()).sort((a, b) => b.total - a.total);
}

export default function ARAPAgingPage() {
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;
  const [tab, setTab] = useState<'ar' | 'ap'>('ar');
  const [loading, setLoading] = useState(false);
  const [arRows, setArRows] = useState<PartyRow[]>([]);
  const [apRows, setApRows] = useState<PartyRow[]>([]);
  const asOf = useMemo(() => new Date(), []);

  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      setLoading(true);
      const [siRows, piRows] = await Promise.all([
        fetchSalesDocuments(companyId, 'sales_invoice'),
        fetchPurchaseDocuments(companyId, 'purchase_invoice'),
      ]);
      if (!active) return;
      const outstandingSI = siRows
        .filter(r => r.status === 'Approved')
        .map(r => ({ id: r.customer_id || r.customer_name, name: r.customer_name, dueDate: r.due_date, amount: invoiceTotal(r.lines as Line[]) }));
      const outstandingPI = piRows
        .filter(r => r.status === 'Approved')
        .map(r => ({ id: r.supplier_id || r.supplier_name, name: r.supplier_name, dueDate: r.due_date, amount: invoiceTotal(r.lines as Line[]) }));
      setArRows(rollUp(outstandingSI, asOf));
      setApRows(rollUp(outstandingPI, asOf));
      setLoading(false);
    })();
    return () => { active = false; };
  }, [companyId, asOf]);

  const rows = tab === 'ar' ? arRows : apRows;
  const totals = useMemo(() => {
    const t: Record<Bucket, number> = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
    let grand = 0;
    for (const r of rows) { BUCKET_DEFS.forEach(b => { t[b.key] += r.buckets[b.key]; }); grand += r.total; }
    return { byBucket: t, grand };
  }, [rows]);

  function fmt(n: number) { return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

  return (
    <div className="arap-page">
      <div className="arap-header">
        <div>
          <div className="arap-title">AR / AP Aging</div>
          <div className="arap-subtitle">أعمار الذمم المدينة والدائنة · Outstanding Approved invoices, bucketed by days overdue against the due date</div>
        </div>
      </div>

      <div className="arap-tabs">
        <button className={`arap-tab${tab === 'ar' ? ' active' : ''}`} onClick={() => setTab('ar')}>
          <i className="fas fa-users" /> Accounts Receivable (Customers)
        </button>
        <button className={`arap-tab${tab === 'ap' ? ' active' : ''}`} onClick={() => setTab('ap')}>
          <i className="fas fa-industry" /> Accounts Payable (Suppliers)
        </button>
        {loading && <span className="arap-loading">Loading…</span>}
      </div>

      <div className="arap-summary-row">
        {BUCKET_DEFS.map(b => (
          <div key={b.key} className={`arap-summary-card${totals.byBucket[b.key] > 0 && BUCKET_CARD_CLASS[b.key] ? ' ' + BUCKET_CARD_CLASS[b.key] : ''}`}>
            <div className="arap-summary-label">{b.label}</div>
            <div className="arap-summary-value">{fmt(totals.byBucket[b.key])}</div>
          </div>
        ))}
        <div className="arap-summary-card arap-summary-total">
          <div className="arap-summary-label">Total Outstanding</div>
          <div className="arap-summary-value">{fmt(totals.grand)}</div>
        </div>
      </div>

      <div className="minimal-card arap-card">
        <div className="arap-table-wrap">
          <table className="arap-table">
            <thead>
              <tr>
                <th>{tab === 'ar' ? 'Customer' : 'Supplier'}</th>
                <th className="arap-num">Invoices</th>
                {BUCKET_DEFS.map(b => <th key={b.key} className="arap-num">{b.label}</th>)}
                <th className="arap-num">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.partyId} className={BUCKET_ROW_CLASS[worstBucket(r.buckets)]}>
                  <td className="arap-cell-strong">{r.partyName}</td>
                  <td className="arap-num">{r.invoiceCount}</td>
                  {BUCKET_DEFS.map(b => (
                    <td key={b.key} className="arap-num">{r.buckets[b.key] > 0.004 ? fmt(r.buckets[b.key]) : <span className="arap-zero">—</span>}</td>
                  ))}
                  <td className="arap-num arap-cell-strong">{fmt(r.total)}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={8} className="arap-empty-row">No outstanding {tab === 'ar' ? 'customer' : 'supplier'} invoices</td></tr>
              )}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr className="arap-total-row">
                  <td>Total</td>
                  <td className="arap-num">{rows.reduce((s, r) => s + r.invoiceCount, 0)}</td>
                  {BUCKET_DEFS.map(b => <td key={b.key} className="arap-num">{fmt(totals.byBucket[b.key])}</td>)}
                  <td className="arap-num">{fmt(totals.grand)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <div className="arap-footnote">
        Outstanding = Sales/Purchase Invoices with status <strong>Approved</strong> (not yet Paid, Draft, Pending Approval, Rejected or Cancelled). Days overdue is measured against each invoice's due date, as of today.
      </div>
    </div>
  );
}
