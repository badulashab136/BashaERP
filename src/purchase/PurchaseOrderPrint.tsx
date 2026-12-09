import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';

/* =========================================================================
   A4 print view for a purchase document, opened at /print/po/:id.

   Two variants of one layout:
   - Local   — Price, Taxable, VAT%, VAT Amt, Total, and a VAT summary.
   - Import  — Price in the supplier's currency beside the SAR value, the FX
               rate in the terms box, and no VAT at all, because import VAT
               is paid to customs on the declaration rather than on the
               supplier's invoice.

   Company branding comes from the `companies` row, not localStorage.
   ========================================================================= */

interface PrintLine {
  id: string;
  code: string;
  desc: string;
  unit: string;
  qty: number;
  price: number;
  vatPct: number;
  priceFx?: number;
  poNumber?: string;
}

interface DocRow {
  id: string;
  company_id: string;
  doc_type: string;
  doc_number: string;
  doc_date: string;
  status: string;
  supplier_id: string | null;
  supplier_name: string;
  supplier_name_ar: string | null;
  supplier_vat: string | null;
  supplier_phone: string | null;
  supplier_email: string | null;
  supplier_address: string | null;
  supplier_group: string | null;
  warehouse: string | null;
  payment_terms: string | null;
  reference: string | null;
  buyer: string | null;
  notes: string | null;
  currency: string | null;
  fx_rate: number | null;
  expected_arrival_date: string | null;
  origin_number: string | null;
  lines: PrintLine[] | null;
  subtotal: number | null;
  vat_total: number | null;
  grand_total: number | null;
}

interface CompanyRow {
  name_en: string | null;
  name_ar: string | null;
  logo_url: string | null;
  cr_number: string | null;
  vat_number: string | null;
  address: string | null;
  building_no: string | null;
  street_name: string | null;
  district: string | null;
  city: string | null;
  postal_code: string | null;
  phone: string | null;
  email: string | null;
  footer_en: string | null;
  primary_color: string | null;
  approver1_name: string | null;
  approver1_title: string | null;
  approver2_name: string | null;
  approver2_title: string | null;
}

const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const asDisplayDate = (iso: string | null) => (iso ? iso.split('-').reverse().join('-') : '—');

export function PurchaseOrderPrint() {
  const { id } = useParams<{ id: string }>();
  const [doc, setDoc] = useState<DocRow | null>(null);
  const [company, setCompany] = useState<CompanyRow | null>(null);
  const [supplierType, setSupplierType] = useState<string>('Local');
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!supabase || !id) {
        setState('missing');
        return;
      }
      const { data, error } = await supabase.from('purchase_documents').select('*').eq('id', id).single();
      if (cancelled) return;
      if (error || !data) {
        setState('missing');
        return;
      }
      const row = data as DocRow;
      setDoc(row);

      const [companyRes, ledgerRes] = await Promise.all([
        supabase.from('companies').select('*').eq('id', row.company_id).single(),
        row.supplier_id
          ? supabase.from('ledgers').select('supplier_type, category').eq('id', row.supplier_id).single()
          : Promise.resolve({ data: null, error: null } as { data: null; error: null }),
      ]);
      if (cancelled) return;
      if (companyRes.data) setCompany(companyRes.data as CompanyRow);
      const led = ledgerRes.data as { supplier_type: string | null } | null;
      // Fall back to the currency for ledgers saved before supplier_type existed.
      setSupplierType(led?.supplier_type || ((row.currency || 'SAR') !== 'SAR' ? 'Import' : 'Local'));
      setState('ready');
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (state === 'loading') return <div style={{ padding: 40, fontFamily: 'Inter, sans-serif' }}>Loading…</div>;
  if (state === 'missing' || !doc) {
    return <div style={{ padding: 40, fontFamily: 'Inter, sans-serif' }}>That document could not be found.</div>;
  }

  const currency = doc.currency || 'SAR';
  const isImport = supplierType === 'Import' || currency !== 'SAR';
  const fx = Number(doc.fx_rate) || 1;
  const lines = (doc.lines || []).filter((l) => l.code);
  const isGit = doc.doc_type === 'goods_in_transit';
  const titleEn = isGit ? 'Goods In Transit' : 'Purchase Order';
  const titleAr = isGit ? 'بضاعة في الطريق' : 'أمر شراء';

  const subtotalFx = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.priceFx) || 0), 0);
  const primary = company?.primary_color || '#1e40af';

  const addressLine =
    [company?.building_no, company?.street_name, company?.district, company?.city, company?.postal_code]
      .filter(Boolean)
      .join(', ') ||
    company?.address ||
    '';

  const colCount = isImport ? 8 : 10;

  return (
    <>
      <style>{`
        :root { --primary: ${primary}; --border: #e5e7eb; --text: #1f2937; --muted: #6b7280; --radius: 6px; }
        .po-print * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Inter', sans-serif; }
        .po-print { background: #f3f4f6; padding: 20px; display: flex; flex-direction: column; align-items: center; min-height: 100vh; }
        .print-toolbar { width: 210mm; background: #fff; border: 1px solid #dbeafe; border-radius: var(--radius); padding: 10px 14px; margin-bottom: 14px; box-shadow: 0 2px 10px rgba(30,64,175,.08); display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px; }
        .print-toolbar-left { display: flex; align-items: center; gap: 8px; color: var(--primary); font-weight: 600; }
        .print-pill { font-size: 11px; font-weight: 500; padding: 2px 8px; border-radius: 999px; background: #eff6ff; color: var(--primary); border: 1px solid #bfdbfe; }
        .toolbar-btn { padding: 6px 12px; border-radius: 5px; border: 1px solid var(--primary); background: var(--primary); color: #fff; font-size: 11.5px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
        .page { width: 210mm; min-height: 297mm; background: #fff; box-shadow: 0 4px 20px rgba(0,0,0,.15); padding: 15mm 12mm; position: relative; font-size: 11px; color: var(--text); display: flex; flex-direction: column; }
        /* Signatures and footer sit at the foot of the sheet, however short
           the document is, rather than floating under the summary. */
        .page-bottom { margin-top: auto; }
        .header-top { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px; }
        .company-info-block { display: flex; flex-direction: column; gap: 6px; }
        .company-name-lang { display: flex; align-items: center; gap: 15px; font-size: 22px; font-weight: 700; color: #0f172a; }
        .company-name-lang .divider { width: 1px; height: 24px; background: #cbd5e1; }
        .company-name-lang .ar { font-family: 'Cairo', sans-serif; font-size: 22px; }
        .reg-badges { display: flex; align-items: center; gap: 8px; margin-top: 2px; }
        .reg-dot { color: #64748b; font-weight: 700; font-size: 13px; line-height: 1; }
        .reg-badge { background: #f1f5f9; color: #475569; padding: 4px 10px; border-radius: 4px; font-size: 9.5px; font-weight: 500; }
        .company-address { font-size: 10px; color: var(--muted); line-height: 1.5; }
        .company-logo-box { display: flex; flex-direction: column; align-items: flex-end; justify-content: center; min-width: 140px; min-height: 58px; margin-top: 2px; }
        .company-logo-img { max-width: 170px; max-height: 68px; object-fit: contain; display: block; }
        .logo-text-fallback { font-size: 20px; font-weight: 800; color: #0f172a; letter-spacing: -.5px; text-align: right; }
        .header-divider { border-top: 1px solid var(--primary); margin-bottom: 5px; }
        .doc-title-center { display: flex; justify-content: center; align-items: center; gap: 8px; margin-bottom: 6px; }
        .doc-title-center .en-title { font-size: 16px; font-weight: 700; color: var(--primary); letter-spacing: .4px; }
        .doc-title-center .title-sep { color: #94a3b8; font-size: 14px; font-weight: 600; }
        .doc-title-center .ar-title { font-family: 'Cairo', sans-serif; font-size: 17px; font-weight: 700; color: var(--primary); direction: rtl; }
        .info-grid { display: grid; grid-template-columns: 1.35fr 1fr; gap: 6px; margin-bottom: 8px; }
        .info-box { border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; display: flex; flex-direction: column; height: 100%; }
        .box-header { background: #eff6ff; color: var(--primary); padding: 4px 10px; font-weight: 600; font-size: 10px; border-bottom: 1px solid #bfdbfe; display: flex; align-items: center; gap: 5px; flex-shrink: 0; }
        .bilingual-title { display: flex; justify-content: space-between; width: 100%; align-items: center; }
        .bilingual-title .ar { font-family: 'Cairo', sans-serif; font-size: 10.5px; direction: rtl; }
        .box-body { padding: 9px 10px; flex-grow: 1; }
        .info-row { display: flex; margin-bottom: 7px; font-size: 10.5px; }
        .info-row:last-child { margin-bottom: 0; }
        .info-row .label { width: 82px; color: var(--muted); font-weight: 500; flex-shrink: 0; white-space: nowrap; }
        .info-row .value { font-weight: 500; color: var(--text); white-space: pre-wrap; }
        .info-divider { border-top: 1px dashed #bfdbfe; margin: 8px 0; }
        .items-section { margin-bottom: 8px; }
        .po-print table { width: 100%; border-collapse: collapse; table-layout: fixed; border: 1px solid var(--border); }
        .po-print th { background: #eff6ff; color: var(--primary); font-weight: 600; padding: 5px 4px; border-bottom: 1px solid #bfdbfe; border-right: 1px solid #bfdbfe; text-align: center; font-size: 9px; white-space: nowrap; }
        .po-print th:last-child, .po-print td:last-child { border-right: none; }
        .po-print td { padding: 6.5px 4px; border-bottom: 1px solid var(--border); border-right: 1px solid var(--border); font-size: 10px; vertical-align: middle; }
        .po-print td.num { text-align: right; padding-right: 6px; }
        .po-print td.center { text-align: center; }
        .po-print td.desc { text-align: left; padding-left: 6px; }
        .bottom-grid { display: grid; grid-template-columns: 1.35fr 1fr; gap: 6px; margin-bottom: 12px; }
        .notes-box, .summary-box { border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; }
        .notes-box .box-body { padding: 8px 10px; font-size: 10px; line-height: 1.5; min-height: 60px; }
        .summary-box .box-body { padding: 8px 10px; background: #eff6ff; }
        .summary-row { display: flex; justify-content: space-between; margin-bottom: 5px; font-size: 10.5px; }
        .summary-row span:first-child { color: var(--muted); }
        .summary-row span:last-child { font-weight: 600; }
        .summary-row.total { border-top: 1px solid var(--border); padding-top: 5px; margin-top: 5px; font-size: 12px; color: var(--primary); font-weight: 700; }
        .summary-note { margin-top: 6px; font-size: 9px; color: var(--muted); font-style: italic; line-height: 1.4; }
        .signatures { display: flex; justify-content: space-between; gap: 20px; padding-top: 15px; border-top: 1px solid var(--border); }
        .sig-block { flex: 1; text-align: center; }
        .sig-title { font-size: 10px; font-weight: 600; color: var(--primary); margin-bottom: 2px; }
        .sig-name { font-size: 9.5px; color: var(--text); font-weight: 500; }
        .sig-line { border-top: 1px solid var(--text); margin-top: 26px; padding-top: 4px; font-size: 9px; color: var(--muted); font-weight: 500; }
        .print-footer { margin-top: 15px; padding-top: 8px; border-top: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; font-size: 8.5px; color: var(--muted); }
        @media print {
          .po-print { background: #fff; padding: 0; display: block; }
          .print-toolbar { display: none !important; }
          .page { width: 100%; min-height: 296mm; box-shadow: none; padding: 8mm 8mm; }
          .box-header, .po-print th, .summary-box .box-body, .reg-badge {
            -webkit-print-color-adjust: exact; print-color-adjust: exact;
          }
          .po-print th, .box-header { background: #eff6ff !important; color: var(--primary) !important; }
          .summary-box .box-body { background: #eff6ff !important; }
        }
        @page { size: A4; margin: 0; }
      `}</style>

      <div className="po-print">
        <div className="print-toolbar">
          <div className="print-toolbar-left">
            <span>{titleEn} · {doc.doc_number}</span>
            <span className="print-pill">{doc.status}</span>
            <span className="print-pill">{isImport ? `Import · ${currency}` : 'Local · SAR'}</span>
          </div>
          <button type="button" className="toolbar-btn" onClick={() => window.print()}>
            Print {titleEn}
          </button>
        </div>

        <div className="page">
          <div className="header-top">
            <div className="company-info-block">
              <div className="company-name-lang">
                <span>{company?.name_en || 'Company'}</span>
                <div className="divider" />
                <span className="ar">{company?.name_ar || ''}</span>
              </div>
              <div className="reg-badges">
                {company?.cr_number && <div className="reg-badge">CR {company.cr_number}</div>}
                {company?.cr_number && company?.vat_number && <span className="reg-dot">·</span>}
                {company?.vat_number && <div className="reg-badge">VAT {company.vat_number}</div>}
              </div>
              <div className="company-address">
                {company?.phone ? `Phone: ${company.phone}` : ''}
                {company?.phone && company?.email ? ' | ' : ''}
                {company?.email ? `Email: ${company.email}` : ''}
              </div>
            </div>
            <div className="company-logo-box">
              {company?.logo_url ? (
                <img className="company-logo-img" src={company.logo_url} alt={company?.name_en || 'Company logo'} />
              ) : (
                <div className="logo-text-fallback">{company?.name_en || ''}</div>
              )}
            </div>
          </div>

          <div className="header-divider" />

          <div className="doc-title-center">
            <span className="en-title">{titleEn}</span>
            <span className="title-sep">·</span>
            <span className="ar-title">{titleAr}</span>
          </div>

          <div className="info-grid">
            <div className="info-box">
              <div className="box-header">
                <div className="bilingual-title">
                  <span>Supplier Details</span>
                  <span className="ar">تفاصيل المورد</span>
                </div>
              </div>
              <div className="box-body">
                <div className="info-row"><span className="label">Supplier</span><span className="value">:  {doc.supplier_name || '—'}</span></div>
                {doc.supplier_name_ar && (
                  <div className="info-row"><span className="label">الاسم</span><span className="value" style={{ fontFamily: 'Cairo, sans-serif' }}>:  {doc.supplier_name_ar}</span></div>
                )}
                <div className="info-row"><span className="label">Group</span><span className="value">:  {doc.supplier_group || '—'}</span></div>
                <div className="info-row">
                  <span className="label">{isImport ? 'Tax ID' : 'VAT No'}</span>
                  <span className="value">:  {doc.supplier_vat || '—'}</span>
                </div>
                <div className="info-row"><span className="label">Address</span><span className="value">:  {doc.supplier_address || '—'}</span></div>
                <div className="info-row"><span className="label">Contact</span><span className="value">:  {doc.supplier_phone || '—'}</span></div>
                <div className="info-row"><span className="label">Email</span><span className="value">:  {doc.supplier_email || '—'}</span></div>
              </div>
            </div>

            <div className="info-box">
              <div className="box-header">
                <div className="bilingual-title">
                  <span>{titleEn} &amp; Terms</span>
                  <span className="ar">الشروط</span>
                </div>
              </div>
              <div className="box-body">
                <div className="info-row"><span className="label">{isGit ? 'GIT Number' : 'PO Number'}</span><span className="value">:  {doc.doc_number}</span></div>
                <div className="info-row"><span className="label">Date</span><span className="value">:  {asDisplayDate(doc.doc_date)}</span></div>
                <div className="info-row"><span className="label">Expected Date</span><span className="value">:  {asDisplayDate(doc.expected_arrival_date)}</span></div>
                <div className="info-row"><span className="label">Buyer</span><span className="value">:  {doc.buyer || '—'}</span></div>
                {isGit && doc.origin_number && (
                  <div className="info-row"><span className="label">Against PO</span><span className="value">:  {doc.origin_number}</span></div>
                )}

                <div className="info-divider" />

                <div className="info-row"><span className="label">Ship To</span><span className="value">:  {doc.warehouse || '—'}</span></div>
                <div className="info-row"><span className="label">Payment Terms</span><span className="value">:  {doc.payment_terms || '—'}</span></div>
                {isImport && (
                  <div className="info-row"><span className="label">FX Rate</span><span className="value">:  1 {currency} = {fx} SAR</span></div>
                )}
                {doc.reference && (
                  <div className="info-row"><span className="label">Reference</span><span className="value">:  {doc.reference}</span></div>
                )}
              </div>
            </div>
          </div>

          <div className="items-section">
            <table>
              <colgroup>
                {isImport ? (
                  <>
                    <col style={{ width: '4%' }} /><col style={{ width: '10%' }} /><col style={{ width: '34%' }} />
                    <col style={{ width: '7%' }} /><col style={{ width: '9%' }} /><col style={{ width: '12%' }} />
                    <col style={{ width: '12%' }} /><col style={{ width: '12%' }} />
                  </>
                ) : (
                  <>
                    <col style={{ width: '4%' }} /><col style={{ width: '9%' }} /><col style={{ width: '30%' }} />
                    <col style={{ width: '6%' }} /><col style={{ width: '7%' }} /><col style={{ width: '9%' }} />
                    <col style={{ width: '11%' }} /><col style={{ width: '6%' }} /><col style={{ width: '9%' }} />
                    <col style={{ width: '9%' }} />
                  </>
                )}
              </colgroup>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Code</th>
                  <th>Description</th>
                  <th>Unit</th>
                  <th>Qty</th>
                  {isImport ? (
                    <>
                      <th>Price ({currency})</th>
                      <th>Price (SAR)</th>
                      <th>Total (SAR)</th>
                    </>
                  ) : (
                    <>
                      <th>Price</th>
                      <th>Taxable</th>
                      <th>VAT%</th>
                      <th>VAT Amt</th>
                      <th>Total</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {lines.length === 0 && (
                  <tr><td className="center" colSpan={colCount}>No items on this document.</td></tr>
                )}
                {lines.map((l, i) => {
                  const qty = Number(l.qty) || 0;
                  const price = Number(l.price) || 0;
                  const gross = qty * price;
                  const vatAmt = isImport ? 0 : gross * ((Number(l.vatPct) || 0) / 100);
                  return (
                    <tr key={l.id || i}>
                      <td className="center">{i + 1}</td>
                      <td className="center">{l.code}</td>
                      <td className="desc">{l.desc}</td>
                      <td className="center">{l.unit || '—'}</td>
                      <td className="num">{qty}</td>
                      {isImport ? (
                        <>
                          <td className="num">{fmt(Number(l.priceFx) || 0)}</td>
                          <td className="num">{fmt(price)}</td>
                          <td className="num" style={{ fontWeight: 600 }}>{fmt(gross)}</td>
                        </>
                      ) : (
                        <>
                          <td className="num">{fmt(price)}</td>
                          <td className="num">{fmt(gross)}</td>
                          <td className="center">{l.vatPct || 0}%</td>
                          <td className="num">{fmt(vatAmt)}</td>
                          <td className="num" style={{ fontWeight: 600 }}>{fmt(gross + vatAmt)}</td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="bottom-grid">
            <div className="notes-box">
              <div className="box-header">
                <div className="bilingual-title">
                  <span>Notes / Instructions</span>
                  <span className="ar">ملاحظات / تعليمات</span>
                </div>
              </div>
              <div className="box-body">{doc.notes || '—'}</div>
            </div>

            <div className="summary-box">
              <div className="box-header">
                <div className="bilingual-title">
                  <span>Order Summary</span>
                  <span className="ar">ملخص أمر الشراء</span>
                </div>
              </div>
              <div className="box-body">
                {isImport ? (
                  <>
                    <div className="summary-row"><span>Subtotal ({currency}):</span><span>{currency} {fmt(subtotalFx)}</span></div>
                    <div className="summary-row"><span>FX Rate:</span><span>{fx}</span></div>
                    <div className="summary-row"><span>Subtotal (SAR):</span><span>SAR {fmt(Number(doc.subtotal) || 0)}</span></div>
                    <div className="summary-row total"><span>Total ({currency}):</span><span>{currency} {fmt(subtotalFx)}</span></div>
                    <div className="summary-row"><span>Equivalent:</span><span>SAR {fmt(Number(doc.grand_total) || 0)}</span></div>
                    <div className="summary-note">Import — VAT is paid to customs on the import declaration and is not charged on this document.</div>
                  </>
                ) : (
                  <>
                    <div className="summary-row"><span>Subtotal:</span><span>SAR {fmt(Number(doc.subtotal) || 0)}</span></div>
                    <div className="summary-row"><span>Taxable Amount:</span><span>SAR {fmt(Number(doc.subtotal) || 0)}</span></div>
                    <div className="summary-row"><span>VAT:</span><span>SAR {fmt(Number(doc.vat_total) || 0)}</span></div>
                    <div className="summary-row total"><span>{isGit ? 'GIT' : 'PO'} Total:</span><span>SAR {fmt(Number(doc.grand_total) || 0)}</span></div>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="page-bottom">
          <div className="signatures">
            <div className="sig-block">
              <div className="sig-title">Prepared By <span style={{ fontFamily: 'Cairo, sans-serif', fontWeight: 'normal', fontSize: 9 }}>(أعدت بواسطة)</span></div>
              <div className="sig-name">{doc.buyer || ' '}</div>
              <div className="sig-line">Signature &amp; Date</div>
            </div>
            <div className="sig-block">
              <div className="sig-title">Approved By <span style={{ fontFamily: 'Cairo, sans-serif', fontWeight: 'normal', fontSize: 9 }}>(تمت الموافقة بواسطة)</span></div>
              <div className="sig-name">
                {company?.approver1_name ? `${company.approver1_name}${company.approver1_title ? ` · ${company.approver1_title}` : ''}` : ' '}
              </div>
              <div className="sig-line">Signature &amp; Date</div>
            </div>
            <div className="sig-block">
              <div className="sig-title">Supplier Acknowledgement <span style={{ fontFamily: 'Cairo, sans-serif', fontWeight: 'normal', fontSize: 9 }}>(إقرار المورد)</span></div>
              <div className="sig-name">{doc.supplier_name || ' '}</div>
              <div className="sig-line">Signature &amp; Date</div>
            </div>
          </div>

          <div className="print-footer">
            <span>{company?.footer_en || addressLine}</span>
            <span>Printed on: {asDisplayDate(new Date().toISOString().slice(0, 10))}</span>
          </div>
          </div>
        </div>
      </div>
    </>
  );
}
