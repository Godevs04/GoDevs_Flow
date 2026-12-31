/**
 * Costing primitives shared by projects, construction and agriculture. Every function runs inside the
 * caller's transaction (db() is the open transaction) and writes through the existing ledgers: stock
 * moves through `moveStock`, money through `postJournal`, expenses as ordinary accounting expenses.
 */
import { cashPaidOut, type DrawerChoice } from '../sales/cash-drawer';
import { db } from '../../db/client';
import { AppError, notFound } from '../../lib/errors';
import type { Ctx } from '../../lib/context';
import { expenseDebits } from '../../lib/gst';
import { nextNumber } from '../../lib/sequence';
import type { Prisma } from '../../generated/prisma/client';
import { METHOD_ACCOUNT, postJournal, reverseSource } from '../accounting/ledger.service';
import { moveStock, onHand, updateAverageCost, warehouseOf } from '../inventory/stock.service';
import { expenseRecordedAfterCommit } from '../customization/hooks';
import { costOut } from './views';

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

export async function ensurePackAccounts(_ctx?: Ctx) {
  const all = Object.values(PACK_ACCOUNTS);
  const have = new Set((await db().account.findMany({ where: { code: { in: all.map((a) => a.code) } }, select: { code: true } })).map((a) => a.code));
  const missing = all.filter((a) => !have.has(a.code));
  // skipDuplicates: a concurrent first use creates the same accounts; the unique code keeps one of each.
  if (missing.length) await db().account.createMany({ data: missing.map((a) => ({ code: a.code, name: a.name, type: a.type, subtype: a.subtype ?? null, system: true })), skipDuplicates: true });
}

export type Ref = { kind: string; id: string; number?: string };

/** A stock line as the pack documents keep it (site issues, input applications). */
export interface StockLine { productId: string; name: string; sku: string; unit: string; qtyMilli: number; unitCostMinor: number; valueMinor: number }

async function productsById(ids: string[]) {
  return new Map((await db().product.findMany({ where: { id: { in: ids } } })).map((p) => [p.id, p]));
}

/**
 * Issues stock out of a location as consumption (site material, farm input), valued at weighted
 * average cost, and charges the value to `debitAccount` against inventory.
 */
export async function issueStock(ctx: Ctx, input: { warehouseId: string; lines: { productId: string; qtyMilli: number }[]; ref: Ref; reason: string; debitAccount: string; memo: string; date?: Date }) {
  if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Add at least one item');
  const wh = await warehouseOf(ctx, input.warehouseId);
  const products = await productsById(input.lines.map((l) => l.productId));
  let value = 0;
  const lines: StockLine[] = [];
  for (const [i, l] of input.lines.entries()) {
    const p = products.get(l.productId);
    if (!p) throw new AppError('VALIDATION_FAILED', `Item on line ${i + 1} not found`, { fields: { [`lines.${i}.productId`]: 'Not found' } });
    if (p.kind === 'service' || p.trackInventory === false) throw new AppError('VALIDATION_FAILED', `${p.name} is not a stocked item`);
    if (p.tracking !== 'none') throw new AppError('VALIDATION_FAILED', `${p.name} is ${p.tracking}-tracked; issue it through a stock adjustment`);
    const unit = p.avgCostMinor ?? 0;
    await moveStock(ctx, { productId: p.id, warehouseId: wh.id, branchId: wh.branchId, qtyMilli: -l.qtyMilli, type: 'production_issue', unitCostMinor: unit, ref: input.ref, reason: input.reason, productName: p.name, allowNegative: false, date: input.date });
    const v = Math.round((unit * l.qtyMilli) / 1000);
    value += v;
    lines.push({ productId: p.id, name: p.name, sku: p.sku, unit: p.unit, qtyMilli: l.qtyMilli, unitCostMinor: unit, valueMinor: v });
  }
  await ensurePackAccounts(ctx);
  await postJournal(ctx, { date: input.date, memo: input.memo, source: input.ref, postingKey: `issue:${input.ref.id}`, branchId: wh.branchId, lines: [{ account: input.debitAccount, debit: value }, { account: '1200', credit: value }] });
  return { warehouse: wh, lines, valueMinor: value };
}

/** Brings produce into stock (harvest). A book value per unit, when given, moves cost out of the crop into inventory. */
export async function receiveProduce(ctx: Ctx, input: { warehouseId: string; lines: { productId: string; qtyMilli: number; unitCostMinor?: number; grade?: string }[]; ref: Ref; memo: string; date?: Date }) {
  if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Add the produce harvested');
  const wh = await warehouseOf(ctx, input.warehouseId);
  const products = await productsById(input.lines.map((l) => l.productId));
  let value = 0;
  const lines: { productId: string; name: string; unit: string; grade?: string; qtyMilli: number; unitCostMinor: number; valueMinor: number }[] = [];
  for (const [i, l] of input.lines.entries()) {
    const p = products.get(l.productId);
    if (!p) throw new AppError('VALIDATION_FAILED', `Produce on line ${i + 1} not found`, { fields: { [`lines.${i}.productId`]: 'Not found' } });
    if (p.kind === 'service' || p.trackInventory === false || p.tracking !== 'none') throw new AppError('VALIDATION_FAILED', `${p.name} cannot receive harvested stock (it must be a plain stocked item)`);
    const unit = l.unitCostMinor ?? 0;
    // Always re-average, even at zero book value: harvested units dilute the cost of any bought-in stock.
    await updateAverageCost(ctx, p.id, l.qtyMilli, unit, { purchasePrice: false });
    await moveStock(ctx, { productId: p.id, warehouseId: wh.id, branchId: wh.branchId, qtyMilli: l.qtyMilli, type: 'production_receipt', unitCostMinor: unit, ref: input.ref, reason: l.grade ? `Harvest — grade ${l.grade}` : 'Harvest', productName: p.name, date: input.date });
    const v = Math.round((unit * l.qtyMilli) / 1000);
    value += v;
    lines.push({ productId: p.id, name: p.name, unit: p.unit, grade: l.grade, qtyMilli: l.qtyMilli, unitCostMinor: unit, valueMinor: v });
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
  const tax = input.taxMinor ?? 0;
  if (!(input.amountMinor > 0)) throw new AppError('VALIDATION_FAILED', 'Enter the amount', { fields: { amountMinor: 'Must be more than zero' } });
  if (tax >= input.amountMinor) throw new AppError('VALIDATION_FAILED', 'Tax must be less than the amount', { fields: { taxMinor: 'Too high' } });
  await ensurePackAccounts(ctx);
  const account = input.accountId
    ? await db().account.findUnique({ where: { id: input.accountId } })
    : await db().account.findFirst({ where: { code: input.accountCode } });
  if (!account || account.type !== 'expense') throw new AppError('VALIDATION_FAILED', 'Choose an expense account', { fields: { accountId: 'Must be an expense account' } });
  const date = new Date(`${input.date}T12:00:00`);
  if (isNaN(+date)) throw new AppError('VALIDATION_FAILED', 'Choose a valid date', { fields: { date: 'Invalid' } });
  const number = await nextNumber('EXP', { date, fyStartMonth: ctx.settings.fyStartMonth });
  const e = await db().expense.create({
    data: {
      date, number, accountId: account.id, payee: input.payee, amountMinor: input.amountMinor, taxMinor: tax, method: input.method, reference: input.reference, note: input.note,
      branchId: input.branchId ?? null, createdBy: ctx.userId ?? null,
    },
  });
  const debits = await expenseDebits(account.code, { ...input, taxMinor: tax });
  await postJournal(ctx, {
    date, memo: `Expense ${number}${input.payee ? ` — ${input.payee}` : ''}`, source: { kind: 'expense', id: e.id, number }, postingKey: `expense:${e.id}`,
    lines: [...debits, { account: METHOD_ACCOUNT[input.method]!, credit: input.amountMinor }],
  });
  expenseRecordedAfterCommit(ctx, e, account.name);
  /** What it cost, as booked on the expense account: with its GST where that cannot be claimed. */
  return { expense: e, account, costMinor: debits[0]!.debit };
}

/** Voids an expense booked against a project or crop cycle: the journal is reversed, the cost row voided. */
export async function voidProjectExpense(ctx: Ctx, costId: string, scope: Prisma.ProjectCostWhereInput) {
  const r = await db().projectCost.updateMany({ where: { id: costId, kind: 'expense', status: 'posted', ...scope }, data: { status: 'void' } });
  const c = r.count === 1 ? await db().projectCost.findUnique({ where: { id: costId } }) : null;
  if (!c) throw new AppError('INVALID_STATE', 'This expense is already void or does not exist');
  if (c.expenseId) {
    const voided = await db().expense.updateMany({ where: { id: c.expenseId, status: 'posted' }, data: { status: 'void' } });
    if (voided.count === 1) {
      const e = await db().expense.findUnique({ where: { id: c.expenseId }, select: { id: true, number: true } });
      await reverseSource(ctx, e!.id, `Void expense ${e!.number}`);
    }
  }
  return costOut(c);
}

/** Expense ids among `ids` that were voided in Money → Expenses (so cost reports can drop them). */
export async function voidedExpenseIds(ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (!list.length) return new Set<string>();
  return new Set((await db().expense.findMany({ where: { id: { in: list }, status: 'void' }, select: { id: true } })).map((e) => e.id));
}

/** Pays a supplier (contractor) outside the goods-receipt bill allocation: supplier ledger and cash move together. */
export async function paySupplierDirect(ctx: Ctx, input: { supplierId: string; amountMinor: number; method: 'cash' | 'bank' | 'upi' | 'card' | 'other'; reference?: string; note: string; branchId?: string } & DrawerChoice) {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new AppError('VALIDATION_FAILED', 'Enter an amount', { fields: { amountMinor: 'Must be more than zero' } });
  if (!['cash', 'bank', 'upi', 'card', 'other'].includes(input.method)) throw new AppError('VALIDATION_FAILED', 'Choose how you paid');
  const supplier = await db().supplier.findUnique({ where: { id: input.supplierId }, select: { id: true, name: true } });
  if (!supplier) throw notFound('Contractor');
  const number = await nextNumber('PAY', { fyStartMonth: ctx.settings.fyStartMonth });
  const pay = await db().supplierPayment.create({ data: { number, supplierId: supplier.id, amountMinor: input.amountMinor, method: input.method, reference: input.reference, note: input.note, createdBy: ctx.userId ?? null } });
  await cashPaidOut(ctx, input.branchId, input.method, { source: 'supplier_payment', amountMinor: input.amountMinor, reason: `Paid ${supplier.name}: ${number}`, ref: { id: pay.id, number } }, input);
  await postJournal(ctx, {
    memo: `Payment ${number} to ${supplier.name} — ${input.note}`, source: { kind: 'supplier_payment', id: pay.id, number }, postingKey: `supplier-payment:${pay.id}`, branchId: input.branchId,
    lines: [{ account: '2000', debit: input.amountMinor, party: { type: 'supplier', id: supplier.id } }, { account: METHOD_ACCOUNT[input.method]!, credit: input.amountMinor }],
  });
  return pay;
}

/** Finds or creates the service product used to bill a kind of work (SAC and GST rate are editable in the catalogue). */
export async function serviceProduct(_ctx: Ctx, def: { sku: string; name: string; hsn: string; taxRate: number }) {
  const find = () => db().product.findFirst({ where: { sku: def.sku }, select: { id: true } });
  const found = await find();
  if (found) return found.id;
  const created = await db().product
    .createManyAndReturn({ data: [{ name: def.name, sku: def.sku, kind: 'service', unit: 'job', taxRate: def.taxRate, priceIncludesTax: false, trackInventory: false, tracking: 'none', hsn: def.hsn }], skipDuplicates: true, select: { id: true } });
  // Another request created it first: use that one.
  return created[0]?.id ?? (await find())!.id;
}

/** Hourly cost suggested for an employee: monthly CTC over 26 days × 8 hours. */
export const hourlyCost = (monthlyCtcMinor?: number | null) => Math.round((monthlyCtcMinor ?? 0) / (26 * 8));

type IssuedLine = { productId?: string | null; name?: string | null; qtyMilli?: number | null; unitCostMinor?: number | null };

/**
 * Puts stock issued earlier back into a location at the cost it left with (reversal of a site issue or
 * an input application). The weighted average absorbs the returned quantity at that cost; the purchase
 * price on the product is left alone. Reversals move stock as `adjustment`: the stock ledger only lets
 * issues go out and receipts come in (stock_movements_direction_chk); the ref kind names the reversal.
 */
export async function returnIssuedStock(ctx: Ctx, input: { warehouseId: string; lines: IssuedLine[]; ref: Ref; reason: string }) {
  const wh = await warehouseOf(ctx, input.warehouseId);
  for (const l of input.lines) {
    if (!l.productId || !l.qtyMilli) continue;
    await blendAverageCost(ctx, l.productId, l.qtyMilli, l.unitCostMinor ?? 0);
    await moveStock(ctx, { productId: l.productId, warehouseId: wh.id, branchId: wh.branchId, qtyMilli: l.qtyMilli, type: 'adjustment', unitCostMinor: l.unitCostMinor ?? 0, ref: input.ref, reason: input.reason, productName: l.name ?? undefined });
  }
}

/** Takes received stock back out (reversal of a harvest). Fails with INSUFFICIENT_STOCK when it has already been sold or moved. */
export async function takeBackReceivedStock(ctx: Ctx, input: { warehouseId: string; lines: IssuedLine[]; ref: Ref; reason: string }) {
  const wh = await warehouseOf(ctx, input.warehouseId);
  for (const l of input.lines) {
    if (!l.productId || !l.qtyMilli) continue;
    await moveStock(ctx, { productId: l.productId, warehouseId: wh.id, branchId: wh.branchId, qtyMilli: -l.qtyMilli, type: 'adjustment', unitCostMinor: l.unitCostMinor ?? 0, ref: input.ref, reason: input.reason, productName: l.name ?? undefined, allowNegative: false });
    if ((l.unitCostMinor ?? 0) > 0) await blendAverageCost(ctx, l.productId, -l.qtyMilli, l.unitCostMinor ?? 0);
  }
}

/** Weighted average after `qtyMilli` (negative to remove) at `unitCostMinor`, computed before the movement is applied. */
async function blendAverageCost(ctx: Ctx, productId: string, qtyMilli: number, unitCostMinor: number) {
  const p = await db().product.findUnique({ where: { id: productId }, select: { avgCostMinor: true } });
  if (!p) return;
  const current = Math.max(0, Number(await onHand(ctx, productId)));
  const after = current + qtyMilli;
  const avg = after <= 0 ? p.avgCostMinor : Math.max(0, Math.round((current * p.avgCostMinor + qtyMilli * unitCostMinor) / after));
  await db().product.update({ where: { id: productId }, data: { avgCostMinor: avg } });
}

/** Who is acting, for reversal records. */
export const actor = (ctx: Ctx) => ({ kind: 'user' as const, id: ctx.userId, name: ctx.userName });
