import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { ManagedDropdown } from '../components/ManagedDropdown';
import './purchasing.css';

type DocType = 'purchase_order' | 'goods_in_transit' | 'grn' | 'purchase_invoice';
type Tab = 'po' | 'git' | 'grn' | 'pinv';

interface Line {
  itemId: string;
  code: string;
  nameEn: string;
  unit: string;
  qty: number;
  rate: number;
  discPct?: number;
  vatPct: number;
  receivedQty?: number;
  rejectedQty?: number;
  batch?: string;
  expiry?: string;
  lineEta?: string;
}

interface DocRow {
  id: string;
  doc_type: DocType;
  doc_number: string;
  status: string;
  origin_id: string | null;
  origin_number: string | null;
  supplier_id: string | null;
  supplier_name: string;
  supplier_vat: string | null;
  supplier_cr: string | null;
  supplier_group: string | null;
  supplier_phone: string | null;
  supplier_email: string | null;
  supplier_address: string | null;
  buyer: string | null;
  fx_rate: number;
  discount_total: number;
  transit_route: string | null;
  freight_amount: number;
  supplier_dn_no: string | null;
  received_by: string | null;
  gate_ref: string | null;
  cost_center: string | null;
  purchase_ledger: string | null;
  vat_ledger: string | null;
  doc_date: string;
  due_date: string | null;
  warehouse: string;
  currency: string;
  payment_terms: string | null;
  reference: string | null;
  order_confirmation_date: string | null;
  loading_date: string | null;
  shipped_date: string | null;
  carrier: string | null;
  tracking_no: string | null;
  expected_arrival_date: string | null;
  actual_arrival_date: string | null;
  supplier_invoice_no: string | null;
  supplier_invoice_date: string | null;
  notes: string | null;
  lines: Line[];
  subtotal: number;
  vat_total: number;
  grand_total: number;
  stock_posted: boolean;
  created_at: string;
}

interface SupplierLite {
  id: string;
  code: string;
  nameEn: string;
  vatNo: string;
  crNo: string;
}

interface StockItemLite {
  id: string;
  code: string;
  nameEn: string;
  unit: string;
  cost: number;
  defaultGodown: string;
}

function fmt(n: number): string {
  return (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function nextDocNumber(existing: DocRow[], prefix: string): string {
  let max = 1000;
  existing.forEach((d) => {
    const m = d.doc_number.match(/(\d+)\s*$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > max) max = n;
    }
  });
  return `${prefix}${max + 1}`;
}

function rowToDoc(r: Record<string, unknown>): DocRow {
  return {
    id: r.id as string,
    doc_type: r.doc_type as DocType,
    doc_number: r.doc_number as string,
    status: (r.status as string) || 'Draft',
    origin_id: (r.origin_id as string) || null,
    origin_number: (r.origin_number as string) || null,
    supplier_id: (r.supplier_id as string) || null,
    supplier_name: (r.supplier_name as string) || '',
    supplier_vat: (r.supplier_vat as string) || null,
    supplier_cr: (r.supplier_cr as string) || null,
    supplier_group: (r.supplier_group as string) || null,
    supplier_phone: (r.supplier_phone as string) || null,
    supplier_email: (r.supplier_email as string) || null,
    supplier_address: (r.supplier_address as string) || null,
    buyer: (r.buyer as string) || null,
    fx_rate: Number(r.fx_rate) || 1,
    discount_total: Number(r.discount_total) || 0,
    transit_route: (r.transit_route as string) || null,
    freight_amount: Number(r.freight_amount) || 0,
    supplier_dn_no: (r.supplier_dn_no as string) || null,
    received_by: (r.received_by as string) || null,
    gate_ref: (r.gate_ref as string) || null,
    cost_center: (r.cost_center as string) || null,
    purchase_ledger: (r.purchase_ledger as string) || null,
    vat_ledger: (r.vat_ledger as string) || null,
    doc_date: (r.doc_date as string) || todayStr(),
    due_date: (r.due_date as string) || null,
    warehouse: (r.warehouse as string) || 'Main Warehouse',
    currency: (r.currency as string) || 'SAR',
    payment_terms: (r.payment_terms as string) || null,
    reference: (r.reference as string) || null,
    order_confirmation_date: (r.order_confirmation_date as string) || null,
    loading_date: (r.loading_date as string) || null,
    shipped_date: (r.shipped_date as string) || null,
    carrier: (r.carrier as string) || null,
    tracking_no: (r.tracking_no as string) || null,
    expected_arrival_date: (r.expected_arrival_date as string) || null,
    actual_arrival_date: (r.actual_arrival_date as string) || null,
    supplier_invoice_no: (r.supplier_invoice_no as string) || null,
    supplier_invoice_date: (r.supplier_invoice_date as string) || null,
    notes: (r.notes as string) || null,
    lines: Array.isArray(r.lines) ? (r.lines as Line[]) : [],
    subtotal: Number(r.subtotal) || 0,
    vat_total: Number(r.vat_total) || 0,
    grand_total: Number(r.grand_total) || 0,
    stock_posted: Boolean(r.stock_posted),
    created_at: (r.created_at as string) || '',
  };
}

function StatusBadge({ status }: { status: string }) {
  const cls =
    status === 'Approved' || status === 'Posted' || status === 'Paid' || status === 'Accepted to Stock'
      ? 'pur-badge-approved'
      : status === 'Cancelled'
      ? 'pur-badge-cancelled'
      : status === 'Arrived' || status === 'Arrived at Port'
      ? 'pur-badge-arrived'
      : status === 'In Transit' || status === 'Customs Clearance'
      ? 'pur-badge-transit'
      : status === 'QC Hold'
      ? 'pur-badge-cancelled'
      : 'pur-badge-draft';
  return <span className={`pur-badge ${cls}`}>{status}</span>;
}

/* ───────────────────────── Purchase Order Tab ───────────────────────── */

type SupplierGroup = 'Local SAR' | 'Import USD' | 'Unpriced RFQ';

interface POFormState {
  id: string;
  docNumber: string;
  status: string;
  supplierId: string;
  supplierGroup: SupplierGroup;
  vatNo: string;
  phone: string;
  email: string;
  address: string;
  date: string;
  expectedDate: string;
  buyer: string;
  warehouse: string;
  currency: string;
  paymentTerms: string;
  fxRate: number;
  notes: string;
  lines: Line[];
}

function blankLine(_vatPct: number): Line {
  // Qty and VAT% stay blank (0) until an item is actually picked for this
  // line — only Disc% defaults to 0 outright, since it has no "unset" state.
  return { itemId: '', code: '', nameEn: '', unit: '', qty: 0, rate: 0, discPct: 0, vatPct: 0 };
}

function blankPOForm(docNumber: string, warehouses: string[]): POFormState {
  return {
    id: '',
    docNumber,
    status: 'Draft',
    supplierId: '',
    supplierGroup: 'Local SAR',
    vatNo: '',
    phone: '',
    email: '',
    address: '',
    date: todayStr(),
    expectedDate: '',
    buyer: '',
    warehouse: warehouses[0] || 'Main Warehouse',
    currency: 'SAR',
    paymentTerms: 'Net 30 Days',
    fxRate: 3.75,
    notes: '',
    lines: [blankLine(15)],
  };
}

function poTotals(lines: Line[], supplierGroup: SupplierGroup, fxRate: number): { subtotal: number; discount: number; taxable: number; vat: number; grand: number } {
  const isRfq = supplierGroup === 'Unpriced RFQ';
  const fx = supplierGroup === 'Import USD' ? Number(fxRate) || 1 : 1;
  let subtotal = 0;
  let discount = 0;
  let taxable = 0;
  let vat = 0;
  if (!isRfq) {
    lines.forEach((l) => {
      const qty = Number(l.qty) || 0;
      const price = (Number(l.rate) || 0) * fx;
      const discPct = Number(l.discPct) || 0;
      const vatPct = Number(l.vatPct) || 0;
      const gross = qty * price;
      const discAmt = gross * (discPct / 100);
      const lineTaxable = gross - discAmt;
      subtotal += gross;
      discount += discAmt;
      taxable += lineTaxable;
      vat += lineTaxable * (vatPct / 100);
    });
  }
  return { subtotal, discount, taxable, vat, grand: taxable + vat };
}

interface POTabProps {
  companyId: string;
  docs: DocRow[];
  suppliers: SupplierLite[];
  stockItems: StockItemLite[];
  warehouses: string[];
  creditorGroupId: string;
  reload: () => void;
}

function POTab({ companyId, docs, suppliers, stockItems, warehouses, creditorGroupId, reload }: POTabProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [supplierQuickOpen, setSupplierQuickOpen] = useState(false);
  const [supplierQuickEditId, setSupplierQuickEditId] = useState<string | null>(null);
  const [supplierQuickForm, setSupplierQuickForm] = useState({ code: '', nameEn: '', vatNo: '', crNo: '' });

  const [itemQuickOpen, setItemQuickOpen] = useState(false);
  const [itemQuickEditId, setItemQuickEditId] = useState<string | null>(null);
  const [itemQuickLineIdx, setItemQuickLineIdx] = useState<number | null>(null);
  const [itemQuickForm, setItemQuickForm] = useState({ code: '', nameEn: '', unit: 'PCS', cost: 0, price: 0 });
  const [form, setForm] = useState<POFormState>(blankPOForm('', warehouses));
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(
    () => docs.filter((d) => d.doc_number.toLowerCase().includes(search.toLowerCase()) || d.supplier_name.toLowerCase().includes(search.toLowerCase())),
    [docs, search]
  );

  function openNew() {
    setForm(blankPOForm(nextDocNumber(docs, 'PO-'), warehouses));
    setModalOpen(true);
  }

  function openExisting(d: DocRow) {
    const group = (d.supplier_group as SupplierGroup) || (d.currency === 'USD' ? 'Import USD' : 'Local SAR');
    setForm({
      id: d.id,
      docNumber: d.doc_number,
      status: d.status,
      supplierId: d.supplier_id || '',
      supplierGroup: group,
      vatNo: d.supplier_vat || '',
      phone: d.supplier_phone || '',
      email: d.supplier_email || '',
      address: d.supplier_address || '',
      date: d.doc_date,
      expectedDate: d.due_date || '',
      buyer: d.buyer || '',
      warehouse: d.warehouse,
      currency: d.currency,
      paymentTerms: d.payment_terms || '',
      fxRate: d.fx_rate || 3.75,
      notes: d.notes || '',
      lines: d.lines.length ? d.lines : [blankLine(group === 'Local SAR' ? 15 : 0)],
    });
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
  }

  function updateLine(idx: number, patch: Partial<Line>) {
    setForm((f) => ({ ...f, lines: f.lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)) }));
  }

  function pickItem(idx: number, itemId: string) {
    const it = stockItems.find((s) => s.id === itemId);
    const defaultVat = form.supplierGroup === 'Local SAR' ? 15 : 0;
    updateLine(idx, {
      itemId,
      code: it?.code || '',
      nameEn: it?.nameEn || '',
      unit: it?.unit || '',
      rate: it?.cost || 0,
      // Now that an item is chosen, fill in a sensible Qty and VAT% —
      // these stay blank (0) on an empty line with no item picked yet.
      qty: it ? 1 : 0,
      vatPct: it ? defaultVat : 0,
    });
  }

  function addLine() {
    setForm((f) => ({ ...f, lines: [...f.lines, blankLine(f.supplierGroup === 'Local SAR' ? 15 : 0)] }));
  }

  function onSupplierGroupChange(group: SupplierGroup) {
    setForm((f) => ({
      ...f,
      supplierGroup: group,
      currency: group === 'Import USD' ? 'USD' : 'SAR',
      lines:
        group === 'Unpriced RFQ'
          ? f.lines.map((l) => ({ ...l, rate: 0, discPct: 0, vatPct: 0 }))
          : group === 'Import USD'
          ? f.lines.map((l) => ({ ...l, vatPct: 0 }))
          : f.lines.map((l) => ({ ...l, vatPct: l.vatPct || 15 })),
    }));
  }

  function pickSupplier(id: string) {
    const s = suppliers.find((x) => x.id === id);
    setForm((f) => ({ ...f, supplierId: id, vatNo: s?.vatNo || f.vatNo }));
  }

  function removeLine(idx: number) {
    setForm((f) => ({ ...f, lines: f.lines.filter((_, i) => i !== idx) }));
  }

  function openSupplierQuickNew() {
    setSupplierQuickEditId(null);
    setSupplierQuickForm({ code: `SUP-${Date.now().toString().slice(-6)}`, nameEn: '', vatNo: '', crNo: '' });
    setSupplierQuickOpen(true);
  }

  function openSupplierQuickEdit(id: string) {
    const s = suppliers.find((x) => x.id === id);
    if (!s) return;
    setSupplierQuickEditId(id);
    setSupplierQuickForm({ code: s.code, nameEn: s.nameEn, vatNo: s.vatNo, crNo: s.crNo });
    setSupplierQuickOpen(true);
  }

  async function saveSupplierQuick() {
    if (!supabase) return;
    const nameEn = supplierQuickForm.nameEn.trim();
    const code = supplierQuickForm.code.trim();
    if (!nameEn || !code) {
      window.alert('Please enter a code and name for the supplier.');
      return;
    }
    const payload = {
      company_id: companyId,
      code,
      name_en: nameEn,
      vat_no: supplierQuickForm.vatNo || null,
      cr_no: supplierQuickForm.crNo || null,
      ...(supplierQuickEditId ? {} : { group_id: creditorGroupId || null, drcr: 'Cr' as const }),
    };
    if (supplierQuickEditId) {
      await supabase.from('ledgers').update(payload).eq('id', supplierQuickEditId);
    } else {
      const { data } = await supabase.from('ledgers').insert(payload).select('id').single();
      if (data) setForm((f) => ({ ...f, supplierId: (data as { id: string }).id }));
    }
    setSupplierQuickOpen(false);
    await reload();
  }

  async function deleteSupplierQuick(id: string) {
    if (!supabase) return;
    if (!window.confirm('Delete this supplier? This cannot be undone.')) return;
    const { error } = await supabase.from('ledgers').delete().eq('id', id);
    if (error) {
      window.alert('Could not delete this supplier — it may still be referenced by a document.');
      return;
    }
    if (form.supplierId === id) setForm((f) => ({ ...f, supplierId: '' }));
    reload();
  }

  function openItemQuickNew(lineIdx: number) {
    setItemQuickEditId(null);
    setItemQuickLineIdx(lineIdx);
    setItemQuickForm({ code: `ITM-${Date.now().toString().slice(-6)}`, nameEn: '', unit: 'PCS', cost: 0, price: 0 });
    setItemQuickOpen(true);
  }

  function openItemQuickEdit(id: string, lineIdx: number) {
    const it = stockItems.find((s) => s.id === id);
    if (!it) return;
    setItemQuickEditId(id);
    setItemQuickLineIdx(lineIdx);
    setItemQuickForm({ code: it.code, nameEn: it.nameEn, unit: it.unit, cost: it.cost, price: it.cost });
    setItemQuickOpen(true);
  }

  async function saveItemQuick() {
    if (!supabase) return;
    const nameEn = itemQuickForm.nameEn.trim();
    const code = itemQuickForm.code.trim();
    if (!nameEn || !code) {
      window.alert('Please enter a code and name for the item.');
      return;
    }
    const payload = {
      company_id: companyId,
      code,
      name_en: nameEn,
      unit: itemQuickForm.unit || 'PCS',
      cost: itemQuickForm.cost,
      price: itemQuickForm.price,
    };
    if (itemQuickEditId) {
      await supabase.from('stock_items').update(payload).eq('id', itemQuickEditId);
      if (itemQuickLineIdx !== null) updateLine(itemQuickLineIdx, { code, nameEn, unit: payload.unit });
    } else {
      const { data } = await supabase.from('stock_items').insert(payload).select('id').single();
      const newId = data ? (data as { id: string }).id : null;
      if (newId) {
        // Auto-create a default godown row so the item is visible in stock
        // listings/pickers immediately, rather than only gaining one once a
        // GRN is eventually posted against it (mirrors Import Data / Business
        // Master's own "+ New Item" flow).
        await supabase.from('stock_item_godowns').insert({
          stock_item_id: newId,
          name: 'Main Warehouse',
          batch: null,
          expiry: null,
          qty: 0,
          rate: payload.cost,
        });
      }
      if (newId && itemQuickLineIdx !== null) {
        updateLine(itemQuickLineIdx, { itemId: newId, code, nameEn, unit: payload.unit, rate: payload.cost });
      }
    }
    setItemQuickOpen(false);
    await reload();
  }

  async function deleteItemQuick(id: string) {
    if (!supabase) return;
    if (!window.confirm('Delete this stock item? This cannot be undone.')) return;
    const { error } = await supabase.from('stock_items').delete().eq('id', id);
    if (error) {
      window.alert('Could not delete this item — it may still be referenced by a document.');
      return;
    }
    setForm((f) => ({ ...f, lines: f.lines.map((l) => (l.itemId === id ? { ...l, itemId: '', code: '', nameEn: '', unit: '' } : l)) }));
    reload();
  }

  const editable = form.status === 'Draft';
  const totals = poTotals(form.lines, form.supplierGroup, form.fxRate);
  const isRfq = form.supplierGroup === 'Unpriced RFQ';
  const isImport = form.supplierGroup === 'Import USD';

  async function save(nextStatus?: string) {
    if (!supabase) return;
    const supplier = suppliers.find((s) => s.id === form.supplierId);
    if (!supplier) {
      window.alert('Please select a supplier.');
      return;
    }
    const validLines = form.lines.filter((l) => l.itemId && Number(l.qty) > 0);
    if (!validLines.length) {
      window.alert('Please add at least one line with an item and quantity.');
      return;
    }
    setSaving(true);
    const t = poTotals(validLines, form.supplierGroup, form.fxRate);
    const payload = {
      company_id: companyId,
      doc_type: 'purchase_order' as DocType,
      doc_number: form.docNumber,
      status: nextStatus || form.status,
      supplier_id: supplier.id,
      supplier_name: supplier.nameEn,
      supplier_vat: form.vatNo || supplier.vatNo || null,
      supplier_cr: supplier.crNo || null,
      supplier_group: form.supplierGroup,
      supplier_phone: form.phone || null,
      supplier_email: form.email || null,
      supplier_address: form.address || null,
      buyer: form.buyer || null,
      fx_rate: isImport ? form.fxRate : 1,
      doc_date: form.date,
      due_date: form.expectedDate || null,
      warehouse: form.warehouse,
      currency: form.currency,
      payment_terms: form.paymentTerms || null,
      notes: form.notes || null,
      lines: validLines,
      subtotal: t.subtotal,
      discount_total: t.discount,
      vat_total: t.vat,
      grand_total: t.grand,
    };
    if (form.id) {
      await supabase.from('purchase_documents').update(payload).eq('id', form.id);
    } else {
      await supabase.from('purchase_documents').insert(payload);
    }
    setSaving(false);
    setModalOpen(false);
    reload();
  }

  async function cancelPO() {
    if (!supabase || !form.id) return;
    if (!window.confirm(`Cancel ${form.docNumber}?`)) return;
    await supabase.from('purchase_documents').update({ status: 'Cancelled' }).eq('id', form.id);
    setModalOpen(false);
    reload();
  }

  async function deletePO(d: DocRow) {
    if (!supabase) return;
    if (!window.confirm(`Delete draft ${d.doc_number}?`)) return;
    await supabase.from('purchase_documents').delete().eq('id', d.id);
    reload();
  }

  return (
    <div className="pur-workspace">
      <div className="pur-sec-box pur-dir-box">
        <div className="pur-sec-head">
          <span>Purchase Orders · {filtered.length}</span>
          <button type="button" className="pur-btn pur-primary" onClick={openNew}>
            + New Purchase Order
          </button>
        </div>
        <div className="pur-filter-row">
          <input className="pur-u-in" placeholder="Search PO number or supplier…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="pur-dir-table-wrap">
          <table className="pur-l-table">
            <thead>
              <tr>
                <th>PO No</th>
                <th className="pur-col-supplier">Supplier</th>
                <th>Date</th>
                <th>Warehouse</th>
                <th>Items</th>
                <th className="pur-text-right">Grand Total</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((d) => (
                <tr key={d.id} className="pur-row" onClick={() => openExisting(d)}>
                  <td>{d.doc_number}</td>
                  <td className="pur-col-supplier">{d.supplier_name}</td>
                  <td>{d.doc_date}</td>
                  <td>{d.warehouse}</td>
                  <td>{d.lines.length}</td>
                  <td className="pur-text-right">{fmt(d.grand_total)}</td>
                  <td><StatusBadge status={d.status} /></td>
                  <td className="pur-row-actions" onClick={(e) => e.stopPropagation()}>
                    {d.status === 'Draft' && (
                      <button type="button" className="pur-del-btn" onClick={() => deletePO(d)} title="Delete draft">
                        <i className="fa-solid fa-trash" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!filtered.length && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', color: 'var(--pur-muted)', padding: '14px' }}>No purchase orders yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="pur-modal-bg" onClick={(e) => e.target === e.currentTarget && closeModal()}>
          <div className="pur-modal-box pur-po-box">
            <div className="pur-modal-head">
              <span>
                Purchase Order Input Form <span className="pur-ar">نموذج إدخال أمر الشراء</span>
                {form.id ? ` · ${form.docNumber}` : ''}
              </span>
              <button type="button" className="pur-modal-close" onClick={closeModal}>✕</button>
            </div>
            <div className="pur-modal-body">
              <div className="pur-po-grid-2">
                {/* 1. Supplier Details */}
                <div className="pur-sec-box">
                  <div className="pur-sec-head">
                    <span>1. Supplier Details (Sundry Creditors)</span>
                    <span className="pur-ar">بيانات المورد</span>
                  </div>
                  <div className="pur-sec-body">
                    <div className="pur-grid-2">
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Supplier Name *</span><span className="pur-ar">اسم المورد</span></label>
                        <ManagedDropdown
                          value={form.supplierId}
                          options={suppliers.map((s) => ({ id: s.id, label: s.nameEn, sublabel: s.code }))}
                          placeholder="Select supplier…"
                          onChange={pickSupplier}
                          onAddNew={editable ? openSupplierQuickNew : undefined}
                          addLabel="+ Add New Supplier"
                          onEdit={editable ? openSupplierQuickEdit : undefined}
                          onDelete={editable ? deleteSupplierQuick : undefined}
                          disabled={!editable}
                          underlineClass="pur-u-in"
                        />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Supplier Group / Type</span><span className="pur-ar">تصنيف المورد</span></label>
                        <select
                          className="pur-u-sel"
                          value={form.supplierGroup}
                          disabled={!editable}
                          onChange={(e) => onSupplierGroupChange(e.target.value as SupplierGroup)}
                        >
                          <option value="Local SAR">Local Supplier (SAR + VAT)</option>
                          <option value="Import USD">Import Supplier (USD → SAR FX)</option>
                          <option value="Unpriced RFQ">Unpriced PO / RFQ (TBD)</option>
                        </select>
                      </div>
                    </div>
                    <div className="pur-grid-3">
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>VAT No. (15-Digit)</span><span className="pur-ar">الرقم الضريبي</span></label>
                        <input className="pur-u-in" maxLength={15} value={form.vatNo} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, vatNo: e.target.value }))} />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Contact Phone</span><span className="pur-ar">الهاتف</span></label>
                        <input className="pur-u-in" value={form.phone} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Email</span><span className="pur-ar">البريد</span></label>
                        <input type="email" className="pur-u-in" value={form.email} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
                      </div>
                    </div>
                    <div className="pur-f-grp">
                      <label className="pur-f-lbl"><span>Supplier / Delivery Address</span><span className="pur-ar">العنوان</span></label>
                      <input className="pur-u-in" value={form.address} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />
                    </div>
                  </div>
                </div>

                {/* 2. PO Header, Currency & Delivery Terms */}
                <div className="pur-sec-box">
                  <div className="pur-sec-head">
                    <span>2. PO Header, Currency &amp; Delivery Terms</span>
                    <span className="pur-ar">بيانات الأمر والشروط</span>
                  </div>
                  <div className="pur-sec-body">
                    <div className="pur-grid-3">
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>PO Number *</span><span className="pur-ar">رقم الأمر</span></label>
                        <input className="pur-u-in pur-po-number" value={form.docNumber} disabled />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>PO Date *</span><span className="pur-ar">تاريخ الأمر</span></label>
                        <input type="date" className="pur-u-in" value={form.date} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Expected Date</span><span className="pur-ar">التاريخ المتوقع</span></label>
                        <input type="date" className="pur-u-in" value={form.expectedDate} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, expectedDate: e.target.value }))} />
                      </div>
                    </div>
                    <div className="pur-grid-3">
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Buyer / Employee</span><span className="pur-ar">المشتري</span></label>
                        <input className="pur-u-in" value={form.buyer} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, buyer: e.target.value }))} />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Ship To / Godown</span><span className="pur-ar">المستودع</span></label>
                        <input className="pur-u-in" list="pur-warehouses" value={form.warehouse} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, warehouse: e.target.value }))} />
                        <datalist id="pur-warehouses">
                          {warehouses.map((w) => <option key={w} value={w} />)}
                        </datalist>
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Payment Terms</span><span className="pur-ar">شروط الدفع</span></label>
                        <input className="pur-u-in" value={form.paymentTerms} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, paymentTerms: e.target.value }))} />
                      </div>
                    </div>
                    {isImport && (
                      <div className="pur-grid-2">
                        <div className="pur-f-grp">
                          <label className="pur-f-lbl"><span>PO Currency</span><span className="pur-ar">العملة</span></label>
                          <input className="pur-u-in pur-po-fx" value={form.currency} disabled />
                        </div>
                        <div className="pur-f-grp">
                          <label className="pur-f-lbl"><span>FX Rate (1 USD = SAR)</span><span className="pur-ar">سعر الصرف</span></label>
                          <input type="number" className="pur-u-in pur-po-fx" step="0.0001" value={form.fxRate} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, fxRate: Number(e.target.value) || 0 }))} />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* 3. Line Items */}
              <div className="pur-sec-box">
                <div className="pur-sec-head">
                  <span>3. Purchase Order Line Items</span>
                  {editable && (
                    <button type="button" className="pur-btn pur-primary pur-xs" onClick={addLine}>+ Add Item Row</button>
                  )}
                </div>
                <div className="pur-lines-table-wrap">
                  <table className="pur-lines-table pur-lines-table-po">
                    <colgroup>
                      <col style={{ width: '3%' }} />
                      <col style={{ width: '9%' }} />
                      <col style={{ width: '23%' }} />
                      <col style={{ width: '5%' }} />
                      <col style={{ width: '6%' }} />
                      <col style={{ width: '9%' }} />
                      <col style={{ width: '6%' }} />
                      <col style={{ width: '10%' }} />
                      <col style={{ width: '6%' }} />
                      <col style={{ width: '10%' }} />
                      <col style={{ width: '10%' }} />
                      {editable && <col style={{ width: '3%' }} />}
                    </colgroup>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Code / SKU</th>
                        <th>Item Description</th>
                        <th>Unit</th>
                        <th>Qty</th>
                        <th>Price</th>
                        <th>Disc%</th>
                        <th>Taxable</th>
                        <th>VAT%</th>
                        <th>VAT Amt</th>
                        <th>Line Total</th>
                        {editable && <th></th>}
                      </tr>
                    </thead>
                    <tbody>
                      {form.lines.map((l, idx) => {
                        const fx = isImport ? Number(form.fxRate) || 1 : 1;
                        const price = (Number(l.rate) || 0) * fx;
                        const gross = (Number(l.qty) || 0) * price;
                        const discAmt = gross * ((Number(l.discPct) || 0) / 100);
                        const lineTaxable = gross - discAmt;
                        const vatAmt = isRfq ? 0 : lineTaxable * ((Number(l.vatPct) || 0) / 100);
                        return (
                          <tr key={idx}>
                            <td className="pur-text-center">{idx + 1}</td>
                            <td className="pur-po-code">{l.code || '—'}</td>
                            <td>
                              <ManagedDropdown
                                value={l.itemId}
                                options={stockItems.map((it) => ({ id: it.id, label: it.nameEn, sublabel: it.code }))}
                                placeholder="Select item…"
                                onChange={(id) => pickItem(idx, id)}
                                onAddNew={editable ? () => openItemQuickNew(idx) : undefined}
                                addLabel="+ Add New Item"
                                onEdit={editable ? (id) => openItemQuickEdit(id, idx) : undefined}
                                onDelete={editable ? deleteItemQuick : undefined}
                                disabled={!editable}
                                underlineClass="pur-u-in"
                              />
                            </td>
                            <td className="pur-text-center">{l.unit}</td>
                            <td>
                              <input type="number" className="pur-u-in" min={0} step="0.01" value={l.itemId ? l.qty : ''} placeholder="—" disabled={!editable || !l.itemId} onChange={(e) => updateLine(idx, { qty: Number(e.target.value) })} />
                            </td>
                            <td>
                              <input type="number" className="pur-u-in" min={0} step="0.01" value={l.itemId ? l.rate : ''} placeholder="—" disabled={!editable || isRfq || !l.itemId} onChange={(e) => updateLine(idx, { rate: Number(e.target.value) })} />
                            </td>
                            <td>
                              <input type="number" className="pur-u-in" min={0} step="0.5" value={l.itemId ? (l.discPct ?? 0) : ''} placeholder="—" disabled={!editable || isRfq || !l.itemId} onChange={(e) => updateLine(idx, { discPct: Number(e.target.value) })} />
                            </td>
                            <td className="pur-text-right">{isRfq ? 'TBD' : fmt(lineTaxable)}</td>
                            <td>
                              <input type="number" className="pur-u-in" min={0} step="1" value={l.itemId ? l.vatPct : ''} placeholder="—" disabled={!editable || isRfq || !l.itemId} onChange={(e) => updateLine(idx, { vatPct: Number(e.target.value) })} />
                            </td>
                            <td className="pur-text-right">{isRfq ? 'TBD' : fmt(vatAmt)}</td>
                            <td className="pur-text-right pur-po-line-total">{isRfq ? 'TBD' : fmt(lineTaxable + vatAmt)}</td>
                            {editable && (
                              <td className="pur-text-center">
                                <button type="button" className="pur-line-del" onClick={() => removeLine(idx)}><i className="fa-solid fa-xmark" /></button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 4. Notes & Order Summary */}
              <div className="pur-po-bottom-grid">
                <div className="pur-sec-box">
                  <div className="pur-sec-head">
                    <span>4. Delivery Notes &amp; Instructions</span>
                    <span className="pur-ar">ملاحظات وتعليمات التسليم</span>
                  </div>
                  <div className="pur-sec-body">
                    <div className="pur-f-grp">
                      <label className="pur-f-lbl"><span>Remarks / Special Instructions</span><span className="pur-ar">ملاحظات</span></label>
                      <textarea className="pur-u-ta" rows={3} value={form.notes} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
                    </div>
                  </div>
                </div>

                <div className="pur-sum-box">
                  <div className="pur-sum-row"><span>Subtotal:</span><span>{isRfq ? 'TBD' : `${form.currency} ${fmt(totals.subtotal)}`}</span></div>
                  <div className="pur-sum-row"><span>Discount:</span><span>{isRfq ? 'TBD' : `${form.currency} ${fmt(totals.discount)}`}</span></div>
                  <div className="pur-sum-row"><span>Taxable Amount:</span><span>{isRfq ? 'TBD' : `${form.currency} ${fmt(totals.taxable)}`}</span></div>
                  <div className="pur-sum-row"><span>VAT:</span><span>{isRfq ? 'TBD' : `${form.currency} ${fmt(totals.vat)}`}</span></div>
                  <div className="pur-sum-row pur-total"><span>PO Total:</span><span>{isRfq ? 'TBD' : `${form.currency} ${fmt(totals.grand)}`}</span></div>
                </div>
              </div>
            </div>
            <div className="pur-modal-foot">
              <span className="pur-badge pur-badge-draft">{form.status}</span>
              <div style={{ display: 'flex', gap: 6 }}>
                {(form.status === 'Draft' || form.status === 'Approved') && form.id && (
                  <button type="button" className="pur-btn pur-danger" onClick={cancelPO} disabled={saving}>Cancel PO</button>
                )}
                <button type="button" className="pur-btn" onClick={closeModal}>Close</button>
                {editable && (
                  <>
                    <button type="button" className="pur-btn" onClick={() => save('Draft')} disabled={saving}>Save Draft</button>
                    <button type="button" className="pur-btn pur-primary" onClick={() => save('Approved')} disabled={saving}>Approve PO</button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {supplierQuickOpen && (
        <div className="pur-modal-bg" style={{ zIndex: 1100 }} onClick={(e) => e.target === e.currentTarget && setSupplierQuickOpen(false)}>
          <div className="pur-modal-box" style={{ width: 440 }}>
            <div className="pur-modal-head">
              <span>{supplierQuickEditId ? 'Edit Supplier' : 'New Supplier'}</span>
              <button type="button" className="pur-modal-close" onClick={() => setSupplierQuickOpen(false)}>✕</button>
            </div>
            <div className="pur-modal-body">
              <div className="pur-grid-2">
                <div className="pur-f-grp">
                  <label className="pur-f-lbl">Code</label>
                  <input className="pur-u-in" value={supplierQuickForm.code} onChange={(e) => setSupplierQuickForm((f) => ({ ...f, code: e.target.value }))} />
                </div>
                <div className="pur-f-grp">
                  <label className="pur-f-lbl">Name</label>
                  <input className="pur-u-in" value={supplierQuickForm.nameEn} onChange={(e) => setSupplierQuickForm((f) => ({ ...f, nameEn: e.target.value }))} />
                </div>
                <div className="pur-f-grp">
                  <label className="pur-f-lbl">VAT No</label>
                  <input className="pur-u-in" value={supplierQuickForm.vatNo} onChange={(e) => setSupplierQuickForm((f) => ({ ...f, vatNo: e.target.value }))} />
                </div>
                <div className="pur-f-grp">
                  <label className="pur-f-lbl">CR No</label>
                  <input className="pur-u-in" value={supplierQuickForm.crNo} onChange={(e) => setSupplierQuickForm((f) => ({ ...f, crNo: e.target.value }))} />
                </div>
              </div>
            </div>
            <div className="pur-modal-foot">
              <span>Full supplier details can be managed in Business Masters</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="pur-btn" onClick={() => setSupplierQuickOpen(false)}>Cancel</button>
                <button type="button" className="pur-btn pur-primary" onClick={saveSupplierQuick}>Save Supplier</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {itemQuickOpen && (
        <div className="pur-modal-bg" style={{ zIndex: 1100 }} onClick={(e) => e.target === e.currentTarget && setItemQuickOpen(false)}>
          <div className="pur-modal-box" style={{ width: 440 }}>
            <div className="pur-modal-head">
              <span>{itemQuickEditId ? 'Edit Stock Item' : 'New Stock Item'}</span>
              <button type="button" className="pur-modal-close" onClick={() => setItemQuickOpen(false)}>✕</button>
            </div>
            <div className="pur-modal-body">
              <div className="pur-grid-2">
                <div className="pur-f-grp">
                  <label className="pur-f-lbl">Code</label>
                  <input className="pur-u-in" value={itemQuickForm.code} onChange={(e) => setItemQuickForm((f) => ({ ...f, code: e.target.value }))} />
                </div>
                <div className="pur-f-grp">
                  <label className="pur-f-lbl">Name</label>
                  <input className="pur-u-in" value={itemQuickForm.nameEn} onChange={(e) => setItemQuickForm((f) => ({ ...f, nameEn: e.target.value }))} />
                </div>
                <div className="pur-f-grp">
                  <label className="pur-f-lbl">Unit</label>
                  <input className="pur-u-in" value={itemQuickForm.unit} onChange={(e) => setItemQuickForm((f) => ({ ...f, unit: e.target.value }))} />
                </div>
                <div className="pur-f-grp">
                  <label className="pur-f-lbl">Cost</label>
                  <input type="number" className="pur-u-in" step="0.01" value={itemQuickForm.cost} onChange={(e) => setItemQuickForm((f) => ({ ...f, cost: Number(e.target.value) }))} />
                </div>
              </div>
            </div>
            <div className="pur-modal-foot">
              <span>Full item details can be managed in Business Masters</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="pur-btn" onClick={() => setItemQuickOpen(false)}>Cancel</button>
                <button type="button" className="pur-btn pur-primary" onClick={saveItemQuick}>Save Item</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Goods In Transit Tab ───────────────────────── */

type TransitStatus = 'In Transit' | 'Customs Clearance' | 'Arrived at Port';

interface GITFormState {
  id: string;
  docNumber: string;
  originId: string;
  originNumber: string;
  supplierId: string;
  supplierName: string;
  warehouse: string;
  lines: Line[];
  orderConfirmationDate: string;
  loadingDate: string;
  shippedDate: string;
  carrier: string;
  trackingNo: string;
  route: string;
  expectedArrivalDate: string;
  actualArrivalDate: string;
  transitStatus: TransitStatus;
  freightAmount: number;
  notes: string;
}

function blankGITForm(docNumber: string): GITFormState {
  return {
    id: '',
    docNumber,
    originId: '',
    originNumber: '',
    supplierId: '',
    supplierName: '',
    warehouse: '',
    lines: [],
    orderConfirmationDate: '',
    loadingDate: '',
    shippedDate: '',
    carrier: '',
    trackingNo: '',
    route: '',
    expectedArrivalDate: '',
    actualArrivalDate: '',
    transitStatus: 'In Transit',
    freightAmount: 0,
    notes: '',
  };
}

interface GITTabProps {
  companyId: string;
  docs: DocRow[];
  approvedPOs: DocRow[];
  reload: () => void;
}

function GITTab({ companyId, docs, approvedPOs, reload }: GITTabProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<GITFormState>(blankGITForm(''));
  const [saving, setSaving] = useState(false);

  function openNew() {
    setForm(blankGITForm(nextDocNumber(docs, 'GIT-')));
    setModalOpen(true);
  }

  function openExisting(d: DocRow) {
    setForm({
      id: d.id,
      docNumber: d.doc_number,
      originId: d.origin_id || '',
      originNumber: d.origin_number || '',
      supplierId: d.supplier_id || '',
      supplierName: d.supplier_name,
      warehouse: d.warehouse,
      lines: d.lines,
      orderConfirmationDate: d.order_confirmation_date || '',
      loadingDate: d.loading_date || '',
      shippedDate: d.shipped_date || '',
      carrier: d.carrier || '',
      trackingNo: d.tracking_no || '',
      route: d.transit_route || '',
      expectedArrivalDate: d.expected_arrival_date || '',
      actualArrivalDate: d.actual_arrival_date || '',
      transitStatus: (d.status as TransitStatus) || 'In Transit',
      freightAmount: d.freight_amount || 0,
      notes: d.notes || '',
    });
    setModalOpen(true);
  }

  function pickPO(poId: string) {
    const po = approvedPOs.find((p) => p.id === poId);
    if (!po) {
      setForm((f) => ({ ...f, originId: '', originNumber: '', supplierId: '', supplierName: '', warehouse: '', lines: [] }));
      return;
    }
    setForm((f) => ({
      ...f,
      originId: po.id,
      originNumber: po.doc_number,
      supplierId: po.supplier_id || '',
      supplierName: po.supplier_name,
      warehouse: po.warehouse,
      lines: po.lines.map((l) => ({ ...l })),
    }));
  }

  function updateLine(idx: number, patch: Partial<Line>) {
    setForm((f) => ({ ...f, lines: f.lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)) }));
  }

  function removeLine(idx: number) {
    setForm((f) => ({ ...f, lines: f.lines.filter((_, i) => i !== idx) }));
  }

  const goodsValue = form.lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0);
  const totalTransitValue = goodsValue + (Number(form.freightAmount) || 0);

  async function save() {
    if (!supabase) return;
    if (!form.originId) {
      window.alert('Please select the Purchase Order this shipment is for.');
      return;
    }
    setSaving(true);
    const payload = {
      company_id: companyId,
      doc_type: 'goods_in_transit' as DocType,
      doc_number: form.docNumber,
      status: form.transitStatus,
      origin_id: form.originId,
      origin_number: form.originNumber,
      supplier_id: form.supplierId || null,
      supplier_name: form.supplierName,
      doc_date: todayStr(),
      warehouse: form.warehouse,
      lines: form.lines,
      order_confirmation_date: form.orderConfirmationDate || null,
      loading_date: form.loadingDate || null,
      shipped_date: form.shippedDate || null,
      carrier: form.carrier || null,
      tracking_no: form.trackingNo || null,
      transit_route: form.route || null,
      expected_arrival_date: form.expectedArrivalDate || null,
      actual_arrival_date: form.transitStatus === 'Arrived at Port' ? form.actualArrivalDate || todayStr() : form.actualArrivalDate || null,
      freight_amount: form.freightAmount || 0,
      notes: form.notes || null,
    };
    if (form.id) {
      await supabase.from('purchase_documents').update(payload).eq('id', form.id);
    } else {
      await supabase.from('purchase_documents').insert(payload);
    }
    setSaving(false);
    setModalOpen(false);
    reload();
  }

  async function removeGIT(d: DocRow) {
    if (!supabase) return;
    if (!window.confirm(`Delete ${d.doc_number}?`)) return;
    await supabase.from('purchase_documents').delete().eq('id', d.id);
    reload();
  }

  return (
    <div className="pur-workspace">
      <div className="pur-sec-box pur-dir-box">
        <div className="pur-sec-head">
          <span>Goods In Transit · {docs.length}</span>
          <button type="button" className="pur-btn pur-primary" onClick={openNew}>
            + New Shipment
          </button>
        </div>
        <div className="pur-dir-table-wrap">
          <table className="pur-l-table">
            <thead>
              <tr>
                <th>GIT No</th>
                <th>PO Ref</th>
                <th className="pur-col-supplier">Supplier</th>
                <th>Carrier</th>
                <th>ETA Date</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id} className="pur-row" onClick={() => openExisting(d)}>
                  <td>{d.doc_number}</td>
                  <td>{d.origin_number}</td>
                  <td className="pur-col-supplier">{d.supplier_name}</td>
                  <td>{d.carrier || '—'}</td>
                  <td>{d.expected_arrival_date || '—'}</td>
                  <td><StatusBadge status={d.status} /></td>
                  <td className="pur-row-actions" onClick={(e) => e.stopPropagation()}>
                    <button type="button" className="pur-del-btn" onClick={() => removeGIT(d)} title="Delete">
                      <i className="fa-solid fa-trash" />
                    </button>
                  </td>
                </tr>
              ))}
              {!docs.length && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: 'var(--pur-muted)', padding: '14px' }}>No shipments tracked yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="pur-modal-bg" onClick={(e) => e.target === e.currentTarget && setModalOpen(false)}>
          <div className="pur-modal-box pur-po-box">
            <div className="pur-modal-head">
              <span>
                Goods In Transit <span className="pur-ar">بضاعة في الطريق</span>
                {form.id ? ` · ${form.docNumber}` : ''}
              </span>
              <button type="button" className="pur-modal-close" onClick={() => setModalOpen(false)}>✕</button>
            </div>
            <div className="pur-modal-body">
              <div className="pur-po-grid-2">
                <div className="pur-sec-box">
                  <div className="pur-sec-head">
                    <span>Shipment &amp; Supplier Details</span>
                    <span className="pur-ar">بيانات الشحنة والمورد</span>
                  </div>
                  <div className="pur-sec-body">
                    <div className="pur-grid-2">
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Supplier Name *</span><span className="pur-ar">اسم المورد</span></label>
                        <input className="pur-u-in" value={form.supplierName} disabled />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Source PO Ref</span><span className="pur-ar">مرجع أمر الشراء</span></label>
                        <select className="pur-u-sel pur-po-number" value={form.originId} disabled={!!form.id} onChange={(e) => pickPO(e.target.value)}>
                          <option value="">Select Approved PO…</option>
                          {approvedPOs.map((p) => (
                            <option key={p.id} value={p.id}>{p.doc_number} · {p.supplier_name}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="pur-grid-3">
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Carrier / Vessel / Truck</span><span className="pur-ar">الناقل</span></label>
                        <input className="pur-u-in" value={form.carrier} onChange={(e) => setForm((f) => ({ ...f, carrier: e.target.value }))} />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>B/L or Waybill No.</span><span className="pur-ar">رقم البوليصة</span></label>
                        <input className="pur-u-in" value={form.trackingNo} onChange={(e) => setForm((f) => ({ ...f, trackingNo: e.target.value }))} />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Destination Godown</span><span className="pur-ar">المستودع</span></label>
                        <input className="pur-u-in" value={form.warehouse} disabled />
                      </div>
                    </div>
                    <div className="pur-f-grp">
                      <label className="pur-f-lbl"><span>Port / Transit Route</span><span className="pur-ar">مسار الشحن</span></label>
                      <input className="pur-u-in" value={form.route} onChange={(e) => setForm((f) => ({ ...f, route: e.target.value }))} />
                    </div>
                  </div>
                </div>

                <div className="pur-sec-box">
                  <div className="pur-sec-head">
                    <span>GIT Tracking &amp; ETA</span>
                    <span className="pur-ar">متابعة الشحنة والوصول</span>
                  </div>
                  <div className="pur-sec-body">
                    <div className="pur-grid-3">
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>GIT Number *</span><span className="pur-ar">رقم الشحنة</span></label>
                        <input className="pur-u-in pur-po-number" value={form.docNumber} disabled />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Dispatch Date</span><span className="pur-ar">تاريخ الشحن</span></label>
                        <input type="date" className="pur-u-in" value={form.shippedDate} onChange={(e) => setForm((f) => ({ ...f, shippedDate: e.target.value }))} />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>ETA Date</span><span className="pur-ar">موعد الوصول</span></label>
                        <input type="date" className="pur-u-in" value={form.expectedArrivalDate} onChange={(e) => setForm((f) => ({ ...f, expectedArrivalDate: e.target.value }))} />
                      </div>
                    </div>
                    <div className="pur-grid-2">
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Transit Status</span><span className="pur-ar">الحالة</span></label>
                        <select className="pur-u-sel" value={form.transitStatus} onChange={(e) => setForm((f) => ({ ...f, transitStatus: e.target.value as TransitStatus }))}>
                          <option value="In Transit">In Transit</option>
                          <option value="Customs Clearance">Customs Clearance</option>
                          <option value="Arrived at Port">Arrived at Port</option>
                        </select>
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Freight / Insurance (SAR)</span><span className="pur-ar">الشحن والتأمين</span></label>
                        <input type="number" className="pur-u-in" step="0.01" value={form.freightAmount} onChange={(e) => setForm((f) => ({ ...f, freightAmount: Number(e.target.value) || 0 }))} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="pur-sec-box">
                <div className="pur-sec-head"><span>Goods in Transit Line Items</span></div>
                <div className="pur-lines-table-wrap">
                  <table className="pur-lines-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Code</th>
                        <th>Description</th>
                        <th>Unit</th>
                        <th>Shipped Qty</th>
                        <th>Unit Cost</th>
                        <th>Transit Value</th>
                        <th>Line ETA</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {form.lines.map((l, idx) => (
                        <tr key={idx}>
                          <td className="pur-text-center">{idx + 1}</td>
                          <td className="pur-po-code">{l.code}</td>
                          <td>{l.nameEn}</td>
                          <td className="pur-text-center">{l.unit}</td>
                          <td>
                            <input type="number" className="pur-u-in" min={0} step="0.01" value={l.qty} onChange={(e) => updateLine(idx, { qty: Number(e.target.value) })} />
                          </td>
                          <td>
                            <input type="number" className="pur-u-in" min={0} step="0.01" value={l.rate} onChange={(e) => updateLine(idx, { rate: Number(e.target.value) })} />
                          </td>
                          <td className="pur-text-right pur-po-line-total">{fmt((Number(l.qty) || 0) * (Number(l.rate) || 0))}</td>
                          <td>
                            <input type="date" className="pur-u-in" value={l.lineEta || ''} onChange={(e) => updateLine(idx, { lineEta: e.target.value })} />
                          </td>
                          <td className="pur-text-center">
                            <button type="button" className="pur-line-del" onClick={() => removeLine(idx)}><i className="fa-solid fa-xmark" /></button>
                          </td>
                        </tr>
                      ))}
                      {!form.lines.length && (
                        <tr><td colSpan={9} style={{ textAlign: 'center', color: 'var(--pur-muted)' }}>Select a Purchase Order above.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="pur-po-bottom-grid">
                <div className="pur-sec-box">
                  <div className="pur-sec-head">
                    <span>Transit Notes</span>
                    <span className="pur-ar">ملاحظات الشحن</span>
                  </div>
                  <div className="pur-sec-body">
                    <div className="pur-f-grp">
                      <label className="pur-f-lbl"><span>Customs / Clearance Remarks</span></label>
                      <textarea className="pur-u-ta" rows={3} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
                    </div>
                  </div>
                </div>
                <div className="pur-sum-box">
                  <div className="pur-sum-row"><span>Goods in Transit Value:</span><span>SAR {fmt(goodsValue)}</span></div>
                  <div className="pur-sum-row"><span>Freight &amp; Insurance:</span><span>SAR {fmt(form.freightAmount)}</span></div>
                  <div className="pur-sum-row pur-total"><span>Total Transit Value:</span><span>SAR {fmt(totalTransitValue)}</span></div>
                </div>
              </div>
            </div>
            <div className="pur-modal-foot">
              <span>Visibility only — never affects Stock on Hand</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="pur-btn" onClick={() => setModalOpen(false)}>Close</button>
                <button type="button" className="pur-btn pur-primary" onClick={save} disabled={saving}>Save</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── GRN Tab ───────────────────────── */

type InspectionStatus = 'Accepted to Stock' | 'Partial Receipt' | 'QC Hold';

interface GRNFormState {
  id: string;
  docNumber: string;
  docDate: string;
  originId: string;
  originNumber: string;
  supplierId: string;
  supplierName: string;
  supplierDnNo: string;
  warehouse: string;
  receivedBy: string;
  gateRef: string;
  costCenter: string;
  inspectionStatus: InspectionStatus;
  notes: string;
  lines: Line[];
  status: string;
}

function blankGRNForm(docNumber: string): GRNFormState {
  return {
    id: '',
    docNumber,
    docDate: todayStr(),
    originId: '',
    originNumber: '',
    supplierId: '',
    supplierName: '',
    supplierDnNo: '',
    warehouse: '',
    receivedBy: '',
    gateRef: '',
    costCenter: '',
    inspectionStatus: 'Accepted to Stock',
    notes: '',
    lines: [],
    status: 'Posted',
  };
}

interface GRNTabProps {
  companyId: string;
  docs: DocRow[];
  approvedPOs: DocRow[];
  reload: () => void;
}

function GRNTab({ companyId, docs, approvedPOs, reload }: GRNTabProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [viewOnly, setViewOnly] = useState(false);
  const [form, setForm] = useState<GRNFormState>(blankGRNForm(''));
  const [saving, setSaving] = useState(false);

  function openNew() {
    setForm(blankGRNForm(nextDocNumber(docs, 'GRN-')));
    setViewOnly(false);
    setModalOpen(true);
  }

  function openExisting(d: DocRow) {
    setForm({
      id: d.id,
      docNumber: d.doc_number,
      docDate: d.doc_date,
      originId: d.origin_id || '',
      originNumber: d.origin_number || '',
      supplierId: d.supplier_id || '',
      supplierName: d.supplier_name,
      supplierDnNo: d.supplier_dn_no || '',
      warehouse: d.warehouse,
      receivedBy: d.received_by || '',
      gateRef: d.gate_ref || '',
      costCenter: d.cost_center || '',
      inspectionStatus: (d.status as InspectionStatus) || 'Accepted to Stock',
      notes: d.notes || '',
      lines: d.lines,
      status: d.status,
    });
    setViewOnly(true);
    setModalOpen(true);
  }

  function pickPO(poId: string) {
    const po = approvedPOs.find((p) => p.id === poId);
    if (!po) {
      setForm((f) => ({ ...f, originId: '', originNumber: '', supplierId: '', supplierName: '', warehouse: '', lines: [] }));
      return;
    }
    setForm((f) => ({
      ...f,
      originId: po.id,
      originNumber: po.doc_number,
      supplierId: po.supplier_id || '',
      supplierName: po.supplier_name,
      warehouse: po.warehouse,
      lines: po.lines.map((l) => ({ ...l, receivedQty: l.qty, rejectedQty: 0, batch: '', expiry: '' })),
    }));
  }

  function updateLine(idx: number, patch: Partial<Line>) {
    setForm((f) => ({ ...f, lines: f.lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)) }));
  }

  const ordTotal = form.lines.reduce((s, l) => s + (Number(l.qty) || 0), 0);
  const recTotal = form.lines.reduce((s, l) => s + (Number(l.receivedQty) || 0), 0);
  const rejTotal = form.lines.reduce((s, l) => s + (Number(l.rejectedQty) || 0), 0);

  async function postGRN() {
    if (!supabase) return;
    if (!form.originId) {
      window.alert('Please select the Purchase Order these goods were received against.');
      return;
    }
    const received = form.lines.filter((l) => Number(l.receivedQty) > 0);
    if (!received.length) {
      window.alert('Please enter a received quantity for at least one line.');
      return;
    }
    setSaving(true);
    const payload = {
      company_id: companyId,
      doc_type: 'grn' as DocType,
      doc_number: form.docNumber,
      status: form.inspectionStatus,
      origin_id: form.originId,
      origin_number: form.originNumber,
      supplier_id: form.supplierId || null,
      supplier_name: form.supplierName,
      supplier_dn_no: form.supplierDnNo || null,
      doc_date: form.docDate || todayStr(),
      warehouse: form.warehouse,
      received_by: form.receivedBy || null,
      gate_ref: form.gateRef || null,
      cost_center: form.costCenter || null,
      notes: form.notes || null,
      lines: form.lines,
      stock_posted: true,
    };
    const { data: inserted, error } = await supabase.from('purchase_documents').insert(payload).select('id').single();
    if (!error && inserted) {
      // Apply the stock increase: bump the matching godown row's quantity for
      // each received line, or create one if this item has never stocked in
      // this godown before. Batch/expiry, when given, are carried onto the
      // godown row so lot tracking survives the receipt.
      for (const line of received) {
        const batch = line.batch || null;
        const expiry = line.expiry || null;
        const { data: existingGodowns } = await supabase
          .from('stock_item_godowns')
          .select('id, qty')
          .eq('stock_item_id', line.itemId)
          .eq('name', form.warehouse)
          .limit(1);
        const qty = Number(line.receivedQty) || 0;
        if (existingGodowns && existingGodowns.length) {
          const row = existingGodowns[0] as { id: string; qty: number };
          await supabase.from('stock_item_godowns').update({ qty: Number(row.qty || 0) + qty }).eq('id', row.id);
        } else {
          await supabase.from('stock_item_godowns').insert({
            stock_item_id: line.itemId,
            name: form.warehouse,
            batch,
            expiry,
            qty,
            rate: line.rate,
          });
        }
      }
    }
    setSaving(false);
    setModalOpen(false);
    reload();
  }

  return (
    <div className="pur-workspace">
      <div className="pur-sec-box pur-dir-box">
        <div className="pur-sec-head">
          <span>Goods Receipt Notes · {docs.length}</span>
          <button type="button" className="pur-btn pur-primary" onClick={openNew}>
            + New GRN
          </button>
        </div>
        <div className="pur-dir-table-wrap">
          <table className="pur-l-table">
            <thead>
              <tr>
                <th>GRN No</th>
                <th>PO Ref</th>
                <th className="pur-col-supplier">Supplier</th>
                <th>Date</th>
                <th>Warehouse</th>
                <th className="pur-text-right">Received Qty</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id} className="pur-row" onClick={() => openExisting(d)}>
                  <td>{d.doc_number}</td>
                  <td>{d.origin_number}</td>
                  <td className="pur-col-supplier">{d.supplier_name}</td>
                  <td>{d.doc_date}</td>
                  <td>{d.warehouse}</td>
                  <td className="pur-text-right">{d.lines.reduce((s, l) => s + (Number(l.receivedQty) || 0), 0)}</td>
                  <td><StatusBadge status={d.status} /></td>
                </tr>
              ))}
              {!docs.length && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: 'var(--pur-muted)', padding: '14px' }}>No goods received yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="pur-modal-bg" onClick={(e) => e.target === e.currentTarget && setModalOpen(false)}>
          <div className="pur-modal-box pur-po-box">
            <div className="pur-modal-head">
              <span>
                Goods Receipt Note <span className="pur-ar">إذن استلام</span>
                {viewOnly ? ` · ${form.docNumber}` : ''}
              </span>
              <button type="button" className="pur-modal-close" onClick={() => setModalOpen(false)}>✕</button>
            </div>
            <div className="pur-modal-body">
              <div className="pur-po-grid-2">
                <div className="pur-sec-box">
                  <div className="pur-sec-head">
                    <span>Supplier &amp; Receiving Details</span>
                    <span className="pur-ar">بيانات المورد والاستلام</span>
                  </div>
                  <div className="pur-sec-body">
                    <div className="pur-grid-2">
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Supplier Name *</span><span className="pur-ar">اسم المورد</span></label>
                        <input className="pur-u-in" value={form.supplierName} disabled />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>PO Ref</span><span className="pur-ar">مرجع الأمر</span></label>
                        <select className="pur-u-sel pur-po-number" value={form.originId} disabled={viewOnly} onChange={(e) => pickPO(e.target.value)}>
                          <option value="">Select Approved PO…</option>
                          {approvedPOs.map((p) => (
                            <option key={p.id} value={p.id}>{p.doc_number} · {p.supplier_name}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="pur-grid-3">
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Supplier D/N No.</span><span className="pur-ar">إشعار التسليم</span></label>
                        <input className="pur-u-in" value={form.supplierDnNo} disabled={viewOnly} onChange={(e) => setForm((f) => ({ ...f, supplierDnNo: e.target.value }))} />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Receiving Godown *</span><span className="pur-ar">المستودع</span></label>
                        <input className="pur-u-in" value={form.warehouse} disabled />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Received By</span><span className="pur-ar">المستلم</span></label>
                        <input className="pur-u-in" value={form.receivedBy} disabled={viewOnly} onChange={(e) => setForm((f) => ({ ...f, receivedBy: e.target.value }))} />
                      </div>
                    </div>
                    <div className="pur-f-grp">
                      <label className="pur-f-lbl"><span>Vehicle / Gate Ref</span><span className="pur-ar">مرجع البوابة</span></label>
                      <input className="pur-u-in" value={form.gateRef} disabled={viewOnly} onChange={(e) => setForm((f) => ({ ...f, gateRef: e.target.value }))} />
                    </div>
                  </div>
                </div>

                <div className="pur-sec-box">
                  <div className="pur-sec-head">
                    <span>GRN Header</span>
                    <span className="pur-ar">بيانات إذن الاستلام</span>
                  </div>
                  <div className="pur-sec-body">
                    <div className="pur-grid-3">
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>GRN Number *</span><span className="pur-ar">رقم الإذن</span></label>
                        <input className="pur-u-in pur-po-number" value={form.docNumber} disabled />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>GRN Date *</span><span className="pur-ar">تاريخ الاستلام</span></label>
                        <input type="date" className="pur-u-in" value={form.docDate} disabled={viewOnly} onChange={(e) => setForm((f) => ({ ...f, docDate: e.target.value }))} />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Inspection Status</span><span className="pur-ar">حالة الفحص</span></label>
                        <select className="pur-u-sel" value={form.inspectionStatus} disabled={viewOnly} onChange={(e) => setForm((f) => ({ ...f, inspectionStatus: e.target.value as InspectionStatus }))}>
                          <option value="Accepted to Stock">Accepted to Stock</option>
                          <option value="Partial Receipt">Partial Receipt</option>
                          <option value="QC Hold">QC Hold</option>
                        </select>
                      </div>
                    </div>
                    <div className="pur-f-grp">
                      <label className="pur-f-lbl"><span>Cost Center</span><span className="pur-ar">مركز التكلفة</span></label>
                      <input className="pur-u-in" value={form.costCenter} disabled={viewOnly} onChange={(e) => setForm((f) => ({ ...f, costCenter: e.target.value }))} />
                    </div>
                  </div>
                </div>
              </div>

              <div className="pur-sec-box">
                <div className="pur-sec-head"><span>GRN Received Line Items</span></div>
                <div className="pur-lines-table-wrap">
                  <table className="pur-lines-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Code</th>
                        <th>Description</th>
                        <th>Unit</th>
                        <th>Ordered Qty</th>
                        <th>Received Qty</th>
                        <th>Rejected Qty</th>
                        <th>Batch</th>
                        <th>Expiry</th>
                      </tr>
                    </thead>
                    <tbody>
                      {form.lines.map((l, idx) => (
                        <tr key={idx}>
                          <td className="pur-text-center">{idx + 1}</td>
                          <td className="pur-po-code">{l.code}</td>
                          <td>{l.nameEn}</td>
                          <td className="pur-text-center">{l.unit}</td>
                          <td className="pur-text-right">{l.qty}</td>
                          <td>
                            {viewOnly ? l.receivedQty : (
                              <input type="number" className="pur-u-in" min={0} step="0.01" value={l.receivedQty ?? l.qty} onChange={(e) => updateLine(idx, { receivedQty: Number(e.target.value) })} />
                            )}
                          </td>
                          <td>
                            {viewOnly ? (l.rejectedQty || 0) : (
                              <input type="number" className="pur-u-in" min={0} step="0.01" value={l.rejectedQty ?? 0} onChange={(e) => updateLine(idx, { rejectedQty: Number(e.target.value) })} />
                            )}
                          </td>
                          <td>
                            {viewOnly ? (l.batch || '—') : (
                              <input className="pur-u-in" value={l.batch || ''} onChange={(e) => updateLine(idx, { batch: e.target.value })} />
                            )}
                          </td>
                          <td>
                            {viewOnly ? (l.expiry || '—') : (
                              <input type="date" className="pur-u-in" value={l.expiry || ''} onChange={(e) => updateLine(idx, { expiry: e.target.value })} />
                            )}
                          </td>
                        </tr>
                      ))}
                      {!form.lines.length && (
                        <tr><td colSpan={9} style={{ textAlign: 'center', color: 'var(--pur-muted)' }}>Select a Purchase Order above.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="pur-po-bottom-grid">
                <div className="pur-sec-box">
                  <div className="pur-sec-head">
                    <span>Receiving Notes</span>
                    <span className="pur-ar">ملاحظات الاستلام</span>
                  </div>
                  <div className="pur-sec-body">
                    <div className="pur-f-grp">
                      <label className="pur-f-lbl"><span>Warehouse Remarks</span></label>
                      <textarea className="pur-u-ta" rows={3} value={form.notes} disabled={viewOnly} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
                    </div>
                  </div>
                </div>
                <div className="pur-sum-box">
                  <div className="pur-sum-row"><span>Total Ordered Qty:</span><span>{fmt(ordTotal)}</span></div>
                  <div className="pur-sum-row"><span>Total Received Qty:</span><span>{fmt(recTotal)}</span></div>
                  <div className="pur-sum-row pur-total"><span>Total Rejected Qty:</span><span>{fmt(rejTotal)}</span></div>
                </div>
              </div>
            </div>
            <div className="pur-modal-foot">
              <span>{viewOnly ? 'Posted — stock already updated' : 'Posting will increase Stock on Hand immediately'}</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="pur-btn" onClick={() => setModalOpen(false)}>Close</button>
                {!viewOnly && (
                  <button type="button" className="pur-btn pur-primary" onClick={postGRN} disabled={saving}>Post GRN</button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Purchase Invoice Tab ───────────────────────── */

interface PINVFormState {
  id: string;
  docNumber: string;
  docDate: string;
  status: string;
  originId: string;
  originNumber: string;
  supplierId: string;
  supplierName: string;
  supplierVat: string;
  supplierCr: string;
  supplierAddress: string;
  lines: Line[];
  supplierInvoiceNo: string;
  supplierInvoiceDate: string;
  dueDate: string;
  paymentTerms: string;
  purchaseLedger: string;
  vatLedger: string;
  notes: string;
}

function blankPINVForm(docNumber: string): PINVFormState {
  return {
    id: '', docNumber, docDate: todayStr(), status: 'Draft', originId: '', originNumber: '', supplierId: '', supplierName: '', supplierVat: '', supplierCr: '', supplierAddress: '',
    lines: [], supplierInvoiceNo: '', supplierInvoiceDate: todayStr(), dueDate: '', paymentTerms: '',
    purchaseLedger: '4001 · Local Purchases · KSA 15% VAT', vatLedger: '2222 · VAT Input 15% (ZATCA Purchase Tax)', notes: '',
  };
}

interface PINVTabProps {
  companyId: string;
  docs: DocRow[];
  approvedPOs: DocRow[];
  reload: () => void;
}

function PINVTab({ companyId, docs, approvedPOs, reload }: PINVTabProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<PINVFormState>(blankPINVForm(''));
  const [saving, setSaving] = useState(false);

  function openNew() {
    setForm(blankPINVForm(nextDocNumber(docs, 'PINV-')));
    setModalOpen(true);
  }

  function openExisting(d: DocRow) {
    setForm({
      id: d.id,
      docNumber: d.doc_number,
      docDate: d.doc_date,
      status: d.status,
      originId: d.origin_id || '',
      originNumber: d.origin_number || '',
      supplierId: d.supplier_id || '',
      supplierName: d.supplier_name,
      supplierVat: d.supplier_vat || '',
      supplierCr: d.supplier_cr || '',
      supplierAddress: d.supplier_address || '',
      lines: d.lines,
      supplierInvoiceNo: d.supplier_invoice_no || '',
      supplierInvoiceDate: d.supplier_invoice_date || todayStr(),
      dueDate: d.due_date || '',
      paymentTerms: d.payment_terms || '',
      purchaseLedger: d.purchase_ledger || '',
      vatLedger: d.vat_ledger || '',
      notes: d.notes || '',
    });
    setModalOpen(true);
  }

  function pickPO(poId: string) {
    const po = approvedPOs.find((p) => p.id === poId);
    if (!po) {
      setForm((f) => ({ ...f, originId: '', originNumber: '', supplierId: '', supplierName: '', supplierVat: '', supplierCr: '', supplierAddress: '', lines: [], paymentTerms: '' }));
      return;
    }
    setForm((f) => ({
      ...f,
      originId: po.id,
      originNumber: po.doc_number,
      supplierId: po.supplier_id || '',
      supplierName: po.supplier_name,
      supplierVat: po.supplier_vat || '',
      supplierCr: po.supplier_cr || '',
      supplierAddress: po.supplier_address || '',
      lines: po.lines.map((l) => ({ ...l })),
      paymentTerms: po.payment_terms || '',
    }));
  }

  function updateLine(idx: number, patch: Partial<Line>) {
    setForm((f) => ({ ...f, lines: f.lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)) }));
  }

  const editable = form.status === 'Draft';
  const totals = poTotals(form.lines, 'Local SAR', 1);

  async function save(nextStatus?: string) {
    if (!supabase) return;
    if (!form.originId) {
      window.alert('Please select the Purchase Order this bill is for.');
      return;
    }
    setSaving(true);
    const t = poTotals(form.lines, 'Local SAR', 1);
    const payload = {
      company_id: companyId,
      doc_type: 'purchase_invoice' as DocType,
      doc_number: form.docNumber,
      status: nextStatus || form.status,
      origin_id: form.originId,
      origin_number: form.originNumber,
      supplier_id: form.supplierId || null,
      supplier_name: form.supplierName,
      supplier_vat: form.supplierVat || null,
      supplier_cr: form.supplierCr || null,
      supplier_address: form.supplierAddress || null,
      doc_date: form.docDate || todayStr(),
      due_date: form.dueDate || null,
      payment_terms: form.paymentTerms || null,
      purchase_ledger: form.purchaseLedger || null,
      vat_ledger: form.vatLedger || null,
      supplier_invoice_no: form.supplierInvoiceNo || null,
      supplier_invoice_date: form.supplierInvoiceDate || null,
      notes: form.notes || null,
      lines: form.lines,
      subtotal: t.subtotal,
      discount_total: t.discount,
      vat_total: t.vat,
      grand_total: t.grand,
    };
    if (form.id) {
      await supabase.from('purchase_documents').update(payload).eq('id', form.id);
    } else {
      await supabase.from('purchase_documents').insert(payload);
    }
    setSaving(false);
    setModalOpen(false);
    reload();
  }

  async function deleteInvoice(d: DocRow) {
    if (!supabase) return;
    if (!window.confirm(`Delete draft ${d.doc_number}?`)) return;
    await supabase.from('purchase_documents').delete().eq('id', d.id);
    reload();
  }

  return (
    <div className="pur-workspace">
      <div className="pur-sec-box pur-dir-box">
        <div className="pur-sec-head">
          <span>Purchase Invoices · {docs.length}</span>
          <button type="button" className="pur-btn pur-primary" onClick={openNew}>
            + New Purchase Invoice
          </button>
        </div>
        <div className="pur-dir-table-wrap">
          <table className="pur-l-table">
            <thead>
              <tr>
                <th>Invoice No</th>
                <th>PO Ref</th>
                <th className="pur-col-supplier">Supplier</th>
                <th>Invoice Date</th>
                <th>Due Date</th>
                <th className="pur-text-right">Grand Total</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id} className="pur-row" onClick={() => openExisting(d)}>
                  <td>{d.doc_number}</td>
                  <td>{d.origin_number}</td>
                  <td className="pur-col-supplier">{d.supplier_name}</td>
                  <td>{d.supplier_invoice_date || d.doc_date}</td>
                  <td>{d.due_date || '—'}</td>
                  <td className="pur-text-right">{fmt(d.grand_total)}</td>
                  <td><StatusBadge status={d.status} /></td>
                  <td className="pur-row-actions" onClick={(e) => e.stopPropagation()}>
                    {d.status === 'Draft' && (
                      <button type="button" className="pur-del-btn" onClick={() => deleteInvoice(d)} title="Delete draft">
                        <i className="fa-solid fa-trash" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!docs.length && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', color: 'var(--pur-muted)', padding: '14px' }}>No purchase invoices yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="pur-modal-bg" onClick={(e) => e.target === e.currentTarget && setModalOpen(false)}>
          <div className="pur-modal-box pur-po-box">
            <div className="pur-modal-head">
              <span>
                Purchase Invoice <span className="pur-ar">فاتورة مشتريات</span>
                {form.id ? ` · ${form.docNumber}` : ''}
              </span>
              <button type="button" className="pur-modal-close" onClick={() => setModalOpen(false)}>✕</button>
            </div>
            <div className="pur-modal-body">
              <div className="pur-po-grid-2">
                <div className="pur-sec-box">
                  <div className="pur-sec-head">
                    <span>Supplier Details (Sundry Creditors)</span>
                    <span className="pur-ar">بيانات المورد</span>
                  </div>
                  <div className="pur-sec-body">
                    <div className="pur-grid-2">
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Supplier Name *</span><span className="pur-ar">اسم المورد</span></label>
                        <select className="pur-u-sel" value={form.originId} disabled={!!form.id} onChange={(e) => pickPO(e.target.value)}>
                          <option value="">Select Approved PO…</option>
                          {approvedPOs.map((p) => (
                            <option key={p.id} value={p.id}>{p.doc_number} · {p.supplier_name}</option>
                          ))}
                        </select>
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Supplier Invoice No. *</span><span className="pur-ar">رقم فاتورة المورد</span></label>
                        <input className="pur-u-in pur-po-number" value={form.supplierInvoiceNo} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, supplierInvoiceNo: e.target.value }))} />
                      </div>
                    </div>
                    <div className="pur-grid-3">
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>VAT No. (15-Digit)</span><span className="pur-ar">الرقم الضريبي</span></label>
                        <input className="pur-u-in" maxLength={15} value={form.supplierVat} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, supplierVat: e.target.value }))} />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>PO Ref</span><span className="pur-ar">مرجع الأمر</span></label>
                        <input className="pur-u-in" value={form.originNumber} disabled />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Payment Terms</span><span className="pur-ar">شروط الدفع</span></label>
                        <input className="pur-u-in" value={form.paymentTerms} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, paymentTerms: e.target.value }))} />
                      </div>
                    </div>
                    <div className="pur-f-grp">
                      <label className="pur-f-lbl"><span>Supplier Address</span><span className="pur-ar">العنوان</span></label>
                      <input className="pur-u-in" value={form.supplierAddress} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, supplierAddress: e.target.value }))} />
                    </div>
                  </div>
                </div>

                <div className="pur-sec-box">
                  <div className="pur-sec-head">
                    <span>Purchase Invoice Header</span>
                    <span className="pur-ar">بيانات الفاتورة</span>
                  </div>
                  <div className="pur-sec-body">
                    <div className="pur-grid-3">
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Invoice No. *</span><span className="pur-ar">رقم الفاتورة</span></label>
                        <input className="pur-u-in pur-po-number" value={form.docNumber} disabled />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Invoice Date *</span><span className="pur-ar">تاريخ الفاتورة</span></label>
                        <input type="date" className="pur-u-in" value={form.docDate} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, docDate: e.target.value }))} />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Due Date</span><span className="pur-ar">تاريخ الاستحقاق</span></label>
                        <input type="date" className="pur-u-in" value={form.dueDate} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} />
                      </div>
                    </div>
                    <div className="pur-grid-2">
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Purchase Ledger</span><span className="pur-ar">حساب المشتريات</span></label>
                        <input className="pur-u-in" value={form.purchaseLedger} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, purchaseLedger: e.target.value }))} />
                      </div>
                      <div className="pur-f-grp">
                        <label className="pur-f-lbl"><span>Input VAT Ledger</span><span className="pur-ar">حساب الضريبة</span></label>
                        <input className="pur-u-in" value={form.vatLedger} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, vatLedger: e.target.value }))} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="pur-sec-box">
                <div className="pur-sec-head"><span>Purchase Invoice Line Items</span></div>
                <div className="pur-lines-table-wrap">
                  <table className="pur-lines-table pur-lines-table-po">
                    <colgroup>
                      <col style={{ width: '3%' }} />
                      <col style={{ width: '9%' }} />
                      <col style={{ width: '23%' }} />
                      <col style={{ width: '5%' }} />
                      <col style={{ width: '6%' }} />
                      <col style={{ width: '9%' }} />
                      <col style={{ width: '6%' }} />
                      <col style={{ width: '10%' }} />
                      <col style={{ width: '6%' }} />
                      <col style={{ width: '10%' }} />
                      <col style={{ width: '13%' }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Code</th>
                        <th>Description</th>
                        <th>Unit</th>
                        <th>Qty</th>
                        <th>Price</th>
                        <th>Disc%</th>
                        <th>Taxable</th>
                        <th>VAT%</th>
                        <th>VAT Amt</th>
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {form.lines.map((l, idx) => {
                        const gross = (Number(l.qty) || 0) * (Number(l.rate) || 0);
                        const discAmt = gross * ((Number(l.discPct) || 0) / 100);
                        const lineTaxable = gross - discAmt;
                        const vatAmt = lineTaxable * ((Number(l.vatPct) || 0) / 100);
                        return (
                          <tr key={idx}>
                            <td className="pur-text-center">{idx + 1}</td>
                            <td className="pur-po-code">{l.code}</td>
                            <td>{l.nameEn}</td>
                            <td className="pur-text-center">{l.unit}</td>
                            <td>
                              <input type="number" className="pur-u-in" min={0} step="0.01" value={l.qty} disabled={!editable} onChange={(e) => updateLine(idx, { qty: Number(e.target.value) })} />
                            </td>
                            <td>
                              <input type="number" className="pur-u-in" min={0} step="0.01" value={l.rate} disabled={!editable} onChange={(e) => updateLine(idx, { rate: Number(e.target.value) })} />
                            </td>
                            <td>
                              <input type="number" className="pur-u-in" min={0} step="0.5" value={l.discPct ?? 0} disabled={!editable} onChange={(e) => updateLine(idx, { discPct: Number(e.target.value) })} />
                            </td>
                            <td className="pur-text-right">{fmt(lineTaxable)}</td>
                            <td>
                              <input type="number" className="pur-u-in" min={0} step="1" value={l.vatPct} disabled={!editable} onChange={(e) => updateLine(idx, { vatPct: Number(e.target.value) })} />
                            </td>
                            <td className="pur-text-right">{fmt(vatAmt)}</td>
                            <td className="pur-text-right pur-po-line-total">{fmt(lineTaxable + vatAmt)}</td>
                          </tr>
                        );
                      })}
                      {!form.lines.length && (
                        <tr><td colSpan={11} style={{ textAlign: 'center', color: 'var(--pur-muted)' }}>Select a Purchase Order above.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="pur-po-bottom-grid">
                <div className="pur-sec-box">
                  <div className="pur-sec-head">
                    <span>Invoice Notes</span>
                    <span className="pur-ar">ملاحظات الفاتورة</span>
                  </div>
                  <div className="pur-sec-body">
                    <div className="pur-f-grp">
                      <label className="pur-f-lbl"><span>Accounting / ZATCA Notes</span></label>
                      <textarea className="pur-u-ta" rows={3} value={form.notes} disabled={!editable} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
                    </div>
                  </div>
                </div>
                <div className="pur-sum-box">
                  <div className="pur-sum-row"><span>Subtotal:</span><span>SAR {fmt(totals.subtotal)}</span></div>
                  <div className="pur-sum-row"><span>Discount:</span><span>SAR {fmt(totals.discount)}</span></div>
                  <div className="pur-sum-row"><span>Taxable Amount:</span><span>SAR {fmt(totals.taxable)}</span></div>
                  <div className="pur-sum-row"><span>VAT:</span><span>SAR {fmt(totals.vat)}</span></div>
                  <div className="pur-sum-row pur-total"><span>Invoice Total:</span><span>SAR {fmt(totals.grand)}</span></div>
                </div>
              </div>
            </div>
            <div className="pur-modal-foot">
              <span className="pur-badge pur-badge-draft">{form.status}</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="pur-btn" onClick={() => setModalOpen(false)}>Close</button>
                {editable && (
                  <>
                    <button type="button" className="pur-btn" onClick={() => save('Draft')} disabled={saving}>Save Draft</button>
                    <button type="button" className="pur-btn pur-primary" onClick={() => save('Approved')} disabled={saving}>Approve</button>
                  </>
                )}
                {form.status === 'Approved' && (
                  <button type="button" className="pur-btn pur-primary" onClick={() => save('Paid')} disabled={saving}>Mark Paid</button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Hub ───────────────────────── */

interface PurchasingPageProps {
  companyId: string;
}

export function PurchasingPage({ companyId }: PurchasingPageProps) {
  const [tab, setTab] = useState<Tab>('po');
  const [loading, setLoading] = useState(true);
  const [suppliers, setSuppliers] = useState<SupplierLite[]>([]);
  const [stockItems, setStockItems] = useState<StockItemLite[]>([]);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [creditorGroupId, setCreditorGroupId] = useState('');
  const isEmbedded = Boolean(companyId);

  async function loadAll() {
    if (!supabase) {
      setLoading(false);
      return;
    }
    const [{ data: groupRows }, { data: itemRows }, { data: docRows }] = await Promise.all([
      supabase.from('account_groups').select('id, name_en').eq('company_id', companyId),
      supabase.from('stock_items').select('id, code, name_en, unit, cost, default_godown').eq('company_id', companyId).eq('active', true).order('code'),
      supabase.from('purchase_documents').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    ]);
    const creditorGroupIds = new Set((groupRows || []).filter((g: { name_en: string }) => g.name_en === 'Sundry Creditors').map((g: { id: string }) => g.id));
    setCreditorGroupId(Array.from(creditorGroupIds)[0] as string || '');
    let supplierLedgers: SupplierLite[] = [];
    if (creditorGroupIds.size) {
      const { data: ledgerRows } = await supabase
        .from('ledgers')
        .select('id, code, name_en, vat_no, cr_no, group_id')
        .eq('company_id', companyId)
        .in('group_id', Array.from(creditorGroupIds) as string[]);
      supplierLedgers = (ledgerRows || []).map((l: { id: string; code: string; name_en: string; vat_no: string | null; cr_no: string | null }) => ({
        id: l.id,
        code: l.code,
        nameEn: l.name_en,
        vatNo: l.vat_no || '',
        crNo: l.cr_no || '',
      }));
    }
    setSuppliers(supplierLedgers);
    setStockItems(
      (itemRows || []).map((r: { id: string; code: string; name_en: string; unit: string; cost: number; default_godown: string }) => ({
        id: r.id,
        code: r.code,
        nameEn: r.name_en,
        unit: r.unit,
        cost: Number(r.cost) || 0,
        defaultGodown: r.default_godown || 'Main Warehouse',
      }))
    );
    setDocs((docRows || []).map(rowToDoc));
    setLoading(false);
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  const warehouses = useMemo(() => {
    const set = new Set<string>(['Main Warehouse']);
    stockItems.forEach((s) => set.add(s.defaultGodown));
    return Array.from(set);
  }, [stockItems]);

  const poDocs = useMemo(() => docs.filter((d) => d.doc_type === 'purchase_order'), [docs]);
  const gitDocs = useMemo(() => docs.filter((d) => d.doc_type === 'goods_in_transit'), [docs]);
  const grnDocs = useMemo(() => docs.filter((d) => d.doc_type === 'grn'), [docs]);
  const pinvDocs = useMemo(() => docs.filter((d) => d.doc_type === 'purchase_invoice'), [docs]);
  const approvedPOs = useMemo(() => poDocs.filter((d) => d.status === 'Approved'), [poDocs]);

  if (loading) {
    return <div className={`pur-page${isEmbedded ? ' pur-embedded' : ''}`}><div className="pur-shell"><p style={{ padding: 16 }}>Loading…</p></div></div>;
  }

  return (
    <div className={`pur-page${isEmbedded ? ' pur-embedded' : ''}`}>
      <div className="pur-shell">
        <div className="pur-top-bar">
          <div className="pur-title-cluster">
            <span className="pur-title-en">Purchasing</span>
            <span className="pur-title-ar">المشتريات</span>
          </div>
        </div>
        <div className="pur-tab-bar">
          <button type="button" className={`pur-tab-btn${tab === 'po' ? ' pur-active' : ''}`} onClick={() => setTab('po')}>Purchase Orders</button>
          <button type="button" className={`pur-tab-btn${tab === 'git' ? ' pur-active' : ''}`} onClick={() => setTab('git')}>Goods In Transit</button>
          <button type="button" className={`pur-tab-btn${tab === 'grn' ? ' pur-active' : ''}`} onClick={() => setTab('grn')}>Goods Receipt Notes</button>
          <button type="button" className={`pur-tab-btn${tab === 'pinv' ? ' pur-active' : ''}`} onClick={() => setTab('pinv')}>Purchase Invoices</button>
        </div>
        {tab === 'po' && <POTab companyId={companyId} docs={poDocs} suppliers={suppliers} stockItems={stockItems} warehouses={warehouses} creditorGroupId={creditorGroupId} reload={loadAll} />}
        {tab === 'git' && <GITTab companyId={companyId} docs={gitDocs} approvedPOs={approvedPOs} reload={loadAll} />}
        {tab === 'grn' && <GRNTab companyId={companyId} docs={grnDocs} approvedPOs={approvedPOs} reload={loadAll} />}
        {tab === 'pinv' && <PINVTab companyId={companyId} docs={pinvDocs} approvedPOs={approvedPOs} reload={loadAll} />}
        <div className="pur-foot-bar">
          <span>Ready · Purchasing</span>
          <span>Synced with Supabase</span>
        </div>
      </div>
    </div>
  );
}
