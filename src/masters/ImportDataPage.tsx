import { useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import './ImportDataPage.css';
import { useCompany } from '../company/CompanyContext';
import { upsertMasterRow, newRowId } from '../lib/masterRows';
import { loadCustomers, saveCustomers, type CustomerRecord } from '../customer/CustomerMasterPage';
import { loadSuppliers, saveSuppliers, type SupplierRecord } from '../supplier/SupplierMasterPage';
import { loadItems, saveItems, type StockItem } from '../stock/StockItemPage';

/* ─── Import Data — bulk-create Customers, Suppliers or Stock Items from a
   .csv or .xlsx file. Deliberately create-only: a row whose Account/SKU Code
   (or, failing that, Name) matches an existing record is skipped rather than
   overwritten, so a re-run of the same file — or a file with a few new rows
   mixed into ones already imported — can never clobber data someone edited
   by hand since the last import. Each master keeps using its own normal
   localStorage + Supabase (`master_rows`) save path, so an imported record is
   indistinguishable from one entered by hand. ─── */

type ImportType = 'customer' | 'supplier' | 'stockItem';

const TYPE_DEFS: { key: ImportType; label: string; icon: string; desc: string }[] = [
  { key: 'customer', label: 'Customers (Ledger)', icon: 'fa-users', desc: 'Creates new Customer Master records.' },
  { key: 'supplier', label: 'Suppliers (Ledger)', icon: 'fa-industry', desc: 'Creates new Supplier Master records.' },
  { key: 'stockItem', label: 'Stock Items', icon: 'fa-boxes', desc: 'Creates new Stock Item Master records.' },
];

/* Column headers per type — also used, in this exact order, for the
   downloadable template. Only the first column is mandatory. */
const CUSTOMER_COLUMNS = ['Name (EN)*', 'Name (AR)', 'Account Code', 'CR Number', 'VAT Number', 'City', 'Credit Limit', 'Payment Terms', 'Salesman'];
const SUPPLIER_COLUMNS = ['Name (EN)*', 'Name (AR)', 'Account Code', 'CR Number', 'VAT Number', 'City', 'Credit Limit', 'Vendor Category'];
const STOCKITEM_COLUMNS = ['Item Name (EN)*', 'Item Name (AR)', 'SKU Code', 'Stock Group', 'Stock Category', 'Base UOM', 'Std Cost', 'Std Selling Price', 'Reorder Level', 'HS Code', 'VAT Rate'];

const SAMPLE_ROWS: Record<ImportType, (string | number)[][]> = {
  customer: [['Al Fahad Trading Est.', 'مؤسسة الفهد التجارية', 'ACC-0101', '1010123456', '300012345600003', 'Riyadh', 50000, 'Net 30', 'Radha']],
  supplier: [['Gulf Packaging Co.', 'شركة الخليج للتعبئة', 'SUP-0101', '1010765432', '300098765400003', 'Jeddah', 100000, 'Primary Vendors']],
  stockItem: [['A4 Copy Paper 80gsm', 'ورق تصوير A4', 'STA-A4-80', 'General Stationery', 'Fast Moving (A-Class)', 'Box', 45, 65, 20, '4802.56.00', 15]],
};

function colsFor(type: ImportType) {
  return type === 'customer' ? CUSTOMER_COLUMNS : type === 'supplier' ? SUPPLIER_COLUMNS : STOCKITEM_COLUMNS;
}

interface ParsedRow { raw: Record<string, unknown>; rowNum: number; }
interface ImportResult { created: number; skipped: { rowNum: number; reason: string }[]; }

function cell(raw: Record<string, unknown>, header: string): string {
  const v = raw[header];
  return v === undefined || v === null ? '' : String(v).trim();
}
function numCell(raw: Record<string, unknown>, header: string): number {
  const n = parseFloat(cell(raw, header));
  return isNaN(n) ? 0 : n;
}

export default function ImportDataPage() {
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;

  const [type, setType] = useState<ImportType>('customer');
  const [fileName, setFileName] = useState('');
  const [parsedRows, setParsedRows] = useState<ParsedRow[]>([]);
  const [parseError, setParseError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function resetFile() {
    setFileName(''); setParsedRows([]); setParseError(''); setResult(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function switchType(t: ImportType) {
    setType(t);
    resetFile();
  }

  function downloadTemplate() {
    const cols = colsFor(type);
    const ws = XLSX.utils.aoa_to_sheet([cols, ...SAMPLE_ROWS[type]]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template');
    const fileLabel = type === 'customer' ? 'customers' : type === 'supplier' ? 'suppliers' : 'stock-items';
    XLSX.writeFile(wb, `import-template-${fileLabel}.xlsx`);
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setResult(null);
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = ev.target?.result;
        const wb = XLSX.read(data, { type: 'binary' });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
        if (json.length === 0) { setParseError('That file has no data rows.'); setParsedRows([]); return; }
        setParseError('');
        setParsedRows(json.map((raw, i) => ({ raw, rowNum: i + 2 }))); // +2: header row is row 1
      } catch {
        setParseError('Could not read that file — make sure it is a valid .csv or .xlsx file.');
        setParsedRows([]);
      }
    };
    reader.onerror = () => setParseError('Could not read that file.');
    reader.readAsBinaryString(file);
  }

  async function runImport() {
    if (parsedRows.length === 0 || busy) return;
    setBusy(true);
    const skipped: { rowNum: number; reason: string }[] = [];
    let created = 0;
    try {
      if (type === 'customer') {
        const nameCol = CUSTOMER_COLUMNS[0];
        const existing = loadCustomers();
        const existingCodes = new Set(existing.map(c => c.accountCode?.trim().toLowerCase()).filter(Boolean));
        const existingNames = new Set(existing.map(c => c.nameEn.trim().toLowerCase()));
        const toAdd: CustomerRecord[] = [];
        for (const row of parsedRows) {
          const nameEn = cell(row.raw, nameCol);
          if (!nameEn) { skipped.push({ rowNum: row.rowNum, reason: 'Missing Name (EN)' }); continue; }
          const accountCode = cell(row.raw, 'Account Code');
          const codeKey = accountCode.trim().toLowerCase();
          const nameKey = nameEn.trim().toLowerCase();
          if ((codeKey && existingCodes.has(codeKey)) || (!codeKey && existingNames.has(nameKey))) {
            skipped.push({ rowNum: row.rowNum, reason: `Already exists (matched by ${codeKey ? 'Account Code' : 'Name'})` }); continue;
          }
          const record: CustomerRecord = {
            id: newRowId(), nameEn, nameAr: cell(row.raw, 'Name (AR)'), accountCode, cr: cell(row.raw, 'CR Number'),
            unified: '', vat: cell(row.raw, 'VAT Number'), zatcaName: '', sinceDate: new Date().toISOString().slice(0, 10),
            salesman: cell(row.raw, 'Salesman'),
            bldgNo: '', addNo: '', street: '', district: '', city: cell(row.raw, 'City'), region: '', zone: '', postal: '', poBox: '',
            contacts: [], segment: '', subSegment: '', priceList: '',
            paymentTerms: cell(row.raw, 'Payment Terms') || 'Net 30', creditLimit: numCell(row.raw, 'Credit Limit'), balance: 0,
            manualStatus: 'Active', activeStatus: true, requiresApproval: false,
            insuranceEnabled: false, insProvider: '', insPolicyNo: '', insValidFrom: '', insValidTo: '',
            insNoFixedEnd: false, insNotes: '', insCoverage: '', insMaxAmt: 0, insDeductible: 0,
            addresses: [], crFiles: [], vatFiles: [], wathiqFiles: [], notes: [], creditLimitHistory: [],
          };
          toAdd.push(record);
          if (codeKey) existingCodes.add(codeKey); else existingNames.add(nameKey);
        }
        if (toAdd.length) {
          const updated = [...existing, ...toAdd];
          saveCustomers(updated);
          if (companyId) {
            for (const r of toAdd) void upsertMasterRow(companyId, 'customers', r.id, r.accountCode || null, r);
          }
          created = toAdd.length;
        }
      } else if (type === 'supplier') {
        const nameCol = SUPPLIER_COLUMNS[0];
        const existing = loadSuppliers();
        const existingCodes = new Set(existing.map(s => s.accountCode?.trim().toLowerCase()).filter(Boolean));
        const existingNames = new Set(existing.map(s => s.nameEn.trim().toLowerCase()));
        const toAdd: SupplierRecord[] = [];
        for (const row of parsedRows) {
          const nameEn = cell(row.raw, nameCol);
          if (!nameEn) { skipped.push({ rowNum: row.rowNum, reason: 'Missing Name (EN)' }); continue; }
          const accountCode = cell(row.raw, 'Account Code');
          const codeKey = accountCode.trim().toLowerCase();
          const nameKey = nameEn.trim().toLowerCase();
          if ((codeKey && existingCodes.has(codeKey)) || (!codeKey && existingNames.has(nameKey))) {
            skipped.push({ rowNum: row.rowNum, reason: `Already exists (matched by ${codeKey ? 'Account Code' : 'Name'})` }); continue;
          }
          const record: SupplierRecord = {
            id: newRowId(), nameEn, nameAr: cell(row.raw, 'Name (AR)'), accountCode, cr: cell(row.raw, 'CR Number'),
            unified: '', vat: cell(row.raw, 'VAT Number'), zatcaName: '',
            vendorCategory: cell(row.raw, 'Vendor Category'), vendorGroup: '', sinceDate: new Date().toISOString().slice(0, 10),
            bldgNo: '', addNo: '', street: '', district: '', city: cell(row.raw, 'City'), region: '', zone: '', postal: '', poBox: '', country: 'Saudi Arabia',
            contacts: [], priceList: '', creditLimit: numCell(row.raw, 'Credit Limit'), balance: 0, manualStatus: 'Active', activeStatus: true,
            crFiles: [], vatFiles: [], wathiqFiles: [],
          };
          toAdd.push(record);
          if (codeKey) existingCodes.add(codeKey); else existingNames.add(nameKey);
        }
        if (toAdd.length) {
          const updated = [...existing, ...toAdd];
          saveSuppliers(updated);
          if (companyId) {
            for (const r of toAdd) void upsertMasterRow(companyId, 'suppliers', r.id, r.accountCode || null, r);
          }
          created = toAdd.length;
        }
      } else {
        const nameCol = STOCKITEM_COLUMNS[0];
        const existing = loadItems();
        const existingSkus = new Set(existing.map(i => i.skuCode?.trim().toLowerCase()).filter(Boolean));
        const existingNames = new Set(existing.map(i => i.nameEn.trim().toLowerCase()));
        const existingNums = existing.map(i => parseInt(i.id.replace('ITM-', ''), 10)).filter(n => !isNaN(n));
        let nextNum = existingNums.length ? Math.max(...existingNums) + 1 : 1;
        const toAdd: StockItem[] = [];
        for (const row of parsedRows) {
          const nameEn = cell(row.raw, nameCol);
          if (!nameEn) { skipped.push({ rowNum: row.rowNum, reason: 'Missing Item Name (EN)' }); continue; }
          const skuCode = cell(row.raw, 'SKU Code');
          const skuKey = skuCode.trim().toLowerCase();
          const nameKey = nameEn.trim().toLowerCase();
          if ((skuKey && existingSkus.has(skuKey)) || (!skuKey && existingNames.has(nameKey))) {
            skipped.push({ rowNum: row.rowNum, reason: `Already exists (matched by ${skuKey ? 'SKU Code' : 'Name'})` }); continue;
          }
          const vatRate = numCell(row.raw, 'VAT Rate') || 15;
          const record: StockItem = {
            id: `ITM-${String(nextNum).padStart(4, '0')}`, nameEn, nameAr: cell(row.raw, 'Item Name (AR)'), skuCode, aliasCode: '',
            stockGroup: cell(row.raw, 'Stock Group') || 'Primary', stockCategory: cell(row.raw, 'Stock Category') || 'General',
            itemRange: '', itemClass: '', itemType: '',
            baseUom: cell(row.raw, 'Base UOM') || 'Pcs', enableAltUom: false, altUom: 'Box', altConversionFactor: 1,
            descEn: '', descAr: '', warehouseNotes: '',
            maintainBatches: false, trackMfgDate: false, useExpiryDate: false, setBom: false, ignoreNegative: false,
            costingMethod: 'Avg. Cost', marketValuation: 'Avg. Price', hsCode: cell(row.raw, 'HS Code'),
            vatApplicability: vatRate === 0 ? 'Zero-Rated' : 'Applicable (ZATCA)', taxabilityType: vatRate === 0 ? 'Zero-Rated 0%' : 'Taxable 15% Standard', vatRate,
            supplyType: 'Goods', zatcaReason: '',
            stdCost: numCell(row.raw, 'Std Cost'), stdSellingPrice: numCell(row.raw, 'Std Selling Price'), wholesaleRate: 0, mrpRate: 0,
            reorderLevel: numCell(row.raw, 'Reorder Level'), moqQty: 1, leadTimeDays: 7, defaultSupplier: '',
            godowns: [], active: true,
          };
          toAdd.push(record);
          nextNum++;
          if (skuKey) existingSkus.add(skuKey); else existingNames.add(nameKey);
        }
        if (toAdd.length) {
          const updated = [...existing, ...toAdd];
          saveItems(updated);
          if (companyId) {
            for (const r of toAdd) void upsertMasterRow(companyId, 'stockItems', newRowId(), r.id, r);
          }
          created = toAdd.length;
        }
      }
    } finally {
      setResult({ created, skipped });
      setBusy(false);
    }
  }

  const activeDef = TYPE_DEFS.find(t => t.key === type)!;

  return (
    <div className="imp-page">
      <div className="imp-header">
        <h1><i className="fa-solid fa-file-import" /> Import Data</h1>
        <p>Bulk-create Ledgers and Stock Items from a spreadsheet. Existing records are never changed — a row that matches one already here is skipped.</p>
      </div>

      <div className="imp-tabbar">
        {TYPE_DEFS.map(t => (
          <button key={t.key} className={`imp-tab${type === t.key ? ' active' : ''}`} onClick={() => switchType(t.key)}>
            <i className={`fa-solid ${t.icon}`} /> {t.label}
          </button>
        ))}
      </div>

      <div className="imp-card">
        <p className="imp-desc">{activeDef.desc}</p>

        <div className="imp-step">
          <div className="imp-step-num">1</div>
          <div className="imp-step-body">
            <div className="imp-step-title">Download the template (optional)</div>
            <p>Gets you the right column headers, with one filled-in example row — fill in your own rows below it and re-save.</p>
            <button className="imp-btn secondary" onClick={downloadTemplate}><i className="fa-solid fa-download" /> Download {activeDef.label} Template</button>
          </div>
        </div>

        <div className="imp-step">
          <div className="imp-step-num">2</div>
          <div className="imp-step-body">
            <div className="imp-step-title">Upload your file</div>
            <p>Accepts .xlsx or .csv. Only <strong>{colsFor(type)[0]}</strong> is required — everything else is optional.</p>
            <input ref={fileInputRef} type="file" accept=".csv,.xlsx,.xls" onChange={handleFile} className="imp-file-input" />
            {fileName && <div className="imp-filename"><i className="fa-solid fa-file-lines" /> {fileName} — {parsedRows.length} row{parsedRows.length === 1 ? '' : 's'} found</div>}
            {parseError && <div className="imp-error"><i className="fa-solid fa-triangle-exclamation" /> {parseError}</div>}
          </div>
        </div>

        {parsedRows.length > 0 && (
          <div className="imp-step">
            <div className="imp-step-num">3</div>
            <div className="imp-step-body">
              <div className="imp-step-title">Import</div>
              <p>Rows whose {type === 'stockItem' ? 'SKU Code' : 'Account Code'} (or Name, if that's blank) already exists will be skipped — nothing existing gets overwritten.</p>
              <button className="imp-btn primary" disabled={busy} onClick={runImport}>
                {busy ? <><i className="fa-solid fa-spinner fa-spin" /> Importing…</> : <><i className="fa-solid fa-upload" /> Import {parsedRows.length} Row{parsedRows.length === 1 ? '' : 's'}</>}
              </button>
            </div>
          </div>
        )}

        {result && (
          <div className="imp-result">
            <div className="imp-result-summary">
              <span className="imp-result-created"><i className="fa-solid fa-circle-check" /> {result.created} created</span>
              {result.skipped.length > 0 && <span className="imp-result-skipped"><i className="fa-solid fa-circle-minus" /> {result.skipped.length} skipped</span>}
            </div>
            {result.skipped.length > 0 && (
              <div className="imp-skip-list">
                {result.skipped.map((s, i) => (
                  <div key={i} className="imp-skip-row">Row {s.rowNum}: {s.reason}</div>
                ))}
              </div>
            )}
            <button className="imp-btn secondary" onClick={resetFile}><i className="fa-solid fa-rotate-left" /> Import Another File</button>
          </div>
        )}
      </div>
    </div>
  );
}
