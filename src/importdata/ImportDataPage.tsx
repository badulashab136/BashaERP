import { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '../lib/supabase';
import './importData.css';

type Tab = 'ledger' | 'stock' | 'employee';

type RowStatus = 'new' | 'duplicate' | 'error';

interface ParsedRow {
  cells: string[];
  status: RowStatus;
  message: string;
  payload: Record<string, unknown> | null;
}

interface ColumnDef {
  key: string;
  label: string;
  aliases: string[];
  required?: boolean;
}

interface TabConfig {
  key: Tab;
  title: string;
  ar: string;
  table: string;
  uniqueDbColumn: string; // the DB column used for the create-only duplicate check
  uniqueColumnKey: string; // the ColumnDef.key that supplies that value
  columns: ColumnDef[];
  previewHeaders: string[]; // ColumnDef keys shown in the preview table, in order
  templateFileName: string;
  loadExisting: (companyId: string) => Promise<Set<string>>;
  loadLookups?: (companyId: string) => Promise<Record<string, unknown>>;
  buildPayload: (
    row: Record<string, string>,
    companyId: string,
    lookups: Record<string, unknown>
  ) => { payload: Record<string, unknown>; error: string | null; uniqueValue: string };
  afterInsert?: (insertedRows: Array<Record<string, unknown>>, sourceRows: Array<Record<string, unknown>>) => Promise<void>;
}

function normalizeHeader(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findValue(row: Record<string, string>, col: ColumnDef): string {
  const names = [col.label, ...col.aliases, col.key];
  const normRow: Record<string, string> = {};
  for (const k of Object.keys(row)) normRow[normalizeHeader(k)] = row[k];
  for (const n of names) {
    const v = normRow[normalizeHeader(n)];
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
  }
  return '';
}

function toNumber(v: string, fallback: number): number {
  if (v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

// ---------- Ledgers ----------
const LEDGER_COLUMNS: ColumnDef[] = [
  { key: 'code', label: 'Code', aliases: ['Ledger Code', 'Ledger_Code'], required: true },
  { key: 'nameEn', label: 'Name (EN)', aliases: ['Name', 'Ledger Name', 'Name_EN'], required: true },
  { key: 'nameAr', label: 'Name (AR)', aliases: ['Name_AR', 'Arabic Name'] },
  { key: 'group', label: 'Group', aliases: ['Account Group', 'Under Group'], required: true },
  { key: 'drcr', label: 'Dr/Cr', aliases: ['Dr_Cr', 'Nature DrCr'] },
  { key: 'openingBalance', label: 'Opening Balance', aliases: ['Opening_Balance'] },
  { key: 'vatRate', label: 'VAT Rate', aliases: ['VAT_Rate', 'Vat %'] },
  { key: 'vatNo', label: 'VAT No', aliases: ['VAT_No'] },
  { key: 'crNo', label: 'CR No', aliases: ['CR_No'] },
  { key: 'paymentTerms', label: 'Payment Terms', aliases: ['Payment_Terms'] },
  { key: 'creditLimit', label: 'Credit Limit', aliases: ['Credit_Limit'] },
  { key: 'creditDays', label: 'Credit Days', aliases: ['Credit_Days'] },
  { key: 'currency', label: 'Currency', aliases: [] },
];

// ---------- Stock Items ----------
const STOCK_COLUMNS: ColumnDef[] = [
  { key: 'code', label: 'Code', aliases: ['Item Code', 'Item_Code'], required: true },
  { key: 'nameEn', label: 'Name (EN)', aliases: ['Name', 'Item Name', 'Name_EN'], required: true },
  { key: 'nameAr', label: 'Name (AR)', aliases: ['Name_AR', 'Arabic Name'] },
  { key: 'stockGroup', label: 'Stock Group', aliases: ['Stock_Group', 'Group'] },
  { key: 'category', label: 'Category', aliases: [] },
  { key: 'unit', label: 'Unit', aliases: ['UOM'] },
  { key: 'cost', label: 'Cost', aliases: ['Cost Price', 'Cost_Price'] },
  { key: 'price', label: 'Price', aliases: ['Sale Price', 'Sale_Price'] },
  { key: 'openingQty', label: 'Opening Qty', aliases: ['Opening_Qty', 'Opening Stock'] },
  { key: 'valMethod', label: 'Valuation Method', aliases: ['Val_Method', 'Valuation'] },
  { key: 'vatRate', label: 'VAT Rate', aliases: ['VAT_Rate', 'Vat %'] },
  { key: 'reorderLevel', label: 'Reorder Level', aliases: ['Reorder_Level'] },
  { key: 'defaultGodown', label: 'Default Godown', aliases: ['Default_Godown', 'Warehouse'] },
];

// ---------- Employees ----------
const EMPLOYEE_COLUMNS: ColumnDef[] = [
  { key: 'empId', label: 'Emp ID', aliases: ['Emp_ID', 'Employee ID', 'Employee_ID'], required: true },
  { key: 'nameEn', label: 'Employee Name', aliases: ['Name', 'Employee_Name'], required: true },
  { key: 'department', label: 'Department', aliases: [] },
  { key: 'contact', label: 'Contact', aliases: ['Phone/Email', 'Phone', 'Email'] },
  { key: 'status', label: 'Status', aliases: [] },
];

const VAL_METHODS = ['Weighted Average', 'FIFO', 'Standard Cost'];
const STATUSES = ['Active', 'On Leave'];

async function loadExistingCodes(table: string, column: string, companyId: string): Promise<Set<string>> {
  if (!supabase) return new Set();
  const { data } = await supabase.from(table).select(column).eq('company_id', companyId);
  const out = new Set<string>();
  ((data || []) as unknown as Array<Record<string, unknown>>).forEach((r) => {
    const v = r[column];
    if (typeof v === 'string') out.add(v.trim().toLowerCase());
  });
  return out;
}

const TAB_CONFIGS: TabConfig[] = [
  {
    key: 'ledger',
    title: 'Ledgers',
    ar: 'دفتر الأستاذ',
    table: 'ledgers',
    uniqueDbColumn: 'code',
    uniqueColumnKey: 'code',
    columns: LEDGER_COLUMNS,
    previewHeaders: ['code', 'nameEn', 'group', 'drcr', 'openingBalance'],
    templateFileName: 'Ledger_Import_Template.csv',
    loadExisting: (companyId) => loadExistingCodes('ledgers', 'code', companyId),
    loadLookups: async (companyId) => {
      if (!supabase) return { groups: new Map() };
      const { data } = await supabase.from('account_groups').select('id, name_en').eq('company_id', companyId);
      const groups = new Map<string, string>();
      (data || []).forEach((g: { id: string; name_en: string }) => groups.set(g.name_en.trim().toLowerCase(), g.id));
      return { groups };
    },
    buildPayload: (row, companyId, lookups) => {
      const code = findValue(row, LEDGER_COLUMNS[0]);
      const nameEn = findValue(row, LEDGER_COLUMNS[1]);
      const nameAr = findValue(row, LEDGER_COLUMNS[2]);
      const groupName = findValue(row, LEDGER_COLUMNS[3]);
      const drcrRaw = findValue(row, LEDGER_COLUMNS[4]);
      const groups = lookups.groups as Map<string, string>;
      const groupId = groups.get(groupName.trim().toLowerCase());
      if (!code) return { payload: {}, error: 'Missing Code', uniqueValue: '' };
      if (!nameEn) return { payload: {}, error: 'Missing Name', uniqueValue: code };
      if (!groupName) return { payload: {}, error: 'Missing Group', uniqueValue: code };
      if (!groupId) return { payload: {}, error: `Unknown group "${groupName}"`, uniqueValue: code };
      const drcr = drcrRaw === 'Cr' ? 'Cr' : 'Dr';
      return {
        payload: {
          company_id: companyId,
          code,
          name_en: nameEn,
          name_ar: nameAr || null,
          group_id: groupId,
          opening_balance: toNumber(findValue(row, LEDGER_COLUMNS[5]), 0),
          drcr,
          vat_rate: toNumber(findValue(row, LEDGER_COLUMNS[6]), 15),
          vat_no: findValue(row, LEDGER_COLUMNS[7]) || null,
          cr_no: findValue(row, LEDGER_COLUMNS[8]) || null,
          payment_terms: findValue(row, LEDGER_COLUMNS[9]) || 'Net 30 Days',
          credit_limit: toNumber(findValue(row, LEDGER_COLUMNS[10]), 0),
          credit_days: toNumber(findValue(row, LEDGER_COLUMNS[11]), 30),
          currency: findValue(row, LEDGER_COLUMNS[12]) || 'SAR',
          bill_by_bill: true,
          track_cost_center: false,
          active: true,
        },
        error: null,
        uniqueValue: code,
      };
    },
  },
  {
    key: 'stock',
    title: 'Stock Items',
    ar: 'بنود المخزون',
    table: 'stock_items',
    uniqueDbColumn: 'code',
    uniqueColumnKey: 'code',
    columns: STOCK_COLUMNS,
    previewHeaders: ['code', 'nameEn', 'stockGroup', 'unit', 'cost', 'openingQty'],
    templateFileName: 'Stock_Item_Import_Template.csv',
    loadExisting: (companyId) => loadExistingCodes('stock_items', 'code', companyId),
    buildPayload: (row, companyId) => {
      const code = findValue(row, STOCK_COLUMNS[0]);
      const nameEn = findValue(row, STOCK_COLUMNS[1]);
      if (!code) return { payload: {}, error: 'Missing Code', uniqueValue: '' };
      if (!nameEn) return { payload: {}, error: 'Missing Name', uniqueValue: code };
      const valRaw = findValue(row, STOCK_COLUMNS[9]);
      const valMethod = VAL_METHODS.includes(valRaw) ? valRaw : 'Weighted Average';
      const cost = toNumber(findValue(row, STOCK_COLUMNS[6]), 0);
      const openingQty = toNumber(findValue(row, STOCK_COLUMNS[8]), 0);
      const defaultGodown = findValue(row, STOCK_COLUMNS[12]) || 'Main Warehouse';
      return {
        payload: {
          company_id: companyId,
          code,
          name_en: nameEn,
          name_ar: findValue(row, STOCK_COLUMNS[2]) || null,
          stock_group: findValue(row, STOCK_COLUMNS[3]) || null,
          category: findValue(row, STOCK_COLUMNS[4]) || null,
          unit: findValue(row, STOCK_COLUMNS[5]) || 'PCS',
          cost,
          price: toNumber(findValue(row, STOCK_COLUMNS[7]), 0),
          opening_qty: openingQty,
          val_method: valMethod,
          vat_rate: toNumber(findValue(row, STOCK_COLUMNS[10]), 15),
          reorder_level: toNumber(findValue(row, STOCK_COLUMNS[11]), 0),
          default_godown: defaultGodown,
          track_batch: false,
          allow_negative_stock: false,
          active: true,
          __godown: { name: defaultGodown, qty: openingQty, rate: cost },
        },
        error: null,
        uniqueValue: code,
      };
    },
    afterInsert: async (insertedRows, sourceRows) => {
      if (!supabase) return;
      const godownPayload = insertedRows
        .map((r, idx) => {
          const g = sourceRows[idx]?.__godown as { name: string; qty: number; rate: number } | undefined;
          if (!g) return null;
          return { stock_item_id: r.id, name: g.name, batch: null, expiry: null, qty: g.qty, rate: g.rate };
        })
        .filter(Boolean);
      if (godownPayload.length) await supabase.from('stock_item_godowns').insert(godownPayload as Record<string, unknown>[]);
    },
  },
  {
    key: 'employee',
    title: 'Employees',
    ar: 'الموظفون',
    table: 'employees',
    uniqueDbColumn: 'emp_id',
    uniqueColumnKey: 'empId',
    columns: EMPLOYEE_COLUMNS,
    previewHeaders: ['empId', 'nameEn', 'department', 'contact', 'status'],
    templateFileName: 'Employee_Import_Template.csv',
    loadExisting: (companyId) => loadExistingCodes('employees', 'emp_id', companyId),
    buildPayload: (row, companyId) => {
      const empId = findValue(row, EMPLOYEE_COLUMNS[0]);
      const nameEn = findValue(row, EMPLOYEE_COLUMNS[1]);
      if (!empId) return { payload: {}, error: 'Missing Emp ID', uniqueValue: '' };
      if (!nameEn) return { payload: {}, error: 'Missing Name', uniqueValue: empId };
      const statusRaw = findValue(row, EMPLOYEE_COLUMNS[4]);
      const status = STATUSES.includes(statusRaw) ? statusRaw : 'Active';
      return {
        payload: {
          company_id: companyId,
          emp_id: empId,
          name_en: nameEn,
          department: findValue(row, EMPLOYEE_COLUMNS[2]) || 'Warehouse & Logistics',
          contact: findValue(row, EMPLOYEE_COLUMNS[3]) || null,
          status,
        },
        error: null,
        uniqueValue: empId,
      };
    },
  },
];

function parseFile(file: File): Promise<Array<Record<string, string>>> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      try {
        const data = reader.result;
        const wb = XLSX.read(data, { type: 'array' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<Record<string, string>>(sheet, { defval: '', raw: false });
        resolve(rows);
      } catch (e) {
        reject(e);
      }
    };
    reader.readAsArrayBuffer(file);
  });
}

function downloadTemplate(cfg: TabConfig) {
  const headers = cfg.columns.map((c) => c.label);
  const csv = headers.join(',') + '\n';
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = cfg.templateFileName;
  a.click();
  URL.revokeObjectURL(url);
}

interface ImportTabProps {
  cfg: TabConfig;
  companyId: string;
}

function ImportTab({ cfg, companyId }: ImportTabProps) {
  const [fileName, setFileName] = useState('');
  const [sourceRows, setSourceRows] = useState<Array<Record<string, string>>>([]);
  const [parsed, setParsed] = useState<ParsedRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [resultMsg, setResultMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const counts = useMemo(() => {
    const n = parsed.filter((p) => p.status === 'new').length;
    const d = parsed.filter((p) => p.status === 'duplicate').length;
    const e = parsed.filter((p) => p.status === 'error').length;
    return { n, d, e, total: parsed.length };
  }, [parsed]);

  async function handleFile(file: File) {
    setResultMsg(null);
    setBusy(true);
    setFileName(file.name);
    try {
      const rows = await parseFile(file);
      setSourceRows(rows);
      const existing = await cfg.loadExisting(companyId);
      const lookups = cfg.loadLookups ? await cfg.loadLookups(companyId) : {};
      const out: ParsedRow[] = rows.map((row) => {
        const { payload, error, uniqueValue } = cfg.buildPayload(row, companyId, lookups);
        const cells = cfg.previewHeaders.map((k) => {
          const v = payload[k];
          return v === undefined || v === null ? findValue(row, cfg.columns.find((c) => c.key === k) || cfg.columns[0]) : String(v);
        });
        if (error) return { cells, status: 'error', message: error, payload: null };
        if (uniqueValue && existing.has(uniqueValue.trim().toLowerCase())) {
          return { cells, status: 'duplicate', message: 'Already exists — skipped', payload: null };
        }
        return { cells, status: 'new', message: 'Ready to import', payload };
      });
      setParsed(out);
    } catch {
      setResultMsg({ ok: false, text: 'Could not read that file. Please upload a .csv or .xlsx file.' });
      setParsed([]);
    } finally {
      setBusy(false);
    }
  }

  function onDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void handleFile(f);
  }

  async function runImport() {
    if (!supabase) return;
    const newRows = parsed.filter((p) => p.status === 'new' && p.payload);
    if (!newRows.length) return;
    setBusy(true);
    setResultMsg(null);
    try {
      const payloads = newRows.map((r) => {
        const p = { ...(r.payload as Record<string, unknown>) };
        delete p.__godown;
        return p;
      });
      const { data: inserted, error } = await supabase.from(cfg.table).insert(payloads).select('*');
      if (error) {
        setResultMsg({ ok: false, text: `Import failed: ${error.message}` });
        return;
      }
      if (cfg.afterInsert && inserted) {
        await cfg.afterInsert(
          inserted as Array<Record<string, unknown>>,
          newRows.map((r) => r.payload as Record<string, unknown>)
        );
      }
      setResultMsg({ ok: true, text: `Imported ${inserted?.length || 0} new ${cfg.title.toLowerCase()}.` });
      // Re-run validation so imported rows now show as duplicates (already created).
      const existing = await cfg.loadExisting(companyId);
      const lookups = cfg.loadLookups ? await cfg.loadLookups(companyId) : {};
      const refreshed = sourceRows.map((row) => {
        const { payload, error, uniqueValue } = cfg.buildPayload(row, companyId, lookups);
        const cells = cfg.previewHeaders.map((k) => {
          const v = payload[k];
          return v === undefined || v === null ? findValue(row, cfg.columns.find((c) => c.key === k) || cfg.columns[0]) : String(v);
        });
        if (error) return { cells, status: 'error' as RowStatus, message: error, payload: null };
        if (uniqueValue && existing.has(uniqueValue.trim().toLowerCase())) {
          return { cells, status: 'duplicate' as RowStatus, message: 'Already exists — skipped', payload: null };
        }
        return { cells, status: 'new' as RowStatus, message: 'Ready to import', payload };
      });
      setParsed(refreshed);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setFileName('');
    setSourceRows([]);
    setParsed([]);
    setResultMsg(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  return (
    <div className="imp-workspace">
      <div className="imp-sec-box">
        <div className="imp-sec-head">
          <span>Upload File · {cfg.title}</span>
          <span className="imp-ar">{cfg.ar}</span>
        </div>
        <div className="imp-sec-body">
          <div
            className={`imp-drop-zone${dragOver ? ' imp-drag-over' : ''}`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
          >
            <span className="imp-drop-icon"><i className="fa-solid fa-file-import" /></span>
            <span className="imp-drop-text">{fileName || 'Click to choose, or drop a .csv / .xlsx file here'}</span>
            <span className="imp-drop-sub">Create-only — existing records are never overwritten</span>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
            }}
          />
          <div className="imp-template-row">
            <span>
              Expected columns:{' '}
              <span className="imp-template-cols">{cfg.columns.map((c) => c.label).join(' · ')}</span>
            </span>
            <button type="button" className="imp-btn imp-xs" onClick={() => downloadTemplate(cfg)}>
              Download Template
            </button>
          </div>
        </div>
      </div>

      {parsed.length > 0 && (
        <>
          <div className="imp-summary-row">
            <div className="imp-stat-chip">
              <span className="imp-stat-num">{counts.total}</span>
              <span className="imp-stat-lbl">Rows Read</span>
            </div>
            <div className="imp-stat-chip imp-ok">
              <span className="imp-stat-num">{counts.n}</span>
              <span className="imp-stat-lbl">New</span>
            </div>
            <div className="imp-stat-chip imp-warn">
              <span className="imp-stat-num">{counts.d}</span>
              <span className="imp-stat-lbl">Duplicates (skipped)</span>
            </div>
            <div className="imp-stat-chip imp-err">
              <span className="imp-stat-num">{counts.e}</span>
              <span className="imp-stat-lbl">Errors</span>
            </div>
          </div>

          <div className="imp-sec-box imp-preview-box">
            <div className="imp-sec-head">
              <span>Preview</span>
            </div>
            <div className="imp-preview-table-wrap">
              <table className="imp-l-table">
                <thead>
                  <tr>
                    <th>#</th>
                    {cfg.previewHeaders.map((k) => (
                      <th key={k}>{cfg.columns.find((c) => c.key === k)?.label || k}</th>
                    ))}
                    <th>Status</th>
                    <th>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.map((r, i) => (
                    <tr
                      key={i}
                      className={r.status === 'new' ? 'imp-row-new' : r.status === 'duplicate' ? 'imp-row-dup' : 'imp-row-err'}
                    >
                      <td>{i + 1}</td>
                      {r.cells.map((c, ci) => (
                        <td key={ci}>{c}</td>
                      ))}
                      <td>
                        <span
                          className={`imp-status-badge ${
                            r.status === 'new' ? 'imp-status-new' : r.status === 'duplicate' ? 'imp-status-dup' : 'imp-status-err'
                          }`}
                        >
                          {r.status === 'new' ? 'New' : r.status === 'duplicate' ? 'Duplicate' : 'Error'}
                        </span>
                      </td>
                      <td>{r.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {resultMsg && <div className={`imp-result-msg ${resultMsg.ok ? 'imp-result-ok' : 'imp-result-fail'}`}>{resultMsg.text}</div>}

          <div className="imp-action-row">
            <button type="button" className="imp-btn" onClick={reset} disabled={busy}>
              Clear
            </button>
            <button type="button" className="imp-btn imp-primary" onClick={runImport} disabled={busy || counts.n === 0}>
              {busy ? 'Importing…' : `Import ${counts.n} New ${cfg.title}`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

interface ImportDataPageProps {
  companyId: string;
}

export function ImportDataPage({ companyId }: ImportDataPageProps) {
  const [tab, setTab] = useState<Tab>('ledger');
  const isEmbedded = Boolean(companyId);
  const cfg = TAB_CONFIGS.find((c) => c.key === tab) || TAB_CONFIGS[0];

  return (
    <div className={`imp-page${isEmbedded ? ' imp-embedded' : ''}`}>
      <div className="imp-shell">
        <div className="imp-top-bar">
          <div className="imp-title-cluster">
            <span className="imp-title-en">Import Data</span>
            <span className="imp-title-ar">استيراد البيانات</span>
            <span className="imp-pill-status">Create-only · Never overwrites existing records</span>
          </div>
        </div>
        <div className="imp-tab-bar">
          {TAB_CONFIGS.map((c) => (
            <button
              key={c.key}
              type="button"
              className={`imp-tab-btn${tab === c.key ? ' imp-active' : ''}`}
              onClick={() => setTab(c.key)}
            >
              {c.title}
            </button>
          ))}
        </div>
        <ImportTab key={cfg.key} cfg={cfg} companyId={companyId} />
        <div className="imp-foot-bar">
          <span>Ready · Bulk Import</span>
          <span>Synced with Supabase</span>
        </div>
      </div>
    </div>
  );
}
