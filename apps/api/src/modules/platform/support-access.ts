import type { Request } from 'express';
import { db, inTransaction } from '../../db/client';
import { clientIp } from '../../lib/audit';
import { AppError } from '../../lib/errors';
import { runWithTenant } from '../../lib/tenant-context';

/**
 * Time-limited, read-only support access. A tenant owner grants TeamGoDevs access for up to 72
 * hours; while the grant is active platform users can list a fixed set of the tenant's records
 * through the platform console. Every read runs as that tenant (row-level security confines it to the
 * tenant's rows) and is written to the tenant's own audit log. There is no cross-tenant read here.
 */
export const MAX_SUPPORT_HOURS = 72;

/** The tenant's active grant, if any. Must run inside the tenant's context. */
export function activeGrant(now = new Date()) {
  return db().supportGrant.findFirst({ where: { revokedAt: null, startsAt: { lte: now }, expiresAt: { gt: now } }, orderBy: { expiresAt: 'desc' } });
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
  load: (q: string | undefined, skip: number, take: number) => Promise<{ rows: Row[]; total: number }>;
}

const like = (q: string) => ({ contains: q, mode: 'insensitive' as const });

/**
 * Business records belong to modules whose tables are defined in their own schema files. They are read
 * through the Prisma delegate by name, so this file does not depend on every business module's types;
 * when a module's table is not in this build the resource reports that clearly instead of failing.
 */
interface ReadDelegate {
  findMany(args: Record<string, unknown>): Promise<Record<string, unknown>[]>;
  count(args: Record<string, unknown>): Promise<number>;
}
function delegate(model: string): ReadDelegate {
  const d = (db() as unknown as Record<string, ReadDelegate | undefined>)[model];
  if (!d || typeof d.findMany !== 'function') throw new AppError('INVALID_STATE', 'This record type is not available in this build');
  return d;
}

async function listOf(model: string, where: Record<string, unknown>, orderBy: Record<string, unknown>, skip: number, take: number, select?: Record<string, unknown>) {
  const d = delegate(model);
  const [items, total] = await Promise.all([d.findMany({ where, orderBy, skip, take, ...(select ? { select } : {}) }), d.count({ where })]);
  return { items, total };
}

const str = (v: unknown) => (v === null || v === undefined ? undefined : String(v as string));
const num = (v: unknown) => (typeof v === 'number' ? v : v === null || v === undefined ? undefined : Number(v));
const when = (v: unknown) => (v instanceof Date ? v : undefined);

export const SUPPORT_RESOURCES: Record<string, ResourceDef> = {
  products: {
    label: 'Products',
    columns: [{ key: 'name', label: 'Name' }, { key: 'sku', label: 'SKU' }, { key: 'unit', label: 'Unit' }, { key: 'salePriceMinor', label: 'Sale price', kind: 'money' }, { key: 'status', label: 'Status' }],
    async load(q, skip, take) {
      const where = q ? { OR: [{ name: like(q) }, { sku: like(q) }, { barcode: q }] } : {};
      const { items, total } = await listOf('product', where, { name: 'asc' }, skip, take);
      return { rows: items.map((p) => ({ id: str(p.id), name: str(p.name), sku: str(p.sku), unit: str(p.unit), salePriceMinor: num(p.salePriceMinor), status: str(p.status) })), total };
    },
  },
  customers: {
    label: 'Customers',
    columns: [{ key: 'name', label: 'Name' }, { key: 'phone', label: 'Phone' }, { key: 'gstin', label: 'GSTIN' }, { key: 'balanceMinor', label: 'Balance', kind: 'money' }],
    async load(q, skip, take) {
      const where = q ? { OR: [{ name: like(q) }, { phone: like(q) }] } : {};
      const { items, total } = await listOf('customer', where, { name: 'asc' }, skip, take);
      return { rows: items.map((c) => ({ id: str(c.id), name: str(c.name), phone: str(c.phone), gstin: str(c.gstin), balanceMinor: num(c.balanceMinor) ?? 0 })), total };
    },
  },
  suppliers: {
    label: 'Suppliers',
    columns: [{ key: 'name', label: 'Name' }, { key: 'phone', label: 'Phone' }, { key: 'gstin', label: 'GSTIN' }],
    async load(q, skip, take) {
      const where = q ? { name: like(q) } : {};
      const { items, total } = await listOf('supplier', where, { name: 'asc' }, skip, take);
      return { rows: items.map((s) => ({ id: str(s.id), name: str(s.name), phone: str(s.phone), gstin: str(s.gstin) })), total };
    },
  },
  sales: {
    label: 'Sales invoices',
    columns: [{ key: 'number', label: 'Number' }, { key: 'date', label: 'Date', kind: 'date' }, { key: 'customer', label: 'Customer' }, { key: 'totalMinor', label: 'Total', kind: 'money' }, { key: 'status', label: 'Status' }],
    async load(q, skip, take) {
      const where = q ? { OR: [{ number: like(q) }, { customerName: like(q) }] } : {};
      const { items, total } = await listOf('salesInvoice', where, { id: 'desc' }, skip, take);
      return { rows: items.map((s) => ({ id: str(s.id), number: str(s.number), date: when(s.date), customer: str(s.customerName) ?? 'Walk-in', totalMinor: num(s.totalMinor), status: s.kind === 'credit_note' ? 'credit note' : str(s.status) })), total };
    },
  },
  purchases: {
    label: 'Goods receipts',
    columns: [{ key: 'number', label: 'Number' }, { key: 'date', label: 'Date', kind: 'date' }, { key: 'supplier', label: 'Supplier' }, { key: 'totalMinor', label: 'Total', kind: 'money' }],
    async load(q, skip, take) {
      const where = q ? { OR: [{ number: like(q) }, { supplierName: like(q) }] } : {};
      const { items, total } = await listOf('purchaseReceipt', where, { id: 'desc' }, skip, take);
      return { rows: items.map((p) => ({ id: str(p.id), number: str(p.number), date: when(p.date), supplier: str(p.supplierName), totalMinor: num(p.totalMinor) })), total };
    },
  },
  stock: {
    label: 'Stock balances',
    columns: [{ key: 'product', label: 'Product' }, { key: 'sku', label: 'SKU' }, { key: 'qtyMilli', label: 'Quantity', kind: 'qty' }],
    async load(q, skip, take) {
      const where = q ? { product: { OR: [{ name: like(q) }, { sku: like(q) }] } } : {};
      const { items, total } = await listOf('stockBalance', where, { id: 'asc' }, skip, take, { id: true, qtyMilli: true, product: { select: { name: true, sku: true } } });
      return {
        rows: items.map((b) => {
          const p = (b.product ?? {}) as { name?: string; sku?: string };
          return { id: str(b.id), product: p.name, sku: p.sku, qtyMilli: num(b.qtyMilli) };
        }),
        total,
      };
    },
  },
  expenses: {
    label: 'Expenses',
    columns: [{ key: 'number', label: 'Number' }, { key: 'date', label: 'Date', kind: 'date' }, { key: 'payee', label: 'Payee' }, { key: 'amountMinor', label: 'Amount', kind: 'money' }, { key: 'status', label: 'Status' }],
    async load(q, skip, take) {
      const where = q ? { OR: [{ number: like(q) }, { payee: like(q) }] } : {};
      const { items, total } = await listOf('expense', where, { id: 'desc' }, skip, take);
      return { rows: items.map((e) => ({ id: str(e.id), number: str(e.number), date: when(e.date), payee: str(e.payee), amountMinor: num(e.amountMinor), status: str(e.status) })), total };
    },
  },
  users: {
    label: 'Users',
    columns: [{ key: 'name', label: 'Name' }, { key: 'email', label: 'Email' }, { key: 'status', label: 'Status' }, { key: 'lastLoginAt', label: 'Last sign-in', kind: 'date' }],
    async load(q, skip, take) {
      const where = q ? { OR: [{ name: like(q) }, { email: like(q) }] } : {};
      const [items, total] = await Promise.all([
        db().user.findMany({ where, select: { id: true, name: true, email: true, status: true, lastLoginAt: true }, orderBy: { name: 'asc' }, skip, take }),
        db().user.count({ where }),
      ]);
      return { rows: items.map((u) => ({ id: u.id, name: u.name, email: u.email, status: u.status, lastLoginAt: u.lastLoginAt })), total };
    },
  },
  audit: {
    label: 'Audit log',
    columns: [{ key: 'at', label: 'When', kind: 'date' }, { key: 'actorName', label: 'Who' }, { key: 'action', label: 'Action' }, { key: 'summary', label: 'Summary' }],
    async load(q, skip, take) {
      const where = q ? { OR: [{ summary: like(q) }, { action: like(q) }] } : {};
      const [items, total] = await Promise.all([
        db().auditLog.findMany({ where, select: { id: true, at: true, actorName: true, action: true, summary: true }, orderBy: { id: 'desc' }, skip, take }),
        db().auditLog.count({ where }),
      ]);
      return { rows: items, total };
    },
  },
};

/**
 * Reads one support resource for a tenant while its grant is active, records the access in the tenant's
 * audit log and counts it on the grant. The grant is re-checked inside the tenant's context.
 */
export async function readSupportResource(req: Request, organizationId: string, resource: string, q: string | undefined, pageNo: number, pageSize: number) {
  const def = SUPPORT_RESOURCES[resource]!;
  return runWithTenant({ organizationId }, async () => {
    const grant = await activeGrant();
    if (!grant) throw new AppError('FORBIDDEN', 'This tenant has not granted TeamGoDevs support access, or the grant has expired or been revoked.');
    const data = await def.load(q, (pageNo - 1) * pageSize, pageSize);
    await inTransaction(async (tx) => {
      await tx.auditLog.create({
        data: {
          actorType: 'platform', actorId: req.platform!.userId, actorName: `${req.platform!.name} (TeamGoDevs support)`,
          action: 'support.data_viewed', entity: 'supportGrant', entityId: grant.id,
          summary: `TeamGoDevs support viewed ${def.label.toLowerCase()}${q ? ` matching "${q}"` : ''} (page ${pageNo}, ${data.rows.length} records)`,
          ip: clientIp(req), requestId: req.id as string | undefined,
        },
      });
      await tx.supportGrant.update({ where: { id: grant.id }, data: { accessCount: { increment: 1 }, lastAccessAt: new Date() } });
    });
    return { ...data, grant: { id: grant.id, expiresAt: grant.expiresAt } };
  });
}
