import { Download, Printer } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../../../lib/cn';
import { money } from '../../../lib/format';
import { Button, Select } from '../../../ui';

export interface Account {
  id: string;
  code: string;
  name: string;
  type: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  subtype?: string;
  system?: boolean;
  debitMinor?: number;
  creditMinor?: number;
  balanceMinor?: number;
}

export interface JournalLine { accountId: string; accountCode?: string; accountName?: string; debitMinor: number; creditMinor: number; note?: string; partyType?: string }
export interface Journal {
  id: string;
  number: string;
  date: string;
  kind: 'auto' | 'manual' | 'reversal';
  source?: { kind?: string; id?: string; number?: string };
  memo?: string;
  lines: JournalLine[];
  totalMinor?: number;
  reversalOf?: string;
  reversedBy?: string;
}

export const TYPE_LABEL: Record<Account['type'], string> = { asset: 'Assets', liability: 'Liabilities', equity: 'Equity', income: 'Income', expense: 'Expenses' };
export const TYPE_TONE: Record<Account['type'], 'info' | 'warning' | 'violet' | 'positive' | 'danger'> = { asset: 'info', liability: 'warning', equity: 'violet', income: 'positive', expense: 'danger' };

export const SOURCE_LABEL: Record<string, string> = {
  sales_invoice: 'Sale', credit_note: 'Credit note', customer_receipt: 'Customer receipt', purchase_receipt: 'Purchase', purchase_return: 'Purchase return',
  supplier_payment: 'Supplier payment', expense: 'Expense', payroll_run: 'Payroll', salary_advance: 'Salary advance', manual: 'Manual', stock_adjustment: 'Stock adjustment',
  work_order: 'Work order', sales_invoice_void: 'Voided sale', register: 'Cash register', opening: 'Opening balance', opening_gst: 'Old GST credit', gst_credit: 'GST credit', opening_capital: 'Net worth at the start',
};

// ---------------------------------------------------------------- dates (local, YYYY-MM-DD)

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const todayISO = () => iso(new Date());

export type PeriodKey = 'this_month' | 'last_month' | 'this_quarter' | 'this_fy' | 'last_fy' | 'custom';

export function periodRange(key: PeriodKey): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const fyStart = m >= 3 ? y : y - 1;
  switch (key) {
    case 'last_month': return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
    case 'this_quarter': { const q = Math.floor(m / 3) * 3; return { from: iso(new Date(y, q, 1)), to: todayISO() }; }
    case 'this_fy': return { from: iso(new Date(fyStart, 3, 1)), to: todayISO() };
    case 'last_fy': return { from: iso(new Date(fyStart - 1, 3, 1)), to: iso(new Date(fyStart, 2, 31)) };
    default: return { from: iso(new Date(y, m, 1)), to: todayISO() };
  }
}

const dateInput = 'h-9 rounded-control border border-line-strong bg-solid/90 px-2.5 text-[13px] tabular focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none';

/** Period presets plus explicit from/to. `asOf` mode shows a single "as at" date. */
export function PeriodPicker({ value, onChange, asOf }: { value: { key: PeriodKey; from: string; to: string }; onChange: (v: { key: PeriodKey; from: string; to: string }) => void; asOf?: boolean }) {
  if (asOf) {
    return (
      <label className="flex items-center gap-2 text-[13px] text-ink-3">
        As at
        <input type="date" aria-label="As at date" className={dateInput} value={value.to} max={todayISO()} onChange={(e) => e.target.value && onChange({ ...value, key: 'custom', to: e.target.value })} />
      </label>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select aria-label="Period" className="w-40" value={value.key} onChange={(e) => { const k = e.target.value as PeriodKey; onChange(k === 'custom' ? { ...value, key: k } : { key: k, ...periodRange(k) }); }}>
        <option value="this_month">This month</option>
        <option value="last_month">Last month</option>
        <option value="this_quarter">This quarter</option>
        <option value="this_fy">This financial year</option>
        <option value="last_fy">Last financial year</option>
        <option value="custom">Custom dates</option>
      </Select>
      <input type="date" aria-label="From" className={dateInput} value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, key: 'custom', from: e.target.value })} />
      <span className="text-ink-3">–</span>
      <input type="date" aria-label="To" className={dateInput} value={value.to} min={value.from} onChange={(e) => e.target.value && onChange({ ...value, key: 'custom', to: e.target.value })} />
    </div>
  );
}

// ---------------------------------------------------------------- amounts

/** Money cell: tabular, right aligned; negatives in brackets and rose. */
export function Amt({ v, strong, muted, blankZero, className }: { v: number | null | undefined; strong?: boolean; muted?: boolean; blankZero?: boolean; className?: string }) {
  if (v == null || (blankZero && v === 0)) return <span className={cn('text-ink-3', className)}>{blankZero ? '' : '—'}</span>;
  const neg = v < 0;
  return (
    <span className={cn('tabular whitespace-nowrap', strong && 'font-semibold text-ink', muted && 'text-ink-3', neg && 'text-danger', className)}>
      {neg ? `(${money(-v)})` : money(v)}
    </span>
  );
}

/** Exact integer sum (paise) via BigInt so no float drift on large books. */
export function sumMinor(values: (number | null | undefined)[]): number {
  return Number(values.reduce<bigint>((a, v) => a + BigInt(v ?? 0), 0n));
}

// ---------------------------------------------------------------- export & print

export function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  // Guard against spreadsheet formula injection; amounts are written as plain rupee decimals.
  const cell = (v: string | number | null | undefined) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blob = new Blob([`\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Rupees as a plain decimal string for CSV (exact, from paise). */
export const rupees = (minor: number) => {
  const neg = minor < 0;
  const s = String(Math.abs(minor)).padStart(3, '0');
  return `${neg ? '-' : ''}${s.slice(0, -2)}.${s.slice(-2)}`;
};

/** Export + print actions. `children` takes a server-side export button (e.g. ExportButton). */
export function ExportBar({ onCsv, canExport, children }: { onCsv?: () => void; canExport?: boolean; children?: ReactNode }) {
  return (
    <div className="no-print flex gap-2">
      {children}
      {onCsv && canExport && <Button size="sm" icon={<Download className="size-3.5" />} onClick={onCsv}>CSV</Button>}
      <Button size="sm" icon={<Printer className="size-3.5" />} onClick={() => window.print()}>Print</Button>
    </div>
  );
}

/** Section heading row inside a statement table. */
export function SectionRow({ label, cols = 2 }: { label: ReactNode; cols?: number }) {
  return (
    <tr>
      <td colSpan={cols} className="border-b border-line bg-sunken/50 px-4 pt-4 pb-1.5 text-2xs font-semibold tracking-[0.06em] text-ink-3 uppercase">{label}</td>
    </tr>
  );
}

export function TotalRow({ label, value, double, tone, cols = 2 }: { label: ReactNode; value: number; double?: boolean; tone?: 'brand' | 'positive' | 'danger'; cols?: number }) {
  return (
    <tr className={cn(tone === 'brand' && 'bg-brand-soft/40', tone === 'positive' && 'bg-positive-soft/50', tone === 'danger' && 'bg-danger-soft/50')}>
      <td colSpan={cols - 1} className={cn('h-10 px-4 font-semibold', double ? 'border-b-4 border-double border-ink/30' : 'border-b border-line')}>{label}</td>
      <td className={cn('h-10 px-4 text-right', double ? 'border-t border-b-4 border-double border-t-ink/40 border-b-ink/30' : 'border-t border-b border-t-ink/20 border-b-line')}><Amt v={value} strong /></td>
    </tr>
  );
}

export function BalancedSeal({ balanced, label, diff }: { balanced: boolean; label: string; diff?: number }) {
  return (
    <div className={cn('inline-flex items-center gap-2 rounded-full px-3 py-1 text-[12.5px] font-semibold', balanced ? 'bg-positive-soft text-positive' : 'bg-danger-soft text-danger')}>
      <span className={cn('size-2 rounded-full', balanced ? 'bg-positive' : 'bg-danger pulse-alert')} />
      {balanced ? label : `Out of balance${diff ? ` by ${money(Math.abs(diff))}` : ''}`}
    </div>
  );
}
