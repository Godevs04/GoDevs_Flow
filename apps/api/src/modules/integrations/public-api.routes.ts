/**
 * The API for other systems (/api/public/v1). A key takes the place of a session. It is separate from /api/v1, which the
 * web and phone apps use: neither accepts the other's credentials.
 *
 * Every answer is built field by field, so that a new column never becomes public by itself.
 */
import { createHash } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { pino } from 'pino';
import { z } from 'zod';
import { API_SCOPES, type ApiScope } from '@godevsflow/shared/entitlements';
import { evaluate } from '@godevsflow/shared/permissions';
import { config } from '../../config';
import { db, Prisma, rawQuery } from '../../db/client';
import { noteSignal, planRequired, usagePeriod } from '../../lib/entitlements';
import { AppError, notFound } from '../../lib/errors';
import { idParam, parse } from '../../lib/http';
import { branchIdsFor } from '../../lib/list';
import { outsideContext, runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { uuid } from '../../lib/z';
import { loadTenantAuth } from '../../middleware/auth';
import { apiLimiter, limiterHandler, limiterStore } from '../../middleware/security';
import { createCustomer, customerSchema, phoneSchema } from '../crm/customers';

const logger = pino({ name: 'public-api', level: config.isTest ? 'silent' : config.LOG_LEVEL });
export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');
const KEY = /^gdf_live_[\w-]{43}$/;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      apiKey?: { id: string; scopes: string[] };
    }
  }
}

/** Counts the request against the month before it is answered. False when the month is used up. */
async function countRequest(organizationId: string, limit: number | null) {
  if (limit === 0) return false;
  const rows = await rawQuery(Prisma.sql`
    INSERT INTO usage_counters ("organizationId", meter, period, quantity, "updatedAt") VALUES (${organizationId}::uuid, 'api.calls', ${usagePeriod()}, 1, now())
    ON CONFLICT ("organizationId", meter, period) DO UPDATE SET quantity = usage_counters.quantity + 1, "updatedAt" = now()
      WHERE ${limit}::bigint IS NULL OR usage_counters.quantity < ${limit}::bigint
    RETURNING 1 AS ok`);
  return rows.length > 0;
}

/** The route's own path, so that ids never reach the log. */
const routeOf = (req: Request) => (req.route as { path?: string } | undefined)?.path ?? '(unknown)';

async function withKey(req: Request, res: Response, next: NextFunction) {
  const given = /^Bearer (\S+)$/.exec(req.get('authorization') ?? '')?.[1] ?? '';
  const refused = new AppError('UNAUTHENTICATED', 'The API key is missing, wrong, expired or revoked');
  if (!KEY.test(given)) throw refused;
  const key = await withoutTenant('public API: whose key is this', () => db().apiKey.findUnique({ where: { keyHash: hashKey(given) } }));
  const now = new Date();
  if (!key || key.revokedAt || (key.expiresAt && key.expiresAt <= now)) throw refused;
  const { organizationId } = key;
  await runWithTenant({ organizationId }, async () => {
    // The rights of the person who made the key, as they are now. Someone who left takes their keys with them.
    const auth = await loadTenantAuth(key.createdBy, organizationId).catch((e: unknown) => {
      throw e instanceof AppError && e.code === 'UNAUTHENTICATED' ? refused : e;
    });
    const started = performance.now();
    res.once('finish', () => {
      const data = { keyId: key.id, method: req.method, route: routeOf(req), status: res.statusCode, durationMs: Math.round(performance.now() - started) };
      outsideContext(() => runWithTenant({ organizationId }, () => db().apiRequest.create({ data }))).catch((err: unknown) => logger.warn({ err }, 'request not logged'));
    });
    if (!auth.entitlements.switches.includes('api.public_access')) throw planRequired('api.public_access');
    const seen = auth.branchAccess;
    const only = key.branchIds;
    req.auth = {
      ...auth,
      userName: `${auth.userName} (API key ${key.name})`,
      branchAccess: only.length ? { all: false, branchIds: seen.all ? only : only.filter((b) => seen.branchIds.includes(b)) } : seen,
    };
    req.apiKey = { id: key.id, scopes: key.scopes };
    if (!key.lastUsedAt || now.getTime() - key.lastUsedAt.getTime() > 60_000) await db().apiKey.update({ where: { id: key.id }, data: { lastUsedAt: now } });
    next();
  });
}

/** After the limit per minute, so that what that one refuses does not use up the month. */
async function withinMonth(req: Request, _res: Response, next: NextFunction) {
  const { organizationId, userId, entitlements } = req.auth!;
  if (!(await countRequest(organizationId, entitlements.limits['api.calls'] ?? null))) {
    noteSignal(userId, 'api.calls', 'limit');
    throw new AppError('RATE_LIMITED', 'All API requests of this month are used. They start again on the first.', { monthly: true });
  }
  next();
}

const allow = (scope: ApiScope) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.apiKey!.scopes.includes(scope)) throw new AppError('FORBIDDEN', `This key does not have the right "${scope}"`, { scope });
  const d = evaluate(req.auth!, API_SCOPES[scope].permission);
  if (!d.allowed) throw new AppError('FORBIDDEN', d.reason === 'MODULE_INACTIVE' ? 'This part of GoDevsFlow is not active for the business' : 'The person who made this key may not do this any more', { scope });
  next();
};

export const publicApiRouter = Router();
publicApiRouter.use(apiLimiter, withKey, rateLimit({
  store: limiterStore('key'), passOnStoreError: true, windowMs: 60_000, limit: config.PUBLIC_API_RATE_LIMIT,
  standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: (req) => (req as Request).apiKey!.id, handler: limiterHandler,
}), withinMonth);

const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50), after: uuid.optional(), updatedSince: z.coerce.date().optional() });
type ListQuery = z.infer<typeof listQuery>;
const range = (q: ListQuery) => ({ ...(q.after ? { id: { gt: q.after } } : {}), ...(q.updatedSince ? { updatedAt: { gte: q.updatedSince } } : {}) });
const inOrder = (q: ListQuery) => ({ orderBy: { id: 'asc' as const }, take: q.limit + 1 });
function send<T extends { id: string }, O>(res: Response, q: ListQuery, rows: T[], out: (x: T) => O) {
  const page = rows.slice(0, q.limit);
  res.json({ items: page.map(out), nextAfter: rows.length > q.limit ? page.at(-1)!.id : null });
}
const inBranches = (req: Request) => { const ids = branchIdsFor({ auth: req.auth, query: {} }); return ids ? { branchId: { in: ids } } : {}; };

// ---- customers ----
type Customer = Awaited<ReturnType<typeof createCustomer>>;
const customerOut = (c: Customer) => ({
  id: c.id, name: c.name, phone: c.phone, email: c.email, gstin: c.gstin, address: c.address, group: c.group,
  creditLimitMinor: c.creditLimitMinor, creditDays: c.creditDays, balanceMinor: c.balanceMinor, createdAt: c.createdAt, updatedAt: c.updatedAt,
});
publicApiRouter.get('/customers', allow('customers:read'), async (req, res) => {
  const q = parse(listQuery.extend({ phone: z.string().trim().max(20).optional() }), req.query);
  send(res, q, await db().customer.findMany({ where: { archivedAt: null, ...range(q), ...(q.phone ? { phone: q.phone } : {}) }, ...inOrder(q) }), customerOut);
});
publicApiRouter.get('/customers/:id', allow('customers:read'), async (req, res) => {
  const c = await db().customer.findUnique({ where: { id: idParam(req, 'id', 'Customer') } });
  if (!c) throw notFound('Customer');
  res.json(customerOut(c));
});
/** Credit terms and price group decide about money, so a connected system cannot set them. */
const newCustomer = customerSchema.pick({ name: true, email: true, gstin: true, address: true, group: true, notes: true })
  // The business's own fields are checked by `createCustomer`.
  .extend({ phone: phoneSchema, custom: z.record(z.string(), z.unknown()).optional() }).strict();
publicApiRouter.post('/customers', allow('customers:write'), async (req, res) => {
  const { custom: _, ...input } = parse(newCustomer, req.body);
  const c = await createCustomer(req, { ...input, priceTier: 'retail', creditLimitMinor: 0, creditDays: 0 });
  res.status(201).json(customerOut(c));
});

// ---- items and stock ----
publicApiRouter.get('/items', allow('items:read'), async (req, res) => {
  const q = parse(listQuery.extend({ sku: z.string().trim().max(60).optional(), barcode: z.string().trim().max(60).optional() }), req.query);
  const rows = await db().product.findMany({ where: { ...range(q), ...(q.sku ? { sku: q.sku } : {}), ...(q.barcode ? { barcode: q.barcode } : {}) }, include: { category: { select: { name: true } } }, ...inOrder(q) });
  send(res, q, rows, (p) => ({
    id: p.id, name: p.name, sku: p.sku, barcode: p.barcode, category: p.category?.name ?? null, brand: p.brand, unit: p.unit, hsn: p.hsn, taxRate: p.taxRate, priceIncludesTax: p.priceIncludesTax,
    salePriceMinor: p.salePriceMinor, mrpMinor: p.mrpMinor, trackInventory: p.trackInventory, status: p.status, createdAt: p.createdAt, updatedAt: p.updatedAt,
  }));
});
publicApiRouter.get('/stock', allow('stock:read'), async (req, res) => {
  const q = parse(z.object({ limit: listQuery.shape.limit, after: uuid.optional(), itemId: uuid.optional() }), req.query);
  const ids = branchIdsFor({ auth: req.auth, query: {} });
  // Paged by item: all locations of an item come together.
  const items = await db().product.findMany({ where: { trackInventory: true, ...(q.after ? { id: { gt: q.after } } : {}), ...(q.itemId ? { AND: { id: q.itemId } } : {}) }, select: { id: true, sku: true, name: true, unit: true }, ...inOrder(q) });
  const page = items.slice(0, q.limit);
  const balances = await db().stockBalance.findMany({ where: { productId: { in: page.map((p) => p.id) }, warehouse: { ...(ids ? { branchId: { in: ids } } : {}) } }, include: { warehouse: { select: { id: true, name: true } } } });
  const by = new Map<string, Map<string, { locationId: string; location: string; qtyMilli: number }>>();
  for (const b of balances) {
    const at = by.get(b.productId) ?? new Map();
    const x = at.get(b.warehouse.id) ?? { locationId: b.warehouse.id, location: b.warehouse.name, qtyMilli: 0 };
    x.qtyMilli += Number(b.qtyMilli);
    by.set(b.productId, at.set(b.warehouse.id, x));
  }
  res.json({ items: page.map((p) => ({ itemId: p.id, sku: p.sku, name: p.name, unit: p.unit, locations: [...(by.get(p.id)?.values() ?? [])] })), nextAfter: items.length > q.limit ? page.at(-1)!.id : null });
});

// ---- bills and payments ----
type Invoice = NonNullable<Awaited<ReturnType<typeof oneInvoice>>>;
const oneInvoice = (req: Request, id: string) => db().salesInvoice.findFirst({ where: { id, ...inBranches(req) }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
const invoiceOut = (i: Omit<Invoice, 'lines'>) => ({
  id: i.id, number: i.number, kind: i.kind, date: i.date, status: i.status, branchId: i.branchId, customerId: i.customerId, customerName: i.customerName, customerGstin: i.customerGstin,
  taxableMinor: i.taxableMinor, cgstMinor: i.cgstMinor, sgstMinor: i.sgstMinor, igstMinor: i.igstMinor, cessMinor: i.cessMinor, taxMinor: i.taxMinor, discountMinor: i.discountMinor, roundOffMinor: i.roundOffMinor,
  totalMinor: i.totalMinor, paidMinor: i.paidMinor, balanceMinor: i.balanceMinor, originalInvoiceId: i.originalInvoiceId, voidedAt: i.voidedAt, createdAt: i.createdAt, updatedAt: i.updatedAt,
});
const byCustomer = listQuery.extend({ customerId: uuid.optional() });
publicApiRouter.get('/invoices', allow('invoices:read'), async (req, res) => {
  const q = parse(byCustomer, req.query);
  send(res, q, await db().salesInvoice.findMany({ where: { ...inBranches(req), ...range(q), ...(q.customerId ? { customerId: q.customerId } : {}) }, ...inOrder(q) }), invoiceOut);
});
publicApiRouter.get('/invoices/:id', allow('invoices:read'), async (req, res) => {
  const i = await oneInvoice(req, idParam(req, 'id', 'Invoice'));
  if (!i) throw notFound('Invoice');
  res.json({ ...invoiceOut(i), lines: i.lines.map((l) => ({ itemId: l.productId, name: l.name, sku: l.sku, hsn: l.hsn, unit: l.unit, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, taxRate: l.taxRate, taxableMinor: l.taxableMinor, totalMinor: l.totalMinor })) });
});
publicApiRouter.get('/payments', allow('payments:read'), async (req, res) => {
  const q = parse(byCustomer, req.query);
  const rows = await db().customerReceipt.findMany({ where: { ...inBranches(req), ...range(q), ...(q.customerId ? { customerId: q.customerId } : {}) }, ...inOrder(q) });
  send(res, q, rows, (r) => ({ id: r.id, number: r.number, date: r.date, branchId: r.branchId, customerId: r.customerId, amountMinor: r.amountMinor, method: r.method, reference: r.reference, voidedAt: r.voidedAt, createdAt: r.createdAt, updatedAt: r.updatedAt }));
});
publicApiRouter.use(() => { throw new AppError('NOT_FOUND', 'There is no such address in this API'); });
