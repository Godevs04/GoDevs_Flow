/**
 * Costing primitives shared by projects, construction and agriculture. Every function runs inside the
 * caller's transaction and writes through the existing ledgers: stock moves through `moveStock`,
 * money through `postJournal`, expenses as ordinary accounting `Expense` documents.
 */
import { Types } from 'mongoose';
import { AppError, notFound } from '../../lib/errors';
import type { Ctx } from '../../lib/context';
import { nextNumber } from '../../lib/sequence';
import { Account, Expense, Product, Supplier, SupplierPayment } from '../../models/business';
import { ProjectCost } from '../../models/projects';
import { METHOD_ACCOUNT, postJournal, reverseSource } from '../accounting/ledger.service';
import { moveStock, onHand, updateAverageCost, warehouseOf } from '../inventory/stock.service';
import { expenseRecordedAfterCommit } from '../customization/hooks';

/** Accounts this pack posts to. Created on first use; tenants may rename them. */
export const PACK_ACCOUNTS = {
  projectMaterials: { code: '5710', name: 'Project materials consumed', type: 'expense', subtype: 'cogs' },
  projectLabour: { code: '5720', name: 'Site labour (daily wages)', type: 'expense', subtype: 'cogs' },
  subcontract: { code: '5730', name: 'Subcontract work', type: 'expense', subtype: 'cogs' },
  farmInputs: { code: '5750', name: 'Farm inputs consumed', type: 'expense', subtype: 'cogs' },
  farmLabour: { code: '5760', name: 'Farm labour', type: 'expense', subtype: 'cogs' },
  machinery: { code: '5770', name: 'Machinery hire & fuel', type: 'expense', subtype: 'cogs' },
  harvestToStock: { code: '5790', name: 'Harvest transferred to stock', type: 'expense', subtype: 'cogs' },
  retention: { code: '2460', name: 'Retention payable to contractors', type: 'liability', subtype: undefined },
  tds194c: { code: '2475', name: 'TDS payable — contractors (194C)', type: 'liability', subtype: undefined },
  tds194h: { code: '2476', name: 'TDS payable — commission (194H)', type: 'liability', subtype: undefined },
  salesCommission: { code: '6825', name: 'Sales commission', type: 'expense', subtype: undefined },
} as const satisfies Record<string, { code: string; name: string; type: 'asset' | 'liability' | 'equity' | 'income' | 'expense'; subtype?: string }>;

export async function ensurePackAccounts(ctx: Ctx) {
  const all = Object.values(PACK_ACCOUNTS);
  const have = new Set((await Account.find({ code: { $in: all.map((a) => a.code) } }, { code: 1 }, { session: ctx.session }).lean()).map((a) => a.code));
  const missing = all.filter((a) => !have.has(a.code));
  if (missing.length) await Account.insertMany(missing.map((a) => ({ code: a.code, name: a.name, type: a.type, subtype: a.subtype, system: true })), { session: ctx.session });
}

export type Ref = { kind: string; id: Types.ObjectId; number?: string };

/**
 * Issues stock out of a location as consumption (site material, farm input), valued at weighted
 * average cost, and charges the value to `debitAccount` against inventory.
 */
export async function issueStock(ctx: Ctx, input: { warehouseId: string | Types.ObjectId; lines: { productId: string; qtyMilli: number }[]; ref: Ref; reason: string; debitAccount: string; memo: string; date?: Date }) {
  const { session } = ctx;
  if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Add at least one item');
  const wh = await warehouseOf(ctx, input.warehouseId);
  const products = new Map((await Product.find({ _id: { $in: input.lines.map((l) => l.productId) } }, null, { session }).lean()).map((p) => [String(p._id), p]));
  let value = 0;
  const lines = [];
  for (const [i, l] of input.lines.entries()) {
    const p = products.get(l.productId);
    if (!p) throw new AppError('VALIDATION_FAILED', `Item on line ${i + 1} not found`, { fields: { [`lines.${i}.productId`]: 'Not found' } });
    if (p.kind === 'service' || p.trackInventory === false) throw new AppError('VALIDATION_FAILED', `${p.name} is not a stocked item`);
    if (p.tracking !== 'none') throw new AppError('VALIDATION_FAILED', `${p.name} is ${p.tracking}-tracked; issue it through a stock adjustment`);
    const unit = p.avgCostMinor ?? 0;
    await moveStock(ctx, { productId: p._id, warehouseId: wh._id, branchId: wh.branchId, qtyMilli: -l.qtyMilli, type: 'production_issue', unitCostMinor: unit, ref: input.ref, reason: input.reason, productName: p.name, allowNegative: false, date: input.date });
    const v = Math.round((unit * l.qtyMilli) / 1000);
    value += v;
    lines.push({ productId: p._id, name: p.name, sku: p.sku, unit: p.unit, qtyMilli: l.qtyMilli, unitCostMinor: unit, valueMinor: v });
  }
  await ensurePackAccounts(ctx);
  await postJournal(ctx, { date: input.date, memo: input.memo, source: input.ref, postingKey: `issue:${input.ref.id}`, branchId: wh.branchId, lines: [{ account: input.debitAccount, debit: value }, { account: '1200', credit: value }] });
  return { warehouse: wh, lines, valueMinor: value };
}

/** Brings produce into stock (harvest). A book value per unit, when given, moves cost out of the crop into inventory. */
export async function receiveProduce(ctx: Ctx, input: { warehouseId: string | Types.ObjectId; lines: { productId: string; qtyMilli: number; unitCostMinor?: number; grade?: string }[]; ref: Ref; memo: string; date?: Date }) {
  const { session } = ctx;
  if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Add the produce harvested');
  const wh = await warehouseOf(ctx, input.warehouseId);
  const products = new Map((await Product.find({ _id: { $in: input.lines.map((l) => l.productId) } }, null, { session }).lean()).map((p) => [String(p._id), p]));
  let value = 0;
  const lines = [];
  for (const [i, l] of input.lines.entries()) {
    const p = products.get(l.productId);
    if (!p) throw new AppError('VALIDATION_FAILED', `Produce on line ${i + 1} not found`, { fields: { [`lines.${i}.productId`]: 'Not found' } });
    if (p.kind === 'service' || p.trackInventory === false || p.tracking !== 'none') throw new AppError('VALIDATION_FAILED', `${p.name} cannot receive harvested stock (it must be a plain stocked item)`);
    const unit = l.unitCostMinor ?? 0;
    if (unit > 0) await updateAverageCost(ctx, p._id, l.qtyMilli, unit);
    await moveStock(ctx, { productId: p._id, warehouseId: wh._id, branchId: wh.branchId, qtyMilli: l.qtyMilli, type: 'production_receipt', unitCostMinor: unit, ref: input.ref, reason: l.grade ? `Harvest — grade ${l.grade}` : 'Harvest', productName: p.name, date: input.date });
    const v = Math.round((unit * l.qtyMilli) / 1000);
    value += v;
    lines.push({ productId: p._id, name: p.name, unit: p.unit, grade: l.grade, qtyMilli: l.qtyMilli, unitCostMinor: unit, valueMinor: v });
  }
  if (value > 0) {
    await ensurePackAccounts(ctx);
    await postJournal(ctx, { date: input.date, memo: input.memo, source: input.ref, postingKey: `harvest:${input.ref.id}`, branchId: wh.branchId, lines: [{ account: '1200', debit: value }, { account: PACK_ACCOUNTS.harvestToStock.code, credit: value }] });
  }
  return { warehouse: wh, lines, valueMinor: value };
}

export interface ExpenseInput {
  date: string;
  accountId?: string;
  accountCode?: string;
  payee?: string;
  amountMinor: number;
  taxMinor?: number;
  method: 'cash' | 'bank' | 'upi' | 'card' | 'other';
  reference?: string;
  note?: string;
  branchId?: string;
}

/** Records an ordinary accounting expense (same document, numbering and posting as Money → Expenses). */
export async function recordExpense(ctx: Ctx, input: ExpenseInput) {
  const { session } = ctx;
  const tax = input.taxMinor ?? 0;
  if (!(input.amountMinor > 0)) throw new AppError('VALIDATION_FAILED', 'Enter the amount', { fields: { amountMinor: 'Must be more than zero' } });
  if (tax >= input.amountMinor) throw new AppError('VALIDATION_FAILED', 'Tax must be less than the amount', { fields: { taxMinor: 'Too high' } });
  await ensurePackAccounts(ctx);
  const account = input.accountId
    ? await Account.findById(input.accountId, null, { session }).lean()
    : await Account.findOne({ code: input.accountCode }, null, { session }).lean();
  if (!account || account.type !== 'expense') throw new AppError('VALIDATION_FAILED', 'Choose an expense account', { fields: { accountId: 'Must be an expense account' } });
  const date = new Date(`${input.date}T12:00:00`);
  if (isNaN(+date)) throw new AppError('VALIDATION_FAILED', 'Choose a valid date', { fields: { date: 'Invalid' } });
  const number = await nextNumber(session, 'EXP', { date, fyStartMonth: ctx.settings.fyStartMonth });
  const [e] = await Expense.create([{
    date, number, accountId: account._id, payee: input.payee, amountMinor: input.amountMinor, taxMinor: tax, method: input.method, reference: input.reference, note: input.note,
    branchId: input.branchId ? new Types.ObjectId(input.branchId) : undefined, createdBy: ctx.userId,
  }], { session });
  await postJournal(ctx, {
    date, memo: `Expense ${number}${input.payee ? ` — ${input.payee}` : ''}`, source: { kind: 'expense', id: e!._id, number }, postingKey: `expense:${e!._id}`,
    lines: [{ account: account.code, debit: input.amountMinor - tax }, { account: '1300', debit: tax }, { account: METHOD_ACCOUNT[input.method]!, credit: input.amountMinor }],
  });
  expenseRecordedAfterCommit(ctx, e!, account.name);
  return { expense: e!, account };
}

/** Voids an expense booked against a project or crop cycle: the journal is reversed, the cost row voided. */
export async function voidProjectExpense(ctx: Ctx, costId: Types.ObjectId, scope: Record<string, unknown>) {
  const c = await ProjectCost.findOneAndUpdate({ _id: costId, kind: 'expense', status: 'posted', ...scope }, { $set: { status: 'void' } }, { returnDocument: 'after', session: ctx.session }).lean();
  if (!c) throw new AppError('INVALID_STATE', 'This expense is already void or does not exist');
  const e = await Expense.findOneAndUpdate({ _id: c.expenseId, status: 'posted' }, { $set: { status: 'void' } }, { returnDocument: 'after', session: ctx.session }).lean();
  if (e) await reverseSource(ctx, e._id, `Void expense ${e.number}`);
  return c;
}

/** Expense ids among `ids` that were voided in Money → Expenses (so cost reports can drop them). */
export async function voidedExpenseIds(ids: (Types.ObjectId | null | undefined)[]) {
  const list = ids.filter(Boolean) as Types.ObjectId[];
  if (!list.length) return new Set<string>();
  return new Set((await Expense.find({ _id: { $in: list }, status: 'void' }, { _id: 1 }).lean()).map((e) => String(e._id)));
}

/** Pays a supplier (contractor) outside the goods-receipt bill allocation: supplier ledger and cash move together. */
export async function paySupplierDirect(ctx: Ctx, input: { supplierId: Types.ObjectId; amountMinor: number; method: string; reference?: string; note: string }) {
  const { session } = ctx;
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new AppError('VALIDATION_FAILED', 'Enter an amount', { fields: { amountMinor: 'Must be more than zero' } });
  if (!['cash', 'bank', 'upi', 'card', 'other'].includes(input.method)) throw new AppError('VALIDATION_FAILED', 'Choose how you paid');
  const supplier = await Supplier.findById(input.supplierId, null, { session }).lean();
  if (!supplier) throw notFound('Contractor');
  const number = await nextNumber(session, 'PAY', { fyStartMonth: ctx.settings.fyStartMonth });
  const [pay] = await SupplierPayment.create([{ number, supplierId: supplier._id, amountMinor: input.amountMinor, method: input.method, reference: input.reference, note: input.note, allocations: [], createdBy: ctx.userId }], { session });
  await postJournal(ctx, {
    memo: `Payment ${number} to ${supplier.name} — ${input.note}`, source: { kind: 'supplier_payment', id: pay!._id, number }, postingKey: `supplier-payment:${pay!._id}`,
    lines: [{ account: '2000', debit: input.amountMinor, party: { type: 'supplier', id: supplier._id } }, { account: METHOD_ACCOUNT[input.method]!, credit: input.amountMinor }],
  });
  return pay!;
}

/** Finds or creates the service product used to bill a kind of work (SAC and GST rate are editable in the catalogue). */
export async function serviceProduct(ctx: Ctx, def: { sku: string; name: string; hsn: string; taxRate: number }) {
  const found = await Product.findOne({ sku: def.sku }, { _id: 1, status: 1 }, { session: ctx.session }).lean();
  if (found) return found._id;
  const [p] = await Product.create([{ name: def.name, sku: def.sku, kind: 'service', unit: 'job', taxRate: def.taxRate, priceIncludesTax: false, trackInventory: false, tracking: 'none', hsn: def.hsn }], { session: ctx.session });
  return p!._id;
}

/** Hourly cost suggested for an employee: monthly CTC over 26 days × 8 hours. */
export const hourlyCost = (monthlyCtcMinor?: number | null) => Math.round((monthlyCtcMinor ?? 0) / (26 * 8));

/**
 * Puts stock issued earlier back into a location at the cost it left with (reversal of a site issue or
 * an input application). The weighted average absorbs the returned quantity at that cost; the purchase
 * price on the product is left alone.
 */
export async function returnIssuedStock(ctx: Ctx, input: { warehouseId: Types.ObjectId; lines: { productId?: Types.ObjectId | null; name?: string | null; qtyMilli?: number | null; unitCostMinor?: number | null }[]; ref: Ref; reason: string }) {
  const wh = await warehouseOf(ctx, input.warehouseId);
  for (const l of input.lines) {
    if (!l.productId || !l.qtyMilli) continue;
    await blendAverageCost(ctx, l.productId, l.qtyMilli, l.unitCostMinor ?? 0);
    await moveStock(ctx, { productId: l.productId, warehouseId: wh._id, branchId: wh.branchId, qtyMilli: l.qtyMilli, type: 'production_issue', unitCostMinor: l.unitCostMinor ?? 0, ref: input.ref, reason: input.reason, productName: l.name ?? undefined });
  }
}

/** Takes received stock back out (reversal of a harvest). Fails with INSUFFICIENT_STOCK when it has already been sold or moved. */
export async function takeBackReceivedStock(ctx: Ctx, input: { warehouseId: Types.ObjectId; lines: { productId?: Types.ObjectId | null; name?: string | null; qtyMilli?: number | null; unitCostMinor?: number | null }[]; ref: Ref; reason: string }) {
  const wh = await warehouseOf(ctx, input.warehouseId);
  for (const l of input.lines) {
    if (!l.productId || !l.qtyMilli) continue;
    await moveStock(ctx, { productId: l.productId, warehouseId: wh._id, branchId: wh.branchId, qtyMilli: -l.qtyMilli, type: 'production_receipt', unitCostMinor: l.unitCostMinor ?? 0, ref: input.ref, reason: input.reason, productName: l.name ?? undefined, allowNegative: false });
    if ((l.unitCostMinor ?? 0) > 0) await blendAverageCost(ctx, l.productId, -l.qtyMilli, l.unitCostMinor ?? 0);
  }
}

/** Weighted average after `qtyMilli` (negative to remove) at `unitCostMinor`, computed before the movement is applied. */
async function blendAverageCost(ctx: Ctx, productId: Types.ObjectId, qtyMilli: number, unitCostMinor: number) {
  const p = await Product.findById(productId, { avgCostMinor: 1 }, { session: ctx.session }).lean();
  if (!p) return;
  const current = Math.max(0, await onHand(ctx, productId));
  const after = current + qtyMilli;
  const avg = after <= 0 ? (p.avgCostMinor ?? 0) : Math.max(0, Math.round((current * (p.avgCostMinor ?? 0) + qtyMilli * unitCostMinor) / after));
  await Product.updateOne({ _id: productId }, { $set: { avgCostMinor: avg } }, { session: ctx.session });
}

/** Who is acting, for reversal records. */
export const actor = (ctx: Ctx) => ({ kind: 'user' as const, id: ctx.userId, name: ctx.userName });
