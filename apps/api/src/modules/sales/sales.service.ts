import { calculateDocument, effectivePrice, stateCodeOf, type CalcLineInput, grossWithWastage, wholeQtyError } from '@godevsflow/shared/billing';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { requireTenant } from '../../lib/tenant-context';
import { AppError, notFound } from '../../lib/errors';
import type { Ctx } from '../../lib/context';
import { newId } from '../../lib/ids';
import { nextNumber } from '../../lib/sequence';
import { METHOD_ACCOUNT, postJournal, reverseSource } from '../accounting/ledger.service';
import { customFieldDefs } from '../customization/custom-fields';
import { saleCreatedAfterCommit, saleVoidedAfterCommit } from '../customization/hooks';
import { allocateBatches, moveStock, sellSerials } from '../inventory/stock.service';
import { documentNumber } from './numbering';
import { customerColumns, INVOICE_INCLUDE, invoiceOut, receiptOut } from './views';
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

type Priced = {
  salePriceMinor?: number | null; wholesalePriceMinor?: number | null;
  offer?: { priceMinor?: number | null; from?: Date | null; to?: Date | null } | null;
  offerPriceMinor?: number | null; offerFrom?: Date | null; offerTo?: Date | null;
};

/** Effective selling price: active offer > wholesale tier > list price. Accepts a product row or its API view. */
export function priceFor(p: Priced, tier?: string | null, at = new Date()) {
  const offer = p.offer !== undefined ? p.offer : p.offerPriceMinor != null ? { priceMinor: p.offerPriceMinor, from: p.offerFrom ?? null, to: p.offerTo ?? null } : null;
  return effectivePrice({ salePriceMinor: p.salePriceMinor, wholesalePriceMinor: p.wholesalePriceMinor, offer }, tier, at);
}

const SCHEDULED = new Set(['H', 'H1', 'X']);

/**
 * Prices a bill exactly as createSale would (tier prices, place of supply, rounding) without writing anything.
 * Billing screens use it so the amount a cashier collects is the server's amount, GST included.
 */
export async function quoteSale(ctx: Ctx, input: Pick<SaleInput, 'branchId' | 'customerId' | 'lines' | 'billDiscountMinor' | 'intraState'>, opts: { /** honour per-line `taxRate` (quoted rate) */ trustedRates?: boolean } = {}) {
  const { sellerState } = await branchContext(ctx, input.branchId);
  const customer = input.customerId ? await db().customer.findFirst({ where: { id: input.customerId, archivedAt: null } }) : null;
  const buyerState = customer?.stateCode ?? stateCodeOf(customer?.gstin ?? undefined);
  const interState = !input.intraState && Boolean(buyerState && sellerState && buyerState !== sellerState);
  const products = await db().product.findMany({ where: { id: { in: [...new Set(input.lines.map((l) => l.productId))] } } });
  const byId = new Map(products.map((p) => [p.id, p]));
  const calc = calculateDocument(
    input.lines.map((l) => {
      const p = byId.get(l.productId);
      const taxRate = opts.trustedRates && l.taxRate != null ? l.taxRate : p?.taxRate ?? 0;
      return { qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor ?? (p ? priceFor(p, customer?.priceTier) : 0), discountRate: l.discountRate, discountMinor: l.discountMinor, taxRate, cessRate: p?.cessRate ?? 0, priceIncludesTax: p?.priceIncludesTax ?? true };
    }),
    { interState, billDiscountMinor: input.billDiscountMinor, roundToRupee: ctx.settings.roundToRupee },
  );
  const { lines: _l, taxSummary: _t, ...totals } = calc;
  return { ...totals, interState };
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

type LineBatch = { batchId: string; batchNo: string; expiryDate?: Date | null; qtyMilli: number };

export async function createSale(ctx: Ctx, input: SaleInput) {
  if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Add at least one item to the bill');
  return inTransaction(async (tx) => {
    if (input.idempotencyKey) {
      const existing = await tx.salesInvoice.findFirst({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
      if (existing) return (await loadInvoice(existing.id))!;
    }
    const { branch, warehouse, sellerState } = await branchContext(ctx, input.branchId, input.warehouseId);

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

    // products
    const ids = [...new Set(input.lines.map((l) => l.productId))];
    const products = await tx.product.findMany({ where: { id: { in: ids }, status: 'active' } });
    const byId = new Map(products.map((p) => [p.id, p]));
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
      const taxRate = input.trustedPrices && l.taxRate != null ? l.taxRate : p.taxRate;
      return { qtyMilli: l.qtyMilli, unitPriceMinor: price, discountRate: l.discountRate, discountMinor: l.discountMinor, taxRate, cessRate: p.cessRate, priceIncludesTax: p.priceIncludesTax };
    });
    const catIds = products.map((p) => p.categoryId).filter((c): c is string => Boolean(c));
    const noReturnCats = new Set((await tx.category.findMany({ where: { id: { in: catIds }, nonReturnable: true }, select: { id: true } })).map((c) => c.id));
    const nonReturnable = (p: (typeof products)[number]) => Boolean(p.nonReturnable || (p.categoryId && noReturnCats.has(p.categoryId)));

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
    if (balance > 0) {
      if (!customer) throw new AppError('VALIDATION_FAILED', 'Select a customer to bill on credit', { fields: { customerId: 'Required for credit sales' } });
      const limit = customer.creditLimitMinor;
      // Lock the customer row and re-read the balance: two credit bills at once must not both fit under the limit.
      // The lock is held until this sale commits (its balance increase is part of the same transaction).
      const [locked] = await rawQuery<{ balanceMinor: bigint }>(Prisma.sql`
        SELECT "balanceMinor" FROM customers WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND id = ${customer.id}::uuid FOR UPDATE`);
      const owed = locked ? Number(locked.balanceMinor) : customer.balanceMinor;
      if ((limit === 0 || owed + balance > limit) && !ctx.can('wholesale.credit.approve')) {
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
        const r = await tx.salesInvoice.updateMany({ where: { id: p.creditNoteId, kind: 'credit_note', balanceMinor: { gte: p.amountMinor } }, data: { balanceMinor: { decrement: p.amountMinor } } });
        if (r.count !== 1) throw new AppError('INVALID_STATE', 'The credit note does not have enough balance');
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
    for (const [i, l] of input.lines.entries()) {
      const p = byId.get(l.productId)!;
      const c = calc.lines[i]!;
      const lineDoc = {
        lineNo: i + 1, productId: p.id, name: l.name?.trim() || p.name, sku: p.sku, hsn: p.hsn, unit: p.unit,
        qtyMilli: l.qtyMilli, unitPriceMinor: calcLines[i]!.unitPriceMinor, mrpMinor: p.mrpMinor, discountRate: l.discountRate ?? null,
        cessRate: p.cessRate, priceIncludesTax: p.priceIncludesTax, ...c,
        costMinor: 0, batches: [] as LineBatch[], serialNos: [] as string[],
        note: l.note ?? null, staffId: l.staffId ?? null, lineRef: l.lineRef ?? null, nonReturnable: nonReturnable(p),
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
            await moveStock(ctx, { productId: ip.id, warehouseId: warehouse.id, branchId: branch.id, qtyMilli: -q, type: 'sale', unitCostMinor: ip.avgCostMinor, ref, reason: `Recipe: ${p.name}`, productName: ip.name, allowNegative: ctx.settings.negativeStock === 'allow' });
            lineDoc.costMinor += Math.round((ip.avgCostMinor * q) / 1000);
          }
        } else if (p.tracking === 'batch') {
          const alloc = await allocateBatches(ctx, p.id, warehouse.id, l.qtyMilli, { batchId: l.batchId, productName: p.name });
          for (const a of alloc) await moveStock(ctx, { productId: p.id, warehouseId: warehouse.id, branchId: branch.id, batchId: a.batchId, qtyMilli: -a.qtyMilli, type: 'sale', unitCostMinor: p.avgCostMinor, ref, productName: p.name, allowNegative: false });
          lineDoc.batches = alloc;
          lineDoc.costMinor = Math.round((p.avgCostMinor * l.qtyMilli) / 1000);
        } else if (p.tracking === 'serial') {
          if (l.qtyMilli % 1000 !== 0 || (l.serialNos?.length ?? 0) !== l.qtyMilli / 1000) throw new AppError('VALIDATION_FAILED', `Scan ${l.qtyMilli / 1000} serial number(s) for ${p.name}`, { fields: { [`lines.${i}.serialNos`]: 'Serial numbers required' } });
          const sns = await sellSerials(ctx, p.id, warehouse.id, l.serialNos!, { invoiceId, number, customerName: customer?.name, customerPhone: customer?.phone ?? undefined }, p.warrantyMonths);
          const cost = (await tx.serial.findMany({ where: { productId: p.id, serialNo: { in: sns } }, select: { costMinor: true } })).reduce((a, s) => a + (s.costMinor ?? p.avgCostMinor), 0);
          await moveStock(ctx, { productId: p.id, warehouseId: warehouse.id, branchId: branch.id, qtyMilli: -l.qtyMilli, type: 'sale', unitCostMinor: Math.round(cost / (l.qtyMilli / 1000)), ref, serialNos: sns, productName: p.name, allowNegative: false });
          lineDoc.serialNos = sns;
          lineDoc.costMinor = cost;
        } else {
          await moveStock(ctx, { productId: p.id, warehouseId: warehouse.id, branchId: branch.id, qtyMilli: -l.qtyMilli, type: 'sale', unitCostMinor: p.avgCostMinor, ref, productName: p.name });
          lineDoc.costMinor = Math.round((p.avgCostMinor * l.qtyMilli) / 1000);
        }
      }
      costTotal += lineDoc.costMinor;
      lines.push(lineDoc);
    }

    // shift (cash drawer) — the user's open shift at this branch, if any
    const shift = ctx.userId ? await tx.registerShift.findFirst({ where: { branchId: branch.id, status: 'open', openedBy: ctx.userId }, select: { id: true } }) : null;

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
        id: invoiceId, number, kind: 'invoice', date, branchId: branch.id, warehouseId: warehouse.id, shiftId: shift?.id,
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
    const created = (await loadInvoice(invoiceId))!;
    // Workflow triggers fire here, once per new invoice, after the caller's transaction commits.
    saleCreatedAfterCommit(ctx, created);
    return created;
  });
}

export interface ReturnInput {
  /** `index` is the 0-based position of the invoice line (its 1-based lineNo - 1). */
  lines: { index: number; qtyMilli: number }[];
  refundMethod: 'cash' | 'upi' | 'card' | 'bank' | 'store_credit' | 'adjust_balance';
  reason: string;
  restock?: boolean;
  idempotencyKey?: string;
  /** Goods that never reached the customer (courier RTO) come back even when non-returnable. */
  allowNonReturnable?: boolean;
}

/** Sales return → credit note. Restores stock (to the original batches/serials), reverses revenue, tax and cost proportionally.
 * Lines are addressed by `index`, 0-based (the invoice line's lineNo - 1). */
export async function createReturn(ctx: Ctx, invoiceId: string, input: ReturnInput) {
  return inTransaction(async (tx) => {
    if (input.idempotencyKey) {
      const existing = await tx.salesInvoice.findFirst({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
      if (existing) return (await loadInvoice(existing.id))!;
    }
    const inv = await tx.salesInvoice.findFirst({ where: { id: invoiceId, kind: 'invoice' }, include: INVOICE_INCLUDE });
    if (!inv) throw notFound('Invoice');
    if (inv.status === 'void') throw new AppError('INVALID_STATE', 'A voided invoice cannot be returned');
    const { warehouseId, branchId, customerId } = inv;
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
      const share = (v: number) => Math.round((v * r.qtyMilli) / (l.qtyMilli || 1));
      calcLines.push({ qtyMilli: r.qtyMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: share(l.discountMinor), taxRate: l.taxRate, cessRate: l.cessRate, priceIncludesTax: l.priceIncludesTax });
      return { r, l, cost: share(l.costMinor) };
    });
    const calc = calculateDocument(calcLines, { interState: inv.interState, roundToRupee: ctx.settings.roundToRupee });
    const total = calc.totalMinor;
    if (input.refundMethod === 'adjust_balance' && total > inv.balanceMinor) throw new AppError('VALIDATION_FAILED', 'The refund is larger than the amount due on this invoice. Refund the rest in cash or store credit.');
    if (input.refundMethod === 'store_credit' && !customerId) throw new AppError('VALIDATION_FAILED', 'Store credit needs a customer on the original invoice');

    const branch = await tx.branch.findUnique({ where: { id: branchId }, select: { code: true } });
    const number = await documentNumber(ctx, 'CN', { id: branchId, code: branch?.code });
    const cnId = newId();
    const ref = { kind: 'credit_note', id: cnId, number };

    const productIds = picked.map((x) => x.l.productId).filter((x): x is string => Boolean(x));
    const products = new Map((await tx.product.findMany({ where: { id: { in: productIds } } })).map((p) => [p.id, p]));
    let costBack = 0;
    const lines = [];
    for (const [i, { r, l, cost }] of picked.entries()) {
      const p = l.productId ? products.get(l.productId) : undefined;
      let serials: string[] = [];
      const batches: LineBatch[] = [];
      if (restock && p && p.kind !== 'service' && p.trackInventory && p.kind !== 'menu_item') {
        if (l.serialNos.length) {
          const already = l.returnedQtyMilli / 1000;
          serials = l.serialNos.slice(already, already + r.qtyMilli / 1000);
          for (const sn of serials) await tx.serial.updateMany({ where: { productId: p.id, serialNo: sn, status: 'sold' }, data: { status: 'in_stock', warehouseId, sale: Prisma.DbNull, warrantyUntil: null } });
          await moveStock(ctx, { productId: p.id, warehouseId, branchId, qtyMilli: r.qtyMilli, type: 'sale_return', unitCostMinor: Math.round(cost / (r.qtyMilli / 1000)), ref, serialNos: serials });
        } else if (l.batches.length) {
          let left = r.qtyMilli;
          for (const b of l.batches) {
            if (left <= 0) break;
            const q = Math.min(left, b.qtyMilli);
            await moveStock(ctx, { productId: p.id, warehouseId, branchId, batchId: b.batchId, qtyMilli: q, type: 'sale_return', unitCostMinor: p.avgCostMinor, ref });
            batches.push({ batchId: b.batchId, batchNo: b.batchNo, expiryDate: b.expiryDate, qtyMilli: q });
            left -= q;
          }
        } else {
          await moveStock(ctx, { productId: p.id, warehouseId, branchId, qtyMilli: r.qtyMilli, type: 'sale_return', unitCostMinor: Math.round((cost * 1000) / r.qtyMilli), ref });
        }
        costBack += cost;
      }
      // Guarded increment: concurrent returns can never return more than was sold.
      const guard = await tx.salesInvoiceLine.updateMany({ where: { id: l.id, returnedQtyMilli: { lte: l.qtyMilli - r.qtyMilli } }, data: { returnedQtyMilli: { increment: r.qtyMilli } } });
      if (guard.count !== 1) throw new AppError('INVALID_STATE', `${l.name} was already returned`);
      const c = calc.lines[i]!;
      lines.push({ lineNo: i + 1, productId: l.productId, name: l.name, sku: l.sku, hsn: l.hsn, unit: l.unit, qtyMilli: r.qtyMilli, unitPriceMinor: l.unitPriceMinor, cessRate: l.cessRate, priceIncludesTax: l.priceIncludesTax, ...c, costMinor: restock ? cost : 0, batches, serialNos: serials });
    }

    if (input.refundMethod === 'adjust_balance') {
      // Conditional on the balance read above, so a concurrent receipt cannot be overwritten.
      const left = inv.balanceMinor - total;
      const r = await tx.salesInvoice.updateMany({ where: { id: inv.id, balanceMinor: inv.balanceMinor }, data: { balanceMinor: left, ...(left === 0 ? { status: 'paid' } : {}) } });
      if (r.count !== 1) throw new AppError('CONFLICT', 'The invoice changed while saving; try again');
    }

    const refund = input.refundMethod;
    await tx.salesInvoice.create({
      data: {
        id: cnId, number, kind: 'credit_note', date: new Date(), branchId, warehouseId,
        customerId, customerName: inv.customerName, customerPhone: inv.customerPhone, customerGstin: inv.customerGstin, customerAddress: inv.customerAddress, customerStateCode: inv.customerStateCode,
        placeOfSupply: inv.placeOfSupply, interState: inv.interState,
        subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor,
        igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, roundOffMinor: calc.roundOffMinor, totalMinor: total,
        paidMinor: total, balanceMinor: refund === 'store_credit' ? total : 0,
        status: refund === 'store_credit' ? 'store_credit' : 'refunded',
        originalInvoiceId: inv.id, originalNumber: inv.number, notes: input.reason, idempotencyKey: input.idempotencyKey, costMinor: costBack,
        createdBy: ctx.userId, createdByName: ctx.userName,
        lines: { create: lines.map(({ batches, ...l }) => ({ ...l, batches: { create: batches.map((b, n) => ({ seq: n + 1, batchId: b.batchId, batchNo: b.batchNo, expiryDate: b.expiryDate ?? null, qtyMilli: b.qtyMilli })) } })) },
        taxSummary: { create: calc.taxSummary.map((t, n) => ({ seq: n + 1, ...t })) },
        payments: { create: refund === 'store_credit' || refund === 'adjust_balance' ? [] : [{ lineNo: 1, method: refund, amountMinor: total }] },
      },
    });

    const settle = refund === 'store_credit' ? { account: '2200', credit: total } : refund === 'adjust_balance' ? { account: '1100', credit: total, party: { type: 'customer' as const, id: customerId! } } : { account: METHOD_ACCOUNT[refund]!, credit: total };
    const goods = lines.filter((l) => (l.productId ? products.get(l.productId)?.kind : undefined) !== 'service').reduce((a, l) => a + l.taxableMinor, 0);
    await postJournal(ctx, {
      memo: `Sales return ${number} against ${inv.number}`, source: ref, postingKey: `return:${cnId}`, branchId,
      lines: [
        { account: '4000', debit: goods }, { account: '4100', debit: calc.taxableMinor - goods },
        { account: '2100', debit: calc.cgstMinor }, { account: '2101', debit: calc.sgstMinor }, { account: '2102', debit: calc.igstMinor }, { account: '2103', debit: calc.cessMinor },
        { account: '6400', debit: calc.roundOffMinor }, settle,
      ],
    });
    if (costBack > 0) await postJournal(ctx, { memo: `Stock back from ${number}`, source: ref, postingKey: `return-cost:${cnId}`, branchId, lines: [{ account: '1200', debit: costBack }, { account: '5000', credit: costBack }] });
    return (await loadInvoice(cnId))!;
  });
}

/** Voids an invoice entirely: stock comes back, every posting is reversed. Not allowed once returned or collected against. */
export async function voidSale(ctx: Ctx, invoiceId: string, reason: string) {
  return inTransaction(async (tx) => {
    const inv = await tx.salesInvoice.findFirst({ where: { id: invoiceId, kind: 'invoice' }, include: INVOICE_INCLUDE });
    if (!inv) throw notFound('Invoice');
    if (inv.status === 'void') throw new AppError('INVALID_STATE', 'This invoice is already void');
    // Flip first (conditional): a concurrent void finds nothing to update and gives up before touching stock.
    const r = await tx.salesInvoice.updateMany({ where: { id: inv.id, status: { not: 'void' } }, data: { status: 'void', voidedAt: new Date(), voidReason: reason, balanceMinor: 0 } });
    if (r.count !== 1) throw new AppError('INVALID_STATE', 'This invoice is already void');
    if (inv.lines.some((l) => l.returnedQtyMilli > 0)) throw new AppError('INVALID_STATE', 'Items on this invoice were returned. Use a return instead of voiding.');
    if (await tx.customerReceiptAllocation.findFirst({ where: { invoiceId: inv.id }, select: { id: true } })) throw new AppError('INVALID_STATE', 'Payments were collected against this invoice. Use a return instead.');
    const ref = { kind: 'sales_invoice_void', id: inv.id, number: inv.number };
    const movements = await tx.stockMovement.findMany({ where: { refId: inv.id, type: 'sale' }, orderBy: { date: 'asc' } });
    for (const m of movements) {
      await moveStock(ctx, { productId: m.productId, warehouseId: m.warehouseId, branchId: m.branchId, batchId: m.batchId, qtyMilli: -m.qtyMilli, type: 'sale_return', unitCostMinor: m.unitCostMinor, ref, reason: `Void: ${reason}`, serialNos: m.serialNos });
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
    return voided;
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
  }
}

/** Source kinds whose pack record has moved on (delivered, shipped, checked out, sessions used): void is refused; issue a return. */
export const VOID_BLOCKED_SOURCES: Record<string, string> = {
  hotel_stay: 'a hotel stay', job_card: 'a job card', alteration: 'an alteration', online_order: 'an online order', salon_package: 'a salon package',
  salon_membership: 'a salon membership', salon_visit: 'a salon visit', clinic_visit: 'a clinic visit', appointment: 'an appointment', re_demand: 'a real-estate demand note',
};

export async function findReceiptByKey(idempotencyKey: string) {
  const rc = await db().customerReceipt.findFirst({ where: { idempotencyKey }, include: { allocations: { orderBy: { createdAt: 'asc' } } } });
  return rc && receiptOut(rc);
}

/** Collects money from a customer and settles their oldest open invoices first. */
export async function receivePayment(ctx: Ctx, input: { customerId: string; amountMinor: number; method: string; reference?: string; note?: string; branchId?: string; idempotencyKey?: string; invoiceIds?: string[]; /** settle this invoice first (then oldest first) */ invoiceId?: string }) {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new AppError('VALIDATION_FAILED', 'Enter an amount', { fields: { amountMinor: 'Must be more than zero' } });
  if (!METHOD_ACCOUNT[input.method] || ['credit_note', 'loyalty'].includes(input.method)) throw new AppError('VALIDATION_FAILED', 'Choose how the customer paid');
  return inTransaction(async (tx) => {
    const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
    if (!customer) throw notFound('Customer');
    // `invoiceIds` settles specific invoices (e.g. a real-estate demand note) instead of the oldest first.
    const open = await tx.salesInvoice.findMany({
      where: { customerId: customer.id, kind: 'invoice', balanceMinor: { gt: 0 }, status: { not: 'void' }, ...(input.invoiceIds ? { id: { in: input.invoiceIds } } : {}) },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    });
    if (input.invoiceId) open.sort((a, b) => Number(b.id === input.invoiceId) - Number(a.id === input.invoiceId));
    let left = input.amountMinor;
    const allocations: { invoiceId: string; number: string; amountMinor: number }[] = [];
    for (const inv of open) {
      if (left <= 0) break;
      const take = Math.min(left, inv.balanceMinor);
      const after = inv.balanceMinor - take;
      // Conditional on the balance just read: a concurrent receipt or return makes this match nothing.
      const r = await tx.salesInvoice.updateMany({ where: { id: inv.id, balanceMinor: inv.balanceMinor }, data: { balanceMinor: { decrement: take }, paidMinor: { increment: take }, status: after === 0 ? 'paid' : 'partial' } });
      if (r.count !== 1) throw new AppError('CONFLICT', `Invoice ${inv.number} changed while saving; try again`);
      allocations.push({ invoiceId: inv.id, number: inv.number, amountMinor: take });
      left -= take;
    }
    const number = await nextNumber('RCT', { fyStartMonth: ctx.settings.fyStartMonth });
    const rc = await tx.customerReceipt.create({
      data: { number, date: new Date(), customerId: customer.id, amountMinor: input.amountMinor, method: input.method as 'cash', reference: input.reference, note: input.note, branchId: input.branchId, idempotencyKey: input.idempotencyKey, createdBy: ctx.userId, allocations: { create: allocations } },
      include: { allocations: { orderBy: { createdAt: 'asc' } } },
    });
    // Any amount beyond open invoices is an advance and still credits the receivable (negative balance = advance).
    await postJournal(ctx, {
      memo: `Receipt ${number} from ${customer.name}`, source: { kind: 'customer_receipt', id: rc.id, number }, postingKey: `receipt:${rc.id}`, branchId: input.branchId,
      lines: [{ account: METHOD_ACCOUNT[input.method]!, debit: input.amountMinor }, { account: '1100', credit: input.amountMinor, party: { type: 'customer', id: customer.id } }],
    });
    return receiptOut(rc);
  });
}

/** Stock on hand for many products at one warehouse (for the POS grid). */
export async function stockFor(_ctx: Ctx, warehouseId: string, productIds: string[]) {
  const rows = await db().stockBalance.groupBy({ by: ['productId'], where: { warehouseId, productId: { in: productIds } }, _sum: { qtyMilli: true } });
  return new Map(rows.map((r) => [r.productId, Number(r._sum.qtyMilli ?? 0)]));
}
