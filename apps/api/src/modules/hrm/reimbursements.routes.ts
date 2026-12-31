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
import { z } from 'zod';
import { db, inTransaction, type Prisma } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { expenseDebits } from '../../lib/gst';
import { idParam, parse } from '../../lib/http';
import { uid } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { minor, uuid, optStr } from '../../lib/z';
import { requireAnyPermission, requirePermission } from '../../middleware/auth';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import { documentCounts } from '../documents/documents.routes';
import { branchAllowed, branchFilter, can, DAY, idemKey, myEmployee, rupees, todayIST } from './hr-common';
import { claimOut, day } from './hr-out';

export const reimbursementsRouter = Router();

export const REIMBURSEMENT_CATEGORIES = ['travel', 'local_conveyance', 'fuel', 'food', 'lodging', 'medical', 'phone_internet', 'office_supplies', 'training', 'other'] as const;
const STATUSES = ['submitted', 'approved', 'rejected', 'paid', 'cancelled'] as const;

const ANY = ['hrm.reimbursement.view', 'hrm.reimbursement.create', 'hrm.reimbursement.approve', 'hrm.reimbursement.reject', 'hrm.reimbursement.manage'];
const seesOthers = (req: Request) => ['hrm.reimbursement.view', 'hrm.reimbursement.approve', 'hrm.reimbursement.reject', 'hrm.reimbursement.manage'].some((p) => can(req, p));

/** Loads a claim the caller may see; others' claims look missing. */
async function loadClaim(req: Request, id = idParam(req, 'id', 'Claim')) {
  const c = await db().reimbursement.findUnique({ where: { id } });
  if (!c) throw notFound('Claim');
  const mine = Boolean(c.employeeUserId && c.employeeUserId === req.auth!.userId);
  if (!mine && !(seesOthers(req) && branchAllowed(req, c.branchId))) throw notFound('Claim');
  return { claim: c, mine };
}

async function billCount(id: string) {
  return (await documentCounts('reimbursement', [id])).get(id) ?? 0;
}

/** Who am I as a claimant, and what may I do here. */
reimbursementsRouter.get('/reimbursements/me', requireAnyPermission(ANY), async (req, res) => {
  const e = await myEmployee(req);
  res.json({
    employee: e ? { id: e.id, name: e.name, code: e.code } : null,
    can: { submitOwn: can(req, 'hrm.reimbursement.create') && Boolean(e), manage: can(req, 'hrm.reimbursement.manage'), approve: can(req, 'hrm.reimbursement.approve'), reject: can(req, 'hrm.reimbursement.reject'), seeAll: seesOthers(req) },
    payrollActive: req.auth!.activeModules.includes('payroll'),
  });
});

reimbursementsRouter.get('/reimbursements', requireAnyPermission(ANY), async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status.split(',').filter((s): s is (typeof STATUSES)[number] => (STATUSES as readonly string[]).includes(s)) : [];
  const mineOnly = req.query.scope === 'mine' || !seesOthers(req);
  const employeeId = uid(req.query.employeeId);
  // Totals cover every status in the same scope, not just the tab being viewed.
  const scope: Prisma.ReimbursementWhereInput = {
    ...(employeeId ? { employeeId } : {}),
    ...(mineOnly ? { employeeUserId: req.auth!.userId } : branchFilter(req)),
  };
  const where: Prisma.ReimbursementWhereInput = { ...scope, ...(status.length ? { status: { in: status } } : {}) };
  const items = await db().reimbursement.findMany({ where, orderBy: { createdAt: 'desc' }, take: 300 });
  const bills = await documentCounts('reimbursement', items.map((i) => i.id));
  // Sum of the approved amount where set, else the bill amount (submitted claims), per status.
  const [withApproved, withoutApproved] = await Promise.all([
    db().reimbursement.groupBy({ by: ['status'], where: { AND: [scope, { approvedMinor: { not: null } }] }, _sum: { approvedMinor: true } }),
    db().reimbursement.groupBy({ by: ['status'], where: { AND: [scope, { approvedMinor: null }] }, _sum: { amountMinor: true } }),
  ]);
  const sumOf = (st: string) => Number(withApproved.find((x) => x.status === st)?._sum.approvedMinor ?? 0) + Number(withoutApproved.find((x) => x.status === st)?._sum.amountMinor ?? 0);
  const summary = { awaitingMinor: sumOf('submitted'), approvedUnpaidMinor: sumOf('approved'), paidMinor: sumOf('paid') };
  res.json({ items: items.map((i) => ({ ...claimOut(i), bills: bills.get(i.id) ?? 0 })), scope: mineOnly ? 'mine' : 'all', summary });
});

reimbursementsRouter.get('/reimbursements/:id', requireAnyPermission(ANY), async (req, res) => {
  const { claim, mine } = await loadClaim(req);
  res.json({ claim: { ...claimOut(claim), bills: await billCount(claim.id) }, mine });
});

const claimSchema = z.object({
  employeeId: uuid.optional(),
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
  if (input.employeeId && input.employeeId !== me?.id) {
    if (!can(req, 'hrm.reimbursement.manage')) throw new AppError('FORBIDDEN', 'Only HR can submit a claim for someone else', { permission: 'hrm.reimbursement.manage' });
    employee = await db().employee.findUnique({ where: { id: input.employeeId }, select: { id: true, name: true, code: true, branchId: true, status: true, userId: true } });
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
  const { employeeId: _e, ...fields } = input;
  const claim = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    const number = await nextNumber('RMB', { fyStartMonth: ctx.settings.fyStartMonth });
    const c = await tx.reimbursement.create({
      data: {
        ...fields, expenseDate: day(input.expenseDate), number, employeeId: employee.id, employeeName: employee.name, employeeCode: employee.code, employeeUserId: employee.userId, branchId: employee.branchId,
        submittedBy: req.auth!.userId, submittedByName: req.auth!.userName,
      },
    });
    await audit(req, { action: 'reimbursement.submitted', entity: 'reimbursement', entityId: c.id, branchId: c.branchId, summary: `Claim ${c.number}: ${employee.name}, ${input.category.replace('_', ' ')} ${rupees(input.amountMinor)}` });
    return c;
  });
  res.status(201).json(claimOut(claim));
});

function refuseOwn(req: Request, c: { employeeUserId: string | null }, verb: string) {
  if (c.employeeUserId && c.employeeUserId === req.auth!.userId) throw new AppError('FORBIDDEN', `You cannot ${verb} your own claim`);
}

/** Moves a claim on only if it is still in `from` (and matches `extra`); returns the updated claim or null. */
async function transition(id: string, from: Prisma.ReimbursementWhereInput, data: Prisma.ReimbursementUncheckedUpdateManyInput) {
  const r = await db().reimbursement.updateMany({ where: { id, ...from }, data });
  return r.count === 1 ? db().reimbursement.findUniqueOrThrow({ where: { id } }) : null;
}

reimbursementsRouter.post('/reimbursements/:id/approve', requirePermission('hrm.reimbursement.approve'), async (req, res) => {
  const input = parse(z.object({ approvedMinor: minor.optional(), payout: z.enum(['payroll', 'direct']), note: optStr(300) }), req.body);
  const { claim } = await loadClaim(req);
  refuseOwn(req, claim, 'approve');
  if (claim.status !== 'submitted') throw new AppError('INVALID_STATE', `This claim is already ${claim.status}`);
  // With Documents switched on the scanned bill must be attached; without it the approver confirms the paper bill in the note.
  if (req.auth!.activeModules.includes('documents')) {
    if (!(await billCount(claim.id))) throw new AppError('VALIDATION_FAILED', 'Attach the bill before approving the claim');
  } else if (!input.note) throw new AppError('VALIDATION_FAILED', 'Note that you checked the paper bill (the Documents module is off, so it cannot be attached)', { fields: { note: 'Required without an attached bill' } });
  const approved = input.approvedMinor ?? claim.amountMinor;
  if (approved <= 0 || approved > claim.amountMinor) throw new AppError('VALIDATION_FAILED', 'The approved amount must be more than zero and not more than the bill', { fields: { approvedMinor: 'Out of range' } });
  if (approved < claim.amountMinor && !input.note) throw new AppError('VALIDATION_FAILED', 'Say why less than the bill is approved', { fields: { note: 'Required for a part approval' } });
  if (input.payout === 'payroll' && !req.auth!.activeModules.includes('payroll')) throw new AppError('VALIDATION_FAILED', 'Payroll is not switched on; pay the claim directly', { fields: { payout: 'Payroll inactive' } });
  const out = await transition(claim.id, { status: 'submitted' }, { status: 'approved', approvedMinor: approved, payout: input.payout, decidedBy: req.auth!.userId, decidedByName: req.auth!.userName, decidedAt: new Date(), decisionNote: input.note });
  if (!out) throw new AppError('CONFLICT', 'Someone else decided this claim just now');
  await audit(req, { action: 'reimbursement.approved', entity: 'reimbursement', entityId: claim.id, branchId: claim.branchId, summary: `Claim ${claim.number} approved for ${rupees(approved)}, paid ${input.payout === 'payroll' ? 'with payroll' : 'directly'}` });
  res.json(claimOut(out));
});

reimbursementsRouter.post('/reimbursements/:id/reject', requirePermission('hrm.reimbursement.reject'), async (req, res) => {
  const { note } = parse(z.object({ note: z.string().trim().min(3, 'Give the reason').max(300) }), req.body);
  const { claim } = await loadClaim(req);
  refuseOwn(req, claim, 'reject');
  const out = await transition(claim.id, { status: 'submitted' }, { status: 'rejected', decidedBy: req.auth!.userId, decidedByName: req.auth!.userName, decidedAt: new Date(), decisionNote: note });
  if (!out) throw new AppError('INVALID_STATE', `This claim is already ${claim.status}`);
  await audit(req, { action: 'reimbursement.rejected', entity: 'reimbursement', entityId: claim.id, branchId: claim.branchId, summary: `Claim ${claim.number} rejected: ${note}` });
  res.json(claimOut(out));
});

/** The claimant withdraws a pending claim; HR can also cancel an approved claim that is not yet in a payroll run. */
reimbursementsRouter.post('/reimbursements/:id/cancel', requireAnyPermission(['hrm.reimbursement.create', 'hrm.reimbursement.manage']), async (req, res) => {
  const { note } = parse(z.object({ note: optStr(300) }), req.body ?? {});
  const { claim, mine } = await loadClaim(req);
  const manage = can(req, 'hrm.reimbursement.manage');
  const allowed: string[] = manage ? ['submitted', 'approved'] : mine ? ['submitted'] : [];
  if (!allowed.length) throw new AppError('FORBIDDEN', 'Only the claimant or HR can cancel a claim', { permission: 'hrm.reimbursement.manage' });
  if (!allowed.includes(claim.status)) throw new AppError('INVALID_STATE', `A claim that is ${claim.status} cannot be cancelled`);
  const out = await transition(claim.id, { status: claim.status, payrollRunId: null, exitId: null }, { status: 'cancelled', decisionNote: note ?? claim.decisionNote });
  if (!out) throw new AppError('INVALID_STATE', 'This claim is already part of a payroll run or settlement');
  await audit(req, { action: 'reimbursement.cancelled', entity: 'reimbursement', entityId: claim.id, branchId: claim.branchId, summary: `Claim ${claim.number} cancelled${note ? `: ${note}` : ''}` });
  res.json(claimOut(out));
});

/** Direct payment: books the expense (and input GST when claimable) against cash, bank or UPI. */
reimbursementsRouter.post('/reimbursements/:id/pay', requirePermission('hrm.reimbursement.manage'), async (req, res) => {
  const input = parse(z.object({ method: z.enum(['cash', 'bank', 'upi']), reference: optStr(60), date: z.string().regex(DAY).optional() }), req.body);
  const key = idemKey(req);
  const { claim } = await loadClaim(req);
  if (key && claim.status === 'paid' && claim.paymentKey === key) { res.json(claimOut(claim)); return; }
  if (claim.status !== 'approved') throw new AppError('INVALID_STATE', claim.status === 'paid' ? 'This claim is already paid' : 'Approve the claim before paying it');
  if (claim.payrollRunId) throw new AppError('INVALID_STATE', `This claim is in the ${claim.payrollPeriod} payroll run and will be paid with it`);
  if (claim.exitId) throw new AppError('INVALID_STATE', 'This claim is paid in the final settlement');
  const amount = claim.approvedMinor ?? claim.amountMinor;
  const gst = claim.claimInputCredit && claim.gstMinor ? Math.round((claim.gstMinor * amount) / claim.amountMinor) : 0;
  const out = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const c = await transition(claim.id, { status: 'approved', payrollRunId: null, exitId: null }, { status: 'paid', payout: 'direct', paidAt: new Date(), paidVia: input.method, paymentReference: input.reference, paymentKey: key });
    if (!c) throw new AppError('CONFLICT', 'This claim changed just now; reload');
    await postJournal(ctx, {
      date: input.date ? new Date(`${input.date}T12:00:00`) : undefined,
      memo: `Reimbursement ${claim.number} to ${claim.employeeName}${input.reference ? ` (${input.reference})` : ''}`, source: { kind: 'reimbursement', id: claim.id, number: claim.number }, postingKey: `reimbursement:${claim.id}`, branchId: claim.branchId ?? undefined,
      lines: [...(await expenseDebits('6030', { amountMinor: amount, taxMinor: gst, branchId: claim.branchId })), { account: METHOD_ACCOUNT[input.method]!, credit: amount }],
    });
    await audit(req, { action: 'reimbursement.paid', entity: 'reimbursement', entityId: claim.id, branchId: claim.branchId, summary: `Claim ${claim.number} paid ${rupees(amount)} by ${input.method}` });
    return c;
  });
  res.json(claimOut(out));
});
