import { supabase } from './supabase';
import { patchMasterRowData } from './masterRows';

interface GenericLine { qty?: number; price?: number; discPct?: number; vatPct?: number }
/** Same total formula Sales Invoice / Purchase Invoice use: qty*price, less a
 *  per-line discount %, plus VAT % on the discounted amount. Lines are stored
 *  as jsonb on sales_documents/purchase_documents with this same shape. */
function docTotal(lines: unknown): number {
  if (!Array.isArray(lines)) return 0;
  return (lines as GenericLine[]).reduce((sum, l) => {
    const gross = (l.qty || 0) * (l.price || 0);
    const taxable = gross * (1 - (l.discPct || 0) / 100);
    const vat = taxable * ((l.vatPct || 0) / 100);
    return sum + taxable + vat;
  }, 0);
}

export interface OutstandingDoc {
  id: string;
  docNumber: string;
  docDate: string;
  total: number;
  alreadyAllocated: number; // from other approved vouchers
  balanceDue: number;
}

/** Approved sales_invoice rows for a customer (or purchase_invoice rows for a
 *  supplier), each with a Balance Due after subtracting what other approved
 *  vouchers have already allocated against it — for the bill-wise picker. */
export async function fetchOutstandingDocs(companyId: string, partyType: 'customer' | 'supplier', partyId: string, excludeVoucherId?: string): Promise<OutstandingDoc[]> {
  if (!supabase || !partyId) return [];
  const table = partyType === 'customer' ? 'sales_documents' : 'purchase_documents';
  const docType = partyType === 'customer' ? 'sales_invoice' : 'purchase_invoice';
  const partyCol = partyType === 'customer' ? 'customer_id' : 'supplier_id';
  const { data, error } = await supabase
    .from(table).select('id, doc_number, doc_date, lines')
    .eq('company_id', companyId).eq('doc_type', docType).eq(partyCol, partyId).eq('status', 'Approved');
  if (error) { console.error('fetchOutstandingDocs:', error.message); return []; }
  const rows = (data ?? []) as { id: string; doc_number: string; doc_date: string; lines: unknown }[];
  const allocated = await fetchAllocatedAgainstDocs(rows.map(r => r.id), excludeVoucherId);
  return rows.map(r => {
    const total = docTotal(r.lines);
    const alreadyAllocated = allocated[r.id] || 0;
    return { id: r.id, docNumber: r.doc_number, docDate: r.doc_date, total, alreadyAllocated, balanceDue: Math.max(0, total - alreadyAllocated) };
  }).filter(d => d.balanceDue > 0.004).sort((a, b) => a.docDate.localeCompare(b.docDate));
}

/**
 * vouchers.ts — Payment Voucher / Receipt Voucher data layer.
 *
 * Scope (agreed with the user): a voucher-level Dr/Cr record only — it posts
 * a Dr/Cr effect to the Customer/Supplier `balance` field on Customer Master
 * / Supplier Master (same field Sales/Purchase Invoice already adjust), and
 * keeps an audit trail of which invoice(s) each line was allocated against.
 * It does NOT touch invoice status or `posted_amount` on sales_documents /
 * purchase_documents, and it does NOT post to the Chart of Accounts general
 * ledger — both are explicitly out of scope for this build.
 */

export type VoucherType = 'receipt' | 'payment';
export type VoucherMode = 'single' | 'multiple';
export type VoucherStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Cancelled';
export type CashBankType = 'cash' | 'bank';
export type PaymentMode = 'cash' | 'bank_transfer' | 'cheque' | 'card';
export type PartyType = 'customer' | 'supplier' | 'other';

export interface VoucherLine {
  id: string;
  lineNo: number;
  partyType: PartyType;
  partyId: string | null;
  partyName: string;
  accountId: string | null;
  accountName: string;
  againstDocType: 'sales_invoice' | 'purchase_invoice' | null;
  againstDocId: string | null;
  againstDocNumber: string | null;
  amount: number;
  notes: string;
}

export interface Voucher {
  id: string;
  voucherType: VoucherType;
  voucherNumber: string;
  voucherDate: string;
  status: VoucherStatus;
  mode: VoucherMode;
  // Single mode header party (unused/empty in Multiple mode — each line carries its own party instead).
  partyType: PartyType | '';
  partyId: string | null;
  partyName: string;
  cashBankType: CashBankType;
  bankId: string | null;
  paymentMode: PaymentMode;
  referenceNo: string;
  referenceDate: string;
  amount: number;
  narration: string;
  approverName: string;
  approvedOn: string;
  postedAmount: number; // 0 = not yet posted to balances, 1 = posted (see postVoucher/reverseVoucher below)
  lines: VoucherLine[];
}

export function blankVoucherLine(lineNo: number): VoucherLine {
  return {
    id: crypto.randomUUID(), lineNo, partyType: 'customer', partyId: null, partyName: '',
    accountId: null, accountName: '', againstDocType: null, againstDocId: null, againstDocNumber: null,
    amount: 0, notes: '',
  };
}

export function blankVoucher(voucherType: VoucherType): Voucher {
  return {
    id: crypto.randomUUID(),
    voucherType,
    voucherNumber: '',
    voucherDate: new Date().toISOString().slice(0, 10),
    status: 'Draft',
    mode: 'single',
    partyType: voucherType === 'receipt' ? 'customer' : 'supplier',
    partyId: null,
    partyName: '',
    cashBankType: 'cash',
    bankId: null,
    paymentMode: 'cash',
    referenceNo: '',
    referenceDate: '',
    amount: 0,
    narration: '',
    approverName: '',
    approvedOn: '',
    postedAmount: 0,
    lines: [],
  };
}

interface VoucherRow {
  id: string; voucher_type: VoucherType; voucher_number: string; voucher_date: string; status: VoucherStatus;
  mode: VoucherMode; party_type: PartyType | null; party_id: string | null; party_name: string | null;
  cash_bank_type: CashBankType; bank_id: string | null; payment_mode: PaymentMode; reference_no: string | null;
  reference_date: string | null; amount: number; narration: string | null; approver_name: string | null;
  approved_on: string | null; posted_amount: number;
}
interface VoucherLineRow {
  id: string; voucher_id: string; line_no: number; party_type: PartyType | null; party_id: string | null;
  party_name: string | null; account_id: string | null; account_name: string | null;
  against_doc_type: string | null; against_doc_id: string | null; against_doc_number: string | null;
  amount: number; notes: string | null;
}

function rowToVoucher(r: VoucherRow, lineRows: VoucherLineRow[]): Voucher {
  return {
    id: r.id, voucherType: r.voucher_type, voucherNumber: r.voucher_number, voucherDate: r.voucher_date,
    status: r.status, mode: r.mode, partyType: r.party_type || '', partyId: r.party_id, partyName: r.party_name || '',
    cashBankType: r.cash_bank_type, bankId: r.bank_id, paymentMode: r.payment_mode,
    referenceNo: r.reference_no || '', referenceDate: r.reference_date || '', amount: Number(r.amount) || 0,
    narration: r.narration || '', approverName: r.approver_name || '', approvedOn: r.approved_on || '',
    postedAmount: Number(r.posted_amount) || 0,
    lines: lineRows.filter(l => l.voucher_id === r.id).sort((a, b) => a.line_no - b.line_no).map(l => ({
      id: l.id, lineNo: l.line_no, partyType: (l.party_type || 'other') as PartyType, partyId: l.party_id,
      partyName: l.party_name || '', accountId: l.account_id, accountName: l.account_name || '',
      againstDocType: (l.against_doc_type as 'sales_invoice' | 'purchase_invoice' | null) || null,
      againstDocId: l.against_doc_id, againstDocNumber: l.against_doc_number,
      amount: Number(l.amount) || 0, notes: l.notes || '',
    })),
  };
}

export async function fetchVouchers(companyId: string, voucherType: VoucherType): Promise<{ vouchers: Voucher[]; error: string | null }> {
  if (!supabase) return { vouchers: [], error: null };
  const { data: vRows, error: vErr } = await supabase
    .from('vouchers').select('*').eq('company_id', companyId).eq('voucher_type', voucherType)
    .order('voucher_date', { ascending: false }).order('voucher_number', { ascending: false });
  if (vErr) { console.error('fetchVouchers:', vErr.message); return { vouchers: [], error: vErr.message }; }
  const ids = (vRows ?? []).map((r: VoucherRow) => r.id);
  let lineRows: VoucherLineRow[] = [];
  if (ids.length) {
    const { data: lRows, error: lErr } = await supabase.from('voucher_lines').select('*').in('voucher_id', ids);
    if (lErr) { console.error('fetchVouchers (lines):', lErr.message); return { vouchers: [], error: lErr.message }; }
    lineRows = (lRows ?? []) as VoucherLineRow[];
  }
  return { vouchers: (vRows ?? []).map((r: VoucherRow) => rowToVoucher(r, lineRows)), error: null };
}

/** Saves the voucher header and replaces all of its lines. Returns an error
 *  message on failure, or null on success. */
export async function upsertVoucher(companyId: string, createdBy: string | null, v: Voucher): Promise<string | null> {
  if (!supabase) return null;
  const { error: vErr } = await supabase.from('vouchers').upsert({
    id: v.id, company_id: companyId, voucher_type: v.voucherType, voucher_number: v.voucherNumber,
    voucher_date: v.voucherDate, status: v.status, mode: v.mode,
    party_type: v.mode === 'single' ? (v.partyType || null) : null,
    party_id: v.mode === 'single' ? v.partyId : null,
    party_name: v.mode === 'single' ? v.partyName : null,
    cash_bank_type: v.cashBankType, bank_id: v.cashBankType === 'bank' ? v.bankId : null,
    payment_mode: v.paymentMode, reference_no: v.referenceNo || null, reference_date: v.referenceDate || null,
    amount: v.amount, narration: v.narration || null, approver_name: v.approverName || null,
    approved_on: v.approvedOn || null, posted_amount: v.postedAmount, created_by: createdBy,
  });
  if (vErr) { console.error('upsertVoucher:', vErr.message); return vErr.message; }

  const { error: delErr } = await supabase.from('voucher_lines').delete().eq('voucher_id', v.id);
  if (delErr) { console.error('upsertVoucher (clear lines):', delErr.message); return delErr.message; }
  if (v.lines.length) {
    const { error: linErr } = await supabase.from('voucher_lines').insert(v.lines.map(l => ({
      voucher_id: v.id, line_no: l.lineNo, party_type: l.partyType, party_id: l.partyId, party_name: l.partyName || null,
      account_id: l.accountId, account_name: l.accountName || null, against_doc_type: l.againstDocType,
      against_doc_id: l.againstDocId, against_doc_number: l.againstDocNumber, amount: l.amount, notes: l.notes || null,
    })));
    if (linErr) { console.error('upsertVoucher (lines):', linErr.message); return linErr.message; }
  }
  return null;
}

export async function deleteVoucher(id: string): Promise<string | null> {
  if (!supabase) return null;
  const { error } = await supabase.from('vouchers').delete().eq('id', id);
  if (error) { console.error('deleteVoucher:', error.message); return error.message; }
  return null;
}

/** Sum of amounts already allocated against a given sales/purchase invoice by
 *  OTHER approved vouchers (excluding `excludeVoucherId`, so a voucher being
 *  edited doesn't count its own not-yet-saved lines against itself). Used to
 *  compute "balance due" when picking invoices to allocate a voucher against. */
export async function fetchAllocatedAgainstDocs(docIds: string[], excludeVoucherId?: string): Promise<Record<string, number>> {
  const totals: Record<string, number> = {};
  if (!supabase || !docIds.length) return totals;
  const { data, error } = await supabase
    .from('voucher_lines')
    .select('voucher_id, against_doc_id, amount, vouchers!inner(status)')
    .in('against_doc_id', docIds)
    .eq('vouchers.status', 'Approved');
  if (error) { console.error('fetchAllocatedAgainstDocs:', error.message); return totals; }
  for (const row of (data ?? []) as any[]) {
    if (excludeVoucherId && row.voucher_id === excludeVoucherId) continue;
    const id = row.against_doc_id as string;
    totals[id] = (totals[id] || 0) + (Number(row.amount) || 0);
  }
  return totals;
}

/** Signed balance delta for one ledger line, from the company's point of view:
 *  Receipt from a customer reduces what they owe us; a payment to a customer
 *  (e.g. a refund) increases it. Payment to a supplier reduces what we owe
 *  them; a receipt from a supplier (e.g. a refund) increases it. */
function balanceDelta(voucherType: VoucherType, partyType: PartyType, amount: number): number {
  if (partyType === 'customer') return voucherType === 'receipt' ? -amount : amount;
  if (partyType === 'supplier') return voucherType === 'payment' ? -amount : amount;
  return 0; // 'other' ledger lines don't touch a Customer/Supplier Master balance
}

/** Reads a master row's current `balance`, applies `delta`, and writes it
 *  back. Best-effort — a failure is logged but doesn't block the voucher save. */
async function adjustMasterBalance(companyId: string, collection: 'customers' | 'suppliers', id: string, delta: number): Promise<void> {
  if (!supabase || !id || !delta) return;
  const { data, error } = await supabase.from('master_rows').select('data')
    .eq('id', id).eq('company_id', companyId).eq('collection', collection).maybeSingle();
  if (error || !data) return;
  const current = Number((data.data as any)?.balance) || 0;
  await patchMasterRowData(companyId, collection, id, { balance: current + delta } as any);
}

/** Applies (or, with `reverse: true`, undoes) a voucher's balance effect on
 *  every Customer/Supplier Master it touches, grouping its lines by party so
 *  a Multiple-mode voucher with several customers/suppliers posts each once.
 *  Call once when a voucher becomes Approved, and once (reversed) if an
 *  Approved voucher is later edited back out of Approved or Cancelled. */
export async function postVoucherBalances(companyId: string, v: Voucher, reverse = false): Promise<void> {
  const byParty = new Map<string, { type: PartyType; id: string; amount: number }>();
  const lines = v.mode === 'single'
    ? [{ partyType: (v.partyType || 'customer') as PartyType, partyId: v.partyId, amount: v.amount }]
    : v.lines.map(l => ({ partyType: l.partyType, partyId: l.partyId, amount: l.amount }));
  for (const l of lines) {
    if (!l.partyId || l.partyType === 'other') continue;
    const key = `${l.partyType}:${l.partyId}`;
    const cur = byParty.get(key) || { type: l.partyType, id: l.partyId, amount: 0 };
    cur.amount += l.amount;
    byParty.set(key, cur);
  }
  for (const { type, id, amount } of byParty.values()) {
    const delta = balanceDelta(v.voucherType, type, amount) * (reverse ? -1 : 1);
    await adjustMasterBalance(companyId, type === 'customer' ? 'customers' : 'suppliers', id, delta);
  }
}
