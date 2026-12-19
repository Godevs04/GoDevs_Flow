import { Router } from 'express';
import { z } from 'zod';
import { stateCodeOf } from '@godevsflow/shared/billing';
import { audit, diff } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { page, search } from '../../lib/list';
import { minor, objectId, optStr } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Customer, CustomerReceipt, JournalEntry, SalesInvoice } from '../../models/business';
import { receivePayment } from '../sales/sales.service';
import { customFromBody } from '../customization/custom-fields';

export const crmRouter = Router();

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const customerSchema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(120),
  phone: z.string().trim().regex(/^[+\d][\d\s-]{6,15}$/, 'Enter a valid phone number').optional().or(z.literal('').transform(() => undefined)),
  email: z.string().trim().email('Enter a valid email').optional().or(z.literal('').transform(() => undefined)),
  gstin: z.string().trim().toUpperCase().regex(GSTIN, 'GSTIN format is invalid').optional().or(z.literal('').transform(() => undefined)),
  address: z.object({ line1: optStr(160), line2: optStr(160), city: optStr(80), state: optStr(80), postalCode: optStr(12) }).optional(),
  group: optStr(60),
  priceTier: z.enum(['retail', 'wholesale']).default('retail'),
  creditLimitMinor: minor.default(0),
  creditDays: z.number().int().min(0).max(365).default(0),
  measurements: z.record(z.string().trim().max(40), z.string().trim().max(40)).optional(),
  notes: optStr(1000),
});

const withState = <T extends { gstin?: string; address?: { state?: string } }>(c: T) => ({ ...c, stateCode: stateCodeOf(c.gstin) ?? stateCodeOf(c.address?.state) });

crmRouter.get('/customers', requirePermission('crm.customer.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter: Record<string, unknown> = { archivedAt: null, ...search(req, ['name', 'phone', 'email', 'gstin']) };
  if (req.query.due === 'true') filter.balanceMinor = { $gt: 0 };
  const sort: Record<string, 1 | -1> = req.query.sort === 'balance' ? { balanceMinor: -1 } : { name: 1 };
  const [items, total] = await Promise.all([Customer.find(filter).sort(sort).skip(skip).limit(limit).lean(), Customer.countDocuments(filter)]);
  res.json({ items, total, page: p, limit });
});

crmRouter.get('/customers/:id', requirePermission('crm.customer.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const customer = await Customer.findById(id).lean();
  if (!customer) throw notFound('Customer');
  const [invoices, receipts, stats, creditNotes] = await Promise.all([
    SalesInvoice.find({ customerId: id }, { number: 1, kind: 1, date: 1, totalMinor: 1, balanceMinor: 1, status: 1, 'lines.name': 1 }).sort({ date: -1 }).limit(50).lean(),
    CustomerReceipt.find({ customerId: id }).sort({ date: -1 }).limit(20).lean(),
    SalesInvoice.aggregate([{ $match: { customerId: id, kind: 'invoice', status: { $ne: 'void' } } }, { $group: { _id: null, spent: { $sum: '$totalMinor' }, visits: { $sum: 1 }, last: { $max: '$date' } } }]),
    SalesInvoice.find({ customerId: id, kind: 'credit_note', balanceMinor: { $gt: 0 } }, { number: 1, balanceMinor: 1, date: 1 }).lean(),
  ]);
  res.json({ customer, invoices, receipts, stats: stats[0] ?? { spent: 0, visits: 0 }, creditNotes });
});

/** Statement: receivable ledger lines for the customer with a running balance. */
crmRouter.get('/customers/:id/statement', requirePermission('crm.customer.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const customer = await Customer.findById(id, { name: 1, balanceMinor: 1, phone: 1 }).lean();
  if (!customer) throw notFound('Customer');
  const rows = await JournalEntry.aggregate([
    { $match: { 'lines.partyId': id } },
    { $unwind: '$lines' },
    { $match: { 'lines.partyId': id, 'lines.accountCode': '1100' } },
    { $sort: { date: 1, _id: 1 } },
    { $project: { date: 1, number: 1, memo: 1, source: 1, debit: '$lines.debitMinor', credit: '$lines.creditMinor' } },
  ]);
  let running = 0;
  res.json({ customer, lines: rows.map((r) => ({ ...r, balance: (running += (r.debit ?? 0) - (r.credit ?? 0)) })) });
});

crmRouter.post('/customers', requirePermission('crm.customer.create'), async (req, res) => {
  const input = parse(customerSchema, req.body);
  const custom = await customFromBody(req, 'customer');
  try {
    const [c] = await Customer.create([{ ...withState(input), ...(custom && { custom }) }]);
    await audit(req, { action: 'customer.created', entity: 'customer', entityId: c!._id, summary: `Customer ${c!.name} added` });
    res.status(201).json(c);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'Another customer has this phone number', { fields: { phone: 'Already registered' } });
    throw e;
  }
});

crmRouter.patch('/customers/:id', requirePermission('crm.customer.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const input = parsePatch(customerSchema.partial(), req.body);
  const before = await Customer.findById(id).lean();
  if (!before) throw notFound('Customer');
  if ('creditLimitMinor' in input && input.creditLimitMinor !== before.creditLimitMinor && !(await import('@godevsflow/shared/permissions')).evaluate(req.auth!, 'crm.customer.edit').allowed) throw new AppError('FORBIDDEN', 'Not allowed');
  const merged = withState({ ...before, ...input } as never) as { stateCode?: string };
  const custom = await customFromBody(req, 'customer', before);
  try {
    const c = await Customer.findOneAndUpdate({ _id: id }, { $set: { ...input, ...(custom && { custom }), stateCode: merged.stateCode } }, { returnDocument: 'after' }).lean();
    const changes = diff(before as never, c as never, ['name', 'phone', 'gstin', 'creditLimitMinor', 'priceTier']);
    if (Object.keys(changes).length) await audit(req, { action: 'customer.updated', entity: 'customer', entityId: id, changes, summary: `Customer ${c!.name} updated` });
    res.json(c);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'Another customer has this phone number', { fields: { phone: 'Already registered' } });
    throw e;
  }
});

crmRouter.delete('/customers/:id', requirePermission('crm.customer.delete'), async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const c = await Customer.findById(id).lean();
  if (!c) throw notFound('Customer');
  if ((c.balanceMinor ?? 0) !== 0) throw new AppError('INVALID_STATE', 'Settle the outstanding balance before archiving');
  await Customer.updateOne({ _id: id }, { $set: { archivedAt: new Date() } });
  await audit(req, { action: 'customer.archived', entity: 'customer', entityId: id, summary: `Customer ${c.name} archived` });
  res.status(204).end();
});

crmRouter.post('/customers/:id/receipts', requirePermission('crm.receipt.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const input = parse(z.object({ amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), method: z.enum(['cash', 'upi', 'card', 'bank', 'other']), reference: optStr(80), note: optStr(300), branchId: objectId.optional() }), req.body);
  const rc = await inTransaction(async (session) => receivePayment(await ctxFrom(req, session), { ...input, customerId: String(id) }));
  await audit(req, { action: 'customer.receipt', entity: 'customer', entityId: id, summary: `Receipt ${rc.number} of ₹${(input.amountMinor / 100).toFixed(2)}` });
  res.status(201).json(rc);
});
