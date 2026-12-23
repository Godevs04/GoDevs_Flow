/** Packs of an item: a case it is bought in, a box it is sold in. The size of a pack never changes, so old bills and stock stay right. */
import { barcodeForms, needsWholeQty, wholeQtyError } from '@godevsflow/shared/billing';
import { evaluate } from '@godevsflow/shared/permissions';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, inTransaction } from '../../db/client';
import { audit, diff } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { minor, optStr } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { packMrpProblem, type PackPrice } from './mrp';
import type { ProductRow } from './product-view';

export const packsRouter = Router();

const packSchema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(40),
  sizeMilli: z.number().int().positive('Enter how many are in it').max(100_000_000),
  barcode: optStr(32),
  /** Empty: the item's price for that many. */
  salePriceMinor: minor.nullable().optional(),
  mrpMinor: minor.nullable().optional(),
  forPurchase: z.boolean().default(true),
  forSale: z.boolean().default(true),
});

/** A code may name one thing only: an item or a pack. */
export async function assertFreeBarcode(barcode: string | null | undefined, self: { productId?: string; packId?: string } = {}) {
  const by = await barcodeOwner(barcode, self);
  if (by) throw new AppError('VALIDATION_FAILED', `This barcode is already on ${by.name}`, { fields: { barcode: 'Already in use' } });
}

/** The item or pack that has this code already, archived ones included. */
export async function barcodeOwner(barcode: string | null | undefined, self: { productId?: string; packId?: string } = {}) {
  if (!barcode) return null;
  const same = { in: barcodeForms(barcode) };
  const [item, pack] = await Promise.all([
    db().product.findFirst({ where: { barcode: same, ...(self.productId ? { id: { not: self.productId } } : {}) }, select: { id: true, name: true, status: true } }),
    db().productUnit.findFirst({ where: { barcode: same, ...(self.packId ? { id: { not: self.packId } } : {}) }, select: { name: true, product: { select: { id: true, name: true, status: true } } } }),
  ]);
  return item ?? (pack && { ...pack.product, name: `${pack.product.name} (${pack.name})` });
}

function check(p: ProductRow, u: PackPrice & { forSale: boolean; forPurchase: boolean }) {
  if (!u.forSale && !u.forPurchase) throw new AppError('VALIDATION_FAILED', 'Say whether it is bought, sold, or both', { fields: { forSale: 'Choose at least one' } });
  const e = u.forSale ? packMrpProblem(p, u) : null;
  if (e) throw new AppError('VALIDATION_FAILED', `${e} Lower the price, or correct the MRP.`, { fields: { salePriceMinor: 'Above MRP' }, mrp: true });
}
/** Same rule as an item's own prices. */
function assertMayPrice(req: Request) {
  if (!evaluate(req.auth!, 'catalog.price.edit').allowed && !evaluate(req.auth!, 'catalog.product.create').allowed) throw new AppError('FORBIDDEN', 'You cannot change prices', { permission: 'catalog.price.edit' });
}
const dup = (e: unknown): never => {
  if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'This item already has a pack with that name or barcode', { fields: { name: 'Already in use' } });
  throw e;
};

packsRouter.post('/products/:id/packs', requirePermission('catalog.product.edit'), async (req, res) => {
  const productId = idParam(req, 'id', 'Product');
  const input = parse(packSchema, req.body);
  if (input.salePriceMinor != null || input.mrpMinor != null) assertMayPrice(req);
  const p = await db().product.findUnique({ where: { id: productId } });
  if (!p) throw notFound('Product');
  if (p.kind === 'service' || p.kind === 'menu_item') throw new AppError('VALIDATION_FAILED', 'Only goods have packs');
  if (input.sizeMilli === 1000) throw new AppError('VALIDATION_FAILED', `One ${p.unit} is the item itself. A pack holds more, or less, than one.`, { fields: { sizeMilli: 'Not 1' } });
  const whole = needsWholeQty(p) ? wholeQtyError(p, input.sizeMilli) : null;
  if (whole) throw new AppError('VALIDATION_FAILED', whole, { fields: { sizeMilli: 'Whole number' } });
  if ((await db().productUnit.count({ where: { productId, archivedAt: null } })) >= 10) throw new AppError('VALIDATION_FAILED', 'An item can have at most 10 packs');
  check(p, input);
  await assertFreeBarcode(input.barcode);
  const u = await inTransaction(async (tx) => {
    // A removed pack keeps its row for the bills that name it, but not its name or barcode.
    const old = await tx.productUnit.findFirst({ where: { productId, name: input.name, archivedAt: { not: null } }, select: { id: true } });
    if (old) await tx.productUnit.update({ where: { id: old.id }, data: { name: `${input.name}~${Date.now()}` } });
    return tx.productUnit.create({ data: { ...input, productId } });
  }).catch(dup);
  await audit(req, { action: 'product.pack_added', entity: 'product', entityId: productId, summary: `${p.name}: ${u.name} of ${u.sizeMilli / 1000} ${p.unit} added` });
  res.status(201).json(u);
});

packsRouter.patch('/products/:id/packs/:packId', requirePermission('catalog.product.edit'), async (req, res) => {
  const productId = idParam(req, 'id', 'Product');
  const id = idParam(req, 'packId', 'Pack');
  const input = parsePatch(packSchema.omit({ sizeMilli: true }).partial(), req.body);
  const before = await db().productUnit.findFirst({ where: { id, productId, archivedAt: null }, include: { product: true } });
  if (!before) throw notFound('Pack');
  if ((['salePriceMinor', 'mrpMinor'] as const).some((f) => input[f] !== undefined && input[f] !== before[f])) assertMayPrice(req);
  const { product, ...row } = before;
  check(product, { ...row, ...input });
  if (input.barcode && input.barcode !== before.barcode) await assertFreeBarcode(input.barcode, { packId: id });
  const u = await db().productUnit.update({ where: { id }, data: { ...input, ...('barcode' in input ? { barcode: input.barcode ?? null } : {}) } }).catch(dup);
  const changes = diff(row, u, ['name', 'barcode', 'salePriceMinor', 'mrpMinor', 'forPurchase', 'forSale']);
  if (Object.keys(changes).length) await audit(req, { action: 'product.pack_updated', entity: 'product', entityId: productId, changes, summary: `${product.name}: ${u.name} updated` });
  res.json(u);
});

/** Takes a pack out of use. Bills and receipts that name it keep what they say. */
packsRouter.delete('/products/:id/packs/:packId', requirePermission('catalog.product.edit'), async (req, res) => {
  const productId = idParam(req, 'id', 'Product');
  const id = idParam(req, 'packId', 'Pack');
  const u = await db().productUnit.findFirst({ where: { id, productId, archivedAt: null }, include: { product: { select: { name: true } } } });
  if (!u) throw notFound('Pack');
  await db().productUnit.update({ where: { id }, data: { archivedAt: new Date(), barcode: null } });
  await audit(req, { action: 'product.pack_removed', entity: 'product', entityId: productId, summary: `${u.product.name}: ${u.name} removed` });
  res.status(204).end();
});
