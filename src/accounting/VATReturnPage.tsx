import { useEffect, useMemo, useState } from 'react';
import './VATReturnPage.css';
import { useCompany } from '../company/CompanyContext';
import { fetchSalesDocuments } from '../lib/salesDocuments';
import { fetchPurchaseDocuments } from '../lib/purchaseDocuments';

/* ─── VAT Return — a read-only report computed directly from approved Sales
   Invoices / Credit Notes (output VAT) and approved Purchase Invoices (input
   VAT) within a chosen period. No posting engine, no new tables: this mirrors
   the same per-line VAT math (`lineTaxable` / `lineVatAmt`) that each
   document page already uses for its own on-screen totals, just rolled up
   across documents and grouped by VAT rate. ─── */

interface Line { itemId?: string; qty: number; price: number; discPct?: number; vatPct?: number }

function lineGross(l: Line) { return (l.qty || 0) * (l.price || 0); }
function lineTaxable(l: Line) { return lineGross(l) * (1 - (l.discPct || 0) / 100); }
function lineVat(l: Line) { return lineTaxable(l) * ((l.vatPct ?? 0) / 100); }

interface RateBucket { ratePct: number; taxable: number; vat: number }

function bucketLines(lines: Line[], sign: 1 | -1, into: Map<number, RateBucket>) {
  for (const l of lines) {
    if (!l.itemId) continue;
    const rate = l.vatPct ?? 0;
    const b = into.get(rate) || { ratePct: rate, taxable: 0, vat: 0 };
    b.taxable += sign * lineTaxable(l);
    b.vat += sign * lineVat(l);
    into.set(rate, b);
  }
}

function firstDayOfMonth(d: Date) { return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10); }
function lastDayOfMonth(d: Date) { return new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10); }

const OUTSTANDING_STATUSES = new Set(['Approved', 'Paid']);

export default function VATReturnPage() {
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;
  const today = useMemo(() => new Date(), []);
  const [fromDate, setFromDate] = useState(firstDayOfMonth(today));
  const [toDate, setToDate] = useState(lastDayOfMonth(today));
  const [loading, setLoading] = useState(false);
  const [salesInvoiceLines, setSalesInvoiceLines] = useState<Line[]>([]);
  const [creditNoteLines, setCreditNoteLines] = useState<Line[]>([]);
  const [purchaseInvoiceLines, setPurchaseInvoiceLines] = useState<Line[]>([]);
  const [docCounts, setDocCounts] = useState({ si: 0, cn: 0, pi: 0 });

  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      setLoading(true);
      const [siRows, cnRows, piRows] = await Promise.all([
        fetchSalesDocuments(companyId, 'sales_invoice'),
        fetchSalesDocuments(companyId, 'credit_note'),
        fetchPurchaseDocuments(companyId, 'purchase_invoice'),
      ]);
      if (!active) return;
      const inRange = (d: string) => d && d >= fromDate && d <= toDate;
      const si = siRows.filter(r => OUTSTANDING_STATUSES.has(r.status) && inRange(r.doc_date));
      const cn = cnRows.filter(r => OUTSTANDING_STATUSES.has(r.status) && inRange(r.doc_date));
      const pi = piRows.filter(r => OUTSTANDING_STATUSES.has(r.status) && inRange(r.doc_date));
      setSalesInvoiceLines(si.flatMap(r => r.lines as Line[]));
      setCreditNoteLines(cn.flatMap(r => r.lines as Line[]));
      setPurchaseInvoiceLines(pi.flatMap(r => r.lines as Line[]));
      setDocCounts({ si: si.length, cn: cn.length, pi: pi.length });
      setLoading(false);
    })();
    return () => { active = false; };
  }, [companyId, fromDate, toDate]);

  const outputBuckets = useMemo(() => {
    const m = new Map<number, RateBucket>();
    bucketLines(salesInvoiceLines, 1, m);
    bucketLines(creditNoteLines, -1, m);
    return Array.from(m.values()).sort((a, b) => b.ratePct - a.ratePct);
  }, [salesInvoiceLines, creditNoteLines]);

  const inputBuckets = useMemo(() => {
    const m = new Map<number, RateBucket>();
    bucketLines(purchaseInvoiceLines, 1, m);
    return Array.from(m.values()).sort((a, b) => b.ratePct - a.ratePct);
  }, [purchaseInvoiceLines]);

  const totalOutputVat = outputBuckets.reduce((s, b) => s + b.vat, 0);
  const totalOutputTaxable = outputBuckets.reduce((s, b) => s + b.taxable, 0);
  const totalInputVat = inputBuckets.reduce((s, b) => s + b.vat, 0);
  const totalInputTaxable = inputBuckets.reduce((s, b) => s + b.taxable, 0);
  const netVatDue = totalOutputVat - totalInputVat;

  function fmt(n: number) { return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

  function setThisMonth() { setFromDate(firstDayOfMonth(today)); setToDate(lastDayOfMonth(today)); }
  function setThisQuarter() {
    const q = Math.floor(today.getMonth() / 3);
    setFromDate(new Date(today.getFullYear(), q * 3, 1).toISOString().slice(0, 10));
    setToDate(new Date(today.getFullYear(), q * 3 + 3, 0).toISOString().slice(0, 10));
  }

  return (
    <div className="vat-page">
      <div className="vat-header">
        <div>
          <div className="vat-title">VAT Return</div>
          <div className="vat-subtitle">إقرار ضريبة القيمة المضافة · Output VAT from Sales Invoices/Credit Notes, Input VAT from Purchase Invoices, for a chosen period</div>
        </div>
      </div>

      <div className="minimal-card vat-card">
        <div className="vat-toolbar">
          <label className="vat-label">From</label>
          <input className="vat-date-input" type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} />
          <label className="vat-label">To</label>
          <input className="vat-date-input" type="date" value={toDate} onChange={e => setToDate(e.target.value)} />
          <button className="vat-quick-btn" onClick={setThisMonth}>This Month</button>
          <button className="vat-quick-btn" onClick={setThisQuarter}>This Quarter</button>
          {loading && <span className="vat-loading">Loading…</span>}
        </div>
      </div>

      <div className="vat-summary-row">
        <div className="vat-summary-card">
          <div className="vat-summary-label">Output VAT (Sales)</div>
          <div className="vat-summary-value">{fmt(totalOutputVat)}</div>
          <div className="vat-summary-sub">{docCounts.si} invoice(s), {docCounts.cn} credit note(s)</div>
        </div>
        <div className="vat-summary-card">
          <div className="vat-summary-label">Input VAT (Purchases)</div>
          <div className="vat-summary-value">{fmt(totalInputVat)}</div>
          <div className="vat-summary-sub">{docCounts.pi} invoice(s)</div>
        </div>
        <div className={`vat-summary-card vat-net-card${netVatDue < 0 ? ' vat-net-refund' : ''}`}>
          <div className="vat-summary-label">{netVatDue < 0 ? 'Net VAT Refundable' : 'Net VAT Due'}</div>
          <div className="vat-summary-value">{fmt(Math.abs(netVatDue))}</div>
          <div className="vat-summary-sub">Output − Input</div>
        </div>
      </div>

      <div className="minimal-card vat-card">
        <div className="vat-card-header"><i className="fas fa-arrow-up" /> Output VAT — by rate</div>
        <div className="vat-table-wrap">
          <table className="vat-table">
            <thead>
              <tr><th>VAT Rate</th><th className="vat-num">Taxable Amount</th><th className="vat-num">VAT Amount</th></tr>
            </thead>
            <tbody>
              {outputBuckets.map(b => (
                <tr key={b.ratePct}>
                  <td>{b.ratePct}%</td>
                  <td className="vat-num">{fmt(b.taxable)}</td>
                  <td className="vat-num">{fmt(b.vat)}</td>
                </tr>
              ))}
              {outputBuckets.length === 0 && <tr><td colSpan={3} className="vat-empty-row">No output VAT in this period</td></tr>}
            </tbody>
            {outputBuckets.length > 0 && (
              <tfoot>
                <tr className="vat-total-row"><td>Total</td><td className="vat-num">{fmt(totalOutputTaxable)}</td><td className="vat-num">{fmt(totalOutputVat)}</td></tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <div className="minimal-card vat-card">
        <div className="vat-card-header"><i className="fas fa-arrow-down" /> Input VAT — by rate</div>
        <div className="vat-table-wrap">
          <table className="vat-table">
            <thead>
              <tr><th>VAT Rate</th><th className="vat-num">Taxable Amount</th><th className="vat-num">VAT Amount</th></tr>
            </thead>
            <tbody>
              {inputBuckets.map(b => (
                <tr key={b.ratePct}>
                  <td>{b.ratePct}%</td>
                  <td className="vat-num">{fmt(b.taxable)}</td>
                  <td className="vat-num">{fmt(b.vat)}</td>
                </tr>
              ))}
              {inputBuckets.length === 0 && <tr><td colSpan={3} className="vat-empty-row">No input VAT in this period</td></tr>}
            </tbody>
            {inputBuckets.length > 0 && (
              <tfoot>
                <tr className="vat-total-row"><td>Total</td><td className="vat-num">{fmt(totalInputTaxable)}</td><td className="vat-num">{fmt(totalInputVat)}</td></tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <div className="vat-footnote">
        Figures include Sales Invoices, Credit Notes and Purchase Invoices with status <strong>Approved</strong> or <strong>Paid</strong>, dated within the selected period (by document date). Draft, Pending Approval, Rejected and Cancelled documents are excluded.
      </div>
    </div>
  );
}
