/* ── Shared small helpers for the Dashboard tabs — the same line-total and
   bucketing math ARAPAgingPage and CostOfSalesPage already use, duplicated
   here (not imported) since those files keep the helpers page-local; no
   new tables or schema involved, just arithmetic over documents' own
   `lines` arrays. */

export interface InvLine {
  itemId?: string;
  qty: number;
  price: number;
  discPct?: number;
  vatPct?: number;
}

export function lineGross(l: InvLine) { return (l.qty || 0) * (l.price || 0); }
export function lineTaxable(l: InvLine) { return lineGross(l) * (1 - (l.discPct || 0) / 100); }
export function lineVat(l: InvLine) { return lineTaxable(l) * ((l.vatPct ?? 0) / 100); }
export function docTotal(lines: unknown[]): number {
  return ((lines || []) as InvLine[]).reduce((s, l) => (l.itemId ? s + lineTaxable(l) + lineVat(l) : s), 0);
}

export function money(n: number) {
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Key + label for the calendar month a date string falls in, oldest-first
   when sorted by key. Used to bucket documents into a trailing N-month
   trend without pulling in a date library. */
export function monthKey(dateStr: string): string {
  const d = new Date(dateStr + (dateStr.length <= 10 ? 'T00:00:00' : ''));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
}
/** The trailing `count` month keys ending with the current month, oldest first. */
export function trailingMonthKeys(count: number): string[] {
  const out: string[] = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

export type Bucket = 'current' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90_plus';
export const BUCKET_DEFS: { key: Bucket; label: string }[] = [
  { key: 'current', label: 'Not Late' },
  { key: 'd1_30', label: '1-30 Days Late' },
  { key: 'd31_60', label: '31-60 Days Late' },
  { key: 'd61_90', label: '61-90 Days Late' },
  { key: 'd90_plus', label: '90+ Days Late' },
];
export function daysOverdue(dueDate: string | null, asOf: Date): number {
  if (!dueDate) return 0;
  const due = new Date(dueDate + 'T00:00:00');
  return Math.floor((asOf.getTime() - due.getTime()) / 86400000);
}
export function bucketFor(days: number): Bucket {
  if (days <= 0) return 'current';
  if (days <= 30) return 'd1_30';
  if (days <= 60) return 'd31_60';
  if (days <= 90) return 'd61_90';
  return 'd90_plus';
}
