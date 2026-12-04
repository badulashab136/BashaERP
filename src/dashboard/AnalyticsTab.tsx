import { useMemo } from 'react';
import { docTotal, money, monthLabel, trailingMonthKeys, monthKey, lineTaxable } from './dashboardMath';
import type { SalesDocRow } from '../lib/salesDocuments';
import type { PurchaseDocRow } from '../lib/purchaseDocuments';
import type { InvLine } from './dashboardMath';

const MONTHS = 6;

function MiniBarChart({ data, color }: { data: { label: string; value: number }[]; color: string }) {
  const max = Math.max(1, ...data.map(d => d.value));
  return (
    <div className="dash-chart">
      {data.map(d => (
        <div key={d.label} className="dash-chart-col">
          <div className="dash-chart-bar-track">
            <div
              className="dash-chart-bar"
              style={{ height: `${Math.max(2, (d.value / max) * 100)}%`, background: color }}
              title={`SAR ${money(d.value)}`}
            />
          </div>
          <div className="dash-chart-label">{d.label}</div>
        </div>
      ))}
    </div>
  );
}

function TopList({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map(r => r.value));
  if (rows.length === 0) return <div className="dash-empty" style={{ padding: '12px 0' }}>No data yet.</div>;
  return (
    <div className="dash-top-list">
      {rows.map(r => (
        <div key={r.label} className="dash-top-row">
          <span className="dash-top-label">{r.label}</span>
          <div className="dash-top-track">
            <div className="dash-top-fill" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
          <span className="dash-top-value dash-mono">SAR {money(r.value)}</span>
        </div>
      ))}
    </div>
  );
}

export default function AnalyticsTab({
  si, pi, itemNameById,
}: {
  si: SalesDocRow[];
  pi: PurchaseDocRow[];
  itemNameById: Map<string, string>;
}) {
  const months = useMemo(() => trailingMonthKeys(MONTHS), []);

  const salesByMonth = useMemo(() => {
    const totals = new Map<string, number>(months.map(m => [m, 0]));
    for (const r of si) {
      if (r.status !== 'Approved' && r.status !== 'Paid') continue;
      const k = monthKey(r.doc_date);
      if (totals.has(k)) totals.set(k, (totals.get(k) || 0) + docTotal(r.lines));
    }
    return months.map(m => ({ label: monthLabel(m), value: totals.get(m) || 0 }));
  }, [si, months]);

  const purchasesByMonth = useMemo(() => {
    const totals = new Map<string, number>(months.map(m => [m, 0]));
    for (const r of pi) {
      if (r.status !== 'Approved' && r.status !== 'Paid') continue;
      const k = monthKey(r.doc_date);
      if (totals.has(k)) totals.set(k, (totals.get(k) || 0) + docTotal(r.lines));
    }
    return months.map(m => ({ label: monthLabel(m), value: totals.get(m) || 0 }));
  }, [pi, months]);

  const topCustomers = useMemo(() => {
    const byCustomer = new Map<string, number>();
    for (const r of si) {
      if (r.status !== 'Approved' && r.status !== 'Paid') continue;
      byCustomer.set(r.customer_name, (byCustomer.get(r.customer_name) || 0) + docTotal(r.lines));
    }
    return [...byCustomer.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 5);
  }, [si]);

  const topItems = useMemo(() => {
    const byItem = new Map<string, number>(); // itemId -> revenue
    for (const r of si) {
      if (r.status !== 'Approved' && r.status !== 'Paid') continue;
      for (const l of (r.lines as InvLine[])) {
        if (!l.itemId) continue;
        byItem.set(l.itemId, (byItem.get(l.itemId) || 0) + lineTaxable(l));
      }
    }
    return [...byItem.entries()]
      .map(([itemId, value]) => ({ label: itemNameById.get(itemId) || itemId, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 5);
  }, [si, itemNameById]);

  const totalSales6mo = salesByMonth.reduce((s, m) => s + m.value, 0);
  const totalPurchases6mo = purchasesByMonth.reduce((s, m) => s + m.value, 0);

  return (
    <>
      <div className="dash-section-label">Revenue vs. purchases — last {MONTHS} months</div>
      <div className="dash-analytics-row">
        <div className="dash-chart-card">
          <div className="dash-chart-card-hdr">
            <span>Sales Invoices (Approved/Paid)</span>
            <span className="dash-mono">SAR {money(totalSales6mo)}</span>
          </div>
          <MiniBarChart data={salesByMonth} color="#3b5bdb" />
        </div>
        <div className="dash-chart-card">
          <div className="dash-chart-card-hdr">
            <span>Purchase Invoices (Approved/Paid)</span>
            <span className="dash-mono">SAR {money(totalPurchases6mo)}</span>
          </div>
          <MiniBarChart data={purchasesByMonth} color="#b45309" />
        </div>
      </div>

      <div className="dash-section-label">Top 5</div>
      <div className="dash-analytics-row">
        <div className="dash-chart-card">
          <div className="dash-chart-card-hdr"><span>Customers by revenue</span></div>
          <TopList rows={topCustomers} />
        </div>
        <div className="dash-chart-card">
          <div className="dash-chart-card-hdr"><span>Items by revenue</span></div>
          <TopList rows={topItems} />
        </div>
      </div>
    </>
  );
}
