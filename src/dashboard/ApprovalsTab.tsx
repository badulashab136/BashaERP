import { useNavigate } from 'react-router-dom';
import { canSeeScreen } from '../lib/permissions';
import { docTotal, money } from './dashboardMath';
import type { SalesDocRow } from '../lib/salesDocuments';
import type { PurchaseDocRow } from '../lib/purchaseDocuments';

interface Group {
  key: string;        // screen permission key, for role filtering
  label: string;
  icon: string;
  to: string;          // where "Open" sends you — the module's screen, not a specific record
  party: (r: SalesDocRow | PurchaseDocRow) => string;
  rows: (SalesDocRow | PurchaseDocRow)[];
}

export default function ApprovalsTab({
  so, dn, si, cn, po, grn, pi, myRole,
}: {
  so: SalesDocRow[]; dn: SalesDocRow[]; si: SalesDocRow[]; cn: SalesDocRow[];
  po: PurchaseDocRow[]; grn: PurchaseDocRow[]; pi: PurchaseDocRow[];
  myRole: string | null;
}) {
  const navigate = useNavigate();
  const pending = (rows: (SalesDocRow | PurchaseDocRow)[]) => rows.filter(r => r.status === 'Pending Approval');

  const groups: Group[] = [
    { key: 'salesorder', label: 'Sales Orders', icon: 'fa-file-signature', to: '/sales-order', party: (r: SalesDocRow | PurchaseDocRow) => (r as SalesDocRow).customer_name, rows: pending(so) },
    { key: 'deliverynote', label: 'Delivery Notes', icon: 'fa-truck-ramp-box', to: '/delivery-note', party: (r: SalesDocRow | PurchaseDocRow) => (r as SalesDocRow).customer_name, rows: pending(dn) },
    { key: 'salesinvoice', label: 'Sales Invoices', icon: 'fa-file-invoice-dollar', to: '/sales-invoice', party: (r: SalesDocRow | PurchaseDocRow) => (r as SalesDocRow).customer_name, rows: pending(si) },
    { key: 'creditnote', label: 'Credit Notes', icon: 'fa-rotate-left', to: '/credit-note', party: (r: SalesDocRow | PurchaseDocRow) => (r as SalesDocRow).customer_name, rows: pending(cn) },
    { key: 'purchasing', label: 'Purchase Orders', icon: 'fa-cart-shopping', to: '/purchasing', party: (r: SalesDocRow | PurchaseDocRow) => (r as PurchaseDocRow).supplier_name, rows: pending(po) },
    { key: 'purchasing', label: 'Goods Receipt Notes', icon: 'fa-dolly', to: '/purchasing', party: (r: SalesDocRow | PurchaseDocRow) => (r as PurchaseDocRow).supplier_name, rows: pending(grn) },
    { key: 'purchasing', label: 'Purchase Invoices', icon: 'fa-file-invoice-dollar', to: '/purchasing', party: (r: SalesDocRow | PurchaseDocRow) => (r as PurchaseDocRow).supplier_name, rows: pending(pi) },
  ].filter(g => canSeeScreen(myRole, g.key));

  const totalPending = groups.reduce((s, g) => s + g.rows.length, 0);

  if (totalPending === 0) {
    return <div className="dash-empty">Nothing pending approval — you're all caught up.</div>;
  }

  return (
    <>
      <div className="dash-section-label">{totalPending} item{totalPending !== 1 ? 's' : ''} awaiting approval</div>
      {groups.filter(g => g.rows.length > 0).map(g => (
        <div key={g.label} className="dash-approval-group">
          <div className="dash-approval-group-hdr">
            <i className={`fa-solid ${g.icon}`} />
            <span>{g.label}</span>
            <span className="dash-approval-count">{g.rows.length}</span>
            <button className="dash-link-btn" onClick={() => navigate(g.to)}>Open module →</button>
          </div>
          <div className="dash-approval-table">
            <div className="dash-approval-row dash-approval-row-hdr">
              <span>Number</span><span>Party</span><span>Date</span><span>Amount</span>
            </div>
            {g.rows.slice(0, 8).map(r => (
              <div key={r.id} className="dash-approval-row">
                <span>{r.doc_number}</span>
                <span>{g.party(r)}</span>
                <span>{r.doc_date}</span>
                <span className="dash-mono">SAR {money(docTotal(r.lines))}</span>
              </div>
            ))}
            {g.rows.length > 8 && (
              <div className="dash-approval-more">+ {g.rows.length - 8} more — open the module to see all</div>
            )}
          </div>
        </div>
      ))}
    </>
  );
}
