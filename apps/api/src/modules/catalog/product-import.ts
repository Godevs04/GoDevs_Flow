import { barcodeForms } from '@godevsflow/shared/billing';
/** Items from a spreadsheet. Rows with a problem are named and left out; the good ones are added. Existing items are never changed. */
import type { z } from 'zod';
import { db, inTransaction, type Prisma } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { parseCsv } from '../../lib/csv';
import { AppError } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { createAdjustment } from '../inventory/operations.service';
import { productSchema, takeCodes } from './catalog.routes';
import { itemMrpProblem } from './mrp';
import { productIn } from './product-view';

const MAX_ROWS = 5000;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Our heading, and what other billing programs call the same column. */
const COLUMNS: Record<string, string[]> = {
  name: ['name', 'item', 'item name', 'product', 'product name', 'design', 'description'], sku: ['sku', 'code', 'item code', 'product code'], barcode: ['barcode', 'ean', 'upc'],
  category: ['category', 'department', 'group'], brand: ['brand', 'company', 'make'], unit: ['unit', 'uom', 'units'], hsn: ['hsn', 'hsn code', 'hsn sac'], gst: ['gst', 'gst rate', 'tax', 'tax rate', 'gst percent'],
  price: ['price', 'sale price', 'selling price', 'rate'], mrp: ['mrp'], cost: ['cost', 'purchase price', 'cost price', 'buying price'], reorder: ['reorder level', 'minimum stock', 'min stock'], reorderQty: ['reorder quantity', 'reorder qty'],
  stock: ['opening stock', 'stock', 'quantity', 'qty'], tracking: ['track by', 'tracking'], plu: ['plu', 'plu code', 'scale code'], warranty: ['warranty months', 'warranty'],
};

interface Item { line: number; data: z.infer<typeof productSchema>; category?: string; stockMilli?: number }
export interface Problem { line: number; name: string; problem: string }
export interface Sheet { items: Item[]; categories: string[]; report: { rows: number; ready: number; newCategories: string[]; withStock: number; problems: Problem[] } }

/** Exact, from text: "1,299.50" becomes 129950 with 2 places. */
function decimal(text: string, places: number, label: string): number {
  const s = text.replace(/[₹,\s%]/g, '');
  if (!new RegExp(`^\\d{1,9}(\\.\\d{0,${places}})?$`).test(s)) throw new Error(`${label} "${text}" is not a number we can read`);
  const [a, b = ''] = s.split('.');
  return Number(a + b.padEnd(places, '0'));
}

export async function readProductSheet(csv: string, o: { stock: boolean; categories: boolean; warehouse: boolean }): Promise<Sheet> {
  const [head, ...rows] = parseCsv(csv);
  const at = new Map<string, number>();
  (head ?? []).forEach((h, i) => { const k = Object.entries(COLUMNS).find(([, names]) => names.includes(norm(h)))?.[0]; if (k && !at.has(k)) at.set(k, i); });
  if (!at.has('name')) throw new AppError('VALIDATION_FAILED', 'The first row must have headings, with one called "Name"', { fields: { csv: 'No Name column' } });
  const filled = rows.map((r, i) => ({ r, line: i + 2 })).filter(({ r }) => r.length);
  if (filled.length > MAX_ROWS) throw new AppError('VALIDATION_FAILED', `Send at most ${MAX_ROWS.toLocaleString('en-IN')} items in one file`, { fields: { csv: 'Too many rows' } });

  const [cats, existing, packs] = await Promise.all([
    db().category.findMany({ where: { archivedAt: null }, select: { name: true } }),
    db().product.findMany({ select: { name: true, sku: true, barcode: true, pluCode: true } }),
    db().productUnit.findMany({ where: { barcode: { not: null } }, select: { barcode: true } }),
  ]);
  const known = new Set(cats.map((c) => c.name.toLowerCase()));
  const used = { sku: new Set(existing.map((p) => p.sku.toUpperCase())), barcode: new Set([...existing, ...packs].map((p) => p.barcode)), plu: new Set(existing.map((p) => p.pluCode)), name: new Set(existing.map((p) => p.name.trim().toLowerCase())) };
  const items: Item[] = [];
  const problems: Problem[] = [];
  const fresh = new Map<string, string>();
  for (const { r, line } of filled) {
    const get = (k: string) => (at.has(k) ? (r[at.get(k)!] ?? '').trim() : '');
    const name = get('name');
    try {
      if (!name) throw new Error('The name is missing');
      const sku = get('sku').toUpperCase() || undefined;
      const barcode = get('barcode') || undefined;
      if (barcode && /^\d(\.\d+)?e\+\d+$/i.test(barcode)) throw new Error('The spreadsheet shortened this barcode. Format the column as text and save again');
      const plu = get('plu') || undefined;
      if (sku && used.sku.has(sku)) throw new Error(`Code ${sku} is already in your list`);
      if (barcode && barcodeForms(barcode).some((c) => used.barcode.has(c))) throw new Error(`Barcode ${barcode} is already in your list`);
      if (plu && used.plu.has(plu)) throw new Error(`PLU ${plu} is already in your list`);
      if (!sku && !barcode && used.name.has(name.toLowerCase())) throw new Error('An item with this name is already in your list');
      const track = norm(get('tracking'));
      const tracking = !track || track === 'none' ? 'none' : ['serial', 'imei', 'serial number'].includes(track) ? 'serial' : ['batch', 'expiry'].includes(track) ? 'batch' : null;
      if (!tracking) throw new Error(`"${get('tracking')}" is not a way to track stock. Use serial, batch or none`);
      if (tracking === 'serial' && plu) throw new Error('An item sold by weight cannot have serial numbers');
      const gst = get('gst') ? decimal(get('gst'), 2, 'GST') : 0;
      const money = (k: string, label: string) => (get(k) ? decimal(get(k), 2, label) : undefined);
      const months = get('warranty');
      if (months && !/^\d{1,3}$/.test(months)) throw new Error(`Warranty "${months}" must be a number of months`);
      const parsed = productSchema.safeParse({
        name, sku, barcode, brand: get('brand') || undefined, unit: get('unit') || 'pcs', hsn: get('hsn') || undefined, taxRate: gst, salePriceMinor: money('price', 'Price') ?? 0, mrpMinor: money('mrp', 'MRP'), purchasePriceMinor: money('cost', 'Cost') ?? 0,
        reorderLevelMilli: get('reorder') ? decimal(get('reorder'), 3, 'Reorder level') : 0, reorderQtyMilli: get('reorderQty') ? decimal(get('reorderQty'), 3, 'Reorder quantity') : 0,
        tracking, isWeighed: Boolean(plu), pluCode: plu, warrantyMonths: months ? Number(months) : undefined,
      });
      if (!parsed.success) throw new Error(parsed.error.issues[0]!.message);
      if (itemMrpProblem(parsed.data)) throw new Error('The price is higher than the MRP. Check that the columns are not swapped');
      const category = get('category') || undefined;
      if (category && (category.length < 2 || category.length > 80)) throw new Error('The category name must have 2 to 80 letters');
      if (category && !known.has(category.toLowerCase()) && !o.categories) throw new Error(`Category "${category}" does not exist, and your role cannot add it`);
      const stockMilli = get('stock') ? decimal(get('stock'), 3, 'Opening stock') : 0;
      if (stockMilli && !o.stock) throw new Error('Your role cannot enter opening stock. Remove that column');
      if (stockMilli && !o.warehouse) throw new Error('Choose the stock location for the opening stock');
      if (stockMilli && tracking !== 'none') throw new Error('Opening stock with serial numbers or batches is received with a supplier bill, or entered under Adjustments');
      if (category && !known.has(category.toLowerCase())) fresh.set(category.toLowerCase(), fresh.get(category.toLowerCase()) ?? category);
      if (sku) used.sku.add(sku);
      if (barcode) used.barcode.add(barcode);
      if (plu) used.plu.add(plu);
      used.name.add(name.toLowerCase());
      items.push({ line, data: parsed.data, category, stockMilli });
    } catch (e) {
      problems.push({ line, name, problem: (e as Error).message });
    }
  }
  const categories = [...fresh.values()];
  return { items, categories, report: { rows: filled.length, ready: items.length, newCategories: categories, withStock: items.filter((i) => i.stockMilli).length, problems } };
}

/** Adds everything that was ready, with its categories and opening stock, or nothing at all. */
export async function saveProductSheet(ctx: Ctx, orgId: string, sheet: Sheet, warehouseId?: string) {
  if (!sheet.items.length) return 0;
  await inTransaction(async (tx) => {
    // An archived group of the same name keeps its name reserved: bring it back rather than fail.
    if (sheet.categories.length) {
      await tx.category.updateMany({ where: { name: { in: sheet.categories, mode: 'insensitive' }, archivedAt: { not: null } }, data: { archivedAt: null } });
      await tx.category.createMany({ data: sheet.categories.map((name) => ({ name })), skipDuplicates: true });
    }
    const byName = new Map((await tx.category.findMany({ where: { archivedAt: null }, select: { id: true, name: true } })).map((c) => [c.name.toLowerCase(), c.id]));
    const rows: Prisma.ProductCreateManyInput[] = [];
    const opening: { productId: string; qtyMilli: number; unitCostMinor: number }[] = [];
    const skus = await takeCodes(orgId, 'sku', sheet.items.filter((i) => !i.data.sku).length);
    const barcodes = await takeCodes(orgId, 'barcode', sheet.items.filter((i) => !i.data.barcode && !i.data.isWeighed).length);
    for (const i of sheet.items) {
      const id = newId();
      const { attributes: _a, menu: _m, ...plain } = i.data;
      const d = productIn(plain) as unknown as Prisma.ProductCreateManyInput;
      rows.push({ ...d, id, sku: d.sku || skus.shift()!, barcode: d.barcode ?? (d.isWeighed ? undefined : barcodes.shift()), categoryId: i.category ? byName.get(i.category.toLowerCase()) : undefined });
      if (i.stockMilli) opening.push({ productId: id, qtyMilli: i.stockMilli, unitCostMinor: Number(d.purchasePriceMinor ?? 0) });
    }
    await tx.product.createMany({ data: rows });
    if (warehouseId) for (let n = 0; n < opening.length; n += 300) await createAdjustment(ctx, { warehouseId, reason: 'opening', note: 'From the imported item list', lines: opening.slice(n, n + 300) });
  }, { timeoutMs: 120_000 });
  return sheet.items.length;
}
