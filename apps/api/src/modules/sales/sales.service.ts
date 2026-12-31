import { calculateDocument, stateCodeOf, type CalcLineInput, grossWithWastage, wholeQtyError } from '@godevsflow/shared/billing';
import { db, inTransaction, Prisma, rawExecute, rawQuery } from '../../db/client';
import { requireTenant } from '../../lib/tenant-context';
import { AppError, notFound } from '../../lib/errors';
import type { Ctx } from '../../lib/context';
import { newId } from '../../lib/ids';
import { nextNumber } from '../../lib/sequence';
import { METHOD_ACCOUNT, postJournal, reverseSource } from '../accounting/ledger.service';
import { creditTerms } from '../crm/dealer-terms';
import { customFieldDefs } from '../customization/custom-fields';
import { saleCreatedAfterCommit, saleVoidedAfterCommit } from '../customization/hooks';
import type { LinePack } from '../catalog/packs';
import { costOf } from '../inventory/costing';
import { assertMaySell, registration, sellerOnBill } from '../../lib/gst';
import { allocateBatches, moveStock, sellSerials, takeOutAtCost, updateAverageCost } from '../inventory/stock.service';
import { drawerMove, lockOpenShift, needsOpenShift, openShiftOf } from './cash-drawer';
import { documentNumber } from './numbering';
import { assertBatchMrp, priceLines } from './pricing.service';
import { createHold, type HoldInput } from '../inventory/holds.service';
import { undoOrderBill } from './orders.service';
import { noteSettled, OLD_BILLS, openOldAdvances, openOldBills, reopenOld, type Settled, takeFromOld } from '../opening/old-bills';
import { customerColumns, INVOICE_INCLUDE, invoiceOut, receiptOut } from './views';

export { priceFor } from './pricing.service';

export interface SaleLineInput {
  productId: string;
  /** In packs when `unitId` (or `pack`) is given. */
  qtyMilli: number;
  /** Sold in this pack of the item. */
  unitId?: string;
  /** Internal: the pack as it was quoted. */
  pack?: Omit<LinePack, 'packQtyMilli' | 'packPriceMinor'>;
  /** Price of one unit, or of one pack. */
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
  /** Internal, with trusted prices: the price list an order's price came from. */
  priceListId?: string | null;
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
  source?: { kind: string; id?: string; number?: string };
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
  /**
   * Settle a credit bill from the customer's unused advances first. Set by the billing screens; packs that
   * hold an advance for one job, stay or order apply it themselves and leave this unset.
   */
  applyAdvance?: boolean;
  /** The credit note of the goods given back in the same exchange: it may pay for this bill even when the customer is not on file. */
  exchangeNoteId?: string;
  /** Give the offers running now. Set by the billing counter; other modules price their own work. */
  applyOffers?: boolean;
  /** The total the person was shown. When it is no longer right, nothing is saved. */
  expectedTotalMinor?: number;
}

export async function branchContext(_ctx: Ctx, branchId: string, warehouseId?: string) {
  const branch = await db().branch.findFirst({ where: { id: branchId, archivedAt: null } });
  if (!branch) throw notFound('Branch');
  const warehouse = warehouseId
    ? await db().warehouse.findFirst({ where: { id: warehouseId, branchId: branch.id, archivedAt: null } })
    : (await db().warehouse.findFirst({ where: { branchId: branch.id, archivedAt: null, type: 'store' }, orderBy: { createdAt: 'asc' } })) ??
      (await db().warehouse.findFirst({ where: { branchId: branch.id, archivedAt: null }, orderBy: { createdAt: 'asc' } }));
  if (!warehouse) throw new AppError('VALIDATION_FAILED', 'This branch has no stock location', { fields: { warehouseId: 'Choose a stock location' } });
  const org = await db().organization.findUnique({ where: { id: branch.organizationId } });
  const stateOf = (a: unknown) => (a as { state?: string } | null | undefined)?.state;
  const sellerState = stateCodeOf(branch.gstin ?? undefined) ?? stateCodeOf(stateOf(branch.address)) ?? stateCodeOf(org?.gstin ?? undefined) ?? stateCodeOf(stateOf(org?.address));
  return { branch, warehouse, org, sellerState };
}

const SCHEDULED = new Set(['H', 'H1', 'X']);

/**
 * Prices a bill exactly as createSale would (tier prices, place of supply, rounding) without writing anything.
 * Billing screens use it so the amount a cashier collects is the server's amount, GST included.
 */
export async function quoteSale(ctx: Ctx, input: Pick<SaleInput, 'branchId' | 'warehouseId' | 'customerId' | 'lines' | 'billDiscountMinor' | 'intraState'>, opts: { /** honour per-line `taxRate` (quoted rate) */ trustedRates?: boolean; applyOffers?: boolean; /** Refuse prices this person may not set. */ checkPrices?: boolean } = {}) {
  const { sellerState, warehouse, branch, org } = await branchContext(ctx, input.branchId, input.warehouseId);
  const customer = input.customerId ? await db().customer.findFirst({ where: { id: input.customerId, archivedAt: null } }) : null;
  if (opts.checkPrices && input.customerId && !customer) throw notFound('Customer');
  const buyerState = customer?.stateCode ?? stateCodeOf(customer?.gstin ?? undefined);
  const interState = !input.intraState && Boolean(buyerState && sellerState && buyerState !== sellerState);
  assertMaySell(interState, registration(branch, org));
  const priced = await priceLines(ctx, { branchId: input.branchId, lines: input.lines, customer, billDiscountMinor: input.billDiscountMinor }, { ...opts, batches: { warehouseId: warehouse.id } });
  const calc = calculateDocument(priced.lines.map((l) => l.calc), { interState, billDiscountMinor: input.billDiscountMinor, roundToRupee: ctx.settings.roundToRupee });
  const { lines, taxSummary: _t, ...totals } = calc;
  if (!opts.applyOffers) return { ...totals, interState };
  return {
    ...totals, interState, offers: priced.offers,
    lines: priced.lines.map((l, i) => ({
      productId: input.lines[i]!.productId, unitPriceMinor: l.calc.unitPriceMinor, qtyMilli: l.calc.qtyMilli, ...(l.pack ? { packName: l.pack.packName, unitQtyMilli: l.qtyMilli } : {}),
      offerDiscountMinor: l.offerDiscountMinor, discountMinor: lines[i]!.discountMinor, totalMinor: lines[i]!.totalMinor,
    })),
  };
}

/** The full invoice (lines, taxes, payments) in the API shape. */
export async function loadInvoice(id: string) {
  const inv = await db().salesInvoice.findUnique({ where: { id }, include: INVOICE_INCLUDE });
  return inv ? invoiceOut(inv) : null;
}

const addressLine = (a: unknown) => {
  const x = a as { line1?: string; city?: string } | null | undefined;
  return [x?.line1, x?.city].filter(Boolean).join(', ') || null;
};

/** Documents of an earlier calendar month belong to a GST period that may be filed: they are corrected by a credit or debit note. */
export function inCurrentGstMonth(date: Date, now = new Date()) {
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
}

/**
 * Receipts with money not yet put against a bill, oldest first. Advances held for a job, a hotel stay or an online
 * order are left out: those are used or refunded by the record they belong to. Call with the customer row locked.
 */
async function unusedAdvances(customerId: string) {
  const rows = await db().customerReceipt.findMany({
    where: { customerId, voidedAt: null, jobAdvances: { none: {} }, hotelDeposits: { none: {} }, onlineOrders: { none: {} } },
    select: { id: true, amountMinor: true, allocations: { select: { amountMinor: true } }, oldBills: { select: { amountMinor: true } } }, orderBy: [{ date: 'asc' }, { id: 'asc' }],
  });
  return rows.map((r) => ({ id: r.id, leftMinor: r.amountMinor - [...r.allocations, ...r.oldBills].reduce((a, x) => a + x.amountMinor, 0) })).filter((r) => r.leftMinor > 0);
}

export const lockCustomer = async (customerId: string) => (await rawQuery<{ balanceMinor: bigint }>(Prisma.sql`
  SELECT "balanceMinor" FROM customers WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND id = ${customerId}::uuid FOR UPDATE`))[0];

type LineBatch = { batchId: string; batchNo: string; expiryDate?: Date | null; qtyMilli: number };

export async function createSale(ctx: Ctx, input: SaleInput) {
  if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Add at least one item to the bill');
  return inTransaction(async (tx) => {
    if (input.idempotencyKey) {
      const existing = await tx.salesInvoice.findFirst({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
      if (existing) return (await loadInvoice(existing.id))!;
    }
    const { org, branch, warehouse, sellerState } = await branchContext(ctx, input.branchId, input.warehouseId);

    // customer
    let customer = input.customerId ? await tx.customer.findFirst({ where: { id: input.customerId, archivedAt: null } }) : null;
    if (input.customerId && !customer) throw notFound('Customer');
    if (!customer && input.newCustomer?.name) {
      const phone = input.newCustomer.phone?.trim() || undefined;
      customer = phone ? await tx.customer.findFirst({ where: { phone } }) : null;
      if (!customer) {
        customer = await tx.customer.create({ data: { name: input.newCustomer.name.trim(), phone, gstin: input.newCustomer.gstin, stateCode: input.newCustomer.stateCode ?? stateCodeOf(input.newCustomer.gstin) ?? null } });
      }
    }
    const buyerState = customer?.stateCode ?? stateCodeOf(customer?.gstin ?? undefined);
    const interState = !input.intraState && Boolean(buyerState && sellerState && buyerState !== sellerState);
    assertMaySell(interState, registration(branch, org));

    // products and prices
    const priced = await priceLines(ctx, { branchId: branch.id, lines: input.lines, customer, billDiscountMinor: input.billDiscountMinor }, { checkPrices: true, trustedPrices: input.trustedPrices, applyOffers: input.applyOffers, batches: 'later' });
    const products = [...new Map(priced.lines.map((l) => [l.p!.id, l.p!])).values()];
    const byId = new Map(products.map((p) => [p.id, p]));
    const calcLines = priced.lines.map((l) => l.calc);
    for (const [i, l] of priced.lines.entries()) {
      const whole = wholeQtyError(l.p!, l.qtyMilli);
      if (whole) throw new AppError('VALIDATION_FAILED', whole, { fields: { [`lines.${i}.qtyMilli`]: 'Whole number' } });
    }
    // From here on quantities are in the item's own unit; the pack goes on the line beside them.
    const sold = input.lines.map((l, i) => ({ ...l, qtyMilli: priced.lines[i]!.qtyMilli }));
    const catIds = products.map((p) => p.categoryId).filter((c): c is string => Boolean(c));
    const noReturnCats = new Set((await tx.category.findMany({ where: { id: { in: catIds }, nonReturnable: true }, select: { id: true } })).map((c) => c.id));
    const nonReturnable = (p: (typeof products)[number]) => Boolean(p.nonReturnable || (p.categoryId && noReturnCats.has(p.categoryId)));

    let calc;
    try {
      calc = calculateDocument(calcLines, { interState, billDiscountMinor: input.billDiscountMinor, roundToRupee: ctx.settings.roundToRupee });
    } catch (e) {
      throw new AppError('VALIDATION_FAILED', (e as Error).message);
    }

    if (input.expectedTotalMinor != null && input.expectedTotalMinor !== calc.totalMinor) {
      throw new AppError('INVALID_STATE', `The total is now ₹${(calc.totalMinor / 100).toFixed(2)}, not ₹${(input.expectedTotalMinor / 100).toFixed(2)}: a price or an offer changed. Check it with the customer and save again.`, { totalChanged: true, totalMinor: calc.totalMinor });
    }

    // discount authority: offers were allowed by whoever set them up, so only discounts given by hand count
    const byHand = calc.discountMinor - priced.lines.reduce((a, l) => a + l.offerDiscountMinor, 0);
    if (calc.subtotalMinor > 0 && byHand * 10_000 > calc.subtotalMinor * ctx.settings.cashierDiscountLimitRate && !ctx.can('pos.discount.approve')) {
      throw new AppError('FORBIDDEN', `Discounts above ${ctx.settings.cashierDiscountLimitRate / 100}% need a manager`, { permission: 'pos.discount.approve' });
    }

    // prescription rule (pharmacy)
    const needsRx = input.lines.some((l) => SCHEDULED.has(byId.get(l.productId)?.drugSchedule ?? ''));
    if (needsRx && !(input.prescription?.doctorName?.trim() && input.prescription?.rxNo?.trim())) {
      throw new AppError('VALIDATION_FAILED', 'This bill has scheduled medicines. Record the doctor and prescription number.', { fields: { prescription: 'Prescription details required' } });
    }

    // payments
    const total = calc.totalMinor;
    const payments = input.payments.filter((p) => p.amountMinor > 0).map((p) => ({ ...p }));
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
    const fromAdvance: { receiptId: string; amountMinor: number }[] = [];
    const fromOld: Settled[] = [];
    if (balance > 0) {
      if (!customer) throw new AppError('VALIDATION_FAILED', 'Select a customer to bill on credit', { fields: { customerId: 'Required for credit sales' } });
      const { limitMinor: limit } = await creditTerms(ctx, customer);
      // Lock the customer row and re-read the balance: two credit bills at once must not both fit under the limit.
      // The lock is held until this sale commits (its balance increase is part of the same transaction).
      const locked = await lockCustomer(customer.id);
      const owed = locked ? Number(locked.balanceMinor) : customer.balanceMinor;
      if (input.applyAdvance) {
        // Matching only: the advance already lowered what the customer owes in the ledger when it was received.
        let need = balance;
        // Advances from before the start are the oldest.
        for (const a of await openOldAdvances({ customerId: customer.id })) {
          if (need <= 0) break;
          const take = Math.min(need, a.balanceMinor);
          fromOld.push(await takeFromOld(a, take));
          need -= take;
        }
        for (const a of await unusedAdvances(customer.id)) {
          if (need <= 0) break;
          const take = Math.min(need, a.leftMinor);
          fromAdvance.push({ receiptId: a.id, amountMinor: take });
          need -= take;
        }
      }
      const covered = [...fromAdvance, ...fromOld].reduce((a, x) => a + x.amountMinor, 0) >= balance;
      if (!covered && (limit === 0 || owed + balance > limit) && !ctx.can('wholesale.credit.approve')) {
        throw new AppError('CREDIT_LIMIT', limit === 0 ? `${customer.name} has no credit limit. Collect payment or set a limit.` : `This bill takes ${customer.name} over their credit limit`, { limitMinor: limit, balanceMinor: owed });
      }
    }

    const date = new Date();
    const number = await documentNumber(ctx, 'INV', branch, date);
    const invoiceId = newId();
    const ref = { kind: 'sales_invoice', id: invoiceId, number };

    // store credit and loyalty redemption (conditional decrements: never below zero)
    for (const p of payments) {
      if (p.method === 'credit_note') {
        if (!p.creditNoteId) throw new AppError('VALIDATION_FAILED', 'Choose the credit note to redeem');
        // Store credit belongs to the customer it was given to.
        const sameExchange = p.creditNoteId === input.exchangeNoteId;
        if (!customer && !sameExchange) throw new AppError('VALIDATION_FAILED', 'Choose the customer this credit note belongs to', { fields: { customerId: 'Required to use a credit note' } });
        const r = await tx.salesInvoice.updateMany({ where: { id: p.creditNoteId, kind: 'credit_note', customerId: customer?.id ?? null, balanceMinor: { gte: p.amountMinor } }, data: { balanceMinor: { decrement: p.amountMinor } } });
        if (r.count !== 1) throw new AppError('INVALID_STATE', 'This credit note belongs to another customer or does not have enough balance');
      }
    }
    const loyaltyPay = payments.filter((p) => p.method === 'loyalty').reduce((a, p) => a + p.amountMinor, 0);
    let loyaltyRedeemed = 0;
    if (loyaltyPay > 0) {
      if (!customer) throw new AppError('VALIDATION_FAILED', 'Loyalty points need a customer');
      loyaltyRedeemed = Math.ceil(loyaltyPay / ctx.settings.loyaltyPointValueMinor);
      const r = await tx.customer.updateMany({ where: { id: customer.id, loyaltyPoints: { gte: loyaltyRedeemed } }, data: { loyaltyPoints: { decrement: loyaltyRedeemed } } });
      if (r.count !== 1) throw new AppError('INVALID_STATE', 'Not enough loyalty points');
    }

    // stock
    let costTotal = 0;
    const lines = [];
    for (const [i, l] of sold.entries()) {
      const p = byId.get(l.productId)!;
      const pl = priced.lines[i]!;
      const c = calc.lines[i]!;
      const lineDoc = {
        lineNo: i + 1, productId: p.id, name: l.name?.trim() || p.name, sku: p.sku, hsn: p.hsn, unit: p.unit,
        qtyMilli: l.qtyMilli, unitPriceMinor: pl.unitPriceMinor, mrpMinor: p.mrpMinor, ...(pl.pack ?? {}), offerDiscountMinor: pl.offerDiscountMinor, discountRate: l.discountRate ?? null,
        cessRate: pl.calc.cessRate ?? 0, priceIncludesTax: p.priceIncludesTax, ...c,
        costMinor: 0, batches: [] as LineBatch[], serialNos: [] as string[],
        note: l.note ?? null, staffId: l.staffId ?? null, lineRef: l.lineRef ?? null, nonReturnable: nonReturnable(p), priceListId: pl.priceListId,
      };
      // Menu items with a recipe consume ingredients whether or not the dish itself is stocked.
      const recipe = p.kind === 'menu_item' ? await tx.recipe.findFirst({ where: { productId: p.id }, include: { ingredients: { orderBy: { lineNo: 'asc' } } } }) : null;
      if (recipe?.ingredients.length || (p.kind !== 'service' && p.trackInventory)) {
        if (recipe?.ingredients.length) {
          const ings = new Map((await tx.product.findMany({ where: { id: { in: recipe.ingredients.map((x) => x.productId) } } })).map((x) => [x.id, x]));
          for (const ing of recipe.ingredients) {
            const ip = ings.get(ing.productId);
            if (!ip || !ip.trackInventory) continue;
            // Net quantity per portion × portions, grossed up for the expected preparation wastage.
            const q = grossWithWastage(Math.round((ing.qtyMilli * l.qtyMilli) / 1000), ing.wastageRate);
            if (q <= 0) continue;
            await moveStock(ctx, { productId: ip.id, warehouseId: warehouse.id, branchId: branch.id, qtyMilli: -q, type: 'sale', unitCostMinor: ip.avgCostMinor, valueMinor: costOf(ip, q), ref, reason: `Recipe: ${p.name}`, productName: `${ip.name} (used in ${p.name})`, allowNegative: ctx.settings.negativeStock === 'allow' });
            lineDoc.costMinor += costOf(ip, q);
          }
        } else if (p.tracking === 'batch') {
          const alloc = await allocateBatches(ctx, p.id, warehouse.id, l.qtyMilli, { batchId: l.batchId, productName: p.name });
          assertBatchMrp(p, calcLines[i]!, alloc, i, pl.pack?.packSizeMilli);
          for (const a of alloc) await moveStock(ctx, { productId: p.id, warehouseId: warehouse.id, branchId: branch.id, batchId: a.batchId, qtyMilli: -a.qtyMilli, type: 'sale', unitCostMinor: p.avgCostMinor, valueMinor: costOf(p, a.qtyMilli), ref, productName: p.name, allowNegative: false });
          lineDoc.batches = alloc;
          lineDoc.costMinor = costOf(p, l.qtyMilli);
        } else if (p.tracking === 'serial') {
          if (l.qtyMilli % 1000 !== 0 || (l.serialNos?.length ?? 0) !== l.qtyMilli / 1000) throw new AppError('VALIDATION_FAILED', `Scan ${l.qtyMilli / 1000} serial number(s) for ${p.name}`, { fields: { [`lines.${i}.serialNos`]: 'Serial numbers required' } });
          const sns = await sellSerials(ctx, p.id, warehouse.id, l.serialNos!, { invoiceId, number, customerName: customer?.name, customerPhone: customer?.phone ?? undefined }, p.warrantyMonths);
          const cost = (await tx.serial.findMany({ where: { productId: p.id, serialNo: { in: sns } }, select: { costMinor: true } })).reduce((a, s) => a + (s.costMinor ?? p.avgCostMinor), 0);
          // A numbered piece leaves at what it cost itself, and the average of the others follows.
          const out = await takeOutAtCost(p.id, l.qtyMilli, cost);
          await moveStock(ctx, { productId: p.id, warehouseId: warehouse.id, branchId: branch.id, qtyMilli: -l.qtyMilli, type: 'sale', unitCostMinor: Math.round(out / (l.qtyMilli / 1000)), valueMinor: out, ref, serialNos: sns, productName: p.name, allowNegative: false });
          lineDoc.serialNos = sns;
          lineDoc.costMinor = out;
        } else {
          await moveStock(ctx, { productId: p.id, warehouseId: warehouse.id, branchId: branch.id, qtyMilli: -l.qtyMilli, type: 'sale', unitCostMinor: p.avgCostMinor, valueMinor: costOf(p, l.qtyMilli), ref, productName: p.name });
          lineDoc.costMinor = costOf(p, l.qtyMilli);
        }
      }
      costTotal += lineDoc.costMinor;
      lines.push(lineDoc);
    }

    // shift (cash drawer) — the user's open shift at this branch, if any
    const shift = await openShiftOf(ctx, branch.id);

    const earned = customer && ctx.settings.loyaltyPointsPer100 > 0 ? Math.floor((total - loyaltyPay) / 10_000) * ctx.settings.loyaltyPointsPer100 : 0;
    if (earned > 0) await tx.customer.update({ where: { id: customer!.id }, data: { loyaltyPoints: { increment: earned } } });

    // Snapshot which template version this invoice is issued with, so reprints look the same forever.
    const template = (await tx.documentTemplate.findFirst({ where: { docType: 'sales_invoice', status: 'active', isDefault: true }, select: { id: true, version: true } }))
      ?? (await tx.documentTemplate.findFirst({ where: { docType: 'sales_invoice', status: 'active' }, select: { id: true, version: true }, orderBy: { updatedAt: 'desc' } }));

    // Required custom fields the route did not check with a user (automatic invoices): warn, never block.
    let customWarnings: string[] = [];
    if (!input.customChecked) {
      const missing = (await customFieldDefs('sales_invoice')).filter((d) => d.required && [undefined, null, ''].includes(input.custom?.[d.key] as never));
      customWarnings = missing.map((d) => `${d.label} was not filled in`);
    }

    const rx = needsRx || input.prescription?.rxNo ? input.prescription : undefined;
    await tx.salesInvoice.create({
      data: {
        id: invoiceId, number, kind: 'invoice', date, branchId: branch.id, warehouseId: warehouse.id, shiftId: shift?.id, ...sellerOnBill(registration(branch, org)),
        templateId: template?.id, templateVersion: template?.version,
        ...(input.custom && Object.keys(input.custom).length ? { custom: input.custom as object } : {}),
        customWarnings,
        customerId: customer?.id,
        ...(customer ? customerColumns({ name: customer.name, phone: customer.phone, gstin: customer.gstin, stateCode: buyerState ?? null, address: addressLine(customer.address) }) : {}),
        placeOfSupply: (input.intraState ? sellerState : buyerState ?? sellerState) ?? null, interState,
        billDiscountMinor: input.billDiscountMinor ?? 0,
        subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor,
        igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, roundOffMinor: calc.roundOffMinor, totalMinor: total,
        paidMinor: paid, balanceMinor: balance, tenderedMinor: input.tenderedMinor, changeMinor: change,
        status: balance === 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
        sourceKind: input.source?.kind, sourceId: input.source?.id, sourceNumber: input.source?.number,
        rxDoctorName: rx?.doctorName, rxNo: rx?.rxNo, rxPatientName: rx?.patientName,
        loyaltyEarned: earned, loyaltyRedeemed, notes: input.notes, idempotencyKey: input.idempotencyKey, costMinor: costTotal,
        createdBy: ctx.userId, createdByName: ctx.userName,
        lines: { create: lines.map(({ batches, ...l }) => ({ ...l, batches: { create: batches.map((b, n) => ({ seq: n + 1, batchId: b.batchId, batchNo: b.batchNo, expiryDate: b.expiryDate ?? null, qtyMilli: b.qtyMilli })) } })) },
        taxSummary: { create: calc.taxSummary.map((t, n) => ({ seq: n + 1, ...t })) },
        promotions: { create: priced.offers.map(({ savingMinor, times, ...x }) => ({ ...x, times, savingMinor })) },
        payments: { create: payments.map((p, n) => ({ lineNo: n + 1, method: p.method as 'cash', amountMinor: p.amountMinor, reference: p.reference, creditNoteId: p.creditNoteId })) },
      },
    });

    // accounting: revenue and tax, settlement, cost of sales
    const goodsTaxable = lines.filter((l) => byId.get(l.productId)?.kind !== 'service').reduce((a, l) => a + l.taxableMinor, 0);
    const party = customer ? { type: 'customer' as const, id: customer.id } : undefined;
    await postJournal(ctx, {
      date, memo: `Sale ${number}`, source: ref, postingKey: `sale:${invoiceId}`, branchId: branch.id,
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
    if (costTotal > 0) await postJournal(ctx, { date, memo: `Cost of sale ${number}`, source: ref, postingKey: `cogs:${invoiceId}`, branchId: branch.id, lines: [{ account: '5000', debit: costTotal }, { account: '1200', credit: costTotal }] });
    if (fromAdvance.length || fromOld.length) {
      const used = [...fromAdvance, ...fromOld].reduce((a, x) => a + x.amountMinor, 0);
      await noteSettled({ invoiceId }, fromOld);
      await tx.customerReceiptAllocation.createMany({ data: fromAdvance.map((x) => ({ ...x, invoiceId, number })) });
      await tx.salesInvoice.update({ where: { id: invoiceId }, data: { paidMinor: paid + used, balanceMinor: balance - used, status: used === balance ? 'paid' : 'partial' } });
    }
    const created = (await loadInvoice(invoiceId))!;
    // Workflow triggers fire here, once per new invoice, after the caller's transaction commits.
    saleCreatedAfterCommit(ctx, created);
    return created;
  });
}

/** `condition` is what the inspection found. Left out, `restock` decides for the whole return, as before. */
export interface ReturnLine { index: number; qtyMilli: number; condition?: 'saleable' | 'damaged' | 'quarantine' }
/** Where the goods are handed in, when that is not where they were bought. The credit note belongs to the branch of the bill. */
export interface ReturnPlace { branchId: string; warehouseId: string }

export interface ReturnInput {
  /** `index` is the 0-based position of the invoice line (its 1-based lineNo - 1). */
  lines: ReturnLine[];
  refundMethod: 'cash' | 'upi' | 'card' | 'bank' | 'store_credit' | 'adjust_balance';
  reason: string;
  restock?: boolean;
  idempotencyKey?: string;
  /** Given back at the billing counter: cash may only come out of the person's open drawer. */
  atCounter?: boolean;
  /** Goods that never reached the customer (courier RTO) come back even when non-returnable. */
  allowNonReturnable?: boolean;
  /** The value pays for other goods in the same transaction (createExchange), so it needs no customer on file. */
  exchange?: boolean;
  at?: ReturnPlace;
}

/** Sales return → credit note. Restores stock (to the original batches/serials), reverses revenue, tax and cost proportionally.
 * Lines are addressed by `index`, 0-based (the invoice line's lineNo - 1). */
export async function createReturn(ctx: Ctx, invoiceId: string, input: ReturnInput) {
  return inTransaction(async (tx) => {
    if (input.idempotencyKey) {
      const existing = await tx.salesInvoice.findFirst({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
      if (existing) return (await loadInvoice(existing.id))!;
    }
    // Returns, receipts and voids of one invoice queue on its row, so what is due and what was refunded are read once and stay true.
    await tx.$queryRaw(Prisma.sql`SELECT id FROM sales_invoices WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND id = ${invoiceId}::uuid FOR UPDATE`);
    const inv = await tx.salesInvoice.findFirst({ where: { id: invoiceId, kind: 'invoice' }, include: INVOICE_INCLUDE });
    if (!inv) throw notFound('Invoice');
    if (inv.status === 'void') throw new AppError('INVALID_STATE', 'A voided invoice cannot be returned');
    const earlier = await tx.salesInvoice.findMany({
      where: { originalInvoiceId: inv.id, kind: 'credit_note', status: { not: 'void' } },
      select: { status: true, totalMinor: true, paidMinor: true, payments: { select: { method: true, amountMinor: true } }, lines: { select: { productId: true, batches: { select: { batchId: true, qtyMilli: true } } } } },
    });
    const { branchId, customerId } = inv;
    const place = input.at ?? { branchId, warehouseId: inv.warehouseId };
    const warehouseId = place.warehouseId;
    if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Choose the items being returned');

    const restock = input.restock !== false;
    const calcLines: CalcLineInput[] = [];
    const picked = input.lines.map((r) => {
      const l = inv.lines[r.index];
      if (!l) throw new AppError('VALIDATION_FAILED', `Line ${r.index + 1} does not exist`);
      const left = l.qtyMilli - l.returnedQtyMilli;
      if (r.qtyMilli <= 0 || r.qtyMilli > left) throw new AppError('VALIDATION_FAILED', `You can return at most ${left / 1000} of ${l.name}`);
      if (l.serialNos.length && r.qtyMilli % 1000 !== 0) throw new AppError('VALIDATION_FAILED', 'Serialised items are returned whole');
      if (l.nonReturnable && !input.allowNonReturnable) throw new AppError('VALIDATION_FAILED', `${l.name} is non-returnable, as printed on the invoice terms. Remove it from the return.`, { fields: { [`lines.${r.index}`]: 'Non-returnable item' } });
      // Shares run on from what was returned before, so returning a line bit by bit adds up to the line.
      const upTo = (v: number, qty: number) => Math.round((v * qty) / (l.qtyMilli || 1));
      const share = (v: number) => upTo(v, l.returnedQtyMilli + r.qtyMilli) - upTo(v, l.returnedQtyMilli);
      const grossMinor = l.packName != null ? share(l.grossMinor) : Math.round((l.unitPriceMinor * r.qtyMilli) / 1000);
      calcLines.push({ qtyMilli: r.qtyMilli, unitPriceMinor: l.unitPriceMinor, grossMinor, discountMinor: Math.min(grossMinor, share(l.discountMinor)), taxRate: l.taxRate, cessRate: l.cessRate, priceIncludesTax: l.priceIncludesTax });
      return { r, l, cost: share(l.costMinor), offer: share(l.offerDiscountMinor) };
    });
    const calc = calculateDocument(calcLines, { interState: inv.interState, roundToRupee: ctx.settings.roundToRupee });
    // Each part return rounds to the rupee on its own. Together they never credit more than was billed, and the last one credits exactly the rest.
    const creditedBefore = earlier.reduce((a, c) => a + c.totalMinor, 0);
    const creditLeft = Math.max(0, inv.totalMinor - creditedBefore);
    const takenNow = (index: number) => input.lines.filter((r) => r.index === index).reduce((a, r) => a + r.qtyMilli, 0);
    const isLast = inv.lines.every((l, i) => l.returnedQtyMilli + takenNow(i) >= l.qtyMilli);
    const total = isLast ? creditLeft : Math.min(calc.totalMinor, creditLeft);
    const roundOffMinor = calc.roundOffMinor + total - calc.totalMinor;
    if (input.refundMethod === 'adjust_balance' && total > inv.balanceMinor) throw new AppError('VALIDATION_FAILED', 'The refund is larger than the amount due on this invoice. Refund the rest in cash or store credit.');
    // What is still owed on the bill comes off first. Only money that was really paid is given back, and points paid with come back as points.
    const sumOf = (list: { method: string; amountMinor: number }[], loyalty: boolean) => list.filter((p) => (p.method === 'loyalty') === loyalty).reduce((a, p) => a + p.amountMinor, 0);
    const pointsPaid = sumOf(inv.payments, true);
    const pointsBefore = earlier.reduce((a, c) => a + sumOf(c.payments, true), 0);
    const moneyBefore = earlier.reduce((a, c) => a + (c.status === 'store_credit' ? c.paidMinor - sumOf(c.payments, true) : sumOf(c.payments, false)), 0);
    const due = Math.min(total, inv.balanceMinor);
    const pointsBack = Math.min(Math.max(0, total - due - Math.max(0, inv.paidMinor - pointsPaid - moneyBefore)), Math.max(0, pointsPaid - pointsBefore));
    const money = total - due - pointsBack;
    // The refund leaves the drawer of the person giving it.
    const shift = await openShiftOf(ctx, place.branchId);
    if (input.atCounter && input.refundMethod === 'cash' && money > 0 && !shift) throw needsOpenShift('giving cash back, or refund another way');
    if (input.refundMethod === 'store_credit' && !customerId && !input.exchange) throw new AppError('VALIDATION_FAILED', 'Store credit needs a customer on the original invoice');

    const branch = await tx.branch.findUnique({ where: { id: branchId }, select: { code: true } });
    const number = await documentNumber(ctx, 'CN', { id: branchId, code: branch?.code });
    const cnId = newId();
    const ref = { kind: 'credit_note', id: cnId, number };

    const productIds = picked.map((x) => x.l.productId).filter((x): x is string => Boolean(x));
    const products = new Map((await tx.product.findMany({ where: { id: { in: productIds } } })).map((p) => [p.id, p]));
    let costBack = 0;
    const holds: HoldInput[] = [];
    // Units of each batch sold on this bill and not returned yet, so every unit goes back to a batch it came from.
    const batchLeft = new Map<string, number>();
    for (const l of inv.lines) for (const b of l.batches) batchLeft.set(b.batchId, (batchLeft.get(b.batchId) ?? 0) + b.qtyMilli);
    for (const c of earlier) for (const l of c.lines) for (const b of l.batches) if (b.batchId) batchLeft.set(b.batchId, (batchLeft.get(b.batchId) ?? 0) - b.qtyMilli);
    const lines = [];
    for (const [i, { r, l, cost, offer }] of picked.entries()) {
      const p = l.productId ? products.get(l.productId) : undefined;
      let serials: string[] = [];
      const batches: LineBatch[] = [];
      const back = r.condition ? r.condition !== 'damaged' : restock;
      if (r.condition === 'quarantine' && l.serialNos.length) throw new AppError('VALIDATION_FAILED', `${l.name} has a serial number. Choose fit for sale or damaged.`, { fields: { [`lines.${r.index}.condition`]: 'Has a serial number' } });
      if (back && p && p.kind !== 'service' && p.trackInventory && p.kind !== 'menu_item') {
        // Goods come back at what they were sold from stock for, which is not always today's average.
        await updateAverageCost(ctx, p.id, r.qtyMilli, 0, { purchasePrice: false, valueMinor: cost });
        if (l.serialNos.length) {
          const already = l.returnedQtyMilli / 1000;
          serials = l.serialNos.slice(already, already + r.qtyMilli / 1000);
          for (const sn of serials) await tx.serial.updateMany({ where: { productId: p.id, serialNo: sn, status: 'sold' }, data: { status: 'in_stock', warehouseId, sale: Prisma.DbNull, warrantyUntil: null } });
          await moveStock(ctx, { productId: p.id, warehouseId, branchId: place.branchId, qtyMilli: r.qtyMilli, type: 'sale_return', unitCostMinor: Math.round(cost / (r.qtyMilli / 1000)), valueMinor: cost, ref, serialNos: serials });
        } else if (l.batches.length) {
          let left = r.qtyMilli;
          for (const b of l.batches) {
            const q = Math.min(left, b.qtyMilli, batchLeft.get(b.batchId) ?? 0);
            if (q <= 0) continue;
            batchLeft.set(b.batchId, (batchLeft.get(b.batchId) ?? 0) - q);
            await moveStock(ctx, { productId: p.id, warehouseId, branchId: place.branchId, batchId: b.batchId, qtyMilli: q, type: 'sale_return', unitCostMinor: Math.round((cost * 1000) / r.qtyMilli), valueMinor: Math.round((cost * q) / r.qtyMilli), ref });
            batches.push({ batchId: b.batchId, batchNo: b.batchNo, expiryDate: b.expiryDate, qtyMilli: q });
            left -= q;
          }
        } else {
          await moveStock(ctx, { productId: p.id, warehouseId, branchId: place.branchId, qtyMilli: r.qtyMilli, type: 'sale_return', unitCostMinor: Math.round((cost * 1000) / r.qtyMilli), valueMinor: cost, ref });
        }
        if (r.condition === 'quarantine') {
          for (const b of batches.length ? batches : [{ batchId: undefined, qtyMilli: r.qtyMilli }]) holds.push({ warehouseId, productId: p.id, batchId: b.batchId, qtyMilli: b.qtyMilli, reason: `Returned: ${input.reason}`.slice(0, 300), ref });
        }
        costBack += cost;
      }
      // Guarded increment: concurrent returns can never return more than was sold.
      const guard = await tx.salesInvoiceLine.updateMany({ where: { id: l.id, returnedQtyMilli: { lte: l.qtyMilli - r.qtyMilli } }, data: { returnedQtyMilli: { increment: r.qtyMilli } } });
      if (guard.count !== 1) throw new AppError('INVALID_STATE', `${l.name} was already returned`);
      const c = calc.lines[i]!;
      lines.push({ lineNo: i + 1, returnCondition: r.condition ?? null, productId: l.productId, name: l.name, sku: l.sku, hsn: l.hsn, unit: l.unit, qtyMilli: r.qtyMilli, unitPriceMinor: l.unitPriceMinor, cessRate: l.cessRate, priceIncludesTax: l.priceIncludesTax, ...c, offerDiscountMinor: Math.min(offer, c.discountMinor), costMinor: back ? cost : 0, batches, serialNos: serials });
    }

    if (due > 0) {
      // Conditional on the balance read above, so a concurrent receipt cannot be overwritten.
      const left = inv.balanceMinor - due;
      const r = await tx.salesInvoice.updateMany({ where: { id: inv.id, balanceMinor: inv.balanceMinor }, data: { balanceMinor: left, ...(left === 0 ? { status: 'paid' } : {}) } });
      if (r.count !== 1) throw new AppError('CONFLICT', 'The invoice changed while saving; try again');
    }

    // Points earned on the bill go back in the proportion returned. Points already spent are not chased below zero.
    if (customerId && inv.totalMinor > 0 && (inv.loyaltyEarned || pointsBack)) {
      const share = (whole: number, part: number, of: number) => Math.floor((whole * Math.min(part, of)) / of);
      const lost = share(inv.loyaltyEarned, creditedBefore + total, inv.totalMinor) - share(inv.loyaltyEarned, creditedBefore, inv.totalMinor);
      const restored = pointsBack ? share(inv.loyaltyRedeemed, pointsBefore + pointsBack, pointsPaid) - share(inv.loyaltyRedeemed, pointsBefore, pointsPaid) : 0;
      await rawExecute(Prisma.sql`
        UPDATE customers SET "loyaltyPoints" = GREATEST(0, "loyaltyPoints" + ${restored}::int - ${lost}::int), "updatedAt" = now()
        WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND id = ${customerId}::uuid`);
    }

    const refund = input.refundMethod;
    await tx.salesInvoice.create({
      data: {
        id: cnId, number, kind: 'credit_note', date: new Date(), branchId, warehouseId, shiftId: shift?.id,
        customerId, customerName: inv.customerName, customerPhone: inv.customerPhone, customerGstin: inv.customerGstin, customerAddress: inv.customerAddress, customerStateCode: inv.customerStateCode,
        placeOfSupply: inv.placeOfSupply, interState: inv.interState,
        // The note belongs to the registration of the bill, whatever changed since.
        sellerGstin: inv.sellerGstin, sellerScheme: inv.sellerScheme,
        subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor,
        igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, roundOffMinor, totalMinor: total,
        // Given back to the customer; the rest of the total came off what they owed.
        paidMinor: money + pointsBack, balanceMinor: refund === 'store_credit' ? money : 0,
        status: refund === 'store_credit' && money > 0 ? 'store_credit' : 'refunded',
        originalInvoiceId: inv.id, originalNumber: inv.number, notes: input.reason, idempotencyKey: input.idempotencyKey, costMinor: costBack,
        createdBy: ctx.userId, createdByName: ctx.userName,
        lines: { create: lines.map(({ batches, ...l }) => ({ ...l, batches: { create: batches.map((b, n) => ({ seq: n + 1, batchId: b.batchId, batchNo: b.batchNo, expiryDate: b.expiryDate ?? null, qtyMilli: b.qtyMilli })) } })) },
        taxSummary: { create: calc.taxSummary.map((t, n) => ({ seq: n + 1, ...t })) },
        payments: { create: [
          ...(money > 0 && refund !== 'store_credit' && refund !== 'adjust_balance' ? [{ method: refund, amountMinor: money }] : []),
          ...(pointsBack > 0 ? [{ method: 'loyalty' as const, amountMinor: pointsBack }] : []),
        ].map((p, n) => ({ lineNo: n + 1, ...p })) },
      },
    });

    const settle = [
      ...(due > 0 ? [{ account: '1100', credit: due, party: { type: 'customer' as const, id: customerId! } }] : []),
      { account: refund === 'store_credit' ? '2200' : METHOD_ACCOUNT[refund] ?? '1000', credit: money },
      { account: METHOD_ACCOUNT.loyalty!, credit: pointsBack },
    ];
    const goods = lines.filter((l) => (l.productId ? products.get(l.productId)?.kind : undefined) !== 'service').reduce((a, l) => a + l.taxableMinor, 0);
    await postJournal(ctx, {
      memo: `Sales return ${number} against ${inv.number}`, source: ref, postingKey: `return:${cnId}`, branchId,
      lines: [
        { account: '4000', debit: goods }, { account: '4100', debit: calc.taxableMinor - goods },
        { account: '2100', debit: calc.cgstMinor }, { account: '2101', debit: calc.sgstMinor }, { account: '2102', debit: calc.igstMinor }, { account: '2103', debit: calc.cessMinor },
        { account: '6400', debit: roundOffMinor }, ...settle,
      ],
    });
    if (costBack > 0) await postJournal(ctx, { memo: `Stock back from ${number}`, source: ref, postingKey: `return-cost:${cnId}`, branchId, lines: [{ account: '1200', debit: costBack }, { account: '5000', credit: costBack }] });
    for (const h of holds) await createHold(ctx, h);
    return (await loadInvoice(cnId))!;
  });
}

export interface ExchangeInput {
  returned: ReturnLine[];
  reason: string;
  restock?: boolean;
  lines: SaleLineInput[];
  /** What the customer pays when the new goods cost more. */
  payments: { method: string; amountMinor: number; reference?: string }[];
  /** How the customer gets the difference when the new goods cost less. */
  refundMethod: 'cash' | 'upi' | 'card' | 'bank' | 'store_credit';
  /** The total of the new goods the customer was shown. */
  expectedTotalMinor?: number;
  idempotencyKey?: string;
  /** The new goods are taken from here too, and billed by this branch. */
  at?: ReturnPlace;
}

/** The credit note's own key, so a repeated request finds it also when the new bill was not paid out of it. */
export const exchangeNoteKey = (key: string) => `exchange:${key}`;

/**
 * Goods back and other goods out in one step: an ordinary credit note, and an ordinary bill that the credit note pays for.
 * Either both are saved or neither. A difference is paid by the customer, or given back out of the credit note.
 */
export async function createExchange(ctx: Ctx, invoiceId: string, input: ExchangeInput) {
  return inTransaction(async (tx) => {
    const inv = await tx.salesInvoice.findFirst({ where: { id: invoiceId, kind: 'invoice' }, select: { branchId: true, warehouseId: true, customerId: true } });
    if (!inv) throw notFound('Invoice');
    const credit = await createReturn(ctx, invoiceId, { lines: input.returned, refundMethod: 'store_credit', reason: input.reason, restock: input.restock, at: input.at, exchange: true, idempotencyKey: input.idempotencyKey && exchangeNoteKey(input.idempotencyKey) });
    const place = input.at ?? inv;
    const total = (await quoteSale(ctx, { branchId: place.branchId, warehouseId: place.warehouseId, customerId: inv.customerId ?? undefined, lines: input.lines }, { applyOffers: true, checkPrices: true })).totalMinor;
    const used = Math.min(credit.balanceMinor, total);
    const sale = await createSale(ctx, {
      branchId: place.branchId, warehouseId: place.warehouseId, customerId: inv.customerId ?? undefined, lines: input.lines, applyAdvance: true, applyOffers: true, expectedTotalMinor: input.expectedTotalMinor, exchangeNoteId: credit.id,
      payments: [...(used > 0 ? [{ method: 'credit_note', amountMinor: used, creditNoteId: credit.id }] : []), ...input.payments],
      notes: `Exchange, ${credit.number}`, idempotencyKey: input.idempotencyKey,
    });
    const rest = credit.balanceMinor - used;
    if (rest > 0 && input.refundMethod === 'store_credit' && !inv.customerId) throw new AppError('VALIDATION_FAILED', 'Store credit needs a customer on the original bill. Give the difference back another way.', { fields: { refundMethod: 'Choose cash, UPI, card or bank' } });
    if (rest > 0 && input.refundMethod !== 'store_credit') {
      // The credit note carries the drawer it was made in, so cash given back here is counted in that shift like any refund.
      if (input.refundMethod === 'cash' && !(await openShiftOf(ctx, place.branchId))) throw needsOpenShift('giving cash back, or refund another way');
      const paidOut = await tx.salesInvoice.updateMany({ where: { id: credit.id, balanceMinor: rest }, data: { balanceMinor: 0 } });
      if (paidOut.count !== 1) throw new AppError('CONFLICT', 'The credit note changed while saving; try again');
      await tx.salesInvoicePayment.create({ data: { invoiceId: credit.id, lineNo: credit.payments.length + 1, method: input.refundMethod, amountMinor: rest } });
      await postJournal(ctx, {
        memo: `Difference given back on ${credit.number}`, source: { kind: 'credit_note', id: credit.id, number: credit.number }, postingKey: `exchange-refund:${credit.id}`, branchId: inv.branchId,
        lines: [{ account: '2200', debit: rest }, { account: METHOD_ACCOUNT[input.refundMethod]!, credit: rest }],
      });
    }
    return { creditNote: (await loadInvoice(credit.id))!, sale: (await loadInvoice(sale.id))!, givenBackMinor: input.refundMethod === 'store_credit' ? 0 : rest, storeCreditMinor: input.refundMethod === 'store_credit' ? rest : 0 };
  });
}

class PreviewDone extends Error { constructor(readonly value: { creditMinor: number; totalMinor: number; toPayMinor: number; toGiveBackMinor: number }) { super('preview'); } }

/** What an exchange would come to. It makes the real credit note and then undoes it, so the figure can never differ from the saved one. */
export async function previewExchange(ctx: Ctx, invoiceId: string, input: Pick<ExchangeInput, 'returned' | 'lines' | 'at'>) {
  try {
    return await inTransaction(async (tx) => {
      const inv = await tx.salesInvoice.findFirst({ where: { id: invoiceId, kind: 'invoice' }, select: { branchId: true, customerId: true } });
      if (!inv) throw notFound('Invoice');
      const { balanceMinor: creditMinor } = await createReturn(ctx, invoiceId, { lines: input.returned, refundMethod: 'store_credit', reason: 'Preview', exchange: true, at: input.at });
      const { totalMinor } = input.lines.length ? await quoteSale(ctx, { branchId: input.at?.branchId ?? inv.branchId, ...(input.at ? { warehouseId: input.at.warehouseId } : {}), customerId: inv.customerId ?? undefined, lines: input.lines }, { applyOffers: true, checkPrices: true }) : { totalMinor: 0 };
      throw new PreviewDone({ creditMinor, totalMinor, toPayMinor: Math.max(0, totalMinor - creditMinor), toGiveBackMinor: Math.max(0, creditMinor - totalMinor) });
    });
  } catch (e) {
    if (e instanceof PreviewDone) return e.value;
    throw e;
  }
}

/**
 * Delivery notes of a bill that is being cancelled. A load that was only prepared is cancelled with the bill. Once goods have left, the
 * bill stays: its stock would come back on paper while the goods are on the road or with the customer.
 *
 * A lorry that leaves at this moment and this function change the same row, so one waits for the other and sees what it did.
 */
async function cancelLoads(bill: { id: string; number: string }, at: Date, reason: string) {
  await db().deliveryChallan.updateMany({ where: { invoiceId: bill.id, status: 'prepared' }, data: { status: 'cancelled', cancelledAt: at, cancelReason: `Bill cancelled: ${reason}`.slice(0, 300) } });
  const gone = await db().deliveryChallan.findMany({ where: { invoiceId: bill.id, status: { in: ['dispatched', 'delivered'] } }, select: { id: true, number: true, status: true }, orderBy: { number: 'asc' } });
  if (gone.length) {
    const list = (status: string) => gone.filter((c) => c.status === status).map((c) => c.number).join(', ');
    const [road, there] = [list('dispatched'), list('delivered')];
    const next = there
      ? `Goods of ${bill.number} were delivered with ${there}${road ? `, and more are on the road with ${road}` : ''}. The bill cannot be cancelled. When goods come back, make a return (credit note).`
      : `Goods of ${bill.number} are on the road with ${road}, so the bill cannot be cancelled now. If the goods are back in your shop, cancel that challan under Dispatch first and then the bill. If the customer keeps any of them, make a return (credit note) for the rest.`;
    throw new AppError('INVALID_STATE', next, { reason: there ? 'goods_delivered' : 'goods_on_the_road', challans: gone });
  }
  const cancelled = await db().deliveryChallan.findMany({ where: { invoiceId: bill.id, status: 'cancelled', cancelledAt: at }, select: { id: true, number: true, ewayBillNo: true }, orderBy: { number: 'asc' } });
  if (cancelled.length) await db().salesInvoice.update({ where: { id: bill.id }, data: { dispatchState: null, dispatchSeq: { increment: 1 } } });
  return cancelled;
}

/** Voids an invoice entirely: stock comes back, every posting is reversed. Not allowed once goods left on a challan, were returned, or money was collected. */
export async function voidSale(ctx: Ctx, invoiceId: string, reason: string) {
  return inTransaction(async (tx) => {
    // Waits for a return being saved, and then sees what it took back.
    await tx.$queryRaw(Prisma.sql`SELECT id FROM sales_invoices WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND id = ${invoiceId}::uuid FOR UPDATE`);
    const inv = await tx.salesInvoice.findFirst({ where: { id: invoiceId, kind: 'invoice' }, include: INVOICE_INCLUDE });
    if (!inv) throw notFound('Invoice');
    if (inv.status === 'void') throw new AppError('INVALID_STATE', 'This invoice is already void');
    // Its credit would go back to a note nobody could use again.
    if (!inv.customerId && inv.payments.some((p) => p.method === 'credit_note')) throw new AppError('INVALID_STATE', 'This bill was an exchange for a customer who is not on file. Make a return instead.');
    if (!inCurrentGstMonth(inv.date)) throw new AppError('INVALID_STATE', `${inv.number} belongs to an earlier month, whose GST return may already be filed. Make a return (credit note) instead; it counts in this month.`);
    // Flip first (conditional): a concurrent void finds nothing to update and gives up before touching stock.
    const at = new Date();
    const r = await tx.salesInvoice.updateMany({ where: { id: inv.id, status: { not: 'void' } }, data: { status: 'void', voidedAt: at, voidReason: reason, balanceMinor: 0 } });
    if (r.count !== 1) throw new AppError('INVALID_STATE', 'This invoice is already void');
    const cancelledChallans = await cancelLoads(inv, at, reason);
    if (inv.lines.some((l) => l.returnedQtyMilli > 0)) throw new AppError('INVALID_STATE', 'Items on this invoice were returned. Use a return instead of voiding.');
    if (await tx.customerReceiptAllocation.findFirst({ where: { invoiceId: inv.id, receipt: { date: { gte: inv.date } } }, select: { id: true } })) throw new AppError('INVALID_STATE', 'Payments were collected against this invoice. Use a return instead.');
    // Advances received before the bill become free again for the customer's next one.
    const freedOld = await reopenOld({ invoiceId: inv.id });
    const freed = await tx.customerReceiptAllocation.findMany({ where: { invoiceId: inv.id }, select: { receiptId: true, amountMinor: true, receipt: { select: { number: true } } } });
    if (freed.length || freedOld.length) {
      await tx.salesInvoice.update({ where: { id: inv.id }, data: { voidedAllocations: [...freed.map((a) => ({ receiptId: a.receiptId, number: a.receipt.number, amountMinor: a.amountMinor })), ...freedOld.map((s) => ({ ...s }))] } });
      await tx.customerReceiptAllocation.deleteMany({ where: { invoiceId: inv.id } });
    }
    // Cash of a bill from another day's drawer is handed back from the one open now. (A bill in a shift that is still open simply leaves its totals.)
    const cashBack = inv.payments.filter((p) => p.method === 'cash').reduce((a, p) => a + p.amountMinor, 0);
    const soldIn = inv.shiftId ? await lockOpenShift(Prisma.sql`id = ${inv.shiftId}::uuid`) : null;
    if (cashBack > 0 && !soldIn) {
      const shift = await openShiftOf(ctx, inv.branchId);
      if (!shift) throw needsOpenShift('voiding a bill that was paid in cash');
      await drawerMove(ctx, shift, 'out', { source: 'bill_void', amountMinor: cashBack, reason: `Void ${inv.number}`, ref: { id: inv.id, number: inv.number }, customerId: inv.customerId });
    }
    const ref = { kind: 'sales_invoice_void', id: inv.id, number: inv.number };
    const movements = await tx.stockMovement.findMany({ where: { refId: inv.id, type: 'sale' }, orderBy: { date: 'asc' } });
    for (const m of movements) {
      await updateAverageCost(ctx, m.productId, -m.qtyMilli, 0, { purchasePrice: false, valueMinor: -m.valueMinor });
      await moveStock(ctx, { productId: m.productId, warehouseId: m.warehouseId, branchId: m.branchId, batchId: m.batchId, qtyMilli: -m.qtyMilli, type: 'sale_return', unitCostMinor: m.unitCostMinor, valueMinor: m.valueMinor, ref, reason: `Void: ${reason}`, serialNos: m.serialNos });
      if (m.serialNos.length) await tx.serial.updateMany({ where: { productId: m.productId, serialNo: { in: m.serialNos } }, data: { status: 'in_stock', warehouseId: m.warehouseId, sale: Prisma.DbNull, warrantyUntil: null } });
    }
    for (const p of inv.payments) {
      if (p.method === 'credit_note' && p.creditNoteId) await tx.salesInvoice.updateMany({ where: { id: p.creditNoteId }, data: { balanceMinor: { increment: p.amountMinor } } });
    }
    if (inv.customerId && (inv.loyaltyEarned || inv.loyaltyRedeemed)) {
      await tx.customer.updateMany({ where: { id: inv.customerId }, data: { loyaltyPoints: { increment: inv.loyaltyRedeemed - inv.loyaltyEarned } } });
    }
    await reverseSource(ctx, inv.id, `Void ${inv.number}: ${reason}`);
    await undoSourceBilling(ctx, { id: inv.id, sourceKind: inv.sourceKind });
    const voided = (await loadInvoice(inv.id))!;
    saleVoidedAfterCommit(ctx, voided, reason);
    return { ...voided, cancelledChallans };
  });
}

/**
 * Invoices raised by a pack record (a project milestone, a student's fee instalments) leave that record
 * marked as billed or paid. Voiding the invoice puts the record back, so it can be billed again and dues
 * stay right. Packs whose records cannot simply be put back are refused a void at the route
 * (`VOID_BLOCKED_SOURCES`) and use a return instead.
 */
async function undoSourceBilling(_ctx: Ctx, inv: { id: string; sourceKind?: string | null }) {
  const kind = inv.sourceKind;
  if (kind === 'project_milestone') {
    // The projects pack owns this table; a CHECK there requires billed ⇔ invoiceId.
    const milestone = (db() as unknown as { milestone?: { updateMany(a: unknown): Promise<unknown> } }).milestone;
    await milestone?.updateMany({ where: { invoiceId: inv.id, status: 'billed' }, data: { status: 'completed', invoiceId: null, invoiceNumber: null, billedAt: null } });
  } else if (kind === 'education_fee') {
    const path = '../education/fees';
    const fees = (await import(path)) as { undoFeeReceipt?: (invoiceId: string) => Promise<unknown> };
    await fees.undoFeeReceipt?.(inv.id);
  } else if (kind === 'sales_order') {
    await undoOrderBill(inv.id);
  }
}

/** Source kinds whose pack record has moved on (delivered, shipped, checked out, sessions used): void is refused; issue a return. */
export const VOID_BLOCKED_SOURCES: Record<string, string> = {
  hotel_stay: 'a hotel stay', job_card: 'a job card', alteration: 'an alteration', online_order: 'an online order', salon_package: 'a salon package',
  salon_membership: 'a salon membership', salon_visit: 'a salon visit', clinic_visit: 'a clinic visit', appointment: 'an appointment', re_demand: 'a real-estate demand note',
};

export async function findReceiptByKey(idempotencyKey: string) {
  const rc = await db().customerReceipt.findFirst({ where: { idempotencyKey }, include: { allocations: { orderBy: { createdAt: 'asc' } }, ...OLD_BILLS } });
  return rc && receiptOut(rc);
}

/** Collects money from a customer and settles their oldest open bills first, those from before the start among them. */
export async function receivePayment(ctx: Ctx, input: { customerId: string; amountMinor: number; method: string; reference?: string; note?: string; branchId?: string; idempotencyKey?: string; invoiceIds?: string[]; /** settle this invoice first (then oldest first) */ invoiceId?: string; /** the same for a bill from before the start */ openingBillId?: string }) {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new AppError('VALIDATION_FAILED', 'Enter an amount', { fields: { amountMinor: 'Must be more than zero' } });
  if (!METHOD_ACCOUNT[input.method] || ['credit_note', 'loyalty'].includes(input.method)) throw new AppError('VALIDATION_FAILED', 'Choose how the customer paid');
  return inTransaction(async (tx) => {
    const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
    if (!customer) throw notFound('Customer');
    await lockCustomer(customer.id);
    // `invoiceIds` settles specific invoices (e.g. a real-estate demand note) instead of the oldest first.
    const open = await tx.salesInvoice.findMany({
      where: { customerId: customer.id, kind: 'invoice', balanceMinor: { gt: 0 }, status: { not: 'void' }, ...(input.invoiceIds ? { id: { in: input.invoiceIds } } : {}) },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    });
    const old = input.invoiceIds ? [] : await openOldBills({ customerId: customer.id });
    if (input.openingBillId && !old.some((b) => b.id === input.openingBillId)) throw new AppError('INVALID_STATE', 'This old bill is not open any more. Reload the page.');
    const first = input.invoiceId ?? input.openingBillId;
    const due = [...open.map((invoice) => ({ id: invoice.id, date: invoice.date, invoice })), ...old.map((bill) => ({ id: bill.id, date: bill.date, bill }))]
      .sort((a, b) => Number(b.id === first) - Number(a.id === first) || a.date.getTime() - b.date.getTime());
    let left = input.amountMinor;
    const settled: Settled[] = [];
    const allocations: { invoiceId: string; number: string; amountMinor: number }[] = [];
    for (const d of due) {
      if (left <= 0) break;
      if ('bill' in d) {
        settled.push(await takeFromOld(d.bill, Math.min(left, d.bill.balanceMinor)));
        left -= settled.at(-1)!.amountMinor;
        continue;
      }
      const inv = d.invoice;
      const take = Math.min(left, inv.balanceMinor);
      const after = inv.balanceMinor - take;
      // Conditional on the balance just read: a concurrent receipt or return makes this match nothing.
      const r = await tx.salesInvoice.updateMany({ where: { id: inv.id, balanceMinor: inv.balanceMinor }, data: { balanceMinor: { decrement: take }, paidMinor: { increment: take }, status: after === 0 ? 'paid' : 'partial' } });
      if (r.count !== 1) throw new AppError('CONFLICT', `Invoice ${inv.number} changed while saving; try again`);
      allocations.push({ invoiceId: inv.id, number: inv.number, amountMinor: take });
      left -= take;
    }
    // Cash goes into the drawer of the person taking it, and the receipt belongs to that drawer's branch.
    const shift = input.method === 'cash' ? await openShiftOf(ctx, input.branchId) : null;
    const branchId = input.branchId ?? shift?.branchId;
    const number = await nextNumber('RCT', { fyStartMonth: ctx.settings.fyStartMonth });
    const rc = await tx.customerReceipt.create({
      data: { number, date: new Date(), customerId: customer.id, amountMinor: input.amountMinor, method: input.method as 'cash', reference: input.reference, note: input.note, branchId, idempotencyKey: input.idempotencyKey, createdBy: ctx.userId, allocations: { create: allocations } },
    });
    await noteSettled({ receiptId: rc.id }, settled);
    if (shift) await drawerMove(ctx, shift, 'in', { source: 'receipt', amountMinor: input.amountMinor, reason: `Receipt ${number} from ${customer.name}`, ref: { id: rc.id, number }, customerId: customer.id, receiptId: rc.id });
    // Any amount beyond open bills is an advance and still credits the receivable (negative balance = advance).
    await postJournal(ctx, {
      memo: `Receipt ${number} from ${customer.name}`, source: { kind: 'customer_receipt', id: rc.id, number }, postingKey: `receipt:${rc.id}`, branchId,
      lines: [{ account: METHOD_ACCOUNT[input.method]!, debit: input.amountMinor }, { account: '1100', credit: input.amountMinor, party: { type: 'customer', id: customer.id } }],
    });
    return receiptOut(await tx.customerReceipt.findUniqueOrThrow({ where: { id: rc.id }, include: { allocations: { orderBy: { createdAt: 'asc' } }, ...OLD_BILLS } }));
  });
}

/**
 * Cancels a receipt entered by mistake: the bills it paid are due again and its posting is reversed.
 * The receipt stays on record with the reason.
 */
export async function voidReceipt(ctx: Ctx, customerId: string, receiptId: string, reason: string) {
  return inTransaction(async (tx) => {
    await lockCustomer(customerId);
    const rc = await tx.customerReceipt.findFirst({
      where: { id: receiptId, customerId },
      include: { allocations: true, _count: { select: { jobAdvances: true, hotelDeposits: true, onlineOrders: true } } },
    });
    if (!rc) throw notFound('Receipt');
    if (rc.voidedAt) throw new AppError('INVALID_STATE', 'This receipt is already cancelled');
    if (rc._count.jobAdvances + rc._count.hotelDeposits + rc._count.onlineOrders > 0) throw new AppError('INVALID_STATE', 'This receipt is an advance for a job, stay or online order. Refund it from there.');
    for (const a of rc.allocations) {
      const inv = await tx.salesInvoice.findUniqueOrThrow({ where: { id: a.invoiceId }, select: { number: true, paidMinor: true, balanceMinor: true, _count: { select: { creditNotes: true } } } });
      if (inv._count.creditNotes) throw new AppError('INVALID_STATE', `Items on ${inv.number} were returned after this payment, so it cannot be cancelled.`);
      const left = inv.paidMinor - a.amountMinor;
      const r = await tx.salesInvoice.updateMany({ where: { id: a.invoiceId, paidMinor: inv.paidMinor, balanceMinor: inv.balanceMinor, status: { not: 'void' } }, data: { paidMinor: left, balanceMinor: { increment: a.amountMinor }, status: left > 0 ? 'partial' : 'unpaid' } });
      if (r.count !== 1) throw new AppError('CONFLICT', `Invoice ${inv.number} changed while saving; try again`);
    }
    const old = await reopenOld({ receiptId: rc.id });
    await tx.customerReceiptAllocation.deleteMany({ where: { receiptId: rc.id } });
    await tx.customerReceipt.update({ where: { id: rc.id }, data: { voidedAt: new Date(), voidReason: reason, voidedBy: ctx.userId, voidedAllocations: [...rc.allocations.map((a) => ({ invoiceId: a.invoiceId, number: a.number, amountMinor: a.amountMinor })), ...old.map((s) => ({ ...s }))] } });
    // Cash that went into a drawer leaves the same one, or, if that was closed and counted, the drawer open now.
    const taken = await tx.registerCashMovement.findFirst({ where: { receiptId: rc.id, kind: 'in' }, select: { shiftId: true, shift: { select: { branchId: true } } } });
    if (taken) {
      const from = (await lockOpenShift(Prisma.sql`id = ${taken.shiftId}::uuid`)) ?? (await openShiftOf(ctx, taken.shift.branchId));
      if (from) await drawerMove(ctx, from, 'out', { source: 'receipt_cancelled', amountMinor: rc.amountMinor, reason: `Cancelled receipt ${rc.number}`, ref: { id: rc.id, number: rc.number }, customerId, receiptId: rc.id });
    }
    await reverseSource(ctx, rc.id, `Cancelled receipt ${rc.number}: ${reason}`);
    const after = await tx.customerReceipt.findUniqueOrThrow({ where: { id: rc.id }, include: { allocations: true, ...OLD_BILLS } });
    return { receipt: receiptOut(after), reopened: [...old, ...rc.allocations].map((a) => a.number) };
  });
}

/** Stock on hand for many products at one warehouse (for the POS grid). */
export async function stockFor(_ctx: Ctx, warehouseId: string, productIds: string[]) {
  const rows = await db().stockBalance.groupBy({ by: ['productId'], where: { warehouseId, productId: { in: productIds } }, _sum: { qtyMilli: true } });
  return new Map(rows.map((r) => [r.productId, Number(r._sum.qtyMilli ?? 0)]));
}
