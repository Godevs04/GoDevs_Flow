import type { Href } from 'expo-router';

const ID = '[0-9a-f-]{36}';
const DETAIL: [RegExp, (id: string) => Href][] = [
  [new RegExp(`^/app/sales/(${ID})$`), (id) => ({ pathname: '/sales/[id]', params: { id } })],
  [new RegExp(`^/app/products/(${ID})$`), (id) => ({ pathname: '/products/[id]', params: { id } })],
  [new RegExp(`^/app/purchase-orders/(${ID})$`), (id) => ({ pathname: '/purchase-orders/[id]', params: { id } })],
  [new RegExp(`^/app/purchases/(${ID})$`), (id) => ({ pathname: '/purchases/[id]', params: { id } })],
  [new RegExp(`^/app/customers/(${ID})$`), (id) => ({ pathname: '/customers/[id]', params: { id } })],
  [new RegExp(`^/app/suppliers/(${ID})$`), (id) => ({ pathname: '/suppliers/[id]', params: { id } })],
  [new RegExp(`^/app/employees/(${ID})$`), (id) => ({ pathname: '/employees/[id]', params: { id } })],
  [new RegExp(`^/app/help/(${ID})$`), (id) => ({ pathname: '/help/[id]', params: { id } })],
];
const PAGES: Record<string, Href> = {
  '/app': '/', '/app/sales': '/sales', '/app/products': '/products', '/app/stock': '/stock', '/app/purchase-orders': '/purchase-orders', '/app/purchases': '/purchases',
  '/app/customers': '/customers', '/app/suppliers': '/suppliers', '/app/expenses': '/expenses', '/app/employees': '/employees', '/app/attendance': '/attendance',
  '/app/leave': '/leave', '/app/holidays': '/holidays', '/app/reimbursements': '/claims', '/app/reports': '/reports', '/app/approvals': '/approvals', '/app/help': '/help',
  '/app/expiry': '/stock/expiring', '/app/sales-orders': '/sales-orders', '/app/price-lists': '/price-lists', '/app/dealers': '/dealers', '/app/back-orders': '/back-orders',
  '/app/settings/moving-in': '/moving-in', '/app/gst-credit': '/gst-credit',
};

/**
 * Notifications carry web addresses. This turns the known ones into app screens and returns null for the rest,
 * so an unknown or hostile link never navigates anywhere.
 */
export function mobileHref(link: string | null | undefined): Href | null {
  if (!link?.startsWith('/app')) return null;
  const [path = '', query = ''] = link.split('?');
  if (path === '/app/approvals' && /(^|&)box=tasks(&|$)/.test(query)) return { pathname: '/approvals', params: { box: 'tasks' } };
  const named = new RegExp(`(?:^|&)(?:id|list|open)=(${ID})(?:&|$)`).exec(query)?.[1];
  if (named && path === '/app/sales-orders') return { pathname: '/sales-orders/[id]', params: { id: named } };
  if (named && path === '/app/price-lists') return { pathname: '/price-lists/[id]', params: { id: named } };
  if (named && path === '/app/gst-credit') return { pathname: '/gst-credit/[id]', params: { id: named } };
  for (const [re, to] of DETAIL) {
    const id = re.exec(path)?.[1];
    if (id) return to(id);
  }
  return PAGES[path] ?? null;
}
