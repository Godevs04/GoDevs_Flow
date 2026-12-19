/**
 * Expense reimbursements. An employee (or HR on their behalf) submits a claim with the bill attached
 * through the documents API (entity type `reimbursement`). An approver with `hrm.reimbursement.approve`
 * decides — never on their own claim — and chooses how it is paid: with the next payroll run (a
 * non-taxable line added to net pay) or directly (expense against cash, bank or UPI right away).
 *
 * Visibility: a claimant sees their own claims; viewers, approvers and HR see claims of the branches
 * they can access. Everything else answers 404.
 */
import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { nextNumber } from '../../lib/sequence';
import { minor, objectId, optStr } from '../../lib/z';
import { requireAnyPermission, requirePermission } from '../../middleware/auth';
import { StoredDocument } from '../../models/documents';
import { REIMBURSEMENT_CATEGORIES, Reimbursement } from '../../models/hr';
import { Employee } from '../../models/industry';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import { branchAllowed, branchFilter, can, DAY, idemKey, myEmployee, rupees, todayIST } from './hr-common';

export const reimbursementsRouter = Router();

const ANY = ['hrm.reimbursement.view', 'hrm.reimbursement.create', 'hrm.reimbursement.approve', 'hrm.reimbursement.reject', 'hrm.reimbursement.manage'];
const seesOthers = (req: Request) => ['hrm.reimbursement.view', 'hrm.reimbursement.approve', 'hrm.reimbursement.reject', 'hrm.reimbursement.manage'].some((p) => can(req, p));

/** Loads a claim the caller may see; others' claims look missing. */
async function loadClaim(req: Request, id = idParam(req, 'id', 'Claim')) {
  const c = await Reimbursement.findById(id).lean();
  if (!c) throw notFound('Claim');
  const mine = c.employeeUserId && String(c.employeeUserId) === String(req.auth!.userId);
  if (!mine && !(seesOthers(req) && branchAllowed(req, c.branchId))) throw notFound('Claim');
  return { claim: c, mine: Boolean(mine) };
}

async function billCount(id: Types.ObjectId) {
  return StoredDocument.countDocuments({ entityType: 'reimbursement', entityId: id, deletedAt: null });
}

/** Who am I as a claimant, and what may I do here. */
reimbursementsRouter.get('/reimbursements/me', requireAnyPermission(ANY), async (req, res) => {
  const e = await myEmployee(req);
  res.json({
    employee: e ? { _id: e._id, name: e.name, code: e.code } : null,
    can: { submitOwn: can(req, 'hrm.reimbursement.create') && Boolean(e), manage: can(req, 'hrm.reimbursement.manage'), approve: can(req, 'hrm.reimbursement.approve'), reject: can(req, 'hrm.reimbursement.reject'), seeAll: seesOthers(req) },
    payrollActive: req.auth!.activeModules.includes('payroll'),
  });
});

reimbursementsRouter.get('/reimbursements', requireAnyPermission(ANY), async (req, res) => {
  const filter: Record<string, unknown> = {};
  const status = typeof req.query.status === 'string' ? req.query.status.split(',').filter(Boolean) : [];
  if (status.length) filter.status = { $in: status };
  if (typeof req.query.employeeId === 'string' && Types.ObjectId.isValid(req.query.employeeId)) filter.employeeId = new Types.ObjectId(req.query.employeeId);
  const mineOnly = req.query.scope === 'mine' || !seesOthers(req);
  const and: Record<string, unknown>[] = [];
  // ObjectId (not the string id): the same filter feeds an aggregate below, which does not cast.
  if (mineOnly) filter.employeeUserId = new Types.ObjectId(req.auth!.userId);
  else if (Object.keys(branchFilter(req)).length) and.push(branchFilter(req));
  if (and.length) filter.$and = and;
  const items = await Reimbursement.find(filter).sort({ createdAt: -1 }).limit(300).lean();
  const counts = await StoredDocument.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { entityType: 'reimbursement', entityId: { $in: items.map((i) => i._id) }, deletedAt: null } }, { $group: { _id: '$entityId', n: { $sum: 1 } } }]);
  const byId = new Map(counts.map((c) => [String(c._id), c.n]));
  // Totals cover every status in the same scope, not just the tab being viewed.
  const { status: _tab, ...scopeFilter } = filter;
  const sums = await Reimbursement.aggregate<{ _id: string; total: number }>([
    { $match: scopeFilter },
    { $group: { _id: '$status', total: { $sum: { $cond: [{ $eq: ['$status', 'submitted'] }, '$amountMinor', { $ifNull: ['$approvedMinor', '$amountMinor'] }] } } } },
  ]);
  const sumOf = (st: string) => sums.find((x) => x._id === st)?.total ?? 0;
  const summary = { awaitingMinor: sumOf('submitted'), approvedUnpaidMinor: sumOf('approved'), paidMinor: sumOf('paid') };
  res.json({ items: items.map((i) => ({ ...i, bills: byId.get(String(i._id)) ?? 0 })), scope: mineOnly ? 'mine' : 'all', summary });
});

reimbursementsRouter.get('/reimbursements/:id', requireAnyPermission(ANY), async (req, res) => {
  const { claim, mine } = await loadClaim(req);
  res.json({ claim: { ...claim, bills: await billCount(claim._id) }, mine });
});

const claimSchema = z.object({
  employeeId: objectId.optional(),
  category: z.enum(REIMBURSEMENT_CATEGORIES),
  expenseDate: z.string().regex(DAY, 'Choose the bill date'),
  description: z.string().trim().min(3, 'Say what the expense was for').max(300),
  amountMinor: minor.refine((v) => v > 0, 'Enter the bill amount'),
  gstMinor: minor.default(0),
  vendorName: optStr(120),
  vendorGstin: z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'GSTIN looks like 33ABCDE1234F1Z5').optional().or(z.literal('').transform(() => undefined)),
  claimInputCredit: z.boolean().default(false),
});

reimbursementsRouter.post('/reimbursements', requireAnyPermission(['hrm.reimbursement.create', 'hrm.reimbursement.manage']), async (req, res) => {
  const input = parse(claimSchema, req.body);
  const me = await myEmployee(req);
  let employee;
  if (input.employeeId && String(input.employeeId) !== String(me?._id)) {
    if (!can(req, 'hrm.reimbursement.manage')) throw new AppError('FORBIDDEN', 'Only HR can submit a claim for someone else', { permission: 'hrm.reimbursement.manage' });
    employee = await Employee.findById(input.employeeId, { name: 1, code: 1, branchId: 1, status: 1, userId: 1 }).lean();
    if (!employee || !branchAllowed(req, employee.branchId)) throw notFound('Employee');
  } else {
    if (!can(req, 'hrm.reimbursement.create')) throw new AppError('FORBIDDEN', 'You cannot submit claims', { permission: 'hrm.reimbursement.create' });
    if (!me) throw new AppError('VALIDATION_FAILED', 'Your login is not linked to an employee record. Ask HR to link it on your employee profile.', { fields: { employeeId: 'Not linked' } });
    employee = me;
  }
  if (employee.status === 'exited') throw new AppError('INVALID_STATE', `${employee.name} has left; settle claims in the final settlement`);
  if (input.gstMinor > input.amountMinor) throw new AppError('VALIDATION_FAILED', 'GST cannot be more than the bill amount', { fields: { gstMinor: 'Too high' } });
  if (input.expenseDate > todayIST()) throw new AppError('VALIDATION_FAILED', 'The bill date cannot be in the future', { fields: { expenseDate: 'In the future' } });
  if (input.claimInputCredit && (!input.gstMinor || !input.vendorGstin)) throw new AppError('VALIDATION_FAILED', 'Input credit needs the GST amount and the vendor GSTIN', { fields: { vendorGstin: 'Required for input credit' } });
  const claim = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'RMB', { fyStartMonth: ctx.settings.fyStartMonth });
    const [c] = await Reimbursement.create([{
      ...input, number, employeeId: employee._id, employeeName: employee.name, employeeCode: employee.code, employeeUserId: employee.userId ?? undefined, branchId: employee.branchId ?? undefined,
      submittedBy: req.auth!.userId, submittedByName: req.auth!.userName,
    }], { session });
    return c!;
  });
  await audit(req, { action: 'reimbursement.submitted', entity: 'reimbursement', entityId: claim._id, branchId: (claim.branchId as Types.ObjectId | undefined) ?? undefined, summary: `Claim ${claim.number}: ${employee.name}, ${input.category.replace('_', ' ')} ${rupees(input.amountMinor)}` });
  res.status(201).json(claim);
});

function refuseOwn(req: Request, c: { employeeUserId?: unknown }, verb: string) {
  if (c.employeeUserId && String(c.employeeUserId) === String(req.auth!.userId)) throw new AppError('FORBIDDEN', `You cannot ${verb} your own claim`);
}

reimbursementsRouter.post('/reimbursements/:id/approve', requirePermission('hrm.reimbursement.approve'), async (req, res) => {
  const input = parse(z.object({ approvedMinor: minor.optional(), payout: z.enum(['payroll', 'direct']), note: optStr(300) }), req.body);
  const { claim } = await loadClaim(req);
  refuseOwn(req, claim, 'approve');
  if (claim.status !== 'submitted') throw new AppError('INVALID_STATE', `This claim is already ${claim.status}`);
  // With Documents switched on the scanned bill must be attached; without it the approver confirms the paper bill in the note.
  if (req.auth!.activeModules.includes('documents')) {
    if (!(await billCount(claim._id))) throw new AppError('VALIDATION_FAILED', 'Attach the bill before approving the claim');
  } else if (!input.note) throw new AppError('VALIDATION_FAILED', 'Note that you checked the paper bill (the Documents module is off, so it cannot be attached)', { fields: { note: 'Required without an attached bill' } });
  const approved = input.approvedMinor ?? claim.amountMinor;
  if (approved <= 0 || approved > claim.amountMinor) throw new AppError('VALIDATION_FAILED', 'The approved amount must be more than zero and not more than the bill', { fields: { approvedMinor: 'Out of range' } });
  if (approved < claim.amountMinor && !input.note) throw new AppError('VALIDATION_FAILED', 'Say why less than the bill is approved', { fields: { note: 'Required for a part approval' } });
  if (input.payout === 'payroll' && !req.auth!.activeModules.includes('payroll')) throw new AppError('VALIDATION_FAILED', 'Payroll is not switched on; pay the claim directly', { fields: { payout: 'Payroll inactive' } });
  const out = await Reimbursement.findOneAndUpdate({ _id: claim._id, status: 'submitted' }, { $set: { status: 'approved', approvedMinor: approved, payout: input.payout, decidedBy: req.auth!.userId, decidedByName: req.auth!.userName, decidedAt: new Date(), decisionNote: input.note } }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('CONFLICT', 'Someone else decided this claim just now');
  await audit(req, { action: 'reimbursement.approved', entity: 'reimbursement', entityId: claim._id, branchId: claim.branchId ?? undefined, summary: `Claim ${claim.number} approved for ${rupees(approved)}, paid ${input.payout === 'payroll' ? 'with payroll' : 'directly'}` });
  res.json(out);
});

reimbursementsRouter.post('/reimbursements/:id/reject', requirePermission('hrm.reimbursement.reject'), async (req, res) => {
  const { note } = parse(z.object({ note: z.string().trim().min(3, 'Give the reason').max(300) }), req.body);
  const { claim } = await loadClaim(req);
  refuseOwn(req, claim, 'reject');
  const out = await Reimbursement.findOneAndUpdate({ _id: claim._id, status: 'submitted' }, { $set: { status: 'rejected', decidedBy: req.auth!.userId, decidedByName: req.auth!.userName, decidedAt: new Date(), decisionNote: note } }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('INVALID_STATE', `This claim is already ${claim.status}`);
  await audit(req, { action: 'reimbursement.rejected', entity: 'reimbursement', entityId: claim._id, branchId: claim.branchId ?? undefined, summary: `Claim ${claim.number} rejected: ${note}` });
  res.json(out);
});

/** The claimant withdraws a pending claim; HR can also cancel an approved claim that is not yet in a payroll run. */
reimbursementsRouter.post('/reimbursements/:id/cancel', requireAnyPermission(['hrm.reimbursement.create', 'hrm.reimbursement.manage']), async (req, res) => {
  const { note } = parse(z.object({ note: optStr(300) }), req.body ?? {});
  const { claim, mine } = await loadClaim(req);
  const manage = can(req, 'hrm.reimbursement.manage');
  const allowed = manage ? ['submitted', 'approved'] : mine ? ['submitted'] : [];
  if (!allowed.length) throw new AppError('FORBIDDEN', 'Only the claimant or HR can cancel a claim', { permission: 'hrm.reimbursement.manage' });
  if (!allowed.includes(claim.status)) throw new AppError('INVALID_STATE', `A claim that is ${claim.status} cannot be cancelled`);
  const out = await Reimbursement.findOneAndUpdate({ _id: claim._id, status: claim.status, payrollRunId: null, exitId: null }, { $set: { status: 'cancelled', decisionNote: note ?? claim.decisionNote } }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('INVALID_STATE', 'This claim is already part of a payroll run or settlement');
  await audit(req, { action: 'reimbursement.cancelled', entity: 'reimbursement', entityId: claim._id, branchId: claim.branchId ?? undefined, summary: `Claim ${claim.number} cancelled${note ? `: ${note}` : ''}` });
  res.json(out);
});

/** Direct payment: books the expense (and input GST when claimable) against cash, bank or UPI. */
reimbursementsRouter.post('/reimbursements/:id/pay', requirePermission('hrm.reimbursement.manage'), async (req, res) => {
  const input = parse(z.object({ method: z.enum(['cash', 'bank', 'upi']), reference: optStr(60), date: z.string().regex(DAY).optional() }), req.body);
  const key = idemKey(req);
  const { claim } = await loadClaim(req);
  if (key && claim.status === 'paid' && claim.paymentKey === key) { res.json(claim); return; }
  if (claim.status !== 'approved') throw new AppError('INVALID_STATE', claim.status === 'paid' ? 'This claim is already paid' : 'Approve the claim before paying it');
  if (claim.payrollRunId) throw new AppError('INVALID_STATE', `This claim is in the ${claim.payrollPeriod} payroll run and will be paid with it`);
  if (claim.exitId) throw new AppError('INVALID_STATE', 'This claim is paid in the final settlement');
  const amount = claim.approvedMinor ?? claim.amountMinor;
  const gst = claim.claimInputCredit && claim.gstMinor ? Math.round((claim.gstMinor * amount) / claim.amountMinor) : 0;
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const c = await Reimbursement.findOneAndUpdate({ _id: claim._id, status: 'approved', payrollRunId: null, exitId: null }, { $set: { status: 'paid', payout: 'direct', paidAt: new Date(), paidVia: input.method, paymentReference: input.reference, paymentKey: key } }, { session, returnDocument: 'after' }).lean();
    if (!c) throw new AppError('CONFLICT', 'This claim changed just now; reload');
    await postJournal(ctx, {
      date: input.date ? new Date(`${input.date}T12:00:00`) : undefined,
      memo: `Reimbursement ${claim.number} to ${claim.employeeName}${input.reference ? ` (${input.reference})` : ''}`, source: { kind: 'reimbursement', id: claim._id, number: claim.number }, postingKey: `reimbursement:${claim._id}`, branchId: (claim.branchId as Types.ObjectId | undefined) ?? undefined,
      lines: [{ account: '6030', debit: amount - gst }, { account: '1300', debit: gst }, { account: METHOD_ACCOUNT[input.method]!, credit: amount }],
    });
    return c;
  });
  await audit(req, { action: 'reimbursement.paid', entity: 'reimbursement', entityId: claim._id, branchId: claim.branchId ?? undefined, summary: `Claim ${claim.number} paid ${rupees(amount)} by ${input.method}` });
  res.json(out);
});
