import type { Report } from '@/api/types';
import { date, humanize, money, qty } from '@/lib/format';

export const REPORTS = [
  { key: 'payments', label: 'Collections by day', about: 'Cash, UPI, card and bank', needs: 'pos.report.view', ranged: true },
  { key: 'item-sales', label: 'Sales by item', about: 'Quantity, revenue and margin', needs: 'pos.report.view', ranged: true },
  { key: 'cashiers', label: 'Sales by cashier', about: 'Bills and totals per person', needs: 'pos.report.view', ranged: true },
  { key: 'branches', label: 'Branch performance', about: 'Sales, tax and expenses by branch', needs: 'pos.report.view', ranged: true },
  { key: 'sales-register', label: 'Sales register', about: 'Every bill with its tax', needs: 'pos.report.view', ranged: true },
  { key: 'purchase-register', label: 'Purchase register', about: 'Every supplier bill', needs: 'purchasing.receipt.view', ranged: true },
  { key: 'stock-valuation', label: 'Stock value', about: 'What your stock is worth', needs: 'inventory.valuation.view', ranged: false },
  { key: 'receivables', label: 'Customer dues', about: 'Who owes you and for how long', needs: 'crm.customer.view', ranged: false },
] as const;

export function cell(c: Report['columns'][number], v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'number') return c.money ? money(v) : c.qty ? qty(v) : v.toLocaleString('en-IN');
  const s = String(v);
  return /^\d{4}-\d{2}-\d{2}(T|$)/.test(s) ? date(s) : c.key === 'status' || c.key === 'kind' ? humanize(s) : s;
}
