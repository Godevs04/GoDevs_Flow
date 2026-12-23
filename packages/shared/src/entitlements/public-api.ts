/** The API for other systems, described once: the server checks against it and the developer page shows it. */
import { TRIGGERS, TRIGGER_KEYS, type TriggerKey } from '../customization';

export const PUBLIC_API_PATH = '/api/public/v1';

/** What a key may do. `permission` is what its creator must have too: a key never has more rights than that person. */
export const API_SCOPES = {
  'customers:read': { label: 'Read customers', permission: 'crm.customer.view' },
  'customers:write': { label: 'Add customers', permission: 'crm.customer.create' },
  'items:read': { label: 'Read items and prices', permission: 'catalog.product.view' },
  'stock:read': { label: 'Read stock', permission: 'inventory.stock.view' },
  'invoices:read': { label: 'Read bills and credit notes', permission: 'pos.sale.view' },
  'payments:read': { label: 'Read customer payments', permission: 'crm.receipt.view' },
} as const;
export type ApiScope = keyof typeof API_SCOPES;
export const API_SCOPE_IDS = Object.keys(API_SCOPES) as ApiScope[];

/** Lists take `limit` (at most 100) and `after` (the last id received), and return `nextAfter`. */
export const API_ENDPOINTS: readonly { method: 'GET' | 'POST'; path: string; scope: ApiScope; summary: string; query?: string }[] = [
  { method: 'GET', path: '/customers', scope: 'customers:read', summary: 'List customers', query: 'updatedSince, phone' },
  { method: 'GET', path: '/customers/:id', scope: 'customers:read', summary: 'One customer' },
  { method: 'POST', path: '/customers', scope: 'customers:write', summary: 'Add a customer. The phone number is required, so that a repeated request cannot add the same one twice' },
  { method: 'GET', path: '/items', scope: 'items:read', summary: 'List items with selling prices. Costs are never included', query: 'updatedSince, sku, barcode' },
  { method: 'GET', path: '/stock', scope: 'stock:read', summary: 'Quantity on hand by item and stock location', query: 'itemId' },
  { method: 'GET', path: '/invoices', scope: 'invoices:read', summary: 'List bills and credit notes', query: 'updatedSince, customerId' },
  { method: 'GET', path: '/invoices/:id', scope: 'invoices:read', summary: 'One bill with its lines' },
  { method: 'GET', path: '/payments', scope: 'payments:read', summary: 'List payments received from customers', query: 'updatedSince, customerId' },
];

export const WEBHOOK_EVENTS = TRIGGER_KEYS;
export type WebhookEvent = TriggerKey;
export const webhookEventLabel = (e: WebhookEvent) => TRIGGERS[e].label;
/** Tries of one message, with the wait before each. After the last one it is given up and can be sent again by hand. */
export const WEBHOOK_WAITS_MINUTES = [0, 1, 5, 30, 120, 360, 720] as const;
/** Messages given up in a row before an address is switched off. */
export const WEBHOOK_MAX_FAILURES = 5;
export const API_LOG_DAYS = 30;
