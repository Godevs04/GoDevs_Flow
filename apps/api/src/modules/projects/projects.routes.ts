import { Router, type Request } from 'express';
import { type Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { branchScope, dateRange, oid, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, objectId, optStr, PAY_METHOD } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch, User } from '../../models';
import { Account, Customer, SalesInvoice } from '../../models/business';
import { Employee } from '../../models/industry';
import { Milestone, Project, PROJECT_STATUS, ProjectCost, ProjectTask, TASK_STATUS, Timesheet } from '../../models/projects';
import { createSale, quoteSale } from '../sales/sales.service';
import { hourlyCost, recordExpense, serviceProduct, voidedExpenseIds, voidProjectExpense } from './costing';

export const projectsRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const idemKey = (req: Request) => req.get('idempotency-key')?.slice(0, 80) || undefined;

/** A project the caller may see (branch access), or 404. */
export async function loadProject(req: Request, id: Types.ObjectId | string) {
  const p = await Project.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!p) throw notFound('Project');
  return p;
}

const CLOSED = ['completed', 'cancelled'];
export function assertOpen(p: { status: string; code: string }) {
  if (CLOSED.includes(p.status)) throw new AppError('INVALID_STATE', `Project ${p.code} is ${p.status}; reopen it first`);
}

const personInput = z.object({ kind: z.enum(['user', 'employee']), id: objectId });
export async function resolvePerson(p?: z.infer<typeof personInput> | null) {
  if (!p) return undefined;
  if (p.kind === 'user') {
    const u = await User.findOne({ _id: p.id, status: 'active' }, { name: 1 }).lean();
    if (!u) throw new AppError('VALIDATION_FAILED', 'Choose an active user', { fields: { assignee: 'User not found' } });
    return { kind: 'user' as const, id: u._id, name: u.name };
  }
  const e = await Employee.findOne({ _id: p.id, status: { $ne: 'exited' } }, { name: 1 }).lean();
  if (!e) throw new AppError('VALIDATION_FAILED', 'Choose a current employee', { fields: { assignee: 'Employee not found' } });
  return { kind: 'employee' as const, id: e._id, name: e.name };
}

export interface Actuals { hoursMilli: number; labourMinor: number; siteLabourMinor: number; materialMinor: number; subcontractMinor: number; expenseMinor: number; costMinor: number; billedMinor: number; unbilledMinor: number }
const blankActuals = (): Actuals => ({ hoursMilli: 0, labourMinor: 0, siteLabourMinor: 0, materialMinor: 0, subcontractMinor: 0, expenseMinor: 0, costMinor: 0, billedMinor: 0, unbilledMinor: 0 });

/**
 * Cost to date per project from posted records: timesheet labour, site labour sheets, material issues,
 * contractor bills and expenses (expenses voided in Money → Expenses are excluded), plus milestone billing.
 */
export async function projectActuals(ids: Types.ObjectId[]) {
  const out = new Map<string, Actuals>(ids.map((id) => [String(id), blankActuals()]));
  if (!ids.length) return out;
  const [ts, costs, ms] = await Promise.all([
    Timesheet.aggregate<{ _id: Types.ObjectId; h: number; c: number }>([{ $match: { projectId: { $in: ids } } }, { $group: { _id: '$projectId', h: { $sum: '$hoursMilli' }, c: { $sum: '$costMinor' } } }]),
    ProjectCost.find({ projectId: { $in: ids }, status: 'posted' }, { projectId: 1, kind: 1, amountMinor: 1, expenseId: 1 }).lean(),
    Milestone.aggregate<{ _id: { p: Types.ObjectId; s: string }; a: number }>([{ $match: { projectId: { $in: ids }, status: { $in: ['billed', 'completed'] } } }, { $group: { _id: { p: '$projectId', s: '$status' }, a: { $sum: '$amountMinor' } } }]),
  ]);
  const voided = await voidedExpenseIds(costs.map((c) => c.expenseId));
  for (const t of ts) Object.assign(out.get(String(t._id))!, { hoursMilli: t.h, labourMinor: t.c });
  for (const c of costs) {
    const a = out.get(String(c.projectId));
    if (!a || (c.expenseId && voided.has(String(c.expenseId)))) continue;
    if (c.kind === 'labour') a.siteLabourMinor += c.amountMinor;
    else if (c.kind === 'material') a.materialMinor += c.amountMinor;
    else if (c.kind === 'subcontract') a.subcontractMinor += c.amountMinor;
    else a.expenseMinor += c.amountMinor;
  }
  for (const m of ms) {
    const a = out.get(String(m._id.p));
    if (!a) continue;
    if (m._id.s === 'billed') a.billedMinor += m.a;
    else a.unbilledMinor += m.a;
  }
  for (const a of out.values()) a.costMinor = a.labourMinor + a.siteLabourMinor + a.materialMinor + a.subcontractMinor + a.expenseMinor;
  return out;
}

// ---------------------------------------------------------------- projects

projectsRouter.get('/projects', requirePermission('projects.project.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter: Record<string, unknown> = { ...branchScope(req), ...search(req, ['code', 'name', 'customer.name']) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  if (req.query.kind === 'construction') filter.kind = 'construction';
  const [items, total] = await Promise.all([Project.find(filter).sort({ status: 1, createdAt: -1 }).skip(skip).limit(limit).lean(), Project.countDocuments(filter)]);
  const ids = items.map((x) => x._id);
  const [actuals, open, next] = await Promise.all([
    projectActuals(ids),
    ProjectTask.aggregate<{ _id: Types.ObjectId; open: number; done: number; overdue: number }>([{ $match: { projectId: { $in: ids } } }, { $group: { _id: '$projectId', open: { $sum: { $cond: [{ $ne: ['$status', 'done'] }, 1, 0] } }, done: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } }, overdue: { $sum: { $cond: [{ $and: [{ $ne: ['$status', 'done'] }, { $lt: ['$dueDate', new Date()] }, { $ne: ['$dueDate', null] }] }, 1, 0] } } } }]),
    Milestone.find({ projectId: { $in: ids }, status: 'pending' }, { projectId: 1, name: 1, dueDate: 1, amountMinor: 1 }).sort({ dueDate: 1 }).lean(),
  ]);
  const taskBy = new Map(open.map((t) => [String(t._id), t]));
  const canCost = (await ctxFrom(req)).can('projects.cost.view');
  res.json({
    items: items.map((x) => {
      const a = actuals.get(String(x._id))!;
      const t = taskBy.get(String(x._id));
      return { ...x, tasks: { open: t?.open ?? 0, done: t?.done ?? 0, overdue: t?.overdue ?? 0 }, nextMilestone: next.find((m) => String(m.projectId) === String(x._id)) ?? null, actuals: canCost ? a : null };
    }),
    total, page: p, limit, canSeeCosts: canCost,
  });
});

const budgetSchema = z.object({ labourMinor: minor.default(0), materialMinor: minor.default(0), subcontractMinor: minor.default(0), expenseMinor: minor.default(0) });
const projectSchema = z.object({
  name: z.string().trim().min(3, 'Name the project').max(120), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,20}$/, 'Letters, digits and dashes').optional(),
  kind: z.enum(['general', 'construction']).default('general'), branchId: objectId,
  customerId: objectId.optional(), customer: z.object({ name: optStr(120), phone: optStr(20) }).optional(),
  manager: personInput.optional(), startDate: dateStr.optional(), endDate: dateStr.optional(),
  budgetMinor: minor.optional(), budget: budgetSchema.optional(), contractValueMinor: minor.default(0),
  status: z.enum(['planning', 'active']).default('planning'), description: optStr(1000),
});

async function resolveClient(input: { customerId?: string; customer?: { name?: string; phone?: string } }) {
  if (input.customerId) {
    const c = await Customer.findById(input.customerId, { name: 1, phone: 1 }).lean();
    if (!c) throw notFound('Client');
    return { id: c._id, name: c.name, phone: c.phone ?? undefined };
  }
  if (input.customer?.name) {
    const existing = input.customer.phone ? await Customer.findOne({ phone: input.customer.phone }).lean() : null;
    if (existing) return { id: existing._id, name: existing.name, phone: existing.phone ?? undefined };
    const [c] = await Customer.create([{ name: input.customer.name, phone: input.customer.phone }]);
    return { id: c!._id, name: c!.name, phone: c!.phone ?? undefined };
  }
  return undefined;
}

projectsRouter.post('/projects', requirePermission('projects.project.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(projectSchema, req.body);
  if (input.startDate && input.endDate && input.endDate < input.startDate) throw new AppError('VALIDATION_FAILED', 'The end date is before the start', { fields: { endDate: 'Before start date' } });
  if (!(await Branch.exists({ _id: input.branchId, archivedAt: null }))) throw notFound('Branch');
  const client = await resolveClient(input);
  const manager = await resolvePerson(input.manager);
  const budget = input.budget ?? { labourMinor: 0, materialMinor: 0, subcontractMinor: 0, expenseMinor: 0 };
  const split = budget.labourMinor + budget.materialMinor + budget.subcontractMinor + budget.expenseMinor;
  const p = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const code = input.code ?? `PRJ-${(await nextNumber(session, 'PRJ', { plain: true })).padStart(4, '0')}`;
    try {
      const [x] = await Project.create([{
        code, name: input.name, kind: input.kind, branchId: input.branchId, customerId: client?.id, customer: client ? { name: client.name, phone: client.phone } : undefined, manager,
        startDate: input.startDate ? new Date(`${input.startDate}T00:00:00`) : undefined, endDate: input.endDate ? new Date(`${input.endDate}T00:00:00`) : undefined,
        budgetMinor: input.budgetMinor ?? split, budget, contractValueMinor: input.contractValueMinor, status: input.status, description: input.description, createdBy: ctx.userId,
      }], { session });
      return x!;
    } catch (e) {
      if (isDuplicateKey(e)) throw new AppError('CONFLICT', `Project code ${code} is already used`, { fields: { code: 'Already used' } });
      throw e;
    }
  });
  await audit(req, { action: 'project.created', entity: 'project', entityId: p._id, branchId: p.branchId as Types.ObjectId, summary: `Project ${p.code} — ${p.name}` });
  res.status(201).json(p);
});

/** Active users and current employees who can be assigned work or book time (with a suggested hourly cost). */
projectsRouter.get('/projects/people', requirePermission('projects.project.view'), async (req, res) => {
  const canCost = (await ctxFrom(req)).can('projects.cost.view');
  const [users, employees] = await Promise.all([
    User.find({ status: 'active' }, { name: 1, email: 1 }).sort({ name: 1 }).limit(500).lean(),
    Employee.find({ status: { $ne: 'exited' } }, { name: 1, designation: 1, monthlyCtcMinor: 1, userId: 1 }).sort({ name: 1 }).limit(1000).lean(),
  ]);
  res.json({
    users: users.map((u) => ({ kind: 'user', id: u._id, name: u.name, detail: u.email })),
    employees: employees.map((e) => ({ kind: 'employee', id: e._id, name: e.name, detail: e.designation, hourlyCostMinor: canCost ? hourlyCost(e.monthlyCtcMinor) : undefined })),
  });
});

projectsRouter.get('/projects/:id', requirePermission('projects.project.view'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  const [milestones, taskCounts, actuals] = await Promise.all([
    Milestone.find({ projectId: p._id }).sort({ sort: 1, dueDate: 1 }).lean(),
    ProjectTask.aggregate<{ _id: string; n: number }>([{ $match: { projectId: p._id } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    projectActuals([p._id]),
  ]);
  const canCost = (await ctxFrom(req)).can('projects.cost.view');
  res.json({ project: p, milestones, taskCounts: Object.fromEntries(taskCounts.map((t) => [t._id, t.n])), actuals: canCost ? actuals.get(String(p._id)) : null });
});

const FLOW: Record<string, string[]> = { planning: ['active', 'on_hold', 'cancelled'], active: ['on_hold', 'completed', 'cancelled'], on_hold: ['active', 'cancelled'], completed: ['active'], cancelled: [] };

projectsRouter.patch('/projects/:id', requirePermission('projects.project.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Project');
  const input = parse(z.object({
    name: z.string().trim().min(3).max(120).optional(), manager: personInput.nullable().optional(), startDate: dateStr.optional(), endDate: dateStr.optional(),
    budgetMinor: minor.optional(), budget: budgetSchema.optional(), contractValueMinor: minor.optional(), description: optStr(1000), status: z.enum(PROJECT_STATUS).optional(),
    customerId: objectId.optional(),
  }), req.body);
  const p = await loadProject(req, id);
  const set: Record<string, unknown> = {};
  for (const k of ['name', 'budgetMinor', 'budget', 'contractValueMinor', 'description'] as const) if (input[k] !== undefined) set[k] = input[k];
  if (input.startDate) set.startDate = new Date(`${input.startDate}T00:00:00`);
  if (input.endDate) set.endDate = new Date(`${input.endDate}T00:00:00`);
  if (input.manager !== undefined) set.manager = input.manager ? await resolvePerson(input.manager) : null;
  if (input.customerId) {
    const c = await Customer.findById(input.customerId, { name: 1, phone: 1 }).lean();
    if (!c) throw notFound('Client');
    set.customerId = c._id;
    set.customer = { name: c.name, phone: c.phone };
  }
  if (input.status && input.status !== p.status) {
    if (!FLOW[p.status]?.includes(input.status)) throw new AppError('INVALID_STATE', `A ${p.status.replace('_', ' ')} project cannot move to ${input.status.replace('_', ' ')}`);
    set.status = input.status;
  }
  if (input.budget && input.budgetMinor === undefined) set.budgetMinor = input.budget.labourMinor + input.budget.materialMinor + input.budget.subcontractMinor + input.budget.expenseMinor;
  const out = await Project.findOneAndUpdate({ _id: id, status: p.status }, { $set: set }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('CONFLICT', 'The project changed; reload');
  if (set.status) await audit(req, { action: 'project.status', entity: 'project', entityId: id, summary: `${p.code} → ${String(set.status).replace('_', ' ')}` });
  res.json(out);
});

// ---------------------------------------------------------------- milestones

const milestoneSchema = z.object({ name: z.string().trim().min(2, 'Name the milestone').max(120), dueDate: dateStr.optional(), amountMinor: minor.default(0) });

projectsRouter.post('/projects/:id/milestones', requirePermission('projects.project.edit'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  assertOpen(p);
  const input = parse(milestoneSchema, req.body);
  const last = await Milestone.findOne({ projectId: p._id }).sort({ sort: -1 }).lean();
  const [m] = await Milestone.create([{ projectId: p._id, name: input.name, dueDate: input.dueDate ? new Date(`${input.dueDate}T00:00:00`) : undefined, amountMinor: input.amountMinor, sort: (last?.sort ?? 0) + 1 }]);
  res.status(201).json(m);
});

projectsRouter.patch('/projects/:id/milestones/:mid', requirePermission('projects.project.edit'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  assertOpen(p);
  const input = parsePatch(milestoneSchema.partial(), req.body);
  const set: Record<string, unknown> = { ...input };
  if (input.dueDate) set.dueDate = new Date(`${input.dueDate}T00:00:00`);
  const m = await Milestone.findOneAndUpdate({ _id: idParam(req, 'mid', 'Milestone'), projectId: p._id, status: { $ne: 'billed' } }, { $set: set }, { returnDocument: 'after' }).lean();
  if (!m) throw new AppError('INVALID_STATE', 'A billed milestone cannot be changed');
  res.json(m);
});

projectsRouter.post('/projects/:id/milestones/:mid/complete', requirePermission('projects.project.edit'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  assertOpen(p);
  const m = await Milestone.findOneAndUpdate({ _id: idParam(req, 'mid', 'Milestone'), projectId: p._id, status: 'pending' }, { $set: { status: 'completed', completedAt: new Date() } }, { returnDocument: 'after' }).lean();
  if (!m) throw new AppError('INVALID_STATE', 'Only pending milestones can be marked complete');
  await audit(req, { action: 'milestone.completed', entity: 'project', entityId: p._id, summary: `${p.code}: milestone “${m.name}” completed` });
  res.json(m);
});

/** Bills a completed milestone to the client as a GST invoice (service line at the milestone amount). `preview` prices it without writing. */
projectsRouter.post('/projects/:id/milestones/:mid/bill', requirePermission('projects.billing.create'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  const mid = idParam(req, 'mid', 'Milestone');
  const input = parse(z.object({ payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]), preview: z.boolean().optional() }), req.body);
  const m = await Milestone.findOne({ _id: mid, projectId: p._id }).lean();
  if (!m) throw notFound('Milestone');
  if (!p.customerId) throw new AppError('VALIDATION_FAILED', 'Set the client on the project before billing', { fields: { customerId: 'Required' } });
  if (!(m.amountMinor > 0)) throw new AppError('VALIDATION_FAILED', 'This milestone has no billable amount');
  const key = idemKey(req);
  if (m.status === 'billed') {
    // A retry of the request that billed it returns the same invoice.
    const inv = key ? await SalesInvoice.findOne({ idempotencyKey: key }).lean() : null;
    if (inv && String(inv._id) === String(m.invoiceId)) return void res.status(201).json(inv);
    throw new AppError('INVALID_STATE', `Already billed on ${m.invoiceNumber}`);
  }
  if (m.status !== 'completed' && !input.preview) throw new AppError('INVALID_STATE', 'Mark the milestone complete before billing it');
  const productId = p.billingProductId
    ? String(p.billingProductId)
    : String(await serviceProduct(await ctxFrom(req), p.kind === 'construction'
      ? { sku: 'SRV-CONSTRUCTION', name: 'Construction services — stage billing', hsn: '995411', taxRate: 1800 }
      : { sku: 'SRV-PROJECT', name: 'Project services — milestone billing', hsn: '998311', taxRate: 1800 }));
  const lines = [{ productId, qtyMilli: 1000, unitPriceMinor: m.amountMinor, name: `${p.code} · ${m.name}`.slice(0, 120) }];
  if (input.preview) return void res.json(await quoteSale(await ctxFrom(req), { branchId: String(p.branchId), customerId: String(p.customerId), lines }));
  const inv = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const sale = await createSale(ctx, {
      branchId: String(p.branchId), customerId: String(p.customerId), lines, payments: input.payments, trustedPrices: true, idempotencyKey: key,
      notes: `${p.name} — ${m.name}`, source: { kind: 'project_milestone', id: m._id, number: p.code },
    });
    const r = await Milestone.updateOne({ _id: m._id, status: 'completed' }, { $set: { status: 'billed', invoiceId: sale._id, invoiceNumber: sale.number, billedAt: new Date() } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'The milestone changed; reload');
    return sale;
  });
  await audit(req, { action: 'milestone.billed', entity: 'project', entityId: p._id, summary: `${p.code}: “${m.name}” billed on ${inv.number}` });
  res.status(201).json(inv);
});

// ---------------------------------------------------------------- tasks

const taskSchema = z.object({
  title: z.string().trim().min(2, 'Name the task').max(160), description: optStr(2000), milestoneId: objectId.optional(), assignee: personInput.nullable().optional(),
  dueDate: dateStr.optional(), priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'), estimateHoursMilli: z.number().int().min(0).max(10_000_000).optional(),
  status: z.enum(TASK_STATUS).default('todo'),
});

projectsRouter.get('/projects/:id/tasks', requirePermission('projects.task.view'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  const filter: Record<string, unknown> = { projectId: p._id, ...search(req, ['title', 'number', 'assignee.name']) };
  if (oid(req.query.assignee)) filter['assignee.id'] = oid(req.query.assignee);
  const [items, hours] = await Promise.all([
    ProjectTask.find(filter).sort({ status: 1, rank: 1, createdAt: 1 }).limit(1000).lean(),
    Timesheet.aggregate<{ _id: Types.ObjectId; h: number }>([{ $match: { projectId: p._id, taskId: { $ne: null } } }, { $group: { _id: '$taskId', h: { $sum: '$hoursMilli' } } }]),
  ]);
  const hBy = new Map(hours.map((x) => [String(x._id), x.h]));
  const now = Date.now();
  res.json({ items: items.map((t) => ({ ...t, loggedHoursMilli: hBy.get(String(t._id)) ?? 0, overdue: Boolean(t.dueDate && +t.dueDate < now && t.status !== 'done') })) });
});

projectsRouter.post('/projects/:id/tasks', requirePermission('projects.task.create'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  assertOpen(p);
  const input = parse(taskSchema, req.body);
  const assignee = await resolvePerson(input.assignee);
  if (input.milestoneId && !(await Milestone.exists({ _id: input.milestoneId, projectId: p._id }))) throw notFound('Milestone');
  const t = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const seq = await Project.findOneAndUpdate({ _id: p._id }, { $inc: { taskSeq: 1 } }, { returnDocument: 'after', session }).lean();
    const last = await ProjectTask.findOne({ projectId: p._id, status: input.status }, { rank: 1 }, { session }).sort({ rank: -1 }).lean();
    const [x] = await ProjectTask.create([{
      projectId: p._id, number: `${p.code}-${seq!.taskSeq}`, title: input.title, description: input.description, milestoneId: input.milestoneId, assignee,
      dueDate: input.dueDate ? new Date(`${input.dueDate}T00:00:00`) : undefined, priority: input.priority, estimateHoursMilli: input.estimateHoursMilli,
      status: input.status, rank: (last?.rank ?? 0) + 1000, completedAt: input.status === 'done' ? new Date() : undefined, createdBy: ctx.userId,
    }], { session });
    return x!;
  });
  res.status(201).json(t);
});

async function loadTask(req: Request) {
  const t = await ProjectTask.findById(idParam(req, 'id', 'Task')).lean();
  if (!t) throw notFound('Task');
  const p = await loadProject(req, t.projectId as Types.ObjectId);
  return { t, p };
}

projectsRouter.patch('/tasks/:id', requirePermission('projects.task.edit'), async (req, res) => {
  const { t, p } = await loadTask(req);
  assertOpen(p);
  const input = parsePatch(taskSchema.omit({ status: true }).partial().extend({ priority: z.enum(['low', 'normal', 'high', 'urgent']).optional() }), req.body);
  const set: Record<string, unknown> = {};
  for (const k of ['title', 'description', 'priority', 'estimateHoursMilli', 'milestoneId'] as const) if (input[k] !== undefined) set[k] = input[k];
  if (input.dueDate) set.dueDate = new Date(`${input.dueDate}T00:00:00`);
  if (input.assignee !== undefined) set.assignee = input.assignee ? await resolvePerson(input.assignee) : null;
  const out = await ProjectTask.findOneAndUpdate({ _id: t._id }, { $set: set }, { returnDocument: 'after' }).lean();
  res.json(out);
});

/** Moves a task to a column (and position) on the board; ranks in the destination column are renumbered. */
projectsRouter.post('/tasks/:id/move', requirePermission('projects.task.edit'), async (req, res) => {
  const { t, p } = await loadTask(req);
  assertOpen(p);
  const input = parse(z.object({ status: z.enum(TASK_STATUS), index: z.number().int().min(0).max(10_000).optional() }), req.body);
  const out = await inTransaction(async (session) => {
    const column = (await ProjectTask.find({ projectId: p._id, status: input.status, _id: { $ne: t._id } }, { _id: 1 }, { session }).sort({ rank: 1, createdAt: 1 }).lean()).map((x) => x._id);
    const at = Math.min(input.index ?? column.length, column.length);
    column.splice(at, 0, t._id);
    for (const [i, id] of column.entries()) await ProjectTask.updateOne({ _id: id }, { $set: { rank: (i + 1) * 1000 } }, { session });
    const done = input.status === 'done';
    return ProjectTask.findOneAndUpdate({ _id: t._id }, { $set: { status: input.status, ...(done ? (t.status === 'done' ? {} : { completedAt: new Date() }) : { completedAt: null }) } }, { returnDocument: 'after', session }).lean();
  });
  res.json(out);
});

// ---------------------------------------------------------------- timesheets

projectsRouter.get('/timesheets', requirePermission('projects.timesheet.view'), async (req, res) => {
  const { limit, skip, page: pg } = page(req, 500);
  const visible = await Project.find({ ...branchScope(req) }, { _id: 1, code: 1, name: 1 }).lean();
  const names = new Map(visible.map((x) => [String(x._id), x]));
  const filter: Record<string, unknown> = { projectId: { $in: visible.map((x) => x._id) }, ...dateRange(req) };
  if (oid(req.query.projectId)) filter.projectId = names.has(String(oid(req.query.projectId))) ? oid(req.query.projectId) : { $in: [] };
  if (oid(req.query.personId)) filter['person.id'] = oid(req.query.personId);
  const canCost = (await ctxFrom(req)).can('projects.cost.view');
  const [items, total, byPerson] = await Promise.all([
    Timesheet.find(filter).sort({ date: -1, createdAt: -1 }).skip(skip).limit(limit).lean(),
    Timesheet.countDocuments(filter),
    Timesheet.aggregate<{ _id: { id: Types.ObjectId; name: string }; h: number; c: number }>([{ $match: filter }, { $group: { _id: { id: '$person.id', name: '$person.name' }, h: { $sum: '$hoursMilli' }, c: { $sum: '$costMinor' } } }, { $sort: { h: -1 } }]),
  ]);
  const strip = <T extends { costMinor?: number | null; costRateMinor?: number | null }>(x: T) => (canCost ? x : { ...x, costMinor: undefined, costRateMinor: undefined });
  res.json({
    items: items.map((x) => strip({ ...x, project: names.get(String(x.projectId)) })), total, page: pg, limit,
    byPerson: byPerson.map((b) => ({ personId: b._id.id, name: b._id.name, hoursMilli: b.h, costMinor: canCost ? b.c : undefined })), canSeeCosts: canCost,
  });
});

projectsRouter.post('/timesheets', requirePermission('projects.timesheet.create'), async (req, res) => {
  const input = parse(z.object({
    projectId: objectId, taskId: objectId.optional(), date: dateStr, person: personInput, hoursMilli: z.number().int().positive('Enter the hours').max(24_000, 'At most 24 hours a day'),
    costRateMinor: minor.optional(), note: optStr(300),
  }), req.body);
  const p = await loadProject(req, input.projectId);
  assertOpen(p);
  const task = input.taskId ? await ProjectTask.findOne({ _id: input.taskId, projectId: p._id }, { title: 1 }).lean() : null;
  if (input.taskId && !task) throw notFound('Task');
  const person = (await resolvePerson(input.person))!;
  const date = new Date(`${input.date}T00:00:00`);
  if (isNaN(+date) || +date > Date.now() + 86_400_000) throw new AppError('VALIDATION_FAILED', 'Time cannot be booked in the future', { fields: { date: 'In the future' } });
  const [booked] = await Timesheet.aggregate<{ h: number }>([{ $match: { 'person.id': person.id, date } }, { $group: { _id: null, h: { $sum: '$hoursMilli' } } }]);
  if ((booked?.h ?? 0) + input.hoursMilli > 24_000) throw new AppError('VALIDATION_FAILED', `${person.name} already has ${(booked!.h / 1000).toFixed(1)} h on this day`, { fields: { hoursMilli: 'More than 24 hours in a day' } });
  let rate = input.costRateMinor;
  if (rate === undefined) {
    const emp = person.kind === 'employee' ? await Employee.findById(person.id, { monthlyCtcMinor: 1 }).lean() : await Employee.findOne({ userId: person.id }, { monthlyCtcMinor: 1 }).lean();
    rate = hourlyCost(emp?.monthlyCtcMinor);
  }
  const ctx = await ctxFrom(req);
  if (input.costRateMinor !== undefined && !ctx.can('projects.cost.view')) throw new AppError('FORBIDDEN', 'You cannot set cost rates', { permission: 'projects.cost.view' });
  const [t] = await Timesheet.create([{ projectId: p._id, taskId: task?._id, taskTitle: task?.title, date, person, hoursMilli: input.hoursMilli, costRateMinor: rate, costMinor: Math.round((rate * input.hoursMilli) / 1000), note: input.note, createdBy: ctx.userId }]);
  res.status(201).json(t);
});

/** True when the entry is the caller's own time (booked as their user, or as the employee linked to their user). */
async function ownEntry(req: Request, t: { person?: { kind?: string | null; id?: unknown } | null }) {
  if (t.person?.kind === 'user') return String(t.person.id) === String(req.auth!.userId);
  return t.person?.kind === 'employee' && Boolean(await Employee.exists({ _id: t.person.id, userId: req.auth!.userId }));
}

/** Edits a time entry while the project is open: by the person it belongs to, or by someone who can edit the project. */
projectsRouter.patch('/timesheets/:id', requirePermission('projects.timesheet.create'), async (req, res) => {
  const t = await Timesheet.findById(idParam(req, 'id', 'Timesheet entry')).lean();
  if (!t) throw notFound('Timesheet entry');
  const p = await loadProject(req, t.projectId as Types.ObjectId);
  assertOpen(p);
  const ctx = await ctxFrom(req);
  if (!(await ownEntry(req, t)) && !ctx.can('projects.project.edit')) throw new AppError('FORBIDDEN', 'You can only change your own time entries', { permission: 'projects.project.edit' });
  const input = parsePatch(z.object({
    date: dateStr, taskId: objectId.nullable(), hoursMilli: z.number().int().positive('Enter the hours').max(24_000, 'At most 24 hours a day'), costRateMinor: minor, note: optStr(300),
  }).partial(), req.body);
  if (input.costRateMinor !== undefined && !ctx.can('projects.cost.view')) throw new AppError('FORBIDDEN', 'You cannot set cost rates', { permission: 'projects.cost.view' });
  const set: Record<string, unknown> = {};
  const unset: Record<string, 1> = {};
  if (input.note !== undefined) set.note = input.note;
  const date = input.date ? new Date(`${input.date}T00:00:00`) : t.date;
  if (input.date && (isNaN(+date) || +date > Date.now() + 86_400_000)) throw new AppError('VALIDATION_FAILED', 'Time cannot be booked in the future', { fields: { date: 'In the future' } });
  if (input.date) set.date = date;
  if (input.taskId !== undefined) {
    if (input.taskId === null) { unset.taskId = 1; unset.taskTitle = 1; } else {
      const task = await ProjectTask.findOne({ _id: input.taskId, projectId: p._id }, { title: 1 }).lean();
      if (!task) throw notFound('Task');
      Object.assign(set, { taskId: task._id, taskTitle: task.title });
    }
  }
  const hours = input.hoursMilli ?? t.hoursMilli;
  if (input.hoursMilli !== undefined || input.date) {
    const [booked] = await Timesheet.aggregate<{ h: number }>([{ $match: { 'person.id': t.person?.id, date, _id: { $ne: t._id } } }, { $group: { _id: null, h: { $sum: '$hoursMilli' } } }]);
    if ((booked?.h ?? 0) + hours > 24_000) throw new AppError('VALIDATION_FAILED', `${t.person?.name ?? 'This person'} already has ${((booked?.h ?? 0) / 1000).toFixed(1)} h on this day`, { fields: { hoursMilli: 'More than 24 hours in a day' } });
  }
  const costRate = input.costRateMinor ?? t.costRateMinor ?? 0;
  if (input.hoursMilli !== undefined || input.costRateMinor !== undefined) Object.assign(set, { hoursMilli: hours, costRateMinor: costRate, costMinor: Math.round((costRate * hours) / 1000) });
  if (!Object.keys(set).length && !Object.keys(unset).length) throw new AppError('VALIDATION_FAILED', 'Nothing to change');
  const out = await Timesheet.findOneAndUpdate({ _id: t._id, hoursMilli: t.hoursMilli, date: t.date }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('CONFLICT', 'The entry changed; reload');
  await audit(req, { action: 'timesheet.edited', entity: 'project', entityId: p._id, summary: `${p.code}: ${t.person?.name ?? ''} ${(t.hoursMilli / 1000).toFixed(2)} h → ${(out.hoursMilli / 1000).toFixed(2)} h` });
  res.json(ctx.can('projects.cost.view') ? out : { ...out, costMinor: undefined, costRateMinor: undefined });
});

projectsRouter.delete('/timesheets/:id', requirePermission('projects.timesheet.create'), async (req, res) => {
  const t = await Timesheet.findById(idParam(req, 'id', 'Timesheet entry')).lean();
  if (!t) throw notFound('Timesheet entry');
  const p = await loadProject(req, t.projectId as Types.ObjectId);
  assertOpen(p);
  // Anyone who books time can remove their own entries; removing someone else's needs project edit rights.
  const mine = await ownEntry(req, t);
  if (!mine && !(await ctxFrom(req)).can('projects.project.edit')) throw new AppError('FORBIDDEN', "You can only remove your own time entries", { permission: 'projects.project.edit' });
  await Timesheet.deleteOne({ _id: t._id });
  await audit(req, { action: 'timesheet.deleted', entity: 'project', entityId: p._id, summary: `${p.code}: removed ${(t.hoursMilli / 1000).toFixed(2)} h of ${t.person?.name ?? ''}` });
  res.status(204).end();
});

// ---------------------------------------------------------------- costs

projectsRouter.get('/projects/:id/costs', requirePermission('projects.cost.view'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  const [rows, actuals, accounts] = await Promise.all([
    ProjectCost.find({ projectId: p._id }).sort({ date: -1, createdAt: -1 }).limit(500).lean(),
    projectActuals([p._id]),
    Account.find({ type: 'expense', archivedAt: null }, { code: 1, name: 1, subtype: 1 }).sort({ code: 1 }).lean(),
  ]);
  const voided = await voidedExpenseIds(rows.map((r) => r.expenseId));
  const a = actuals.get(String(p._id))!;
  const b = p.budget ?? { labourMinor: 0, materialMinor: 0, subcontractMinor: 0, expenseMinor: 0 };
  res.json({
    items: rows.map((r) => ({ ...r, status: r.expenseId && voided.has(String(r.expenseId)) ? 'void' : r.status })),
    actuals: a,
    heads: [
      { key: 'labour', label: 'Labour', budgetMinor: b.labourMinor ?? 0, actualMinor: a.labourMinor + a.siteLabourMinor, detail: 'Timesheets + site labour register' },
      { key: 'material', label: 'Materials', budgetMinor: b.materialMinor ?? 0, actualMinor: a.materialMinor, detail: 'Stock issued to the project' },
      { key: 'subcontract', label: 'Subcontract', budgetMinor: b.subcontractMinor ?? 0, actualMinor: a.subcontractMinor, detail: 'Approved contractor bills' },
      { key: 'expense', label: 'Other expenses', budgetMinor: b.expenseMinor ?? 0, actualMinor: a.expenseMinor, detail: 'Expenses booked to the project' },
    ],
    budgetMinor: p.budgetMinor, contractValueMinor: p.contractValueMinor,
    accounts: accounts.filter((x) => x.subtype !== 'payroll'),
  });
});

projectsRouter.post('/projects/:id/expenses', requirePermission('projects.cost.create'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  assertOpen(p);
  const input = parse(z.object({
    date: dateStr, accountId: objectId, payee: optStr(120), amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), taxMinor: minor.default(0),
    method: z.enum(['cash', 'bank', 'upi', 'card', 'other']), reference: optStr(80), note: optStr(300),
  }), req.body);
  const key = idemKey(req);
  if (key) {
    const prior = await ProjectCost.findOne({ idempotencyKey: key }).lean();
    if (prior) return void res.status(201).json(prior);
  }
  const cost = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const { expense } = await recordExpense(ctx, { ...input, branchId: String(p.branchId), note: `${p.code}${input.note ? ` — ${input.note}` : ''}` });
    const [c] = await ProjectCost.create([{
      projectId: p._id, kind: 'expense', date: expense.date, amountMinor: input.amountMinor - input.taxMinor, description: [input.payee, input.note].filter(Boolean).join(' — ') || 'Expense',
      source: { kind: 'expense', id: expense._id, number: expense.number }, expenseId: expense._id, idempotencyKey: key, createdBy: ctx.userId,
    }], { session });
    return c!;
  });
  await audit(req, { action: 'project.expense', entity: 'project', entityId: p._id, summary: `${p.code}: expense ${(cost.source as { number?: string } | undefined)?.number ?? ''} of ₹${(input.amountMinor / 100).toFixed(2)}` });
  res.status(201).json(cost);
});

projectsRouter.post('/projects/:id/costs/:cid/void', requirePermission('accounting.expense.void'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  const c = await inTransaction(async (session) => voidProjectExpense(await ctxFrom(req, session), idParam(req, 'cid', 'Cost'), { projectId: p._id }));
  await audit(req, { action: 'project.expense_voided', entity: 'project', entityId: p._id, summary: `${p.code}: expense ${c.source?.number ?? ''} voided` });
  res.json(c);
});
