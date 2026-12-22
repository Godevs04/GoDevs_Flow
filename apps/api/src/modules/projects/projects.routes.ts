import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, type Prisma } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { branchScope, dateRange, page, search, uid } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, objectId, optStr, PAY_METHOD } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { registerDocumentParent } from '../documents/documents.routes';
import { createSale, quoteSale } from '../sales/sales.service';
import { hourlyCost, recordExpense, serviceProduct, voidedExpenseIds, voidProjectExpense } from './costing';
import { costOut, projectOut, sourceColumns, taskOut, timesheetOut } from './views';

export const projectsRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const idemKey = (req: Request) => req.get('idempotency-key')?.slice(0, 80) || undefined;
const midnight = (s: string) => new Date(`${s}T00:00:00`);

// Attachments on a project: label = project name; visible to users with access to the project's branch.
registerDocumentParent('project', async (id) => {
  const x = await db().project.findUnique({ where: { id }, select: { name: true, branchId: true } });
  return x ? { label: x.name, branchId: x.branchId } : null;
});

export const PROJECT_STATUS = ['planning', 'active', 'on_hold', 'completed', 'cancelled'] as const;
export const TASK_STATUS = ['todo', 'in_progress', 'review', 'done'] as const;

// ---------------------------------------------------------------- people (users and HR employees)

interface EmployeeRow { id: string; name: string; designation: string | null; monthlyCtcMinor: number | null; userId: string | null; status: string }
interface EmployeeTable {
  findFirst(args: { where: Record<string, unknown>; select?: Record<string, true> }): Promise<Partial<EmployeeRow> | null>;
  findMany(args: { where: Record<string, unknown>; select?: Record<string, true>; orderBy?: Record<string, 'asc' | 'desc'>; take?: number }): Promise<Partial<EmployeeRow>[]>;
}
/**
 * Employees belong to the HR module (hr.prisma). Typed here by the few columns this pack reads, so the
 * pack does not depend on the rest of the HR schema.
 */
const NO_EMPLOYEES: EmployeeTable = { findFirst: async () => null, findMany: async () => [] };
// Until the HR schema is in this build there are no employees: users can still be assigned and book time.
const employees = () => (db() as unknown as { employee?: EmployeeTable }).employee ?? NO_EMPLOYEES;
const CURRENT = { status: { not: 'exited' } };

/** A project the caller may see (branch access), or 404. */
export async function loadProject(req: Request, id: string) {
  const p = await db().project.findFirst({ where: { id, ...branchScope(req) } });
  if (!p) throw notFound('Project');
  return p;
}
export type ProjectRow = Awaited<ReturnType<typeof loadProject>>;

const CLOSED = ['completed', 'cancelled'];
export function assertOpen(p: { status: string; code: string }) {
  if (CLOSED.includes(p.status)) throw new AppError('INVALID_STATE', `Project ${p.code} is ${p.status}; reopen it first`);
}

const personInput = z.object({ kind: z.enum(['user', 'employee']), id: objectId });
export async function resolvePerson(p?: z.infer<typeof personInput> | null) {
  if (!p) return undefined;
  if (p.kind === 'user') {
    const u = await db().user.findFirst({ where: { id: p.id, status: 'active' }, select: { id: true, name: true } });
    if (!u) throw new AppError('VALIDATION_FAILED', 'Choose an active user', { fields: { assignee: 'User not found' } });
    return { kind: 'user' as const, id: u.id, name: u.name };
  }
  const e = await employees().findFirst({ where: { id: p.id, ...CURRENT }, select: { id: true, name: true } });
  if (!e) throw new AppError('VALIDATION_FAILED', 'Choose a current employee', { fields: { assignee: 'Employee not found' } });
  return { kind: 'employee' as const, id: e.id!, name: e.name! };
}

export interface Actuals { hoursMilli: number; labourMinor: number; siteLabourMinor: number; materialMinor: number; subcontractMinor: number; expenseMinor: number; costMinor: number; billedMinor: number; unbilledMinor: number }
const blankActuals = (): Actuals => ({ hoursMilli: 0, labourMinor: 0, siteLabourMinor: 0, materialMinor: 0, subcontractMinor: 0, expenseMinor: 0, costMinor: 0, billedMinor: 0, unbilledMinor: 0 });

/**
 * Cost to date per project from posted records: timesheet labour, site labour sheets, material issues,
 * contractor bills and expenses (expenses voided in Money → Expenses are excluded), plus milestone billing.
 */
export async function projectActuals(ids: string[]) {
  const out = new Map<string, Actuals>(ids.map((id) => [id, blankActuals()]));
  if (!ids.length) return out;
  const [ts, costs, ms] = await Promise.all([
    db().timesheet.groupBy({ by: ['projectId'], where: { projectId: { in: ids } }, _sum: { hoursMilli: true, costMinor: true } }),
    db().projectCost.findMany({ where: { projectId: { in: ids }, status: 'posted' }, select: { projectId: true, kind: true, amountMinor: true, expenseId: true } }),
    db().milestone.groupBy({ by: ['projectId', 'status'], where: { projectId: { in: ids }, status: { in: ['billed', 'completed'] } }, _sum: { amountMinor: true } }),
  ]);
  const voided = await voidedExpenseIds(costs.map((c) => c.expenseId));
  for (const t of ts) Object.assign(out.get(t.projectId)!, { hoursMilli: Number(t._sum.hoursMilli ?? 0), labourMinor: Number(t._sum.costMinor ?? 0) });
  for (const c of costs) {
    const a = c.projectId ? out.get(c.projectId) : undefined;
    if (!a || (c.expenseId && voided.has(c.expenseId))) continue;
    if (c.kind === 'labour') a.siteLabourMinor += c.amountMinor;
    else if (c.kind === 'material') a.materialMinor += c.amountMinor;
    else if (c.kind === 'subcontract') a.subcontractMinor += c.amountMinor;
    else a.expenseMinor += c.amountMinor;
  }
  for (const m of ms) {
    const a = out.get(m.projectId);
    if (!a) continue;
    if (m.status === 'billed') a.billedMinor += Number(m._sum.amountMinor ?? 0);
    else a.unbilledMinor += Number(m._sum.amountMinor ?? 0);
  }
  for (const a of out.values()) a.costMinor = a.labourMinor + a.siteLabourMinor + a.materialMinor + a.subcontractMinor + a.expenseMinor;
  return out;
}

// ---------------------------------------------------------------- projects

projectsRouter.get('/projects', requirePermission('projects.project.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.ProjectWhereInput = { AND: [branchScope(req), search(req, ['code', 'name', 'customerName'])] };
  if (typeof req.query.status === 'string' && req.query.status) where.status = { in: req.query.status.split(',').filter((s) => (PROJECT_STATUS as readonly string[]).includes(s)) as (typeof PROJECT_STATUS)[number][] };
  if (req.query.kind === 'construction') where.kind = 'construction';
  const [items, total] = await Promise.all([
    db().project.findMany({ where, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], skip, take: limit }),
    db().project.count({ where }),
  ]);
  const ids = items.map((x) => x.id);
  const now = new Date();
  const [actuals, byStatus, overdue, next] = await Promise.all([
    projectActuals(ids),
    db().projectTask.groupBy({ by: ['projectId', 'status'], where: { projectId: { in: ids } }, _count: { _all: true } }),
    db().projectTask.groupBy({ by: ['projectId'], where: { projectId: { in: ids }, status: { not: 'done' }, dueDate: { lt: now } }, _count: { _all: true } }),
    db().milestone.findMany({ where: { projectId: { in: ids }, status: 'pending' }, select: { id: true, projectId: true, name: true, dueDate: true, amountMinor: true }, orderBy: { dueDate: { sort: 'asc', nulls: 'last' } } }),
  ]);
  const canCost = (await ctxFrom(req)).can('projects.cost.view');
  res.json({
    items: items.map((x) => {
      const mine = byStatus.filter((t) => t.projectId === x.id);
      const done = mine.filter((t) => t.status === 'done').reduce((a, t) => a + t._count._all, 0);
      const open = mine.reduce((a, t) => a + t._count._all, 0) - done;
      return {
        ...projectOut(x), tasks: { open, done, overdue: overdue.find((o) => o.projectId === x.id)?._count._all ?? 0 },
        nextMilestone: next.find((m) => m.projectId === x.id) ?? null, actuals: canCost ? actuals.get(x.id)! : null,
      };
    }),
    total, page: p, limit, canSeeCosts: canCost,
  });
});

const budgetSchema = z.object({ labourMinor: minor.default(0), materialMinor: minor.default(0), subcontractMinor: minor.default(0), expenseMinor: minor.default(0) });
const budgetColumns = (b: z.infer<typeof budgetSchema>) => ({ budgetLabourMinor: b.labourMinor, budgetMaterialMinor: b.materialMinor, budgetSubcontractMinor: b.subcontractMinor, budgetExpenseMinor: b.expenseMinor });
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
    const c = await db().customer.findUnique({ where: { id: input.customerId }, select: { id: true, name: true, phone: true } });
    if (!c) throw notFound('Client');
    return c;
  }
  if (input.customer?.name) {
    const existing = input.customer.phone ? await db().customer.findFirst({ where: { phone: input.customer.phone }, select: { id: true, name: true, phone: true } }) : null;
    if (existing) return existing;
    return db().customer.create({ data: { name: input.customer.name, phone: input.customer.phone }, select: { id: true, name: true, phone: true } });
  }
  return undefined;
}

projectsRouter.post('/projects', requirePermission('projects.project.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(projectSchema, req.body);
  if (input.startDate && input.endDate && input.endDate < input.startDate) throw new AppError('VALIDATION_FAILED', 'The end date is before the start', { fields: { endDate: 'Before start date' } });
  if (!(await db().branch.findFirst({ where: { id: input.branchId, archivedAt: null }, select: { id: true } }))) throw notFound('Branch');
  const manager = await resolvePerson(input.manager);
  const budget = input.budget ?? { labourMinor: 0, materialMinor: 0, subcontractMinor: 0, expenseMinor: 0 };
  const split = budget.labourMinor + budget.materialMinor + budget.subcontractMinor + budget.expenseMinor;
  const ctx = await ctxFrom(req);
  let code = input.code;
  const p = await inTransaction(async () => {
    const client = await resolveClient(input);
    code ??= `PRJ-${(await nextNumber('PRJ', { plain: true })).padStart(4, '0')}`;
    return db().project.create({
      data: {
        code, name: input.name, kind: input.kind, branchId: input.branchId, customerId: client?.id, customerName: client?.name, customerPhone: client?.phone,
        managerKind: manager?.kind, managerId: manager?.id, managerName: manager?.name,
        startDate: input.startDate ? midnight(input.startDate) : undefined, endDate: input.endDate ? midnight(input.endDate) : undefined,
        budgetMinor: input.budgetMinor ?? split, ...budgetColumns(budget), contractValueMinor: input.contractValueMinor, status: input.status, description: input.description, createdBy: ctx.userId,
      },
    });
  }).catch((e: unknown) => {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `Project code ${code} is already used`, { fields: { code: 'Already used' } });
    throw e;
  });
  await audit(req, { action: 'project.created', entity: 'project', entityId: p.id, branchId: p.branchId, summary: `Project ${p.code} — ${p.name}` });
  res.status(201).json(projectOut(p));
});

/** Active users and current employees who can be assigned work or book time (with a suggested hourly cost). */
projectsRouter.get('/projects/people', requirePermission('projects.project.view'), async (req, res) => {
  const canCost = (await ctxFrom(req)).can('projects.cost.view');
  const [users, staff] = await Promise.all([
    db().user.findMany({ where: { status: 'active' }, select: { id: true, name: true, email: true }, orderBy: { name: 'asc' }, take: 500 }),
    employees().findMany({ where: CURRENT, select: { id: true, name: true, designation: true, monthlyCtcMinor: true, userId: true }, orderBy: { name: 'asc' }, take: 1000 }),
  ]);
  res.json({
    users: users.map((u) => ({ kind: 'user', id: u.id, name: u.name, detail: u.email })),
    employees: staff.map((e) => ({ kind: 'employee', id: e.id, name: e.name, detail: e.designation ?? undefined, hourlyCostMinor: canCost ? hourlyCost(e.monthlyCtcMinor) : undefined })),
  });
});

projectsRouter.get('/projects/:id', requirePermission('projects.project.view'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  const [milestones, taskCounts, actuals] = await Promise.all([
    db().milestone.findMany({ where: { projectId: p.id }, orderBy: [{ sort: 'asc' }, { dueDate: 'asc' }] }),
    db().projectTask.groupBy({ by: ['status'], where: { projectId: p.id }, _count: { _all: true } }),
    projectActuals([p.id]),
  ]);
  const canCost = (await ctxFrom(req)).can('projects.cost.view');
  res.json({ project: projectOut(p), milestones, taskCounts: Object.fromEntries(taskCounts.map((t) => [t.status, t._count._all])), actuals: canCost ? actuals.get(p.id) : null });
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
  const data: Prisma.ProjectUncheckedUpdateManyInput = {};
  for (const k of ['name', 'budgetMinor', 'contractValueMinor', 'description'] as const) if (input[k] !== undefined) Object.assign(data, { [k]: input[k] });
  if (input.budget) Object.assign(data, budgetColumns(input.budget));
  if (input.startDate) data.startDate = midnight(input.startDate);
  if (input.endDate) data.endDate = midnight(input.endDate);
  if (input.manager !== undefined) {
    const m = input.manager ? await resolvePerson(input.manager) : null;
    Object.assign(data, { managerKind: m?.kind ?? null, managerId: m?.id ?? null, managerName: m?.name ?? null });
  }
  if (input.customerId) {
    const c = await db().customer.findUnique({ where: { id: input.customerId }, select: { id: true, name: true, phone: true } });
    if (!c) throw notFound('Client');
    Object.assign(data, { customerId: c.id, customerName: c.name, customerPhone: c.phone });
  }
  if (input.status && input.status !== p.status) {
    if (!FLOW[p.status]?.includes(input.status)) throw new AppError('INVALID_STATE', `A ${p.status.replace('_', ' ')} project cannot move to ${input.status.replace('_', ' ')}`);
    data.status = input.status;
  }
  if (input.budget && input.budgetMinor === undefined) data.budgetMinor = input.budget.labourMinor + input.budget.materialMinor + input.budget.subcontractMinor + input.budget.expenseMinor;
  const r = await db().project.updateMany({ where: { id, status: p.status }, data });
  if (r.count !== 1) throw new AppError('CONFLICT', 'The project changed; reload');
  if (data.status) await audit(req, { action: 'project.status', entity: 'project', entityId: id, summary: `${p.code} → ${String(data.status).replace('_', ' ')}` });
  res.json(projectOut((await db().project.findUnique({ where: { id } }))!));
});

// ---------------------------------------------------------------- milestones

const milestoneSchema = z.object({ name: z.string().trim().min(2, 'Name the milestone').max(120), dueDate: dateStr.optional(), amountMinor: minor.default(0) });

projectsRouter.post('/projects/:id/milestones', requirePermission('projects.project.edit'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  assertOpen(p);
  const input = parse(milestoneSchema, req.body);
  const last = await db().milestone.aggregate({ where: { projectId: p.id }, _max: { sort: true } });
  const m = await db().milestone.create({ data: { projectId: p.id, name: input.name, dueDate: input.dueDate ? midnight(input.dueDate) : undefined, amountMinor: input.amountMinor, sort: (last._max.sort ?? 0) + 1 } });
  res.status(201).json(m);
});

projectsRouter.patch('/projects/:id/milestones/:mid', requirePermission('projects.project.edit'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  assertOpen(p);
  const input = parsePatch(milestoneSchema.partial(), req.body);
  const mid = idParam(req, 'mid', 'Milestone');
  const r = await db().milestone.updateMany({
    where: { id: mid, projectId: p.id, status: { not: 'billed' } },
    data: { name: input.name, amountMinor: input.amountMinor, ...(input.dueDate ? { dueDate: midnight(input.dueDate) } : {}) },
  });
  if (r.count !== 1) throw new AppError('INVALID_STATE', 'A billed milestone cannot be changed');
  res.json(await db().milestone.findUnique({ where: { id: mid } }));
});

projectsRouter.post('/projects/:id/milestones/:mid/complete', requirePermission('projects.project.edit'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  assertOpen(p);
  const mid = idParam(req, 'mid', 'Milestone');
  const r = await db().milestone.updateMany({ where: { id: mid, projectId: p.id, status: 'pending' }, data: { status: 'completed', completedAt: new Date() } });
  if (r.count !== 1) throw new AppError('INVALID_STATE', 'Only pending milestones can be marked complete');
  const m = (await db().milestone.findUnique({ where: { id: mid } }))!;
  await audit(req, { action: 'milestone.completed', entity: 'project', entityId: p.id, summary: `${p.code}: milestone “${m.name}” completed` });
  res.json(m);
});

/** Bills a completed milestone to the client as a GST invoice (service line at the milestone amount). `preview` prices it without writing. */
projectsRouter.post('/projects/:id/milestones/:mid/bill', requirePermission('projects.billing.create'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  const mid = idParam(req, 'mid', 'Milestone');
  const input = parse(z.object({ payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]), preview: z.boolean().optional() }), req.body);
  const m = await db().milestone.findFirst({ where: { id: mid, projectId: p.id } });
  if (!m) throw notFound('Milestone');
  if (!p.customerId) throw new AppError('VALIDATION_FAILED', 'Set the client on the project before billing', { fields: { customerId: 'Required' } });
  if (!(m.amountMinor > 0)) throw new AppError('VALIDATION_FAILED', 'This milestone has no billable amount');
  const key = idemKey(req);
  if (m.status === 'billed') {
    // A retry of the request that billed it returns the same invoice.
    const inv = key ? await db().salesInvoice.findFirst({ where: { idempotencyKey: key }, include: { lines: { orderBy: { lineNo: 'asc' } } } }) : null;
    if (inv && inv.id === m.invoiceId) return void res.status(201).json(inv);
    throw new AppError('INVALID_STATE', `Already billed on ${m.invoiceNumber}`);
  }
  if (m.status !== 'completed' && !input.preview) throw new AppError('INVALID_STATE', 'Mark the milestone complete before billing it');
  const ctx = await ctxFrom(req);
  const productId = p.billingProductId
    ?? await serviceProduct(ctx, p.kind === 'construction'
      ? { sku: 'SRV-CONSTRUCTION', name: 'Construction services — stage billing', hsn: '995411', taxRate: 1800 }
      : { sku: 'SRV-PROJECT', name: 'Project services — milestone billing', hsn: '998311', taxRate: 1800 });
  const lines = [{ productId, qtyMilli: 1000, unitPriceMinor: m.amountMinor, name: `${p.code} · ${m.name}`.slice(0, 120) }];
  if (input.preview) return void res.json(await quoteSale(ctx, { branchId: p.branchId, customerId: p.customerId, lines }));
  const inv = await inTransaction(async () => {
    const sale = await createSale(ctx, {
      branchId: p.branchId, customerId: p.customerId!, lines, payments: input.payments, trustedPrices: true, idempotencyKey: key,
      notes: `${p.name} — ${m.name}`, source: { kind: 'project_milestone', id: m.id, number: p.code },
    });
    const r = await db().milestone.updateMany({ where: { id: m.id, status: 'completed' }, data: { status: 'billed', invoiceId: sale.id, invoiceNumber: sale.number, billedAt: new Date() } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The milestone changed; reload');
    return sale;
  });
  await audit(req, { action: 'milestone.billed', entity: 'project', entityId: p.id, summary: `${p.code}: “${m.name}” billed on ${inv.number}` });
  res.status(201).json(inv);
});

// ---------------------------------------------------------------- tasks

const taskSchema = z.object({
  title: z.string().trim().min(2, 'Name the task').max(160), description: optStr(2000), milestoneId: objectId.optional(), assignee: personInput.nullable().optional(),
  dueDate: dateStr.optional(), priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'), estimateHoursMilli: z.number().int().min(0).max(10_000_000).optional(),
  status: z.enum(TASK_STATUS).default('todo'),
});
const assigneeColumns = (a: { kind: 'user' | 'employee'; id: string; name: string } | null | undefined) => ({ assigneeKind: a?.kind ?? null, assigneeId: a?.id ?? null, assigneeName: a?.name ?? null });

async function assertMilestone(projectId: string, milestoneId?: string) {
  if (milestoneId && !(await db().milestone.findFirst({ where: { id: milestoneId, projectId }, select: { id: true } }))) throw notFound('Milestone');
}

projectsRouter.get('/projects/:id/tasks', requirePermission('projects.task.view'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  const assignee = uid(req.query.assignee);
  const where: Prisma.ProjectTaskWhereInput = { projectId: p.id, ...search(req, ['title', 'number', 'assigneeName']), ...(assignee ? { assigneeId: assignee } : {}) };
  const [items, hours] = await Promise.all([
    db().projectTask.findMany({ where, orderBy: [{ status: 'asc' }, { rank: 'asc' }, { createdAt: 'asc' }], take: 1000 }),
    db().timesheet.groupBy({ by: ['taskId'], where: { projectId: p.id, taskId: { not: null } }, _sum: { hoursMilli: true } }),
  ]);
  const hBy = new Map(hours.map((x) => [x.taskId, Number(x._sum.hoursMilli ?? 0)]));
  const now = Date.now();
  res.json({ items: items.map((t) => ({ ...taskOut(t), loggedHoursMilli: hBy.get(t.id) ?? 0, overdue: Boolean(t.dueDate && +t.dueDate < now && t.status !== 'done') })) });
});

projectsRouter.post('/projects/:id/tasks', requirePermission('projects.task.create'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  assertOpen(p);
  const input = parse(taskSchema, req.body);
  const assignee = await resolvePerson(input.assignee);
  await assertMilestone(p.id, input.milestoneId);
  const ctx = await ctxFrom(req);
  const t = await inTransaction(async () => {
    const { taskSeq } = await db().project.update({ where: { id: p.id }, data: { taskSeq: { increment: 1 } }, select: { taskSeq: true } });
    const last = await db().projectTask.aggregate({ where: { projectId: p.id, status: input.status }, _max: { rank: true } });
    return db().projectTask.create({
      data: {
        projectId: p.id, number: `${p.code}-${taskSeq}`, title: input.title, description: input.description, milestoneId: input.milestoneId, ...assigneeColumns(assignee),
        dueDate: input.dueDate ? midnight(input.dueDate) : undefined, priority: input.priority, estimateHoursMilli: input.estimateHoursMilli,
        status: input.status, rank: (last._max.rank ?? 0) + 1000, completedAt: input.status === 'done' ? new Date() : undefined, createdBy: ctx.userId,
      },
    });
  });
  res.status(201).json(taskOut(t));
});

async function loadTask(req: Request) {
  const t = await db().projectTask.findUnique({ where: { id: idParam(req, 'id', 'Task') } });
  if (!t) throw notFound('Task');
  const p = await loadProject(req, t.projectId);
  return { t, p };
}

projectsRouter.patch('/tasks/:id', requirePermission('projects.task.edit'), async (req, res) => {
  const { t, p } = await loadTask(req);
  assertOpen(p);
  const input = parsePatch(taskSchema.omit({ status: true }).partial().extend({ priority: z.enum(['low', 'normal', 'high', 'urgent']).optional() }), req.body);
  await assertMilestone(p.id, input.milestoneId);
  const data: Prisma.ProjectTaskUncheckedUpdateInput = {};
  for (const k of ['title', 'description', 'priority', 'estimateHoursMilli', 'milestoneId'] as const) if (input[k] !== undefined) Object.assign(data, { [k]: input[k] });
  if (input.dueDate) data.dueDate = midnight(input.dueDate);
  if (input.assignee !== undefined) Object.assign(data, assigneeColumns(input.assignee ? await resolvePerson(input.assignee) : null));
  res.json(taskOut(await db().projectTask.update({ where: { id: t.id }, data })));
});

/** Moves a task to a column (and position) on the board; ranks in the destination column are renumbered. */
projectsRouter.post('/tasks/:id/move', requirePermission('projects.task.edit'), async (req, res) => {
  const { t, p } = await loadTask(req);
  assertOpen(p);
  const input = parse(z.object({ status: z.enum(TASK_STATUS), index: z.number().int().min(0).max(10_000).optional() }), req.body);
  const out = await inTransaction(async () => {
    const column = (await db().projectTask.findMany({ where: { projectId: p.id, status: input.status, id: { not: t.id } }, select: { id: true }, orderBy: [{ rank: 'asc' }, { createdAt: 'asc' }] })).map((x) => x.id);
    const at = Math.min(input.index ?? column.length, column.length);
    column.splice(at, 0, t.id);
    for (const [i, id] of column.entries()) await db().projectTask.update({ where: { id }, data: { rank: (i + 1) * 1000 } });
    const done = input.status === 'done';
    return db().projectTask.update({ where: { id: t.id }, data: { status: input.status, ...(done ? (t.status === 'done' ? {} : { completedAt: new Date() }) : { completedAt: null }) } });
  });
  res.json(taskOut(out));
});

// ---------------------------------------------------------------- timesheets

projectsRouter.get('/timesheets', requirePermission('projects.timesheet.view'), async (req, res) => {
  const { limit, skip, page: pg } = page(req, 500);
  const visible = await db().project.findMany({ where: branchScope(req), select: { id: true, code: true, name: true } });
  const names = new Map(visible.map((x) => [x.id, x]));
  const want = uid(req.query.projectId);
  const personId = uid(req.query.personId);
  const where: Prisma.TimesheetWhereInput = {
    projectId: want ? (names.has(want) ? want : { in: [] }) : { in: visible.map((x) => x.id) },
    ...dateRange(req), ...(personId ? { personId } : {}),
  };
  const canCost = (await ctxFrom(req)).can('projects.cost.view');
  const [items, total, byPerson] = await Promise.all([
    db().timesheet.findMany({ where, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], skip, take: limit }),
    db().timesheet.count({ where }),
    db().timesheet.groupBy({ by: ['personId', 'personName'], where, _sum: { hoursMilli: true, costMinor: true }, orderBy: { _sum: { hoursMilli: 'desc' } } }),
  ]);
  const strip = <T extends { costMinor?: number | null; costRateMinor?: number | null }>(x: T) => (canCost ? x : { ...x, costMinor: undefined, costRateMinor: undefined });
  res.json({
    items: items.map((x) => strip({ ...timesheetOut(x), project: names.get(x.projectId) })), total, page: pg, limit,
    byPerson: byPerson.map((b) => ({ personId: b.personId, name: b.personName, hoursMilli: Number(b._sum.hoursMilli ?? 0), costMinor: canCost ? Number(b._sum.costMinor ?? 0) : undefined })), canSeeCosts: canCost,
  });
});

/** Hours a person has booked on a day (optionally leaving one entry out). */
async function bookedOn(personId: string, date: Date, except?: string) {
  const r = await db().timesheet.aggregate({ where: { personId, date, ...(except ? { id: { not: except } } : {}) }, _sum: { hoursMilli: true } });
  return Number(r._sum.hoursMilli ?? 0);
}

projectsRouter.post('/timesheets', requirePermission('projects.timesheet.create'), async (req, res) => {
  const input = parse(z.object({
    projectId: objectId, taskId: objectId.optional(), date: dateStr, person: personInput, hoursMilli: z.number().int().positive('Enter the hours').max(24_000, 'At most 24 hours a day'),
    costRateMinor: minor.optional(), note: optStr(300),
  }), req.body);
  const p = await loadProject(req, input.projectId);
  assertOpen(p);
  const task = input.taskId ? await db().projectTask.findFirst({ where: { id: input.taskId, projectId: p.id }, select: { id: true, title: true } }) : null;
  if (input.taskId && !task) throw notFound('Task');
  const person = (await resolvePerson(input.person))!;
  const date = midnight(input.date);
  if (isNaN(+date) || +date > Date.now() + 86_400_000) throw new AppError('VALIDATION_FAILED', 'Time cannot be booked in the future', { fields: { date: 'In the future' } });
  const booked = await bookedOn(person.id, date);
  if (booked + input.hoursMilli > 24_000) throw new AppError('VALIDATION_FAILED', `${person.name} already has ${(booked / 1000).toFixed(1)} h on this day`, { fields: { hoursMilli: 'More than 24 hours in a day' } });
  let rate = input.costRateMinor;
  if (rate === undefined) {
    const emp = await employees().findFirst({ where: person.kind === 'employee' ? { id: person.id } : { userId: person.id }, select: { monthlyCtcMinor: true } });
    rate = hourlyCost(emp?.monthlyCtcMinor);
  }
  const ctx = await ctxFrom(req);
  if (input.costRateMinor !== undefined && !ctx.can('projects.cost.view')) throw new AppError('FORBIDDEN', 'You cannot set cost rates', { permission: 'projects.cost.view' });
  const t = await db().timesheet.create({
    data: {
      projectId: p.id, taskId: task?.id, taskTitle: task?.title, date, personKind: person.kind, personId: person.id, personName: person.name, hoursMilli: input.hoursMilli,
      costRateMinor: rate, costMinor: Math.round((rate * input.hoursMilli) / 1000), note: input.note, createdBy: ctx.userId,
    },
  });
  res.status(201).json(timesheetOut(t));
});

/** True when the entry is the caller's own time (booked as their user, or as the employee linked to their user). */
async function ownEntry(req: Request, t: { personKind: string; personId: string }) {
  if (t.personKind === 'user') return t.personId === req.auth!.userId;
  return t.personKind === 'employee' && Boolean(await employees().findFirst({ where: { id: t.personId, userId: req.auth!.userId }, select: { id: true } }));
}

/** Edits a time entry while the project is open: by the person it belongs to, or by someone who can edit the project. */
projectsRouter.patch('/timesheets/:id', requirePermission('projects.timesheet.create'), async (req, res) => {
  const t = await db().timesheet.findUnique({ where: { id: idParam(req, 'id', 'Timesheet entry') } });
  if (!t) throw notFound('Timesheet entry');
  const p = await loadProject(req, t.projectId);
  assertOpen(p);
  const ctx = await ctxFrom(req);
  if (!(await ownEntry(req, t)) && !ctx.can('projects.project.edit')) throw new AppError('FORBIDDEN', 'You can only change your own time entries', { permission: 'projects.project.edit' });
  const input = parsePatch(z.object({
    date: dateStr, taskId: objectId.nullable(), hoursMilli: z.number().int().positive('Enter the hours').max(24_000, 'At most 24 hours a day'), costRateMinor: minor, note: optStr(300),
  }).partial(), req.body);
  if (input.costRateMinor !== undefined && !ctx.can('projects.cost.view')) throw new AppError('FORBIDDEN', 'You cannot set cost rates', { permission: 'projects.cost.view' });
  const data: Prisma.TimesheetUncheckedUpdateManyInput = {};
  if (input.note !== undefined) data.note = input.note;
  const date = input.date ? midnight(input.date) : t.date;
  if (input.date && (isNaN(+date) || +date > Date.now() + 86_400_000)) throw new AppError('VALIDATION_FAILED', 'Time cannot be booked in the future', { fields: { date: 'In the future' } });
  if (input.date) data.date = date;
  if (input.taskId !== undefined) {
    if (input.taskId === null) Object.assign(data, { taskId: null, taskTitle: null });
    else {
      const task = await db().projectTask.findFirst({ where: { id: input.taskId, projectId: p.id }, select: { id: true, title: true } });
      if (!task) throw notFound('Task');
      Object.assign(data, { taskId: task.id, taskTitle: task.title });
    }
  }
  const hours = input.hoursMilli ?? t.hoursMilli;
  if (input.hoursMilli !== undefined || input.date) {
    const booked = await bookedOn(t.personId, date, t.id);
    if (booked + hours > 24_000) throw new AppError('VALIDATION_FAILED', `${t.personName} already has ${(booked / 1000).toFixed(1)} h on this day`, { fields: { hoursMilli: 'More than 24 hours in a day' } });
  }
  const costRate = input.costRateMinor ?? t.costRateMinor;
  if (input.hoursMilli !== undefined || input.costRateMinor !== undefined) Object.assign(data, { hoursMilli: hours, costRateMinor: costRate, costMinor: Math.round((costRate * hours) / 1000) });
  if (!Object.keys(data).length) throw new AppError('VALIDATION_FAILED', 'Nothing to change');
  const r = await db().timesheet.updateMany({ where: { id: t.id, hoursMilli: t.hoursMilli, date: t.date }, data });
  if (r.count !== 1) throw new AppError('CONFLICT', 'The entry changed; reload');
  const out = (await db().timesheet.findUnique({ where: { id: t.id } }))!;
  await audit(req, { action: 'timesheet.edited', entity: 'project', entityId: p.id, summary: `${p.code}: ${t.personName} ${(t.hoursMilli / 1000).toFixed(2)} h → ${(out.hoursMilli / 1000).toFixed(2)} h` });
  const view = timesheetOut(out);
  res.json(ctx.can('projects.cost.view') ? view : { ...view, costMinor: undefined, costRateMinor: undefined });
});

projectsRouter.delete('/timesheets/:id', requirePermission('projects.timesheet.create'), async (req, res) => {
  const t = await db().timesheet.findUnique({ where: { id: idParam(req, 'id', 'Timesheet entry') } });
  if (!t) throw notFound('Timesheet entry');
  const p = await loadProject(req, t.projectId);
  assertOpen(p);
  // Anyone who books time can remove their own entries; removing someone else's needs project edit rights.
  const mine = await ownEntry(req, t);
  if (!mine && !(await ctxFrom(req)).can('projects.project.edit')) throw new AppError('FORBIDDEN', 'You can only remove your own time entries', { permission: 'projects.project.edit' });
  await db().timesheet.deleteMany({ where: { id: t.id } });
  await audit(req, { action: 'timesheet.deleted', entity: 'project', entityId: p.id, summary: `${p.code}: removed ${(t.hoursMilli / 1000).toFixed(2)} h of ${t.personName}` });
  res.status(204).end();
});

// ---------------------------------------------------------------- costs

projectsRouter.get('/projects/:id/costs', requirePermission('projects.cost.view'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  const [rows, actuals, accounts] = await Promise.all([
    db().projectCost.findMany({ where: { projectId: p.id }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 500 }),
    projectActuals([p.id]),
    db().account.findMany({ where: { type: 'expense', archivedAt: null }, select: { id: true, code: true, name: true, subtype: true }, orderBy: { code: 'asc' } }),
  ]);
  const voided = await voidedExpenseIds(rows.map((r) => r.expenseId));
  const a = actuals.get(p.id)!;
  res.json({
    items: rows.map((r) => ({ ...costOut(r), status: r.expenseId && voided.has(r.expenseId) ? 'void' : r.status })),
    actuals: a,
    heads: [
      { key: 'labour', label: 'Labour', budgetMinor: p.budgetLabourMinor, actualMinor: a.labourMinor + a.siteLabourMinor, detail: 'Timesheets + site labour register' },
      { key: 'material', label: 'Materials', budgetMinor: p.budgetMaterialMinor, actualMinor: a.materialMinor, detail: 'Stock issued to the project' },
      { key: 'subcontract', label: 'Subcontract', budgetMinor: p.budgetSubcontractMinor, actualMinor: a.subcontractMinor, detail: 'Approved contractor bills' },
      { key: 'expense', label: 'Other expenses', budgetMinor: p.budgetExpenseMinor, actualMinor: a.expenseMinor, detail: 'Expenses booked to the project' },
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
  const prior = () => (key ? db().projectCost.findFirst({ where: { idempotencyKey: key } }) : null);
  const done = await prior();
  if (done) return void res.status(201).json(costOut(done));
  const ctx = await ctxFrom(req);
  const cost = await inTransaction(async () => {
    const { expense } = await recordExpense(ctx, { ...input, branchId: p.branchId, note: `${p.code}${input.note ? ` — ${input.note}` : ''}` });
    return db().projectCost.create({
      data: {
        projectId: p.id, kind: 'expense', date: expense.date, amountMinor: input.amountMinor - input.taxMinor, description: [input.payee, input.note].filter(Boolean).join(' — ') || 'Expense',
        ...sourceColumns({ kind: 'expense', id: expense.id, number: expense.number }), expenseId: expense.id, idempotencyKey: key, createdBy: ctx.userId,
      },
    });
  }).catch(async (e: unknown) => {
    // The same request raced itself: return what the first one booked.
    const first = isDuplicateKey(e) ? await prior() : null;
    if (first) return first;
    throw e;
  });
  await audit(req, { action: 'project.expense', entity: 'project', entityId: p.id, summary: `${p.code}: expense ${cost.sourceNumber ?? ''} of ₹${(input.amountMinor / 100).toFixed(2)}` });
  res.status(201).json(costOut(cost));
});

projectsRouter.post('/projects/:id/costs/:cid/void', requirePermission('accounting.expense.void'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  const ctx = await ctxFrom(req);
  const c = await inTransaction(() => voidProjectExpense(ctx, idParam(req, 'cid', 'Cost'), { projectId: p.id }));
  await audit(req, { action: 'project.expense_voided', entity: 'project', entityId: p.id, summary: `${p.code}: expense ${c.source?.number ?? ''} voided` });
  res.json(c);
});
