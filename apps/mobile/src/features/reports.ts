import { experienceFor, wordsFor } from '@godevsflow/shared/industry';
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
  { key: 'departments', label: 'Category sales', about: 'Which groups bring in the sales', needs: 'pos.report.view', ranged: true },
  { key: 'brands', label: 'Brand sales', about: 'Sales by the brand on each item', needs: 'pos.report.view', ranged: true },
  { key: 'hours', label: 'Bills by hour', about: 'When customers come', needs: 'pos.report.view', ranged: true },
  { key: 'offers', label: 'Offers given', about: 'What each offer gave away', needs: 'pos.report.view', ranged: true },
  { key: 'slow-stock', label: 'Slow stock', about: 'Not sold for 30 days or more', needs: 'inventory.stock.view', ranged: false },
  { key: 'size-gaps', label: 'Size gaps', about: 'Sizes that ran out while others are left', needs: 'inventory.stock.view', ranged: false, only: true },
  { key: 'reorder', label: 'What to reorder', about: 'Items at or below their reorder level', needs: 'inventory.stock.view', ranged: false },
  { key: 'expiring', label: 'Expiring stock', about: 'Batches that expire within 30 days', needs: 'inventory.stock.view', ranged: false, only: true },
  { key: 'warranty-ending', label: 'Warranty ending', about: 'Units you sold, with the customer to call', needs: 'electronics.warranty.view', ranged: false },
] as const;

/** The trade's own reports first; those marked `only` appear just for trades that use them. */
export function reportsFor(industry: string | undefined, can: (needs: string) => boolean) {
  const mine = experienceFor(industry)?.reports ?? [];
  const place = (k: string) => (mine.includes(k) ? mine.indexOf(k) : mine.length);
  return REPORTS.filter((r) => can(r.needs) && (!('only' in r) || mine.includes(r.key))).map((r) => ({ key: r.key, label: r.key === 'departments' ? `${wordsFor(industry).category} sales` : r.label, about: r.about })).sort((a, b) => place(a.key) - place(b.key));
}

export function cell(c: Report['columns'][number], v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'number') return c.money ? money(v) : c.qty ? qty(v) : v.toLocaleString('en-IN');
  const s = String(v);
  return /^\d{4}-\d{2}-\d{2}(T|$)/.test(s) ? date(s) : c.key === 'status' || c.key === 'kind' ? humanize(s) : s;
}
