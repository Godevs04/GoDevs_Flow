import type { Request } from 'express';
import type { Types } from 'mongoose';
import { escapeRegex } from '../../lib/http';
import { runWithTenant } from '../../lib/tenant-context';
import { AuditLog, User } from '../../models';
import { Customer, Expense, Product, PurchaseReceipt, SalesInvoice, StockBalance, Supplier } from '../../models/business';
import { SupportGrant } from '../../models/platform-billing';

/**
 * Time-limited, read-only support access. A tenant owner grants TeamGoDevs access for up to 72
 * hours; while the grant is active platform users can list a fixed set of the tenant's records
 * through the platform console. Every read is written to the tenant's own audit log.
 */
export const MAX_SUPPORT_HOURS = 72;

export function activeGrant(organizationId: Types.ObjectId, now = new Date()) {
  return SupportGrant.findOne({ organizationId, revokedAt: null, startsAt: { $lte: now }, expiresAt: { $gt: now } }).sort({ expiresAt: -1 });
}

export interface SupportColumn {
  key: string;
  label: string;
  kind?: 'money' | 'date' | 'qty' | 'text';
}

type Row = Record<string, string | number | boolean | Date | null | undefined>;
interface ResourceDef {
  label: string;
  columns: SupportColumn[];
  load: (q: string | undefined, skip: number, limit: number) => Promise<{ rows: Row[]; total: number }>;
}

const rx = (q: string) => new RegExp(escapeRegex(q), 'i');

async function page<T>(query: Promise<T[]>, count: Promise<number>) {
  const [items, total] = await Promise.all([query, count]);
  return { items, total };
}

export const SUPPORT_RESOURCES: Record<string, ResourceDef> = {
  products: {
    label: 'Products',
    columns: [{ key: 'name', label: 'Name' }, { key: 'sku', label: 'SKU' }, { key: 'unit', label: 'Unit' }, { key: 'salePriceMinor', label: 'Sale price', kind: 'money' }, { key: 'status', label: 'Status' }],
    async load(q, skip, limit) {
      const f = q ? { $or: [{ name: rx(q) }, { sku: rx(q) }, { barcode: q }] } : {};
      const { items, total } = await page(Product.find(f, { name: 1, sku: 1, unit: 1, salePriceMinor: 1, status: 1 }).sort({ name: 1 }).skip(skip).limit(limit).lean(), Product.countDocuments(f));
      return { rows: items.map((p) => ({ _id: String(p._id), name: p.name, sku: p.sku, unit: p.unit, salePriceMinor: p.salePriceMinor, status: (p as { status?: string }).status })), total };
    },
  },
  customers: {
    label: 'Customers',
    columns: [{ key: 'name', label: 'Name' }, { key: 'phone', label: 'Phone' }, { key: 'gstin', label: 'GSTIN' }, { key: 'balanceMinor', label: 'Balance', kind: 'money' }],
    async load(q, skip, limit) {
      const f = q ? { $or: [{ name: rx(q) }, { phone: rx(q) }] } : {};
      const { items, total } = await page(Customer.find(f).sort({ name: 1 }).skip(skip).limit(limit).lean(), Customer.countDocuments(f));
      return { rows: items.map((c) => ({ _id: String(c._id), name: c.name, phone: c.phone, gstin: c.gstin, balanceMinor: (c as { balanceMinor?: number }).balanceMinor ?? 0 })), total };
    },
  },
  suppliers: {
    label: 'Suppliers',
    columns: [{ key: 'name', label: 'Name' }, { key: 'phone', label: 'Phone' }, { key: 'gstin', label: 'GSTIN' }],
    async load(q, skip, limit) {
      const f = q ? { name: rx(q) } : {};
      const { items, total } = await page(Supplier.find(f, { name: 1, phone: 1, gstin: 1 }).sort({ name: 1 }).skip(skip).limit(limit).lean(), Supplier.countDocuments(f));
      return { rows: items.map((s) => ({ _id: String(s._id), name: s.name, phone: s.phone, gstin: s.gstin })), total };
    },
  },
  sales: {
    label: 'Sales invoices',
    columns: [{ key: 'number', label: 'Number' }, { key: 'date', label: 'Date', kind: 'date' }, { key: 'customer', label: 'Customer' }, { key: 'totalMinor', label: 'Total', kind: 'money' }, { key: 'status', label: 'Status' }],
    async load(q, skip, limit) {
      const f = q ? { $or: [{ number: rx(q) }, { 'customer.name': rx(q) }] } : {};
      const { items, total } = await page(SalesInvoice.find(f, { number: 1, date: 1, customer: 1, totalMinor: 1, status: 1, kind: 1 }).sort({ _id: -1 }).skip(skip).limit(limit).lean(), SalesInvoice.countDocuments(f));
      return { rows: items.map((s) => ({ _id: String(s._id), number: s.number, date: s.date, customer: s.customer?.name ?? 'Walk-in', totalMinor: s.totalMinor, status: s.kind === 'credit_note' ? 'credit note' : s.status })), total };
    },
  },
  purchases: {
    label: 'Goods receipts',
    columns: [{ key: 'number', label: 'Number' }, { key: 'date', label: 'Date', kind: 'date' }, { key: 'supplier', label: 'Supplier' }, { key: 'totalMinor', label: 'Total', kind: 'money' }],
    async load(q, skip, limit) {
      const f = q ? { $or: [{ number: rx(q) }, { 'supplier.name': rx(q) }] } : {};
      const { items, total } = await page(PurchaseReceipt.find(f, { number: 1, date: 1, supplier: 1, totalMinor: 1 }).sort({ _id: -1 }).skip(skip).limit(limit).lean(), PurchaseReceipt.countDocuments(f));
      return { rows: items.map((p) => ({ _id: String(p._id), number: p.number, date: p.date, supplier: p.supplier?.name, totalMinor: p.totalMinor })), total };
    },
  },
  stock: {
    label: 'Stock balances',
    columns: [{ key: 'product', label: 'Product' }, { key: 'sku', label: 'SKU' }, { key: 'qtyMilli', label: 'Quantity', kind: 'qty' }],
    async load(q, skip, limit) {
      const productFilter = q ? { $or: [{ name: rx(q) }, { sku: rx(q) }] } : null;
      const ids = productFilter ? (await Product.find(productFilter, { _id: 1 }).limit(500).lean()).map((p) => p._id) : null;
      const f = ids ? { productId: { $in: ids } } : {};
      const { items, total } = await page(StockBalance.find(f).sort({ _id: 1 }).skip(skip).limit(limit).lean(), StockBalance.countDocuments(f));
      const products = await Product.find({ _id: { $in: items.map((b) => b.productId) } }, { name: 1, sku: 1 }).lean();
      const by = new Map(products.map((p) => [String(p._id), p]));
      return { rows: items.map((b) => ({ _id: String(b._id), product: by.get(String(b.productId))?.name, sku: by.get(String(b.productId))?.sku, qtyMilli: b.qtyMilli })), total };
    },
  },
  expenses: {
    label: 'Expenses',
    columns: [{ key: 'number', label: 'Number' }, { key: 'date', label: 'Date', kind: 'date' }, { key: 'payee', label: 'Payee' }, { key: 'amountMinor', label: 'Amount', kind: 'money' }, { key: 'status', label: 'Status' }],
    async load(q, skip, limit) {
      const f = q ? { $or: [{ number: rx(q) }, { payee: rx(q) }] } : {};
      const { items, total } = await page(Expense.find(f, { number: 1, date: 1, payee: 1, amountMinor: 1, status: 1 }).sort({ _id: -1 }).skip(skip).limit(limit).lean(), Expense.countDocuments(f));
      return { rows: items.map((e) => ({ _id: String(e._id), number: e.number, date: e.date, payee: e.payee, amountMinor: e.amountMinor, status: e.status })), total };
    },
  },
  users: {
    label: 'Users',
    columns: [{ key: 'name', label: 'Name' }, { key: 'email', label: 'Email' }, { key: 'status', label: 'Status' }, { key: 'lastLoginAt', label: 'Last sign-in', kind: 'date' }],
    async load(q, skip, limit) {
      const f = q ? { $or: [{ name: rx(q) }, { email: rx(q) }] } : {};
      const { items, total } = await page(User.find(f, { name: 1, email: 1, status: 1, lastLoginAt: 1 }).sort({ name: 1 }).skip(skip).limit(limit).lean(), User.countDocuments(f));
      return { rows: items.map((u) => ({ _id: String(u._id), name: u.name, email: u.email, status: u.status, lastLoginAt: u.lastLoginAt })), total };
    },
  },
  audit: {
    label: 'Audit log',
    columns: [{ key: 'at', label: 'When', kind: 'date' }, { key: 'actorName', label: 'Who' }, { key: 'action', label: 'Action' }, { key: 'summary', label: 'Summary' }],
    async load(q, skip, limit) {
      const f = q ? { $or: [{ summary: rx(q) }, { action: rx(q) }] } : {};
      const { items, total } = await page(AuditLog.find(f, { at: 1, actorName: 1, action: 1, summary: 1 }).sort({ _id: -1 }).skip(skip).limit(limit).lean(), AuditLog.countDocuments(f));
      return { rows: items.map((a) => ({ _id: String(a._id), at: a.at, actorName: a.actorName, action: a.action, summary: a.summary })), total };
    },
  },
};

/** Reads one support resource for a tenant and records the access in the tenant's audit log. */
export async function readSupportResource(req: Request, organizationId: Types.ObjectId, grantId: Types.ObjectId, resource: string, q: string | undefined, pageNo: number, pageSize: number) {
  const def = SUPPORT_RESOURCES[resource]!;
  return runWithTenant({ organizationId }, async () => {
    const data = await def.load(q, (pageNo - 1) * pageSize, pageSize);
    await AuditLog.create({
      actorType: 'platform', actorId: req.platform!.userId, actorName: `${req.platform!.name} (TeamGoDevs support)`,
      action: 'support.data_viewed', entity: 'supportGrant', entityId: String(grantId),
      summary: `TeamGoDevs support viewed ${def.label.toLowerCase()}${q ? ` matching "${q}"` : ''} (page ${pageNo}, ${data.rows.length} records)`,
      ip: req.ip, requestId: req.id as string | undefined,
    });
    return data;
  });
}
