import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { canSeeScreen } from '../lib/permissions';
import { docTotal, money } from './dashboardMath';
import type { SalesDocRow } from '../lib/salesDocuments';
import type { PurchaseDocRow } from '../lib/purchaseDocuments';
import type { DispatchRow } from '../lib/dispatches';

type Row = {
  id: string;
  type: string;
  typeKey: string; // permission key
  icon: string;
  number: string;
  party: string;
  date: string;
  createdAt: string;
  status: string;
  amount: number | null; // null = not a monetary document
  to: string;
};

function statusClass(status: string): string {
  const s = status.toLowerCase();
  if (s.includes('pending')) return 'dash-status-amber';
  if (s === 'approved' || s === 'paid' || s === 'delivered' || s === 'received' || s === 'arrived') return 'dash-status-green';
  if (s === 'rejected' || s === 'cancelled') return 'dash-status-red';
  return 'dash-status-gray';
}

export default function RecentTransactionsTab({
  so, dn, si, cn, po, git, grn, pi, dispatches, myRole,
}: {
  so: SalesDocRow[]; dn: SalesDocRow[]; si: SalesDocRow[]; cn: SalesDocRow[];
  po: PurchaseDocRow[]; git: PurchaseDocRow[]; grn: PurchaseDocRow[]; pi: PurchaseDocRow[];
  dispatches: DispatchRow[];
  myRole: string | null;
}) {
  const navigate = useNavigate();

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const addSales = (list: SalesDocRow[], type: string, icon: string, to: string, hasAmount: boolean) => {
      for (const r of list) out.push({
        id: r.id, type, typeKey: to === '/sales-order' ? 'salesorder' : to === '/delivery-note' ? 'deliverynote' : to === '/sales-invoice' ? 'salesinvoice' : 'creditnote',
        icon, number: r.doc_number, party: r.customer_name, date: r.doc_date, createdAt: r.created_at,
        status: r.status, amount: hasAmount ? docTotal(r.lines) : null, to,
      });
    };
    const addPurchase = (list: PurchaseDocRow[], type: string, icon: string, to: string, hasAmount: boolean) => {
      for (const r of list) out.push({
        id: r.id, type, typeKey: 'purchasing',
        icon, number: r.doc_number, party: r.supplier_name, date: r.doc_date, createdAt: r.created_at,
        status: r.status, amount: hasAmount ? docTotal(r.lines) : null, to,
      });
    };
    addSales(so, 'Sales Order', 'fa-file-signature', '/sales-order', true);
    addSales(dn, 'Delivery Note', 'fa-truck-ramp-box', '/delivery-note', false);
    addSales(si, 'Sales Invoice', 'fa-file-invoice-dollar', '/sales-invoice', true);
    addSales(cn, 'Credit Note', 'fa-rotate-left', '/credit-note', true);
    addPurchase(po, 'Purchase Order', 'fa-cart-shopping', '/purchasing', true);
    addPurchase(git, 'Goods In Transit', 'fa-ship', '/purchasing', false);
    addPurchase(grn, 'Goods Receipt Note', 'fa-dolly', '/purchasing', false);
    addPurchase(pi, 'Purchase Invoice', 'fa-file-invoice-dollar', '/purchasing', true);
    for (const d of dispatches) out.push({
      id: d.id, type: 'Dispatch', typeKey: 'dispatchmanagement', icon: 'fa-truck-fast',
      number: d.dispatch_number, party: d.customer_name || '—', date: d.dispatch_date, createdAt: d.created_at,
      status: d.status, amount: null, to: '/dispatch-management',
    });
    return out
      .filter(r => canSeeScreen(myRole, r.typeKey))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      .slice(0, 30);
  }, [so, dn, si, cn, po, git, grn, pi, dispatches, myRole]);

  if (rows.length === 0) {
    return <div className="dash-empty">No transactions yet.</div>;
  }

  return (
    <>
      <div className="dash-section-label">Last {rows.length} transactions across every module</div>
      <div className="dash-recent-table">
        <div className="dash-recent-row dash-recent-row-hdr">
          <span>Type</span><span>Number</span><span>Party</span><span>Date</span><span>Status</span><span>Amount</span>
        </div>
        {rows.map(r => (
          <div key={r.typeKey + r.id} className="dash-recent-row" onClick={() => navigate(r.to)}>
            <span><i className={`fa-solid ${r.icon}`} style={{ marginRight: 6, color: '#6b7280' }} />{r.type}</span>
            <span>{r.number}</span>
            <span>{r.party}</span>
            <span>{r.date}</span>
            <span><span className={`dash-status-badge ${statusClass(r.status)}`}>{r.status}</span></span>
            <span className="dash-mono">{r.amount === null ? '—' : `SAR ${money(r.amount)}`}</span>
          </div>
        ))}
      </div>
    </>
  );
}
