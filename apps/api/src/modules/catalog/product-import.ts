/**
 * Items from a spreadsheet, and back into one. Rows with a problem are named and left out; the good ones are added. Existing items
 * are never changed. In a trade that sells by size, rows of one name with a colour or size become one style with its sizes.
 */
import { barcodeForms, followsPrice, gstRule, withoutGst } from '@godevsflow/shared/billing';
import { isColourAxis, isSizeAxis, SIZE_SYSTEMS, type SizeSystem, variantCodes } from '@godevsflow/shared/industry';
import type { z } from 'zod';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { milliQty, parseCsv, rupees, toCsv, type CsvCell } from '../../lib/csv';
import { AppError, conflict } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { createAdjustment } from '../inventory/operations.service';
import { productSchema, takeCodes } from './catalog.routes';
import { itemMrpProblem } from './mrp';
import { productIn } from './product-view';

const MAX_ROWS = 5000;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Our heading, and what other billing programs call the same column. */
const COLUMNS: Record<string, string[]> = {
  name: ['name', 'item', 'item name', 'product', 'product name', 'design', 'style', 'style name', 'description'], sku: ['sku', 'code', 'item code', 'product code'], barcode: ['barcode', 'ean', 'upc'],
  category: ['category', 'department', 'group'], brand: ['brand', 'company', 'make'], unit: ['unit', 'uom', 'units'], hsn: ['hsn', 'hsn code', 'hsn sac'], gst: ['gst', 'gst rate', 'tax', 'tax rate', 'gst percent'],
  price: ['price', 'sale price', 'selling price', 'rate'], mrp: ['mrp'], cost: ['cost', 'purchase price', 'cost price', 'buying price'], reorder: ['reorder level', 'minimum stock', 'min stock'], reorderQty: ['reorder quantity', 'reorder qty'],
  colour: ['colour', 'color'], size: ['size', 'uk size', 'shoe size'], width: ['width', 'shoe width'], system: ['size system'], article: ['article number', 'article', 'article no', 'style number', 'style no'],
  stock: ['opening stock', 'stock', 'quantity', 'qty'], tracking: ['track by', 'tracking'], plu: ['plu', 'plu code', 'scale code'], warranty: ['warranty months', 'warranty'],
};

interface Item { line: number; data: z.infer<typeof productSchema>; category?: string; stockMilli?: number; /** The style this size belongs to. */ style?: string }
export interface Problem { line: number; name: string; problem: string }
export interface Sheet { items: Item[]; categories: string[]; /** Every code and barcode in use, with those of the file. */ codes: Set<string>; barcodes: Set<string | null>; report: { rows: number; ready: number; styles: number; newCategories: string[]; withStock: number; problems: Problem[] } }
/** What the trade of the business adds: sizes and colours as columns, the article number, and the usual unit. */
export interface SheetTrade { sizes: boolean; footwear: boolean; unit?: string; /** For styles of a file that does not say which one. */ sizeSystem?: SizeSystem }
const axis = (a: unknown, is: (k: string) => boolean) => Object.entries((a ?? {}) as Record<string, string>).find(([k]) => is(k))?.[1] ?? '';
/** Width has a plain heading; anything else a style differs by, such as a finish, is headed "Option: Finish". */
const OPTION = /^option:\s*(.{1,30})$/i;
const optionHead = (k: string) => (k.toLowerCase() === 'width' ? 'Width' : `Option: ${k}`);
const shoeOf = (p: { details?: unknown }) => (p.details as { footwear?: { articleNo?: string; sizeSystem?: string } } | null | undefined)?.footwear;
const furtherAxes = (a: unknown) => Object.entries((a ?? {}) as Record<string, string>).filter(([k, v]) => v && !isColourAxis(k) && !isSizeAxis(k));
/** Everything that tells one pair of a style from another. Two widths of Black 8 are two items. */
const sizeKey = (style: string, a: unknown) => JSON.stringify([style, axis(a, isColourAxis), axis(a, isSizeAxis), ...furtherAxes(a).map(([k, v]) => `${k}=${v}`).sort()].map((x) => x.trim().toLowerCase()));

/** Exact, from text: "1,299.50" becomes 129950 with 2 places. */
function decimal(text: string, places: number, label: string): number {
  const s = text.replace(/[₹,\s%]/g, '');
  if (!new RegExp(`^\\d{1,9}(\\.\\d{0,${places}})?$`).test(s)) throw new Error(`${label} "${text}" is not a number we can read`);
  const [a, b = ''] = s.split('.');
  return Number(a + b.padEnd(places, '0'));
}

export async function readProductSheet(csv: string, o: { stock: boolean; categories: boolean; warehouse: boolean; trade?: SheetTrade }): Promise<Sheet> {
  const [head, ...rows] = parseCsv(csv);
  const at = new Map<string, number>();
  (head ?? []).forEach((h, i) => { const k = Object.entries(COLUMNS).find(([, names]) => names.includes(norm(h)))?.[0]; if (k && !at.has(k)) at.set(k, i); });
  const options = (head ?? []).flatMap((h, i) => { const k = OPTION.exec(h.trim())?.[1]?.trim(); return k && !isColourAxis(k) && !isSizeAxis(k) ? [[k, i] as const] : []; });
  if (!at.has('name')) throw new AppError('VALIDATION_FAILED', 'The first row must have headings, with one called "Name"', { fields: { csv: 'No Name column' } });
  const filled = rows.map((r, i) => ({ r, line: i + 2 })).filter(({ r }) => r.length);
  if (filled.length > MAX_ROWS) throw new AppError('VALIDATION_FAILED', `Send at most ${MAX_ROWS.toLocaleString('en-IN')} items in one file`, { fields: { csv: 'Too many rows' } });

  const [cats, existing, packs] = await Promise.all([
    db().category.findMany({ where: { archivedAt: null }, select: { name: true } }),
    db().product.findMany({ select: { id: true, name: true, sku: true, barcode: true, pluCode: true, variantGroupId: true, attributes: true, details: true } }),
    db().productUnit.findMany({ where: { barcode: { not: null } }, select: { barcode: true } }),
  ]);
  const known = new Set(cats.map((c) => c.name.toLowerCase()));
  const used = { sku: new Set(existing.map((p) => p.sku.toUpperCase())), barcode: new Set([...existing, ...packs].map((p) => p.barcode)), plu: new Set(existing.map((p) => p.pluCode)), name: new Set(existing.map((p) => p.name.trim().toLowerCase())) };
  const nameOf = new Map(existing.map((p) => [p.id, p.name]));
  const styles = new Set(existing.filter((p) => p.variantGroupId === p.id).map((p) => p.name.trim().toLowerCase()));
  const sizes = new Set(existing.filter((p) => p.variantGroupId && p.variantGroupId !== p.id).map((p) => sizeKey(nameOf.get(p.variantGroupId!) ?? '', p.attributes)));
  // One style, one system: that of the style if it is there already, or else of its first row.
  const systems = new Map(existing.flatMap((p) => { const s = shoeOf(p)?.sizeSystem; return p.variantGroupId === p.id && s ? [[p.name.trim().toLowerCase(), s] as const] : []; }));
  const items: Item[] = [];
  const problems: Problem[] = [];
  const fresh = new Map<string, string>();
  for (const { r, line } of filled) {
    const get = (k: string) => (at.has(k) ? (r[at.get(k)!] ?? '').trim() : '');
    const style = get('name');
    // In the order of the name: "Runner — Black / Wide / 8".
    const attributes: Record<string, string> = o.trade?.sizes ? Object.fromEntries([['Colour', get('colour')], ['Width', get('width')], ...options.map(([k, i]) => [k, (r[i] ?? '').trim()]), ['Size', get('size')]].filter(([, v]) => v)) : {};
    const sized = Object.keys(attributes).length > 0;
    const system = get('system').toUpperCase();
    const name = sized && style ? `${style} — ${Object.values(attributes).join(' / ')}` : style;
    try {
      if (!name) throw new Error('The name is missing');
      const sku = get('sku').toUpperCase() || undefined;
      const barcode = get('barcode') || undefined;
      if (barcode && /^\d(\.\d+)?e\+\d+$/i.test(barcode)) throw new Error('The spreadsheet shortened this barcode. Format the column as text and save again');
      const plu = get('plu') || undefined;
      if (sku && used.sku.has(sku)) throw new Error(`Code ${sku} is already in your list`);
      if (barcode && barcodeForms(barcode).some((c) => used.barcode.has(c))) throw new Error(`Barcode ${barcode} is already in your list`);
      if (plu && used.plu.has(plu)) throw new Error(`PLU ${plu} is already in your list`);
      const lower = style.toLowerCase();
      if (sized) {
        if (Object.values(attributes).some((v) => v.length > 30)) throw new Error('A colour, width or size has at most 30 letters');
        if (Object.keys(attributes).length > 4) throw new Error('A style can differ by four things at most');
        if (o.trade?.footwear && system && !SIZE_SYSTEMS.includes(system as SizeSystem)) throw new Error(`"${get('system')}" is not a size system. Use ${SIZE_SYSTEMS.join(', ')}`);
        if (o.trade?.footwear && system && systems.has(lower) && systems.get(lower) !== system) throw new Error(`The sizes of ${style} are in ${systems.get(lower)}, not in ${system}`);
        if (sizes.has(sizeKey(style, attributes))) throw new Error(`${name} is already in your list`);
        if (!styles.has(lower) && used.name.has(lower)) throw new Error(`"${style}" is in your list as an item without sizes. Add a first size on its page, or use another name`);
      } else if (styles.has(lower)) throw new Error('This name is a style with sizes. Fill in the colour or the size');
      else if (!sku && !barcode && used.name.has(lower)) throw new Error('An item with this name is already in your list');
      const track = norm(get('tracking'));
      const tracking = !track || track === 'none' ? 'none' : ['serial', 'imei', 'serial number'].includes(track) ? 'serial' : ['batch', 'expiry'].includes(track) ? 'batch' : null;
      if (!tracking) throw new Error(`"${get('tracking')}" is not a way to track stock. Use serial, batch or none`);
      if (tracking === 'serial' && plu) throw new Error('An item sold by weight cannot have serial numbers');
      // "5/18": shoes and clothes, whose rate follows the price.
      const byPrice = /^5\s*%?\s*\/\s*18\s*%?$/.test(get('gst'));
      const gst = byPrice ? gstRule('by_price').rate : get('gst') ? decimal(get('gst'), 2, 'GST') : 0;
      const money = (k: string, label: string) => (get(k) ? decimal(get(k), 2, label) : undefined);
      const months = get('warranty');
      if (months && !/^\d{1,3}$/.test(months)) throw new Error(`Warranty "${months}" must be a number of months`);
      const parsed = productSchema.safeParse({
        name, sku, barcode, brand: get('brand') || undefined, unit: get('unit') || o.trade?.unit || 'pcs', hsn: get('hsn') || undefined, taxRate: gst, salePriceMinor: money('price', 'Price') ?? 0, mrpMinor: money('mrp', 'MRP'), purchasePriceMinor: money('cost', 'Cost') ?? 0,
        reorderLevelMilli: get('reorder') ? decimal(get('reorder'), 3, 'Reorder level') : 0, reorderQtyMilli: get('reorderQty') ? decimal(get('reorderQty'), 3, 'Reorder quantity') : 0,
        ...(sized ? { attributes } : {}),
        ...(byPrice || (o.trade?.footwear && (get('article') || sized)) ? { details: { ...(byPrice ? { gstByPrice: true } : {}), ...(o.trade?.footwear && (get('article') || sized) ? { footwear: { ...(get('article') ? { articleNo: get('article') } : {}), ...(sized ? { sizeSystem: (systems.get(lower) ?? (system || o.trade.sizeSystem)) as SizeSystem | undefined } : {}) } } : {}) } } : {}),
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
      const own = shoeOf(parsed.data)?.sizeSystem;
      if (sized && own) systems.set(lower, own);
      if (sized) { styles.add(lower); sizes.add(sizeKey(style, attributes)); }
      items.push({ line, data: parsed.data, category, stockMilli, style: sized ? style : undefined });
    } catch (e) {
      problems.push({ line, name, problem: (e as Error).message });
    }
  }
  const categories = [...fresh.values()];
  return { items, categories, codes: used.sku, barcodes: used.barcode, report: { rows: filled.length, ready: items.length, styles: new Set(items.flatMap((i) => (i.style ? [i.style.toLowerCase()] : []))).size, newCategories: categories, withStock: items.filter((i) => i.stockMilli).length, problems } };
}

/** A list from another GoDevsFlow shop brings codes of our own kind. The shop's numbering goes on after them, so that the next new item does not meet one. */
async function countPast(orgId: string, kind: 'sku' | 'barcode', given: (string | null | undefined)[]) {
  const no = (code: string | null | undefined) => Number((kind === 'sku' ? /^SKU-(\d{5,8})$/ : /^29(\d{10})\d$/).exec(code ?? '')?.[1] ?? 0);
  if (!given.some(no)) return;
  const now = no((await takeCodes(orgId, kind, 1))[0]);
  // A far higher number belongs to another program's numbering, which is not followed.
  const last = given.map(no).filter((n) => n < now + 100_000).reduce((a, n) => Math.max(a, n), now);
  if (last > now) await takeCodes(orgId, kind, last - now);
}

/** New codes that nothing has yet, also when the file brings codes of the same kind from another shop. */
async function freeCodes(orgId: string, kind: 'sku' | 'barcode', taken: ReadonlySet<string | null>, count: number) {
  const out: string[] = [];
  while (out.length < count) out.push(...(await takeCodes(orgId, kind, count - out.length)).filter((c) => !taken.has(c)));
  return out;
}

/** Adds everything that was ready, with its categories and opening stock, or nothing at all. */
export async function saveProductSheet(ctx: Ctx, orgId: string, sheet: Sheet, warehouseId?: string, costsWithGst?: boolean) {
  if (!sheet.items.length) return 0;
  // The cost becomes the purchase price, which is without GST, and the value of the stock.
  if (costsWithGst) for (const i of sheet.items) i.data.purchasePriceMinor = withoutGst(i.data, i.data.purchasePriceMinor ?? 0);
  await inTransaction(async (tx) => {
    // An archived group of the same name keeps its name reserved: bring it back rather than fail.
    if (sheet.categories.length) {
      await tx.category.updateMany({ where: { name: { in: sheet.categories, mode: 'insensitive' }, archivedAt: { not: null } }, data: { archivedAt: null } });
      await tx.category.createMany({ data: sheet.categories.map((name) => ({ name })), skipDuplicates: true });
    }
    const byName = new Map((await tx.category.findMany({ where: { archivedAt: null }, select: { id: true, name: true } })).map((c) => [c.name.toLowerCase(), c.id]));
    const rows: Prisma.ProductCreateManyInput[] = [];
    const opening: { productId: string; qtyMilli: number; unitCostMinor: number }[] = [];
    // The heading of each style: one that is there already, or a new one with the facts of its first row.
    const names = new Map(sheet.items.flatMap((i) => (i.style ? [[i.style.toLowerCase(), i] as const] : [])).reverse());
    const heads = new Map<string, { id: string; sku: string }>();
    if (names.size) {
      const there = await rawQuery<{ id: string; sku: string; name: string }>(Prisma.sql`SELECT id, sku, name FROM products WHERE "organizationId" = ${orgId}::uuid AND "variantGroupId" = id AND lower(trim(name)) = ANY(${[...names.keys()]}) ORDER BY id FOR UPDATE`);
      for (const h of there) heads.set(h.name.trim().toLowerCase(), h);
      const have = new Map(there.map((h) => [h.id, h.name]));
      const now = new Set((await tx.product.findMany({ where: { variantGroupId: { in: [...have.keys()] } }, select: { variantGroupId: true, attributes: true } })).map((p) => sizeKey(have.get(p.variantGroupId!)!, p.attributes)));
      if (sheet.items.some((i) => i.style && now.has(sizeKey(i.style, i.data.attributes)))) throw conflict('One of these sizes was added meanwhile. Check the file again.');
    }
    const fresh = [...names].filter(([key]) => !heads.has(key));
    await countPast(orgId, 'sku', sheet.items.map((i) => i.data.sku));
    await countPast(orgId, 'barcode', sheet.items.map((i) => i.data.barcode));
    const skus = await freeCodes(orgId, 'sku', sheet.codes, sheet.items.filter((i) => !i.data.sku && !i.style).length + fresh.length);
    const barcodes = await freeCodes(orgId, 'barcode', sheet.barcodes, sheet.items.filter((i) => !i.data.barcode && !i.data.isWeighed).length + fresh.length);
    for (const [key, i] of fresh) {
      const { attributes: _a, menu: _m, sku: _s, barcode: _b, ...facts } = i.data;
      const head = { id: newId(), sku: skus.shift()! };
      heads.set(key, head);
      sheet.codes.add(head.sku);
      rows.push({ ...(productIn(facts) as unknown as Prisma.ProductCreateManyInput), ...head, name: i.style!, barcode: barcodes.shift(), variantGroupId: head.id, categoryId: i.category ? byName.get(i.category.toLowerCase()) : undefined });
    }
    for (const i of sheet.items) {
      const id = newId();
      const { attributes, menu: _m, ...plain } = i.data;
      const head = i.style ? heads.get(i.style.toLowerCase()) : undefined;
      if (head && !plain.sku) sheet.codes.add((plain.sku = variantCodes([attributes ?? {}], head.sku, sheet.codes)[0]!));
      const d = productIn(plain) as unknown as Prisma.ProductCreateManyInput;
      rows.push({ ...d, id, sku: d.sku || skus.shift()!, barcode: d.barcode ?? (d.isWeighed ? undefined : barcodes.shift()), categoryId: i.category ? byName.get(i.category.toLowerCase()) : undefined, ...(head ? { attributes, variantGroupId: head.id } : {}) });
      if (i.stockMilli) opening.push({ productId: id, qtyMilli: i.stockMilli, unitCostMinor: Number(d.purchasePriceMinor ?? 0) });
    }
    await tx.product.createMany({ data: rows });
    if (warehouseId) for (let n = 0; n < opening.length; n += 300) await createAdjustment(ctx, { warehouseId, reason: 'opening', note: 'From the imported item list', lines: opening.slice(n, n + 300) });
  }, { timeoutMs: 120_000 });
  return sheet.items.length;
}

/** The whole list with the headings the import reads, so it can be filled in and brought into another business. Without stock. */
export async function writeProductSheet(o: { trade: SheetTrade; cost: boolean; archived?: boolean }): Promise<string> {
  const found = await db().product.findMany({ where: { status: o.archived ? 'archived' : 'active' }, include: { category: { select: { name: true } } }, orderBy: [{ name: 'asc' }, { id: 'asc' }] });
  const heads = new Map(found.filter((p) => p.variantGroupId === p.id).map((p) => [p.id, p]));
  const filled = new Set(found.flatMap((p) => (p.variantGroupId && p.variantGroupId !== p.id ? [p.variantGroupId] : [])));
  // Only the ways in which the styles of this shop really differ, each once however it is written.
  const further = o.trade.sizes ? [...new Map(found.flatMap((p) => furtherAxes(p.attributes).map(([k]) => [k.trim().toLowerCase(), k.trim()] as const))).entries()].sort(([a], [b]) => Number(b === 'width') - Number(a === 'width') || a.localeCompare(b)) : [];
  const money = (v: number | bigint | null | undefined) => (v == null ? '' : rupees(Number(v)));
  const cols: [string, (p: (typeof found)[number]) => CsvCell][] = [
    ['Name', (p) => (o.trade.sizes && p.attributes && heads.get(p.variantGroupId ?? '')?.name) || p.name],
    ...(o.trade.sizes ? [['Colour', (p) => axis(p.attributes, isColourAxis)], ...further.map(([low, k]) => [optionHead(k), (p: (typeof found)[number]) => axis(p.attributes, (x) => x.trim().toLowerCase() === low)]), ['Size', (p) => axis(p.attributes, isSizeAxis)]] as [string, (p: (typeof found)[number]) => CsvCell][] : []),
    ...(o.trade.footwear ? [['Size system', (p) => (p.attributes ? shoeOf(p)?.sizeSystem : '')], ['Article number', (p) => shoeOf(p)?.articleNo]] as [string, (p: (typeof found)[number]) => CsvCell][] : []),
    ['SKU', (p) => p.sku], ['Barcode', (p) => p.barcode], ['Category', (p) => p.category?.name], ['Brand', (p) => p.brand], ['Unit', (p) => p.unit], ['HSN', (p) => p.hsn], ['GST', (p) => (followsPrice(p) ? '5/18' : rupees(p.taxRate))], ['Price', (p) => money(p.salePriceMinor)], ['MRP', (p) => money(p.mrpMinor)],
    ...(o.cost ? [['Cost', (p) => money(p.purchasePriceMinor)]] as [string, (p: (typeof found)[number]) => CsvCell][] : []),
    ['Reorder level', (p) => (p.reorderLevelMilli ? milliQty(Number(p.reorderLevelMilli)) : '')], ['Track by', (p) => (p.tracking === 'none' ? '' : p.tracking)], ['PLU', (p) => p.pluCode], ['Warranty months', (p) => p.warrantyMonths],
  ];
  // The heading of a style is not an item to sell; its name stands on each of its sizes.
  return toCsv([cols.map(([h]) => h), ...found.filter((p) => !(o.trade.sizes && filled.has(p.id))).map((p) => cols.map(([, cell]) => cell(p)))]);
}
