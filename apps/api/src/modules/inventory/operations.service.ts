import { wholeQtyError, withoutGst } from '@godevsflow/shared/billing';
import { db, inTransaction, type Prisma } from '../../db/client';
import { AppError, notFound } from '../../lib/errors';
import type { Ctx } from '../../lib/context';
import { newId } from '../../lib/ids';
import { nextNumber } from '../../lib/sequence';
import { postJournal } from '../accounting/ledger.service';
import { separatesInputGst, noCreditReason, registration, registrationOn, sellerStateOf, underComposition } from '../../lib/gst';
import { openingDay } from '../opening/opening.service';
import { strip } from '../sales/views';
import { costOf } from './costing';
import { allocateBatches, cleanSerials, moveStock, shiftSerials, updateAverageCost, upsertBatch, warehouseOf } from './stock.service';

export interface AdjustmentInput {
  warehouseId: string;
  reason: 'damage' | 'expiry' | 'theft' | 'wastage' | 'correction' | 'opening' | 'count' | 'other';
  note?: string;
  idempotencyKey?: string;
  /** Opening stock only: the costs contain GST that the business claimed before, so it is not part of the stock. */
  costsWithGst?: boolean;
  lines: { productId: string; qtyMilli: number; batchId?: string; batchNo?: string; expiryDate?: string; unitCostMinor?: number; serialNos?: string[] }[];
}

/** Taking GST out of a cost is right only where it was claimed. Otherwise the shop really paid it. */
async function assertClaimsGst(branchId: string) {
  if (!(await separatesInputGst(branchId))) throw new AppError('VALIDATION_FAILED', `${noCreditReason(await registrationOn(branchId))} What you paid is part of the cost. Leave the costs as they are.`, { fields: { costsWithGst: 'No GST credit' } });
}

const LINES = { lines: { orderBy: { lineNo: 'asc' as const } } };

/** A stock document with its child rows as the `lines` array (bookkeeping columns dropped). */
export function withLines<T extends { lines: object[] }>(d: T) {
  return { ...d, lines: d.lines.map((l) => strip(l)) };
}

/** Serial-tracked lines name each unit: one serial per 1 unit of quantity. */
function serialsFor(p: { name: string; tracking?: string | null }, qtyMilli: number, serialNos: string[] | undefined) {
  if (p.tracking !== 'serial') {
    if (serialNos?.length) throw new AppError('VALIDATION_FAILED', `${p.name} is not tracked by serial number`);
    return undefined;
  }
  const clean = cleanSerials(serialNos ?? []);
  if (!clean.length) throw new AppError('VALIDATION_FAILED', `Choose the serial numbers of ${p.name}`);
  if (clean.length * 1000 !== Math.abs(qtyMilli)) throw new AppError('VALIDATION_FAILED', `${p.name}: ${clean.length} serial number(s) chosen for a quantity of ${Math.abs(qtyMilli) / 1000}`);
  return clean;
}

async function productsById(ids: string[]) {
  return new Map((await db().product.findMany({ where: { id: { in: [...new Set(ids)] } } })).map((p) => [p.id, p]));
}

async function branchCode(branchId: string) {
  return (await db().branch.findUnique({ where: { id: branchId }, select: { code: true } }))?.code ?? undefined;
}

export async function findAdjustmentByKey(idempotencyKey: string) {
  const a = await db().stockAdjustment.findFirst({ where: { idempotencyKey }, include: LINES });
  return a && withLines(a);
}
export async function findTransferByKey(idempotencyKey: string) {
  const t = await db().stockTransfer.findFirst({ where: { idempotencyKey }, include: LINES });
  return t && withLines(t);
}

/** Signed adjustments. Increases at a cost update average cost; value differences post to shrinkage (or opening equity). */
export async function createAdjustment(ctx: Ctx, input: AdjustmentInput, _extra: { countRef?: string } = {}) {
  return inTransaction(async (tx) => {
    // With a start date, opening stock is booked with the other opening balances: on the evening before it.
    const opening = input.reason === 'opening' ? await openingDay() : null;
    const wh = await warehouseOf(ctx, input.warehouseId);
    if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Add at least one item');
    if (input.costsWithGst) await assertClaimsGst(wh.branchId);
    const products = await productsById(input.lines.map((l) => l.productId));
    const number = await nextNumber('ADJ', { scope: await branchCode(wh.branchId), fyStartMonth: ctx.settings.fyStartMonth });
    const id = newId();
    const ref = { kind: 'stock_adjustment', id, number };
    let value = 0;
    const lines = [];
    for (const [i, line] of input.lines.entries()) {
      const p = products.get(line.productId);
      if (!p) throw new AppError('VALIDATION_FAILED', `Item on line ${i + 1} not found`);
      const l = input.costsWithGst && line.unitCostMinor != null ? { ...line, unitCostMinor: withoutGst(p, line.unitCostMinor) } : line;
      if (!Number.isSafeInteger(l.qtyMilli) || l.qtyMilli === 0) throw new AppError('VALIDATION_FAILED', `Enter a quantity for ${p.name}`);
      const serialNos = serialsFor(p, l.qtyMilli, l.serialNos);
      let batchId = l.batchId;
      let batchNo: string | undefined;
      if (p.tracking === 'batch') {
        if (!batchId && l.batchNo) batchId = (await upsertBatch(ctx, p.id, { batchNo: l.batchNo, expiryDate: l.expiryDate ? new Date(l.expiryDate) : null, costMinor: l.unitCostMinor })).id;
        if (!batchId) throw new AppError('VALIDATION_FAILED', `Choose the batch for ${p.name}`);
        const batch = await tx.batch.findFirst({ where: { id: batchId, productId: p.id }, select: { batchNo: true } });
        if (!batch) throw new AppError('VALIDATION_FAILED', `Batch not found for ${p.name}`);
        batchNo = batch.batchNo;
      }
      const given = l.qtyMilli > 0 ? l.unitCostMinor : undefined;
      const unitCost = given ?? p.avgCostMinor;
      const worth = given != null ? Math.round((given * l.qtyMilli) / 1000) : costOf(p, l.qtyMilli);
      if (l.qtyMilli > 0 && l.unitCostMinor != null) await updateAverageCost(ctx, p.id, l.qtyMilli, l.unitCostMinor);
      if (serialNos && l.qtyMilli < 0) {
        // Out: the named units must be on the shelf here; damage marks them damaged, anything else writes them off.
        await shiftSerials(ctx, p.id, serialNos, { status: 'in_stock', warehouseId: wh.id }, { status: input.reason === 'damage' ? 'damaged' : 'written_off', movedBy: { kind: 'stock_adjustment', id, number, reason: input.note ?? input.reason } }, `in stock at ${wh.name}`);
      } else if (serialNos) {
        // In: new units, or damaged / written-off units found or repaired. Sold, returned or travelling units cannot come back this way.
        const existing = await tx.serial.findMany({ where: { productId: p.id, serialNo: { in: serialNos } }, select: { serialNo: true, status: true } });
        const blocked = existing.find((x) => !['damaged', 'written_off'].includes(x.status));
        if (blocked) throw new AppError('INVALID_STATE', `Serial ${blocked.serialNo} is ${String(blocked.status).replace(/_/g, ' ')}; it cannot be added by an adjustment`, { serialNo: blocked.serialNo });
        if (existing.length) await shiftSerials(ctx, p.id, existing.map((x) => x.serialNo), { status: ['damaged', 'written_off'] }, { status: 'in_stock', warehouseId: wh.id, movedBy: null }, 'damaged or written off');
        const fresh = serialNos.filter((sn) => !existing.some((x) => x.serialNo === sn));
        if (fresh.length) await tx.serial.createMany({ data: fresh.map((serialNo) => ({ productId: p.id, serialNo, warehouseId: wh.id, costMinor: unitCost, status: 'in_stock' as const })) });
      }
      await moveStock(ctx, { productId: p.id, warehouseId: wh.id, branchId: wh.branchId, batchId, qtyMilli: l.qtyMilli, type: input.reason === 'opening' ? 'opening' : input.reason === 'count' ? 'count' : input.reason === 'wastage' ? 'wastage' : 'adjustment', unitCostMinor: unitCost, ...(opening ? { date: opening } : {}), valueMinor: worth, ref, reason: input.note ?? input.reason, productName: p.name, allowNegative: false, serialNos });
      value += worth;
      lines.push({ lineNo: i + 1, productId: p.id, name: p.name, sku: p.sku, batchId, batchNo, serialNos: serialNos ?? [], qtyMilli: l.qtyMilli, unitCostMinor: unitCost });
    }
    const adj = await tx.stockAdjustment.create({
      data: { id, number, branchId: wh.branchId, warehouseId: wh.id, reason: input.reason, note: input.note, idempotencyKey: input.idempotencyKey, ...(opening ? { date: opening } : {}), valueMinor: value, createdBy: ctx.userId, lines: { create: lines } },
      include: LINES,
    });
    const counter = input.reason === 'opening' ? '3200' : input.reason === 'wastage' ? '5300' : '5200';
    await postJournal(ctx, { ...(opening ? { date: opening } : {}), memo: `Stock ${input.reason} ${number}`, source: ref, postingKey: `adjustment:${id}`, branchId: wh.branchId, lines: value >= 0 ? [{ account: '1200', debit: value }, { account: counter, credit: value }] : [{ account: counter, debit: -value }, { account: '1200', credit: -value }] });
    return withLines(adj);
  });
}

type SendLine = { productId: string; qtyMilli: number; batchId?: string; serialNos?: string[]; requestedQtyMilli?: number };

/** Takes the goods out of the sending location. Without a batch, the one that expires first is chosen. Returns the lines as they left. */
async function sendGoods(ctx: Ctx, from: { id: string; name: string; branchId: string }, ref: { kind: string; id: string; number: string }, input: SendLine[]) {
  if (!input.length) throw new AppError('VALIDATION_FAILED', 'Add at least one item');
  const products = await productsById(input.map((l) => l.productId));
  const lines = [];
  for (const l of input) {
    const p = products.get(l.productId);
    if (!p) throw new AppError('VALIDATION_FAILED', 'Item not found');
    const serialNos = serialsFor(p, l.qtyMilli, l.serialNos);
    if (serialNos) await shiftSerials(ctx, p.id, serialNos, { status: 'in_stock', warehouseId: from.id }, { status: 'in_transit', movedBy: ref }, `in stock at ${from.name}`);
    const parts: { batchId?: string; batchNo?: string; qtyMilli: number }[] = p.tracking !== 'batch' ? [{ qtyMilli: l.qtyMilli }]
      : l.batchId ? [{ batchId: l.batchId, batchNo: (await db().batch.findFirst({ where: { id: l.batchId, productId: p.id }, select: { batchNo: true } }))?.batchNo, qtyMilli: l.qtyMilli }]
        : await allocateBatches(ctx, p.id, from.id, l.qtyMilli, { productName: p.name });
    for (const [n, x] of parts.entries()) {
      if (p.tracking === 'batch' && !x.batchNo) throw new AppError('VALIDATION_FAILED', `Batch not found for ${p.name}`);
      await moveStock(ctx, { productId: p.id, warehouseId: from.id, branchId: from.branchId, batchId: x.batchId, qtyMilli: -x.qtyMilli, type: 'transfer_out', unitCostMinor: p.avgCostMinor, ref, productName: p.name, allowNegative: false, serialNos });
      lines.push({ lineNo: lines.length + 1, productId: p.id, name: p.name, sku: p.sku, batchId: x.batchId, batchNo: x.batchNo, serialNos: serialNos ?? [], qtyMilli: x.qtyMilli, unitCostMinor: p.avgCostMinor, requestedQtyMilli: n === 0 ? l.requestedQtyMilli : undefined });
    }
  }
  return lines;
}

async function twoPlaces(ctx: Ctx, input: { fromWarehouseId: string; toWarehouseId: string }) {
  if (input.fromWarehouseId === input.toWarehouseId) throw new AppError('VALIDATION_FAILED', 'Choose two different locations', { fields: { toWarehouseId: 'Must differ from the source' } });
  const at = { from: await warehouseOf(ctx, input.fromWarehouseId), to: await warehouseOf(ctx, input.toWarehouseId) };
  await assertMayMove(at.from.branchId, at.to.branchId);
  return at;
}
/** To a branch in another state is a supply to another state (section 25(4) with section 7 of the IGST Act), and who makes one may not stay under composition. */
async function assertMayMove(fromBranchId: string, toBranchId: string) {
  if (fromBranchId === toBranchId) return;
  const org = await db().organization.findFirst({ select: { gstin: true, gstScheme: true, address: true } });
  const branches = await db().branch.findMany({ where: { id: { in: [fromBranchId, toBranchId] } }, select: { id: true, gstin: true, address: true } });
  const [from, to] = [fromBranchId, toBranchId].map((id) => branches.find((b) => b.id === id));
  const states = [sellerStateOf(from, org), sellerStateOf(to, org)];
  if (underComposition(registration(from, org)) && states[0] && states[1] && states[0] !== states[1]) throw new AppError('INVALID_STATE', 'Under the composition scheme you may not send goods to another state, not even to a branch of your own. Ask your accountant about the regular scheme.');
}
const places = ({ from, to }: Awaited<ReturnType<typeof twoPlaces>>) => ({ fromWarehouseId: from.id, toWarehouseId: to.id, fromBranchId: from.branchId, toBranchId: to.branchId });

/** Two-step transfer: dispatch takes stock out now; the receiving location confirms receipt. */
export async function dispatchTransfer(ctx: Ctx, input: { fromWarehouseId: string; toWarehouseId: string; note?: string; idempotencyKey?: string; lines: SendLine[] }) {
  return inTransaction(async (tx) => {
    const at = await twoPlaces(ctx, input);
    const number = await nextNumber('TRF', { scope: await branchCode(at.from.branchId), fyStartMonth: ctx.settings.fyStartMonth });
    const id = newId();
    const lines = await sendGoods(ctx, at.from, { kind: 'stock_transfer', id, number }, input.lines);
    const t = await tx.stockTransfer.create({
      data: { id, number, ...places(at), note: input.note, idempotencyKey: input.idempotencyKey, createdBy: ctx.userId, dispatchedAt: new Date(), lines: { create: lines } },
      include: LINES,
    });
    return withLines(t);
  });
}

/** A place asks another for goods. Nothing moves until the other side has agreed and sent them. */
export async function requestTransfer(ctx: Ctx, input: { fromWarehouseId: string; toWarehouseId: string; note?: string; idempotencyKey?: string; lines: { productId: string; qtyMilli: number }[] }) {
  return inTransaction(async (tx) => {
    const at = await twoPlaces(ctx, input);
    const products = await productsById(input.lines.map((l) => l.productId));
    const seen = new Set<string>();
    const lines = input.lines.map((l, i) => {
      const p = products.get(l.productId);
      if (!p || p.status !== 'active' || !p.trackInventory) throw new AppError('VALIDATION_FAILED', `Item on line ${i + 1} is not kept in stock`, { fields: { [`lines.${i}.productId`]: 'Not a stock item' } });
      if (seen.has(p.id)) throw new AppError('VALIDATION_FAILED', `${p.name} is on the request twice`, { fields: { [`lines.${i}.productId`]: 'Twice' } });
      seen.add(p.id);
      const whole = wholeQtyError(p, l.qtyMilli);
      if (whole) throw new AppError('VALIDATION_FAILED', whole, { fields: { [`lines.${i}.qtyMilli`]: 'Whole number' } });
      return { lineNo: i + 1, productId: p.id, name: p.name, sku: p.sku, qtyMilli: l.qtyMilli, requestedQtyMilli: l.qtyMilli };
    });
    const number = await nextNumber('TRF', { scope: await branchCode(at.from.branchId), fyStartMonth: ctx.settings.fyStartMonth });
    const t = await tx.stockTransfer.create({ data: { id: newId(), number, status: 'requested', ...places(at), note: input.note, idempotencyKey: input.idempotencyKey, createdBy: ctx.userId, requestedBy: ctx.userId, requestedAt: new Date(), lines: { create: lines } }, include: LINES });
    return withLines(t);
  });
}

/** Moves a transfer from one state to the next exactly once (conditional update) and returns it with lines. */
async function stepTransfer(id: string, from: TransferState[], data: Prisma.StockTransferUncheckedUpdateManyInput, refusal: string) {
  const r = await db().stockTransfer.updateMany({ where: { id, status: { in: from } }, data });
  if (r.count !== 1) throw new AppError('INVALID_STATE', refusal);
  return (await db().stockTransfer.findUnique({ where: { id }, include: LINES }))!;
}
type TransferState = 'requested' | 'approved' | 'in_transit';

/** The sending place agrees, possibly to less than was asked for. */
export async function decideTransfer(ctx: Ctx, id: string, d: { approve: boolean; note?: string; lines?: { index: number; qtyMilli: number }[] }) {
  return inTransaction(async (tx) => {
    const t = await stepTransfer(id, ['requested'], { status: d.approve ? 'approved' : 'rejected', decidedBy: ctx.userId, decidedAt: new Date(), decisionNote: d.note ?? null }, 'This request was already decided');
    if (d.approve && d.lines) {
      for (const x of d.lines) {
        const l = t.lines[x.index];
        if (!l) throw new AppError('VALIDATION_FAILED', `Line ${x.index + 1} does not exist`);
        if (x.qtyMilli > (l.requestedQtyMilli ?? l.qtyMilli)) throw new AppError('VALIDATION_FAILED', `Only ${(l.requestedQtyMilli ?? l.qtyMilli) / 1000} of ${l.name} was asked for`, { fields: { [`lines.${x.index}.qtyMilli`]: 'More than asked for' } });
        if (x.qtyMilli > 0) await tx.stockTransferLine.update({ where: { id: l.id }, data: { qtyMilli: x.qtyMilli } });
        else await tx.stockTransferLine.delete({ where: { id: l.id } });
      }
      if (!(await tx.stockTransferLine.count({ where: { transferId: id } }))) throw new AppError('VALIDATION_FAILED', 'Nothing is left to send. Refuse the request instead.');
    }
    return withLines((await tx.stockTransfer.findUnique({ where: { id }, include: LINES }))!);
  });
}

/** Sends the goods of an agreed request. `lines` names batches and serial numbers, or a smaller quantity. */
export async function sendTransfer(ctx: Ctx, id: string, picks?: { index: number; qtyMilli: number; batchId?: string; serialNos?: string[] }[]) {
  return inTransaction(async (tx) => {
    const t = await stepTransfer(id, ['approved'], { status: 'in_transit', dispatchedAt: new Date() }, 'Only an agreed request can be sent');
    const from = await warehouseOf(ctx, t.fromWarehouseId);
    await assertMayMove(t.fromBranchId, t.toBranchId);
    const chosen = picks ?? t.lines.map((l, index) => ({ index, qtyMilli: l.qtyMilli }) as NonNullable<typeof picks>[number]);
    for (const [index, l] of t.lines.entries()) {
      if (chosen.filter((c) => c.index === index).reduce((a, c) => a + c.qtyMilli, 0) > l.qtyMilli) throw new AppError('VALIDATION_FAILED', `Only ${l.qtyMilli / 1000} of ${l.name} was agreed`);
    }
    const lines = await sendGoods(ctx, from, { kind: 'stock_transfer', id: t.id, number: t.number }, chosen.filter((c) => c.qtyMilli > 0).map((c, n, all) => {
      const l = t.lines[c.index];
      if (!l) throw new AppError('VALIDATION_FAILED', `Line ${c.index + 1} does not exist`);
      return { productId: l.productId, qtyMilli: c.qtyMilli, batchId: c.batchId, serialNos: c.serialNos, requestedQtyMilli: all.findIndex((x) => x.index === c.index) === n ? l.requestedQtyMilli ?? undefined : undefined };
    }));
    await tx.stockTransferLine.deleteMany({ where: { transferId: id } });
    await tx.stockTransferLine.createMany({ data: lines.map((l) => ({ ...l, transferId: id })) });
    return withLines((await tx.stockTransfer.findUnique({ where: { id }, include: LINES }))!);
  });
}

/**
 * Receives a transfer. What is missing or damaged is received with the rest and written off in the same step, so the stock
 * ledger shows the goods arriving and the loss beside each other, and the loss reaches the accounts.
 */
export async function receiveTransfer(ctx: Ctx, id: string, count?: { lines: { index: number; receivedQtyMilli: number; damagedQtyMilli?: number }[]; note?: string }) {
  return inTransaction(async (tx) => {
    const t = await stepTransfer(id, ['in_transit'], { status: 'received', receivedBy: ctx.userId, receivedAt: new Date(), ...(count?.note ? { decisionNote: count.note } : {}) }, 'This transfer is not in transit');
    const to = await warehouseOf(ctx, t.toWarehouseId);
    for (const l of t.lines) {
      if (l.serialNos.length) await shiftSerials(ctx, l.productId, l.serialNos, { status: 'in_transit' }, { status: 'in_stock', warehouseId: to.id, movedBy: null }, 'on this transfer');
      await moveStock(ctx, { productId: l.productId, warehouseId: to.id, branchId: to.branchId, batchId: l.batchId, qtyMilli: l.qtyMilli, type: 'transfer_in', unitCostMinor: l.unitCostMinor, ref: { kind: 'stock_transfer', id: t.id, number: t.number } });
    }
    const losses = { damage: [] as AdjustmentInput['lines'], other: [] as AdjustmentInput['lines'] };
    for (const c of count?.lines ?? []) {
      const l = t.lines[c.index];
      if (!l) throw new AppError('VALIDATION_FAILED', `Line ${c.index + 1} does not exist`);
      const damaged = c.damagedQtyMilli ?? 0;
      const missing = l.qtyMilli - c.receivedQtyMilli - damaged;
      if (missing < 0) throw new AppError('VALIDATION_FAILED', `${l.name}: only ${l.qtyMilli / 1000} was sent. Send back or adjust anything extra.`, { fields: { [`lines.${c.index}.receivedQtyMilli`]: 'More than was sent' } });
      if ((missing || damaged) && l.serialNos.length) throw new AppError('VALIDATION_FAILED', `${l.name} has serial numbers. Receive all of it, then adjust the number that is missing or damaged.`, { fields: { [`lines.${c.index}.receivedQtyMilli`]: 'Has serial numbers' } });
      if (damaged) losses.damage.push({ productId: l.productId, qtyMilli: -damaged, batchId: l.batchId ?? undefined });
      if (missing) losses.other.push({ productId: l.productId, qtyMilli: -missing, batchId: l.batchId ?? undefined });
      await tx.stockTransferLine.update({ where: { id: l.id }, data: { receivedQtyMilli: c.receivedQtyMilli, damagedQtyMilli: damaged } });
    }
    const adjustments = [];
    if (losses.damage.length) adjustments.push(await createAdjustment(ctx, { warehouseId: to.id, reason: 'damage', note: `Damaged on transfer ${t.number}`, lines: losses.damage }));
    if (losses.other.length) adjustments.push(await createAdjustment(ctx, { warehouseId: to.id, reason: 'other', note: `Missing on transfer ${t.number}`, lines: losses.other }));
    return { ...withLines((await tx.stockTransfer.findUnique({ where: { id }, include: LINES }))!), adjustments: adjustments.map((a) => ({ id: a.id, number: a.number, reason: a.reason })) };
  });
}

/** Calls back goods on the way, or withdraws a request nobody has sent yet. */
export async function cancelTransfer(ctx: Ctx, id: string) {
  return inTransaction(async (tx) => {
    const before = await tx.stockTransfer.findUnique({ where: { id }, select: { status: true } });
    if (before && ['requested', 'approved'].includes(before.status)) return withLines(await stepTransfer(id, ['requested', 'approved'], { status: 'cancelled' }, 'This request changed meanwhile. Reload and try again.'));
    const t = await stepTransfer(id, ['in_transit'], { status: 'cancelled' }, 'Only transfers in transit can be cancelled');
    const from = await warehouseOf(ctx, t.fromWarehouseId);
    for (const l of t.lines) {
      if (l.serialNos.length) await shiftSerials(ctx, l.productId, l.serialNos, { status: 'in_transit' }, { status: 'in_stock', warehouseId: from.id, movedBy: null }, 'on this transfer');
      await moveStock(ctx, { productId: l.productId, warehouseId: from.id, branchId: from.branchId, batchId: l.batchId, qtyMilli: l.qtyMilli, type: 'transfer_in', unitCostMinor: l.unitCostMinor, ref: { kind: 'stock_transfer', id: t.id, number: t.number }, reason: 'Transfer cancelled' });
    }
    return withLines(t);
  });
}

const COUNT_ITEMS = 2000;

/** Starts a physical count. Each line shows the stock of this moment until it is counted (saveCount). A larger range is counted in parts, never cut off silently. */
export async function startCount(ctx: Ctx, input: { warehouseId: string; categoryId?: string; note?: string; part?: number }) {
  return inTransaction(async (tx) => {
    const wh = await warehouseOf(ctx, input.warehouseId);
    const where: Prisma.ProductWhereInput = { status: 'active', trackInventory: true, kind: { notIn: ['service', 'menu_item'] }, tracking: { not: 'serial' }, ...(input.categoryId ? { categoryId: input.categoryId } : {}) };
    const items = await tx.product.count({ where });
    const parts = Math.max(1, Math.ceil(items / COUNT_ITEMS));
    if (parts > 1 && !input.part) throw new AppError('LIMIT_REACHED', `There are ${items} items here, and one count holds ${COUNT_ITEMS}. Choose a category, or count them in ${parts} parts.`, { items, parts });
    const part = input.part ?? 1;
    if (part > parts) throw new AppError('VALIDATION_FAILED', `There are only ${parts} parts`, { fields: { part: 'Not found' } });
    const note = [parts > 1 ? `Part ${part} of ${parts}` : '', input.note ?? ''].filter(Boolean).join(' · ') || undefined;
    const products = await tx.product.findMany({
      where,
      select: { id: true, name: true, sku: true, tracking: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip: (part - 1) * COUNT_ITEMS,
      take: COUNT_ITEMS,
    });
    const balances = await tx.stockBalance.findMany({ where: { warehouseId: wh.id, productId: { in: products.map((p) => p.id) } } });
    const batchIds = balances.map((b) => b.batchId).filter((b): b is string => Boolean(b));
    const batches = new Map((await tx.batch.findMany({ where: { id: { in: batchIds } }, select: { id: true, batchNo: true } })).map((b) => [b.id, b.batchNo]));
    const lines: { lineNo: number; productId: string; name: string; sku: string; batchId?: string | null; batchNo?: string; systemQtyMilli: number }[] = [];
    for (const p of products) {
      const rows = balances.filter((b) => b.productId === p.id);
      if (p.tracking === 'batch') for (const b of rows.filter((r) => r.qtyMilli !== 0)) lines.push({ lineNo: lines.length + 1, productId: p.id, name: p.name, sku: p.sku, batchId: b.batchId, batchNo: b.batchId ? batches.get(b.batchId) : undefined, systemQtyMilli: b.qtyMilli });
      else lines.push({ lineNo: lines.length + 1, productId: p.id, name: p.name, sku: p.sku, systemQtyMilli: rows.reduce((a, r) => a + r.qtyMilli, 0) });
    }
    const number = await nextNumber('CNT', { scope: await branchCode(wh.branchId), fyStartMonth: ctx.settings.fyStartMonth });
    const c = await tx.stockCount.create({ data: { number, branchId: wh.branchId, warehouseId: wh.id, note, createdBy: ctx.userId, lines: { create: lines } }, include: LINES });
    return withLines(c);
  });
}

/**
 * Lines are addressed by their position in the count (`index`, 0-based) as before. A quantity is compared with the stock of the moment it
 * is entered, not of the start of the count, so what is sold or received in between is not taken for a difference.
 */
export async function saveCount(_ctx: Ctx, id: string, counted: { index: number; countedQtyMilli: number | null }[]) {
  return inTransaction(async (tx) => {
    // Lock the count row so a concurrent post cannot slip between the check and the line updates.
    const c = await tx.stockCount.findFirst({ where: { id, status: 'draft' }, include: LINES });
    if (!c) throw new AppError('INVALID_STATE', 'Only draft counts can be edited');
    await tx.stockCount.update({ where: { id }, data: { updatedAt: new Date() } });
    for (const x of counted) {
      const line = c.lines[x.index];
      if (!line) continue;
      if (x.countedQtyMilli != null && (!Number.isSafeInteger(x.countedQtyMilli) || x.countedQtyMilli < 0)) throw new AppError('VALIDATION_FAILED', 'Counted quantity cannot be negative');
      if (x.countedQtyMilli === line.countedQtyMilli) continue;
      const now = await tx.stockBalance.aggregate({ where: { warehouseId: c.warehouseId, productId: line.productId, ...(line.batchId ? { batchId: line.batchId } : {}) }, _sum: { qtyMilli: true } });
      await tx.stockCountLine.update({ where: { id: line.id }, data: { countedQtyMilli: x.countedQtyMilli, systemQtyMilli: now._sum.qtyMilli ?? 0 } });
    }
    const after = await tx.stockCount.findFirst({ where: { id, status: 'draft' }, include: LINES });
    if (!after) throw new AppError('INVALID_STATE', 'Only draft counts can be edited');
    return withLines(after);
  });
}

/** Posts the differences between counted and system quantity as one adjustment. Both are of the moment of counting, so what moved since then stays. */
export async function postCount(ctx: Ctx, id: string) {
  return inTransaction(async (tx) => {
    const r = await tx.stockCount.updateMany({ where: { id, status: 'draft' }, data: { status: 'posted', postedBy: ctx.userId } });
    if (r.count !== 1) throw new AppError('INVALID_STATE', 'This count is already posted');
    const c = (await tx.stockCount.findUnique({ where: { id }, include: LINES }))!;
    const diffs = c.lines
      .filter((l) => l.countedQtyMilli != null && l.countedQtyMilli !== l.systemQtyMilli)
      .map((l) => ({ productId: l.productId, qtyMilli: (l.countedQtyMilli ?? 0) - l.systemQtyMilli, batchId: l.batchId ?? undefined }));
    if (!diffs.length) return { count: withLines(c), adjustment: null };
    const adjustment = await createAdjustment(ctx, { warehouseId: c.warehouseId, reason: 'count', note: `Physical count ${c.number}`, lines: diffs });
    const updated = await tx.stockCount.update({ where: { id }, data: { adjustmentId: adjustment.id }, include: LINES });
    return { count: withLines(updated), adjustment };
  });
}

export { notFound };
