import { Types } from 'mongoose';
import { calculateDocument, effectivePrice, stateCodeOf, type CalcLineInput, grossWithWastage, wholeQtyError } from '@godevsflow/shared/billing';
import { AppError, notFound } from '../../lib/errors';
import type { Ctx } from '../../lib/context';
import { nextNumber } from '../../lib/sequence';
import { Branch, Organization, Warehouse } from '../../models';
import { Category, Customer, DocumentTemplate, Product, Recipe, RegisterShift, SalesInvoice, Serial, StockBalance, CustomerReceipt } from '../../models/business';
import { METHOD_ACCOUNT, postJournal, reverseSource } from '../accounting/ledger.service';
import { customFieldDefs } from '../customization/custom-fields';
import { saleCreatedAfterCommit, saleVoidedAfterCommit } from '../customization/hooks';
import { allocateBatches, moveStock, sellSerials } from '../inventory/stock.service';
import { documentNumber } from './numbering';

export interface SaleLineInput {
  productId: string;
  qtyMilli: number;
  unitPriceMinor?: number;
  discountRate?: number;
  discountMinor?: number;
  batchId?: string;
  serialNos?: string[];
  note?: string;
  staffId?: string;
  /** Free-text line name override (e.g. "Paneer tikka + extra cheese"). */
  name?: string;
  lineRef?: string;
  /** GST rate to bill at instead of the item's current rate (hotel tariff slab, or the quoted rate on quotation conversion). Honoured only for trusted callers: `trustedRates` on quoteSale, `trustedPrices` on createSale. */
  taxRate?: number;
}

export interface SaleInput {
  branchId: string;
  warehouseId?: string;
  customerId?: string;
  newCustomer?: { name: string; phone?: string; gstin?: string; stateCode?: string };
  lines: SaleLineInput[];
  billDiscountMinor?: number;
  payments: { method: string; amountMinor: number; reference?: string; creditNoteId?: string }[];
  tenderedMinor?: number;
  prescription?: { doctorName?: string; rxNo?: string; patientName?: string };
  notes?: string;
  idempotencyKey?: string;
  source?: { kind: string; id?: Types.ObjectId; number?: string };
  /** Internal callers (restaurant, job cards) price lines themselves. */
  trustedPrices?: boolean;
  /** Supply whose place of supply is the seller's own location (e.g. hotel accommodation at the property): always CGST + SGST. */
  intraState?: boolean;
  /** Org custom field values, already validated by the route. */
  custom?: Record<string, unknown>;
  /**
   * True when the route validated the sales-invoice custom fields with the user (New bill, quotation
   * conversion): required fields were enforced there. Invoices raised automatically by other modules
   * (online orders, restaurant, hotel, salon, …) leave it unset: a missing required field must not
   * block those operations, so it is recorded on the invoice as a warning (`customWarnings`) instead.
   */
  customChecked?: boolean;
}

export async function branchContext(ctx: Ctx, branchId: string, warehouseId?: string) {
  const branch = await Branch.findOne({ _id: branchId, archivedAt: null }, null, { session: ctx.session }).lean();
  if (!branch) throw notFound('Branch');
  const warehouse = warehouseId
    ? await Warehouse.findOne({ _id: warehouseId, branchId: branch._id, archivedAt: null }, null, { session: ctx.session }).lean()
    : (await Warehouse.findOne({ branchId: branch._id, archivedAt: null, type: 'store' }, null, { session: ctx.session }).lean()) ??
      (await Warehouse.findOne({ branchId: branch._id, archivedAt: null }, null, { session: ctx.session }).lean());
  if (!warehouse) throw new AppError('VALIDATION_FAILED', 'This branch has no stock location', { fields: { warehouseId: 'Choose a stock location' } });
  const org = await Organization.findById(branch.organizationId, null, { session: ctx.session }).lean();
  const sellerState = stateCodeOf(branch.gstin) ?? stateCodeOf(branch.address?.state) ?? stateCodeOf(org?.gstin) ?? stateCodeOf(org?.address?.state);
  return { branch, warehouse, org, sellerState };
}

/** Effective selling price: active offer > wholesale tier > list price. */
export function priceFor(p: { salePriceMinor?: number | null; wholesalePriceMinor?: number | null; offer?: { priceMinor?: number | null; from?: Date | null; to?: Date | null } | null }, tier?: string | null, at = new Date()) {
  return effectivePrice(p, tier, at);
}

const SCHEDULED = new Set(['H', 'H1', 'X']);

/**
 * Prices a bill exactly as createSale would (tier prices, place of supply, rounding) without writing anything.
 * Billing screens use it so the amount a cashier collects is the server's amount, GST included.
 */
export async function quoteSale(ctx: Ctx, input: Pick<SaleInput, 'branchId' | 'customerId' | 'lines' | 'billDiscountMinor' | 'intraState'>, opts: { /** honour per-line `taxRate` (quoted rate) */ trustedRates?: boolean } = {}) {
  const { session } = ctx;
  const { sellerState } = await branchContext(ctx, input.branchId);
  const customer = input.customerId ? await Customer.findOne({ _id: input.customerId, archivedAt: null }, null, { session }).lean() : null;
  const buyerState = customer?.stateCode ?? stateCodeOf(customer?.gstin);
  const interState = !input.intraState && Boolean(buyerState && sellerState && buyerState !== sellerState);
  const products = await Product.find({ _id: { $in: [...new Set(input.lines.map((l) => l.productId))] } }, null, { session }).lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const calc = calculateDocument(
    input.lines.map((l) => {
      const p = byId.get(l.productId);
      const taxRate = opts.trustedRates && l.taxRate != null ? l.taxRate : p?.taxRate ?? 0;
      return { qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor ?? (p ? priceFor(p, customer?.priceTier) : 0), discountRate: l.discountRate, discountMinor: l.discountMinor, taxRate, cessRate: p?.cessRate ?? 0, priceIncludesTax: p?.priceIncludesTax ?? true };
    }),
    { interState, billDiscountMinor: input.billDiscountMinor, roundToRupee: ctx.settings.roundToRupee },
  );
  const { lines, taxSummary, ...totals } = calc;
  void lines; void taxSummary;
  return { ...totals, interState };
}

export async function createSale(ctx: Ctx, input: SaleInput) {
  const { session } = ctx;
  if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Add at least one item to the bill');
  if (input.idempotencyKey) {
    const existing = await SalesInvoice.findOne({ idempotencyKey: input.idempotencyKey }, null, { session }).lean();
    if (existing) return existing;
  }
  const { branch, warehouse, sellerState } = await branchContext(ctx, input.branchId, input.warehouseId);

  // customer
  let customer = input.customerId ? await Customer.findOne({ _id: input.customerId, archivedAt: null }, null, { session }).lean() : null;
  if (input.customerId && !customer) throw notFound('Customer');
  if (!customer && input.newCustomer?.name) {
    const phone = input.newCustomer.phone?.trim() || undefined;
    customer = phone ? await Customer.findOne({ phone }, null, { session }).lean() : null;
    if (!customer) {
      const [c] = await Customer.create([{ name: input.newCustomer.name.trim(), phone, gstin: input.newCustomer.gstin, stateCode: input.newCustomer.stateCode ?? stateCodeOf(input.newCustomer.gstin) }], { session });
      customer = await Customer.findById(c!._id, null, { session }).lean();
    }
  }
  const buyerState = customer?.stateCode ?? stateCodeOf(customer?.gstin);
  const interState = !input.intraState && Boolean(buyerState && sellerState && buyerState !== sellerState);

  // products
  const ids = [...new Set(input.lines.map((l) => l.productId))];
  const products = await Product.find({ _id: { $in: ids }, status: 'active' }, null, { session }).lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const canEditPrice = ctx.can('catalog.price.edit');
  const calcLines: CalcLineInput[] = input.lines.map((l, i) => {
    const p = byId.get(l.productId);
    if (!p) throw new AppError('VALIDATION_FAILED', `Item on line ${i + 1} is not available`, { fields: { [`lines.${i}.productId`]: 'Item not found' } });
    const whole = wholeQtyError(p, l.qtyMilli);
    if (whole) throw new AppError('VALIDATION_FAILED', whole, { fields: { [`lines.${i}.qtyMilli`]: 'Whole number' } });
    const listPrice = priceFor(p, customer?.priceTier);
    let price = listPrice;
    if (l.unitPriceMinor != null && l.unitPriceMinor !== listPrice) {
      if (!(input.trustedPrices || canEditPrice || listPrice === 0)) throw new AppError('FORBIDDEN', `You cannot change the price of ${p.name}`, { permission: 'catalog.price.edit' });
      price = l.unitPriceMinor;
    }
    const taxRate = input.trustedPrices && l.taxRate != null ? l.taxRate : p.taxRate ?? 0;
    return { qtyMilli: l.qtyMilli, unitPriceMinor: price, discountRate: l.discountRate, discountMinor: l.discountMinor, taxRate, cessRate: p.cessRate ?? 0, priceIncludesTax: p.priceIncludesTax ?? true };
  });
  const noReturnCats = new Set((await Category.find({ _id: { $in: products.map((p) => p.categoryId).filter(Boolean) }, nonReturnable: true }, { _id: 1 }, { session }).lean()).map((c) => String(c._id)));
  const nonReturnable = (p: (typeof products)[number]) => Boolean(p.nonReturnable || (p.categoryId && noReturnCats.has(String(p.categoryId))));

  let calc;
  try {
    calc = calculateDocument(calcLines, { interState, billDiscountMinor: input.billDiscountMinor, roundToRupee: ctx.settings.roundToRupee });
  } catch (e) {
    throw new AppError('VALIDATION_FAILED', (e as Error).message);
  }

  // discount authority
  if (calc.subtotalMinor > 0 && calc.discountMinor * 10_000 > calc.subtotalMinor * ctx.settings.cashierDiscountLimitRate && !ctx.can('pos.discount.approve')) {
    throw new AppError('FORBIDDEN', `Discounts above ${ctx.settings.cashierDiscountLimitRate / 100}% need a manager`, { permission: 'pos.discount.approve' });
  }

  // prescription rule (pharmacy)
  const needsRx = input.lines.some((l) => SCHEDULED.has(byId.get(l.productId)?.drug?.schedule ?? ''));
  if (needsRx && !(input.prescription?.doctorName?.trim() && input.prescription?.rxNo?.trim())) {
    throw new AppError('VALIDATION_FAILED', 'This bill has scheduled medicines. Record the doctor and prescription number.', { fields: { prescription: 'Prescription details required' } });
  }

  // payments
  const total = calc.totalMinor;
  const payments = input.payments.filter((p) => p.amountMinor > 0);
  for (const p of payments) if (!METHOD_ACCOUNT[p.method]) throw new AppError('VALIDATION_FAILED', `Unknown payment method ${p.method}`);
  let paid = payments.reduce((a, p) => a + p.amountMinor, 0);
  let change = 0;
  const cash = payments.find((p) => p.method === 'cash');
  if (paid > total) {
    // Overpayment is only possible in cash: it becomes change.
    const over = paid - total;
    if (!cash || cash.amountMinor < over) throw new AppError('VALIDATION_FAILED', 'Payments exceed the bill total');
    cash.amountMinor -= over;
    change = over;
    paid = total;
  }
  const balance = total - paid;
  if (balance > 0) {
    if (!customer) throw new AppError('VALIDATION_FAILED', 'Select a customer to bill on credit', { fields: { customerId: 'Required for credit sales' } });
    const limit = customer.creditLimitMinor ?? 0;
    if ((limit === 0 || (customer.balanceMinor ?? 0) + balance > limit) && !ctx.can('wholesale.credit.approve')) {
      throw new AppError('CREDIT_LIMIT', limit === 0 ? `${customer.name} has no credit limit. Collect payment or set a limit.` : `This bill takes ${customer.name} over their credit limit`, { limitMinor: limit, balanceMinor: customer.balanceMinor });
    }
  }

  const date = new Date();
  const number = await documentNumber(ctx, 'INV', branch, date);
  const invoiceId = new Types.ObjectId();
  const ref = { kind: 'sales_invoice', id: invoiceId, number };

  // store credit and loyalty redemption
  for (const p of payments) {
    if (p.method === 'credit_note') {
      if (!p.creditNoteId) throw new AppError('VALIDATION_FAILED', 'Choose the credit note to redeem');
      const r = await SalesInvoice.updateOne({ _id: p.creditNoteId, kind: 'credit_note', balanceMinor: { $gte: p.amountMinor } }, { $inc: { balanceMinor: -p.amountMinor } }, { session });
      if (r.modifiedCount !== 1) throw new AppError('INVALID_STATE', 'The credit note does not have enough balance');
    }
  }
  const loyaltyPay = payments.filter((p) => p.method === 'loyalty').reduce((a, p) => a + p.amountMinor, 0);
  let loyaltyRedeemed = 0;
  if (loyaltyPay > 0) {
    if (!customer) throw new AppError('VALIDATION_FAILED', 'Loyalty points need a customer');
    loyaltyRedeemed = Math.ceil(loyaltyPay / ctx.settings.loyaltyPointValueMinor);
    const r = await Customer.updateOne({ _id: customer._id, loyaltyPoints: { $gte: loyaltyRedeemed } }, { $inc: { loyaltyPoints: -loyaltyRedeemed } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('INVALID_STATE', 'Not enough loyalty points');
  }

  // stock
  let costTotal = 0;
  const lines = [];
  for (const [i, l] of input.lines.entries()) {
    const p = byId.get(l.productId)!;
    const c = calc.lines[i]!;
    const lineDoc = {
      productId: p._id, name: l.name?.trim() || p.name, sku: p.sku, hsn: p.hsn, unit: p.unit,
      qtyMilli: l.qtyMilli, unitPriceMinor: calcLines[i]!.unitPriceMinor, mrpMinor: p.mrpMinor, discountRate: l.discountRate,
      cessRate: p.cessRate, priceIncludesTax: p.priceIncludesTax, ...c,
      costMinor: 0, batches: [] as { batchId: Types.ObjectId; batchNo: string; expiryDate?: Date | null; qtyMilli: number }[], serialNos: [] as string[],
      note: l.note, staffId: l.staffId ? new Types.ObjectId(l.staffId) : undefined, lineRef: l.lineRef,
      ...(nonReturnable(p) ? { nonReturnable: true } : {}),
    };
    // Menu items with a recipe consume ingredients whether or not the dish itself is stocked.
    const recipe = p.kind === 'menu_item' ? await Recipe.findOne({ productId: p._id }, null, { session }).lean() : null;
    if (recipe?.ingredients.length || (p.kind !== 'service' && p.trackInventory !== false)) {
      if (recipe?.ingredients.length) {
        const ingIds = recipe.ingredients.map((x) => x.productId);
        const ings = new Map((await Product.find({ _id: { $in: ingIds } }, null, { session }).lean()).map((x) => [String(x._id), x]));
        for (const ing of recipe.ingredients) {
          const ip = ings.get(String(ing.productId));
          if (!ip || ip.trackInventory === false) continue;
          // Net quantity per portion × portions, grossed up for the expected preparation wastage.
          const q = grossWithWastage(Math.round((ing.qtyMilli * l.qtyMilli) / 1000), ing.wastageRate ?? 0);
          if (q <= 0) continue;
          await moveStock(ctx, { productId: ip._id, warehouseId: warehouse._id, branchId: branch._id, qtyMilli: -q, type: 'sale', unitCostMinor: ip.avgCostMinor ?? 0, ref, reason: `Recipe: ${p.name}`, productName: ip.name, allowNegative: ctx.settings.negativeStock === 'allow' });
          lineDoc.costMinor += Math.round(((ip.avgCostMinor ?? 0) * q) / 1000);
        }
      } else if (p.tracking === 'batch') {
        const alloc = await allocateBatches(ctx, p._id, warehouse._id, l.qtyMilli, { batchId: l.batchId ? new Types.ObjectId(l.batchId) : undefined, productName: p.name });
        for (const a of alloc) await moveStock(ctx, { productId: p._id, warehouseId: warehouse._id, branchId: branch._id, batchId: a.batchId, qtyMilli: -a.qtyMilli, type: 'sale', unitCostMinor: p.avgCostMinor ?? 0, ref, productName: p.name, allowNegative: false });
        lineDoc.batches = alloc;
        lineDoc.costMinor = Math.round(((p.avgCostMinor ?? 0) * l.qtyMilli) / 1000);
      } else if (p.tracking === 'serial') {
        if (l.qtyMilli % 1000 !== 0 || (l.serialNos?.length ?? 0) !== l.qtyMilli / 1000) throw new AppError('VALIDATION_FAILED', `Scan ${l.qtyMilli / 1000} serial number(s) for ${p.name}`, { fields: { [`lines.${i}.serialNos`]: 'Serial numbers required' } });
        const sns = await sellSerials(ctx, p._id, warehouse._id, l.serialNos!, { invoiceId, number, customerName: customer?.name, customerPhone: customer?.phone ?? undefined }, p.warrantyMonths);
        const cost = (await Serial.find({ productId: p._id, serialNo: { $in: sns } }, { costMinor: 1 }, { session }).lean()).reduce((a, s) => a + (s.costMinor ?? p.avgCostMinor ?? 0), 0);
        await moveStock(ctx, { productId: p._id, warehouseId: warehouse._id, branchId: branch._id, qtyMilli: -l.qtyMilli, type: 'sale', unitCostMinor: Math.round(cost / (l.qtyMilli / 1000)), ref, serialNos: sns, productName: p.name, allowNegative: false });
        lineDoc.serialNos = sns;
        lineDoc.costMinor = cost;
      } else {
        await moveStock(ctx, { productId: p._id, warehouseId: warehouse._id, branchId: branch._id, qtyMilli: -l.qtyMilli, type: 'sale', unitCostMinor: p.avgCostMinor ?? 0, ref, productName: p.name });
        lineDoc.costMinor = Math.round(((p.avgCostMinor ?? 0) * l.qtyMilli) / 1000);
      }
    }
    costTotal += lineDoc.costMinor;
    lines.push(lineDoc);
  }

  // shift (cash drawer) — the user's open shift at this branch, if any
  const shift = await RegisterShift.findOne({ branchId: branch._id, status: 'open', openedBy: ctx.userId }, { _id: 1 }, { session }).lean();

  const earned = customer && ctx.settings.loyaltyPointsPer100 > 0 ? Math.floor((total - loyaltyPay) / 10_000) * ctx.settings.loyaltyPointsPer100 : 0;
  if (earned > 0) await Customer.updateOne({ _id: customer!._id }, { $inc: { loyaltyPoints: earned } }, { session });

  // Snapshot which template version this invoice is issued with, so reprints look the same forever.
  const tplType = 'sales_invoice';
  const template = await DocumentTemplate.findOne({ docType: tplType, status: 'active', isDefault: true }, { _id: 1, version: 1 }, { session }).lean()
    ?? await DocumentTemplate.findOne({ docType: tplType, status: 'active' }, { _id: 1, version: 1 }, { session }).sort({ updatedAt: -1 }).lean();

  // Required custom fields the route did not check with a user (automatic invoices): warn, never block.
  let customWarnings: string[] | undefined;
  if (!input.customChecked) {
    const missing = (await customFieldDefs('sales_invoice')).filter((d) => d.required && [undefined, null, ''].includes(input.custom?.[d.key] as never));
    if (missing.length) customWarnings = missing.map((d) => `${d.label} was not filled in`);
  }

  const [inv] = await SalesInvoice.create([{
    template: template ? { id: template._id, version: template.version } : undefined,
    ...(input.custom && Object.keys(input.custom).length ? { custom: input.custom } : {}),
    ...(customWarnings ? { customWarnings } : {}),
    _id: invoiceId, number, kind: 'invoice', date, branchId: branch._id, warehouseId: warehouse._id, shiftId: shift?._id,
    customerId: customer?._id,
    customer: customer ? { name: customer.name, phone: customer.phone, gstin: customer.gstin, stateCode: buyerState, address: [customer.address?.line1, customer.address?.city].filter(Boolean).join(', ') } : undefined,
    placeOfSupply: input.intraState ? sellerState : buyerState ?? sellerState, interState, lines,
    billDiscountMinor: input.billDiscountMinor ?? 0,
    subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor,
    igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, roundOffMinor: calc.roundOffMinor, totalMinor: total, taxSummary: calc.taxSummary,
    payments: payments.map((p) => ({ ...p, creditNoteId: p.creditNoteId ? new Types.ObjectId(p.creditNoteId) : undefined })),
    paidMinor: paid, balanceMinor: balance, tenderedMinor: input.tenderedMinor, changeMinor: change,
    status: balance === 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
    source: input.source, prescription: needsRx || input.prescription?.rxNo ? input.prescription : undefined,
    loyaltyEarned: earned, loyaltyRedeemed, notes: input.notes, idempotencyKey: input.idempotencyKey, costMinor: costTotal,
    createdBy: ctx.userId, createdByName: ctx.userName,
  }], { session });

  // accounting: revenue and tax, settlement, cost of sales
  const goodsTaxable = lines.filter((l) => byId.get(String(l.productId))?.kind !== 'service').reduce((a, l) => a + (l.taxableMinor ?? 0), 0);
  const party = customer ? { type: 'customer' as const, id: customer._id } : undefined;
  await postJournal(ctx, {
    date, memo: `Sale ${number}`, source: ref, postingKey: `sale:${invoiceId}`, branchId: branch._id,
    lines: [
      ...payments.map((p) => ({ account: METHOD_ACCOUNT[p.method]!, debit: p.amountMinor, note: p.method })),
      { account: '1100', debit: balance, party },
      { account: '4000', credit: goodsTaxable },
      { account: '4100', credit: calc.taxableMinor - goodsTaxable },
      { account: '2100', credit: calc.cgstMinor },
      { account: '2101', credit: calc.sgstMinor },
      { account: '2102', credit: calc.igstMinor },
      { account: '2103', credit: calc.cessMinor },
      { account: '6400', credit: calc.roundOffMinor },
    ],
  });
  if (costTotal > 0) await postJournal(ctx, { date, memo: `Cost of sale ${number}`, source: ref, postingKey: `cogs:${invoiceId}`, branchId: branch._id, lines: [{ account: '5000', debit: costTotal }, { account: '1200', credit: costTotal }] });
  const created = (await SalesInvoice.findById(inv!._id, null, { session: ctx.session }).lean())!;
  // Workflow triggers fire here, once per new invoice, after the caller's transaction commits.
  saleCreatedAfterCommit(ctx, created);
  return created;
}

export interface ReturnInput {
  lines: { index: number; qtyMilli: number }[];
  refundMethod: 'cash' | 'upi' | 'card' | 'bank' | 'store_credit' | 'adjust_balance';
  reason: string;
  restock?: boolean;
  idempotencyKey?: string;
  /** Goods that never reached the customer (courier RTO) come back even when non-returnable. */
  allowNonReturnable?: boolean;
}

/** Sales return → credit note. Restores stock (to the original batches/serials), reverses revenue, tax and cost proportionally. */
export async function createReturn(ctx: Ctx, invoiceId: Types.ObjectId, input: ReturnInput) {
  const { session } = ctx;
  if (input.idempotencyKey) {
    const existing = await SalesInvoice.findOne({ idempotencyKey: input.idempotencyKey }, null, { session }).lean();
    if (existing) return existing;
  }
  const inv = await SalesInvoice.findOne({ _id: invoiceId, kind: 'invoice' }, null, { session }).lean();
  if (!inv) throw notFound('Invoice');
  if (inv.status === 'void') throw new AppError('INVALID_STATE', 'A voided invoice cannot be returned');
  const warehouseId = inv.warehouseId as Types.ObjectId;
  const branchId = inv.branchId as Types.ObjectId;
  const customerId = inv.customerId as Types.ObjectId | undefined;
  if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Choose the items being returned');

  const restock = input.restock !== false;
  const calcLines: CalcLineInput[] = [];
  const picked = input.lines.map((r) => {
    const l = inv.lines[r.index];
    if (!l) throw new AppError('VALIDATION_FAILED', `Line ${r.index + 1} does not exist`);
    const left = (l.qtyMilli ?? 0) - (l.returnedQtyMilli ?? 0);
    if (r.qtyMilli <= 0 || r.qtyMilli > left) throw new AppError('VALIDATION_FAILED', `You can return at most ${left / 1000} of ${l.name}`);
    if (l.serialNos?.length && r.qtyMilli % 1000 !== 0) throw new AppError('VALIDATION_FAILED', 'Serialised items are returned whole');
    if (l.nonReturnable && !input.allowNonReturnable) throw new AppError('VALIDATION_FAILED', `${l.name} is non-returnable, as printed on the invoice terms. Remove it from the return.`, { fields: { [`lines.${r.index}`]: 'Non-returnable item' } });
    const share = (v: number | null | undefined) => Math.round(((v ?? 0) * r.qtyMilli) / (l.qtyMilli ?? 1));
    calcLines.push({ qtyMilli: r.qtyMilli, unitPriceMinor: l.unitPriceMinor ?? 0, discountMinor: share(l.discountMinor), taxRate: l.taxRate ?? 0, cessRate: l.cessRate ?? 0, priceIncludesTax: l.priceIncludesTax ?? true });
    return { r, l, cost: share(l.costMinor) };
  });
  const calc = calculateDocument(calcLines, { interState: inv.interState ?? false, roundToRupee: ctx.settings.roundToRupee });
  const total = calc.totalMinor;
  if (input.refundMethod === 'adjust_balance' && total > (inv.balanceMinor ?? 0)) throw new AppError('VALIDATION_FAILED', 'The refund is larger than the amount due on this invoice. Refund the rest in cash or store credit.');
  if (input.refundMethod === 'store_credit' && !customerId) throw new AppError('VALIDATION_FAILED', 'Store credit needs a customer on the original invoice');

  const branch = await Branch.findById(inv.branchId, { code: 1 }, { session }).lean();
  const number = await documentNumber(ctx, 'CN', { _id: branchId, code: branch?.code });
  const cnId = new Types.ObjectId();
  const ref = { kind: 'credit_note', id: cnId, number };

  const products = new Map((await Product.find({ _id: { $in: picked.map((x) => x.l.productId) } }, null, { session }).lean()).map((p) => [String(p._id), p]));
  let costBack = 0;
  const lines = [];
  for (const [i, { r, l, cost }] of picked.entries()) {
    const p = products.get(String(l.productId));
    let serials: string[] = [];
    const batches: { batchId: Types.ObjectId; batchNo: string; qtyMilli: number }[] = [];
    if (restock && p && p.kind !== 'service' && p.trackInventory !== false && p.kind !== 'menu_item') {
      if (l.serialNos?.length) {
        const already = (l.returnedQtyMilli ?? 0) / 1000;
        serials = l.serialNos.slice(already, already + r.qtyMilli / 1000);
        for (const sn of serials) await Serial.updateOne({ productId: p._id, serialNo: sn, status: 'sold' }, { $set: { status: 'in_stock', warehouseId: inv.warehouseId }, $unset: { sale: 1, warrantyUntil: 1 } }, { session });
        await moveStock(ctx, { productId: p._id, warehouseId, branchId, qtyMilli: r.qtyMilli, type: 'sale_return', unitCostMinor: Math.round(cost / (r.qtyMilli / 1000)), ref, serialNos: serials });
      } else if (l.batches?.length) {
        let left = r.qtyMilli;
        for (const b of l.batches) {
          if (left <= 0) break;
          const q = Math.min(left, b.qtyMilli ?? 0);
          await moveStock(ctx, { productId: p._id, warehouseId, branchId, batchId: b.batchId as Types.ObjectId, qtyMilli: q, type: 'sale_return', unitCostMinor: p.avgCostMinor ?? 0, ref });
          batches.push({ batchId: b.batchId as Types.ObjectId, batchNo: b.batchNo!, qtyMilli: q });
          left -= q;
        }
      } else {
        await moveStock(ctx, { productId: p._id, warehouseId, branchId, qtyMilli: r.qtyMilli, type: 'sale_return', unitCostMinor: Math.round((cost * 1000) / r.qtyMilli), ref });
      }
      costBack += cost;
    }
    // Guarded increment: concurrent returns can never return more than was sold.
    const guard = await SalesInvoice.updateOne(
      { _id: inv._id, [`lines.${r.index}.returnedQtyMilli`]: { $lte: (l.qtyMilli ?? 0) - r.qtyMilli } },
      { $inc: { [`lines.${r.index}.returnedQtyMilli`]: r.qtyMilli } },
      { session },
    );
    if (guard.modifiedCount !== 1) throw new AppError('INVALID_STATE', `${l.name} was already returned`);
    const c = calc.lines[i]!;
    lines.push({ productId: l.productId, name: l.name, sku: l.sku, hsn: l.hsn, unit: l.unit, qtyMilli: r.qtyMilli, unitPriceMinor: l.unitPriceMinor, cessRate: l.cessRate, priceIncludesTax: l.priceIncludesTax, ...c, costMinor: restock ? cost : 0, batches, serialNos: serials });
  }

  if (input.refundMethod === 'adjust_balance') {
    const left = (inv.balanceMinor ?? 0) - total;
    await SalesInvoice.updateOne({ _id: inv._id }, { $set: { balanceMinor: left, ...(left === 0 ? { status: 'paid' } : {}) } }, { session });
  }

  const refund = input.refundMethod;
  const [cn] = await SalesInvoice.create([{
    _id: cnId, number, kind: 'credit_note', date: new Date(), branchId, warehouseId,
    customerId, customer: inv.customer, placeOfSupply: inv.placeOfSupply, interState: inv.interState, lines,
    subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor,
    igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, roundOffMinor: calc.roundOffMinor, totalMinor: total, taxSummary: calc.taxSummary,
    payments: refund === 'store_credit' || refund === 'adjust_balance' ? [] : [{ method: refund, amountMinor: total }],
    paidMinor: total, balanceMinor: refund === 'store_credit' ? total : 0,
    status: refund === 'store_credit' ? 'store_credit' : 'refunded',
    originalInvoiceId: inv._id, originalNumber: inv.number, notes: input.reason, idempotencyKey: input.idempotencyKey, costMinor: costBack,
    createdBy: ctx.userId, createdByName: ctx.userName,
  }], { session });

  const settle = refund === 'store_credit' ? { account: '2200', credit: total } : refund === 'adjust_balance' ? { account: '1100', credit: total, party: { type: 'customer' as const, id: customerId! } } : { account: METHOD_ACCOUNT[refund]!, credit: total };
  const goods = lines.filter((l) => products.get(String(l.productId))?.kind !== 'service').reduce((a, l) => a + (l.taxableMinor ?? 0), 0);
  await postJournal(ctx, {
    memo: `Sales return ${number} against ${inv.number}`, source: ref, postingKey: `return:${cnId}`, branchId,
    lines: [
      { account: '4000', debit: goods }, { account: '4100', debit: calc.taxableMinor - goods },
      { account: '2100', debit: calc.cgstMinor }, { account: '2101', debit: calc.sgstMinor }, { account: '2102', debit: calc.igstMinor }, { account: '2103', debit: calc.cessMinor },
      { account: '6400', debit: calc.roundOffMinor }, settle,
    ],
  });
  if (costBack > 0) await postJournal(ctx, { memo: `Stock back from ${number}`, source: ref, postingKey: `return-cost:${cnId}`, branchId, lines: [{ account: '1200', debit: costBack }, { account: '5000', credit: costBack }] });
  return (await SalesInvoice.findById(cn!._id, null, { session: ctx.session }).lean())!;
}

/** Voids an invoice entirely: stock comes back, every posting is reversed. Not allowed once returned or collected against. */
export async function voidSale(ctx: Ctx, invoiceId: Types.ObjectId, reason: string) {
  const { session } = ctx;
  const inv = await SalesInvoice.findOne({ _id: invoiceId, kind: 'invoice' }, null, { session }).lean();
  if (!inv) throw notFound('Invoice');
  if (inv.status === 'void') throw new AppError('INVALID_STATE', 'This invoice is already void');
  if (inv.lines.some((l) => (l.returnedQtyMilli ?? 0) > 0)) throw new AppError('INVALID_STATE', 'Items on this invoice were returned. Use a return instead of voiding.');
  if (await CustomerReceipt.exists({ 'allocations.invoiceId': inv._id }).session(session ?? null)) throw new AppError('INVALID_STATE', 'Payments were collected against this invoice. Use a return instead.');
  const ref = { kind: 'sales_invoice_void', id: inv._id, number: inv.number };
  const movements = await (await import('../../models/business')).StockMovement.find({ 'ref.id': inv._id, type: 'sale' }, null, { session }).lean();
  for (const m of movements) {
    await moveStock(ctx, { productId: m.productId, warehouseId: m.warehouseId, branchId: m.branchId, batchId: m.batchId, qtyMilli: -m.qtyMilli, type: 'sale_return', unitCostMinor: m.unitCostMinor ?? 0, ref, reason: `Void: ${reason}`, serialNos: m.serialNos });
    if (m.serialNos?.length) await Serial.updateMany({ productId: m.productId, serialNo: { $in: m.serialNos } }, { $set: { status: 'in_stock', warehouseId: m.warehouseId }, $unset: { sale: 1, warrantyUntil: 1 } }, { session });
  }
  for (const p of inv.payments) {
    if (p.method === 'credit_note' && p.creditNoteId) await SalesInvoice.updateOne({ _id: p.creditNoteId as Types.ObjectId }, { $inc: { balanceMinor: p.amountMinor ?? 0 } }, { session });
  }
  if (inv.customerId && ((inv.loyaltyEarned ?? 0) || (inv.loyaltyRedeemed ?? 0))) {
    await Customer.updateOne({ _id: inv.customerId as Types.ObjectId }, { $inc: { loyaltyPoints: (inv.loyaltyRedeemed ?? 0) - (inv.loyaltyEarned ?? 0) } }, { session });
  }
  await reverseSource(ctx, inv._id, `Void ${inv.number}: ${reason}`);
  await undoSourceBilling(ctx, inv as { _id: Types.ObjectId; source?: { kind?: string | null; id?: unknown } | null });
  const r = await SalesInvoice.updateOne({ _id: inv._id, status: { $ne: 'void' } }, { $set: { status: 'void', voidedAt: new Date(), voidReason: reason, balanceMinor: 0 } }, { session });
  if (r.modifiedCount !== 1) throw new AppError('INVALID_STATE', 'This invoice is already void');
  saleVoidedAfterCommit(ctx, inv, reason);
  return { ...inv, status: 'void' as const, voidReason: reason };
}

/**
 * Invoices raised by a pack record (a project milestone, a student's fee instalments) leave that record
 * marked as billed or paid. Voiding the invoice puts the record back, so it can be billed again and dues
 * stay right. Packs whose records cannot simply be put back are refused a void at the route
 * (`VOID_BLOCKED_SOURCES`) and use a return instead.
 */
async function undoSourceBilling(ctx: Ctx, inv: { _id: Types.ObjectId; source?: { kind?: string | null; id?: unknown } | null }) {
  const { session } = ctx;
  const kind = inv.source?.kind;
  if (kind === 'project_milestone') {
    const { Milestone } = await import('../../models/projects');
    await Milestone.updateOne({ invoiceId: inv._id, status: 'billed' }, { $set: { status: 'completed' }, $unset: { invoiceId: 1, invoiceNumber: 1, billedAt: 1 } }, { session });
  } else if (kind === 'education_fee') {
    const { Enrolment } = await import('../../models/education');
    const e = await Enrolment.findOne({ 'receipts.invoiceId': inv._id }, null, { session }).lean();
    const receipt = e?.receipts?.find((r) => String(r.invoiceId) === String(inv._id));
    if (!e || !receipt) return;
    const back = new Map((receipt.allocations ?? []).map((a) => [String(a.instalmentId), a.amountMinor ?? 0]));
    const instalments = e.instalments.map((i) => ({ ...i, paidMinor: Math.max(0, (i.paidMinor ?? 0) - (back.get(String(i._id)) ?? 0)) }));
    await Enrolment.updateOne({ _id: e._id }, { $set: { instalments }, $inc: { paidMinor: -(receipt.amountMinor ?? 0) }, $pull: { receipts: { invoiceId: inv._id } } }, { session });
  }
}

/** Source kinds whose pack record has moved on (delivered, shipped, checked out, sessions used): void is refused; issue a return. */
export const VOID_BLOCKED_SOURCES: Record<string, string> = {
  hotel_stay: 'a hotel stay', job_card: 'a job card', alteration: 'an alteration', online_order: 'an online order', salon_package: 'a salon package',
  salon_membership: 'a salon membership', salon_visit: 'a salon visit', clinic_visit: 'a clinic visit', appointment: 'an appointment', re_demand: 'a real-estate demand note',
};

/** Collects money from a customer and settles their oldest open invoices first. */
export async function receivePayment(ctx: Ctx, input: { customerId: string; amountMinor: number; method: string; reference?: string; note?: string; branchId?: string; invoiceIds?: Types.ObjectId[]; /** settle this invoice first (then oldest first) */ invoiceId?: string }) {
  const { session } = ctx;
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new AppError('VALIDATION_FAILED', 'Enter an amount', { fields: { amountMinor: 'Must be more than zero' } });
  if (!METHOD_ACCOUNT[input.method] || ['credit_note', 'loyalty'].includes(input.method)) throw new AppError('VALIDATION_FAILED', 'Choose how the customer paid');
  const customer = await Customer.findById(input.customerId, null, { session }).lean();
  if (!customer) throw notFound('Customer');
  // `invoiceIds` settles specific invoices (e.g. a real-estate demand note) instead of the oldest first.
  const open = await SalesInvoice.find({ customerId: customer._id, kind: 'invoice', balanceMinor: { $gt: 0 }, status: { $ne: 'void' }, ...(input.invoiceIds ? { _id: { $in: input.invoiceIds } } : {}) }, null, { session }).sort({ date: 1 }).lean();
  if (input.invoiceId) open.sort((a, b) => Number(String(b._id) === input.invoiceId) - Number(String(a._id) === input.invoiceId));
  let left = input.amountMinor;
  const allocations = [];
  for (const inv of open) {
    if (left <= 0) break;
    const take = Math.min(left, inv.balanceMinor ?? 0);
    const after = (inv.balanceMinor ?? 0) - take;
    await SalesInvoice.updateOne({ _id: inv._id, balanceMinor: inv.balanceMinor }, { $inc: { balanceMinor: -take, paidMinor: take }, $set: { status: after === 0 ? 'paid' : 'partial' } }, { session });
    allocations.push({ invoiceId: inv._id, number: inv.number, amountMinor: take });
    left -= take;
  }
  const number = await nextNumber(session, 'RCT', { fyStartMonth: ctx.settings.fyStartMonth });
  const [rc] = await CustomerReceipt.create([{ number, date: new Date(), customerId: customer._id, amountMinor: input.amountMinor, method: input.method, reference: input.reference, note: input.note, allocations, branchId: input.branchId, createdBy: ctx.userId }], { session });
  // Any amount beyond open invoices is an advance and still credits the receivable (negative balance = advance).
  await postJournal(ctx, {
    memo: `Receipt ${number} from ${customer.name}`, source: { kind: 'customer_receipt', id: rc!._id, number }, postingKey: `receipt:${rc!._id}`,
    lines: [{ account: METHOD_ACCOUNT[input.method]!, debit: input.amountMinor }, { account: '1100', credit: input.amountMinor, party: { type: 'customer', id: customer._id } }],
  });
  return (await CustomerReceipt.findById(rc!._id, null, { session: ctx.session }).lean())!;
}

/** Stock on hand for many products at one warehouse (for the POS grid). */
export async function stockFor(ctx: Ctx, warehouseId: Types.ObjectId, productIds: Types.ObjectId[]) {
  const rows = await StockBalance.aggregate<{ _id: Types.ObjectId; q: number }>([
    { $match: { warehouseId, productId: { $in: productIds } } },
    { $group: { _id: '$productId', q: { $sum: '$qtyMilli' } } },
  ]).session(ctx.session ?? null);
  return new Map(rows.map((r) => [String(r._id), r.q]));
}
