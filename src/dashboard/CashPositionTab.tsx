import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { docTotal, money, daysOverdue, bucketFor, BUCKET_DEFS, type Bucket } from './dashboardMath';
import type { SalesDocRow } from '../lib/salesDocuments';
import type { PurchaseDocRow } from '../lib/purchaseDocuments';

function rollUpTotal(rows: { dueDate: string | null; amount: number }[], asOf: Date) {
  const buckets: Record<Bucket, number> = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
  let grand = 0;
  for (const r of rows) {
    if (r.amount <= 0.004) continue;
    const b = bucketFor(daysOverdue(r.dueDate, asOf));
    buckets[b] += r.amount;
    grand += r.amount;
  }
  return { buckets, grand };
}

export default function CashPositionTab({ si, pi }: { si: SalesDocRow[]; pi: PurchaseDocRow[] }) {
  const navigate = useNavigate();
  const asOf = useMemo(() => new Date(), []);

  const ar = useMemo(() => rollUpTotal(
    si.filter(r => r.status === 'Approved').map(r => ({ dueDate: r.due_date, amount: docTotal(r.lines) })),
    asOf,
  ), [si, asOf]);
  const ap = useMemo(() => rollUpTotal(
    pi.filter(r => r.status === 'Approved').map(r => ({ dueDate: r.due_date, amount: docTotal(r.lines) })),
    asOf,
  ), [pi, asOf]);

  const net = ar.grand - ap.grand;

  return (
    <>
      <div className="dash-section-label">Cash position — outstanding Approved invoices, not yet Paid</div>
      <div className="dash-grid">
        <button className="dash-card" onClick={() => navigate('/ar-ap-aging')}>
          <i className="fa-solid fa-hand-holding-dollar dash-card-icon" />
          <div className="dash-card-value">SAR {money(ar.grand)}</div>
          <div className="dash-card-label">Receivable (AR)</div>
        </button>
        <button className="dash-card" onClick={() => navigate('/ar-ap-aging')}>
          <i className="fa-solid fa-file-invoice-dollar dash-card-icon" />
          <div className="dash-card-value">SAR {money(ap.grand)}</div>
          <div className="dash-card-label">Payable (AP)</div>
        </button>
        <div className={`dash-card${net < 0 ? ' dash-card-alert' : ''}`} style={{ cursor: 'default' }}>
          <i className="fa-solid fa-scale-balanced dash-card-icon" />
          <div className="dash-card-value">SAR {money(net)}</div>
          <div className="dash-card-label">Net position (AR − AP)</div>
        </div>
      </div>

      <div className="dash-analytics-row">
        <div className="dash-chart-card">
          <div className="dash-chart-card-hdr"><span>AR by age</span></div>
          {BUCKET_DEFS.map(b => (
            <div key={b.key} className="dash-bucket-row">
              <span>{b.label}</span>
              <span className="dash-mono">SAR {money(ar.buckets[b.key])}</span>
            </div>
          ))}
        </div>
        <div className="dash-chart-card">
          <div className="dash-chart-card-hdr"><span>AP by age</span></div>
          {BUCKET_DEFS.map(b => (
            <div key={b.key} className="dash-bucket-row">
              <span>{b.label}</span>
              <span className="dash-mono">SAR {money(ap.buckets[b.key])}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
