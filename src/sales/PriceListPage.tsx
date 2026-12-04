import { useMemo, useState } from 'react';
import './PriceListPage.css';

/* ─── Price List — every stock item's customer-facing selling prices side by
   side (Retail / Wholesale / VIP), read straight from the same local item
   cache Stock Items and Sales Order/Invoice already use. Standard cost is
   deliberately never shown here — this screen is safe for a Salesman. ─── */

const ITEM_STORAGE = 'tallyprime_ksa_stock_items_v2';

interface PriceRow {
  id: string; nameEn: string; skuCode: string; baseUom: string;
  retail: number; wholesale: number; vip: number; vatRate: number;
}

function loadPriceRows(): PriceRow[] {
  try {
    const raw = localStorage.getItem(ITEM_STORAGE);
    const data = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(data)) return [];
    return data.map((it: any) => ({
      id: it.id, nameEn: it.nameEn, skuCode: it.skuCode, baseUom: it.baseUom,
      retail: it.stdSellingPrice || 0, wholesale: it.wholesaleRate || 0, vip: it.mrpRate || 0,
      vatRate: typeof it.vatRate === 'number' ? it.vatRate : 0,
    }));
  } catch { return []; }
}

function fmt(n: number) { return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

export default function PriceListPage() {
  const [rows] = useState<PriceRow[]>(loadPriceRows);
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return rows.filter(r => !q || r.nameEn.toLowerCase().includes(q) || r.skuCode.toLowerCase().includes(q));
  }, [rows, search]);

  return (
    <div className="pl-page">
      <div className="pl-header">
        <div>
          <h1 className="pl-title">Price List</h1>
          <p className="pl-subtitle">قائمة الأسعار · Retail, Wholesale and VIP selling prices — {rows.length} item{rows.length === 1 ? '' : 's'}</p>
        </div>
      </div>

      <div className="pl-toolbar">
        <input className="pl-search" placeholder="Search by item name or SKU…" value={search} onChange={e => setSearch(e.target.value)} />
      </div>

      <table className="pl-table">
        <thead>
          <tr>
            <th>Item</th><th>SKU</th><th>UOM</th>
            <th style={{ textAlign: 'right' }}>Retail (SAR)</th>
            <th style={{ textAlign: 'right' }}>Wholesale (SAR)</th>
            <th style={{ textAlign: 'right' }}>VIP (SAR)</th>
            <th style={{ textAlign: 'right' }}>VAT %</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map(r => (
            <tr key={r.id}>
              <td>{r.nameEn}</td>
              <td>{r.skuCode}</td>
              <td>{r.baseUom}</td>
              <td style={{ textAlign: 'right' }}>{fmt(r.retail)}</td>
              <td style={{ textAlign: 'right' }}>{fmt(r.wholesale)}</td>
              <td style={{ textAlign: 'right' }}>{fmt(r.vip)}</td>
              <td style={{ textAlign: 'right' }}>{r.vatRate}%</td>
            </tr>
          ))}
          {filtered.length === 0 && (
            <tr><td colSpan={7} className="pl-empty">No items found.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
