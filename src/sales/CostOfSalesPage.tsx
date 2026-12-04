import { useEffect, useMemo, useState } from 'react';
import './CostOfSalesPage.css';
import { useCompany } from '../company/CompanyContext';
import { fetchSalesDocuments, type SalesDocRow } from '../lib/salesDocuments';
import { fetchPurchaseDocuments } from '../lib/purchaseDocuments';

/* ─── Cost of Sales — Revenue, Cost of Sales and Gross Profit per item, for
   a date range, built from Approved/Paid Sales Invoice lines (revenue, net
   of VAT) matched against each item's current weighted-average cost (same
   moving-average method Stock on Hand already uses, from real GRN purchase
   history). This is a point-in-time average, not a historical cost-at-time-
   of-sale figure — simple and fast, with no schema change, at the cost of
   shifting slightly if purchase prices change after the fact. ─── */

const ITEM_STORAGE = 'tallyprime_ksa_stock_items_v2';
interface StockItemRef { id: string; nameEn: string; skuCode: string; stdCost: number; }
function loadStockItemRefs(): StockItemRef[] {
  try {
    const raw = localStorage.getItem(ITEM_STORAGE);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        return data.map((it: any) => ({ id: it.id, nameEn: it.nameEn, skuCode: it.skuCode, stdCost: it.stdCost || 0 }));
      }
    }
  } catch {}
  return [];
}

interface GRNLineRef { itemId: string; receivedQty: number; price: number; }

interface InvLine { itemId?: string; qty: number; price: number; discPct?: number; vatPct?: number }
function lineTaxable(l: InvLine) { return (l.qty || 0) * (l.price || 0) * (1 - (l.discPct || 0) / 100); }

interface ItemRow {
  id: string; nameEn: string; skuCode: string;
  qtySold: number; revenue: number; cost: number;
}

function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function todayStr() { return new Date().toISOString().slice(0, 10); }
function monthStartStr() { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10); }

export default function CostOfSalesPage() {
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;

  const [items] = useState<StockItemRef[]>(loadStockItemRefs);
  const [invoices, setInvoices] = useState<SalesDocRow[]>([]);
  const [grnLines, setGrnLines] = useState<GRNLineRef[]>([]);
  const [loading, setLoading] = useState(false);

  const [dateFrom, setDateFrom] = useState(monthStartStr());
  const [dateTo, setDateTo] = useState(todayStr());
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!companyId) return;
    let active = true;
    setLoading(true);
    Promise.all([
      fetchSalesDocuments(companyId, 'sales_invoice'),
      fetchPurchaseDocuments(companyId, 'grn'),
    ]).then(([inv, grn]) => {
      if (!active) return;
      setInvoices(inv);
      setGrnLines(
        grn.filter(r => r.status === 'Approved').flatMap(r => (r.lines as GRNLineRef[]).filter(l => l.itemId && l.receivedQty > 0))
      );
      setLoading(false);
    });
    return () => { active = false; };
  }, [companyId]);

  const avgCostByItem = useMemo(() => {
    const m = new Map<string, number>();
    items.forEach(it => {
      const lines = grnLines.filter(l => l.itemId === it.id);
      const qty = lines.reduce((s, l) => s + l.receivedQty, 0);
      const value = lines.reduce((s, l) => s + l.receivedQty * l.price, 0);
      m.set(it.id, qty > 0 ? value / qty : it.stdCost);
    });
    return m;
  }, [items, grnLines]);

  const nameByItem = useMemo(() => {
    const m = new Map<string, { nameEn: string; skuCode: string }>();
    items.forEach(it => m.set(it.id, { nameEn: it.nameEn, skuCode: it.skuCode }));
    return m;
  }, [items]);

  const invoicesInRange = useMemo(() => {
    return invoices.filter(r =>
      (r.status === 'Approved' || r.status === 'Paid') &&
      r.doc_date >= dateFrom && r.doc_date <= dateTo
    );
  }, [invoices, dateFrom, dateTo]);

  const rows: ItemRow[] = useMemo(() => {
    const byItem = new Map<string, ItemRow>();
    invoicesInRange.forEach(inv => {
      (inv.lines as InvLine[]).filter(l => l.itemId).forEach(l => {
        const itemId = l.itemId!;
        const ref = nameByItem.get(itemId);
        const row = byItem.get(itemId) || {
          id: itemId,
          nameEn: ref?.nameEn || 'Unknown item',
          skuCode: ref?.skuCode || '—',
          qtySold: 0, revenue: 0, cost: 0,
        };
        row.qtySold += l.qty || 0;
        row.revenue += lineTaxable(l);
        row.cost += (l.qty || 0) * (avgCostByItem.get(itemId) ?? 0);
        byItem.set(itemId, row);
      });
    });
    return Array.from(byItem.values()).sort((a, b) => b.revenue - a.revenue);
  }, [invoicesInRange, nameByItem, avgCostByItem]);

  const filtered = rows.filter(r => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return r.nameEn.toLowerCase().includes(q) || r.skuCode.toLowerCase().includes(q);
  });

  const totalRevenue = filtered.reduce((s, r) => s + r.revenue, 0);
  const totalCost = filtered.reduce((s, r) => s + r.cost, 0);
  const grossProfit = totalRevenue - totalCost;
  const marginPct = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0;

  return (
    <div className="cos-page">
      <div className="cos-header">
        <div>
          <div className="cos-title">Cost of sales</div>
          <div className="cos-subtitle">تكلفة المبيعات · Revenue and cost of sales per item from Approved/Paid Sales Invoices, valued at current weighted-average cost</div>
        </div>
      </div>

      <div className="cos-summary-row">
        <div className="cos-summary-card">
          <div className="cos-summary-label">Revenue (ex. VAT)</div>
          <div className="cos-summary-value">SAR {money(totalRevenue)}</div>
        </div>
        <div className="cos-summary-card">
          <div className="cos-summary-label">Cost of sales</div>
          <div className="cos-summary-value">SAR {money(totalCost)}</div>
        </div>
        <div className="cos-summary-card">
          <div className="cos-summary-label">Gross profit</div>
          <div className="cos-summary-value">SAR {money(grossProfit)}</div>
        </div>
        <div className={`cos-summary-card ${marginPct < 0 ? 'cos-summary-warning' : ''}`}>
          <div className="cos-summary-label">Gross margin</div>
          <div className="cos-summary-value">{money(marginPct)}%</div>
        </div>
      </div>

      <div className="minimal-card cos-card">
        <div className="cos-toolbar">
          <div className="cos-date-field">
            <label>From</label>
            <input className="line-input" type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
          </div>
          <div className="cos-date-field">
            <label>To</label>
            <input className="line-input" type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} />
          </div>
          <input
            className="cos-search"
            placeholder="Search by item name or code…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>

        <div className="cos-table-wrap">
          <table className="cos-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Item</th>
                <th className="cos-num">Qty sold</th>
                <th className="cos-num">Revenue</th>
                <th className="cos-num">Cost of sales</th>
                <th className="cos-num">Gross profit</th>
                <th className="cos-num">Margin</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(r => {
                const gp = r.revenue - r.cost;
                const margin = r.revenue > 0 ? (gp / r.revenue) * 100 : 0;
                return (
                  <tr key={r.id} className={gp < 0 ? 'cos-row-loss' : ''}>
                    <td className="cos-mono">{r.skuCode}</td>
                    <td>{r.nameEn}</td>
                    <td className="cos-num">{money(r.qtySold)}</td>
                    <td className="cos-num">{money(r.revenue)}</td>
                    <td className="cos-num">{money(r.cost)}</td>
                    <td className={`cos-num ${gp < 0 ? 'cos-neg' : ''}`}>{money(gp)}</td>
                    <td className={`cos-num ${margin < 0 ? 'cos-neg' : ''}`}>{money(margin)}%</td>
                  </tr>
                );
              })}
              {!loading && filtered.length === 0 && (
                <tr><td colSpan={7} className="cos-empty-row">No sales invoices in this range.</td></tr>
              )}
              {loading && (
                <tr><td colSpan={7} className="cos-empty-row">Loading…</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
