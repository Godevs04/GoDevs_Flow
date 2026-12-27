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
  { key: 'sizes', label: 'Sizes', about: 'Which sizes sell, and what is left of them', needs: 'pos.report.view', ranged: true, only: true },
  { key: 'size-curve', label: 'Sizes by style', about: 'What sold and what is left in every size', needs: 'pos.report.view', ranged: true, only: true },
  { key: 'colours', label: 'Colours', about: 'Which colours sell, and what is left of them', needs: 'pos.report.view', ranged: true, only: true },
  { key: 'margins', label: 'Margin by item', about: 'What each item earned after its cost', needs: 'pos.report.view', also: 'catalog.price.view', ranged: true, only: true },
  { key: 'returns', label: 'Returns and exchanges', about: 'What comes back, how often and in what state', needs: 'pos.report.view', ranged: true, only: true },
  { key: 'channels', label: 'Wholesale and retail', about: 'Dealers and walk-in customers compared', needs: 'pos.report.view', ranged: true, only: true },
  { key: 'stock-ageing', label: 'Age of stock', about: 'How long the goods have been here', needs: 'inventory.stock.view', ranged: false, only: true },
  { key: 'batches', label: 'Stock by batch', about: 'Every batch with its dates, supplier and state', needs: 'inventory.stock.view', ranged: false, only: true },
  { key: 'losses', label: 'Damaged, expired and corrected', about: 'Stock written off or corrected, by reason', needs: 'inventory.stock.view', ranged: true, only: true },
  { key: 'suppliers', label: 'Suppliers compared', about: 'Delivered, refused and sent back', needs: 'purchasing.receipt.view', ranged: true, only: true },
  { key: 'buy-sell', label: 'Bought against sold', about: 'Items you buy more of than you sell', needs: 'purchasing.receipt.view', ranged: true, only: true },
  { key: 'dealer-sales', label: 'Sales by dealer', about: 'What each dealer bought, returned and earned you', needs: 'wholesale.report.view', ranged: true },
  { key: 'dealer-dues', label: 'What dealers owe', about: 'By how late it is, from the agreed credit days', needs: 'wholesale.report.view', ranged: false },
  { key: 'price-list-sales', label: 'Sales by price list', about: 'What was sold at the prices of each list', needs: 'wholesale.report.view', ranged: true },
  { key: 'dealer-items', label: 'Dealer sales by item', about: 'Which items and categories dealers buy', needs: 'wholesale.report.view', ranged: true },
  { key: 'order-fulfilment', label: 'Orders fulfilled', about: 'How much went out, and how much of it in time', needs: 'wholesale.report.view', ranged: true },
  { key: 'open-orders', label: 'Orders to deliver', about: 'Confirmed orders with goods still to go', needs: 'wholesale.report.view', ranged: false },
  { key: 'back-orders', label: 'Back orders', about: 'Items that orders wait for', needs: 'wholesale.report.view', ranged: false },
  { key: 'warranty-ending', label: 'Warranty ending', about: 'Units you sold, with the customer to call', needs: 'electronics.warranty.view', ranged: false },
] as const;

/** The trade's own reports first; those marked `only` appear just for trades that use them. */
export function reportsFor(industry: string | undefined, can: (needs: string) => boolean) {
  const mine = experienceFor(industry)?.reports ?? [];
  const place = (k: string) => (mine.includes(k) ? mine.indexOf(k) : mine.length);
  return REPORTS.filter((r) => can(r.needs) && (!('also' in r) || can(r.also)) && (!('only' in r) || mine.includes(r.key))).map((r) => ({ key: r.key, label: r.key === 'departments' ? `${wordsFor(industry).category} sales` : r.label, about: r.about })).sort((a, b) => place(a.key) - place(b.key));
}

export function cell(c: Report['columns'][number], v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'number') return c.key === 'marginPct' ? `${v.toLocaleString('en-IN')}%` : c.money ? money(v) : c.qty ? qty(v) : v.toLocaleString('en-IN');
  const s = String(v);
  return /^\d{4}-\d{2}-\d{2}(T|$)/.test(s) ? date(s) : c.key === 'status' || c.key === 'kind' ? humanize(s) : s;
}
