import { useEffect, useMemo, useState } from 'react';
import './DriverPerformancePage.css';
import { loadDispatches, saveDispatches, rowToDispatch } from './DispatchPage';
import { useCompany } from '../company/CompanyContext';
import { fetchDispatches } from '../lib/dispatches';

/* ─── Driver Performance — a read-only rollup of the Dispatch Report, one
   row per driver who has had at least one dispatch assigned. Entirely
   derived from existing Dispatch records (per-stage timestamps, status,
   promisedDate) — nothing new is stored here. ─── */

function hoursBetween(a: string, b: string): number | null {
  if (!a || !b) return null;
  const ms = new Date(b).getTime() - new Date(a).getTime();
  if (isNaN(ms) || ms < 0) return null;
  return ms / 36e5;
}

interface Row {
  driverId: string; driverName: string;
  total: number; delivered: number; rejected: number; active: number;
  rejectionRate: number; avgHours: number | null; lateCount: number;
}

export default function DriverPerformancePage() {
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;
  const [dispatches, setDispatches] = useState(loadDispatches);

  // Real data lives in the `dispatches` table, scoped to the open company.
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const rows = await fetchDispatches(companyId);
      if (!active || rows.length === 0) return;
      const list = rows.map(rowToDispatch);
      setDispatches(list);
      saveDispatches(list);
    })();
    return () => { active = false; };
  }, [companyId]);

  const rows: Row[] = useMemo(() => {
    const byDriver = new Map<string, typeof dispatches>();
    dispatches.filter(d => d.driverId).forEach(d => {
      const list = byDriver.get(d.driverId) || [];
      list.push(d);
      byDriver.set(d.driverId, list);
    });
    return Array.from(byDriver.entries()).map(([driverId, list]) => {
      const driverName = list[0].driverName;
      const delivered = list.filter(d => d.status === 'Delivered').length;
      const rejected = list.filter(d => d.status === 'Rejected').length;
      const active = list.filter(d => d.status !== 'Delivered' && d.status !== 'Rejected').length;
      const closed = delivered + rejected;
      const rejectionRate = closed > 0 ? (rejected / closed) * 100 : 0;
      const durations = list
        .filter(d => d.status === 'Delivered')
        .map(d => hoursBetween(d.assignedAt, d.deliveredAt))
        .filter((h): h is number => h !== null);
      const avgHours = durations.length ? durations.reduce((s, h) => s + h, 0) / durations.length : null;
      const lateCount = list.filter(d => {
        if (!d.promisedDate) return false;
        const limit = new Date(d.promisedDate + 'T23:59:59');
        if (d.status === 'Delivered') return !!d.deliveredAt && new Date(d.deliveredAt) > limit;
        if (d.status === 'Rejected') return false;
        return new Date() > limit; // still open and already past its ETA
      }).length;
      return { driverId, driverName, total: list.length, delivered, rejected, active, rejectionRate, avgHours, lateCount };
    }).sort((a, b) => b.total - a.total);
  }, [dispatches]);

  function fmtHours(h: number | null) {
    if (h === null) return '—';
    return h < 24 ? `${h.toFixed(1)} hrs` : `${(h / 24).toFixed(1)} days`;
  }

  const totalDelivered = rows.reduce((s, r) => s + r.delivered, 0);
  const totalRejected = rows.reduce((s, r) => s + r.rejected, 0);
  const totalActive = rows.reduce((s, r) => s + r.active, 0);

  return (
    <div className="dpf-page">
      <div className="dpf-header">
        <div>
          <div className="dpf-title">Driver Performance</div>
          <div className="dpf-subtitle">أداء السائقين · Dispatch counts, rejection rate and average delivery time, per driver — derived from the Dispatch Report</div>
        </div>
      </div>

      <div className="dpf-summary-row">
        <div className="dpf-summary-card">
          <div className="dpf-summary-label">Drivers with activity</div>
          <div className="dpf-summary-value">{rows.length}</div>
        </div>
        <div className="dpf-summary-card">
          <div className="dpf-summary-label">Delivered</div>
          <div className="dpf-summary-value">{totalDelivered}</div>
        </div>
        <div className="dpf-summary-card">
          <div className="dpf-summary-label">Rejected</div>
          <div className="dpf-summary-value">{totalRejected}</div>
        </div>
        <div className="dpf-summary-card">
          <div className="dpf-summary-label">Currently active</div>
          <div className="dpf-summary-value">{totalActive}</div>
        </div>
      </div>

      <div className="minimal-card dpf-card">
        <div className="dpf-table-wrap">
          <table className="dpf-table">
            <thead>
              <tr>
                <th>Driver</th>
                <th className="dpf-num">Total</th>
                <th className="dpf-num">Delivered</th>
                <th className="dpf-num">Rejected</th>
                <th className="dpf-num">Active</th>
                <th className="dpf-num">Rejection Rate</th>
                <th className="dpf-num">Avg. Delivery Time</th>
                <th className="dpf-num">Late</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.driverId} className={r.rejectionRate > 20 ? 'dpf-row-warning' : ''}>
                  <td className="dpf-cell-strong">{r.driverName}</td>
                  <td className="dpf-num">{r.total}</td>
                  <td className="dpf-num">{r.delivered}</td>
                  <td className="dpf-num">{r.rejected}</td>
                  <td className="dpf-num">{r.active}</td>
                  <td className="dpf-num">{r.rejectionRate ? `${r.rejectionRate.toFixed(0)}%` : '—'}</td>
                  <td className="dpf-num">{fmtHours(r.avgHours)}</td>
                  <td className="dpf-num">{r.lateCount || '—'}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={8} className="dpf-empty-row">No driver has been assigned a dispatch yet</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
