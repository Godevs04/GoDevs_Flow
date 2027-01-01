import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { MODULE_CATALOG } from '@godevsflow/shared/modules';
import { evaluate, isPermissionActive } from '@godevsflow/shared/permissions';
import {
  CHANNELS, CONFIG_KINDS, CUSTOM_ENTITY_KEYS, CUSTOM_FIELD_ENTITIES, dashboardConfigSchema, DEFAULT_DASHBOARD, eventLabel, FIELD_TYPES, FORM_FIELD_TYPES, NOTIFICATION_EVENTS,
  PATTERN_PRESETS, PERIODS, TRIGGERS, UNHIDEABLE_PATHS, validateFormSubmission, WIDGET_CATALOG, type ConfigKind, type CustomEntity, type DashboardConfig,
  type FormConfig, type NavigationConfig, type Period, type WidgetType,
} from '@godevsflow/shared/customization';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { businessDay, businessTime, toCsv, type CsvCell } from '../../lib/csv';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { idParam, parse } from '../../lib/http';
import { branchScope, isUuid, page } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { currentTenant } from '../../lib/tenant-context';
import { optStr, UUID_RE, uuid } from '../../lib/z';
import { requireAnyPermission, requirePermission } from '../../middleware/auth';
import { designIds } from '../catalog/designs';
import { navActive } from '../core/navigation';
import { archiveConfig, getConfig, history, KIND_LABEL, rollbackConfig, saveConfig } from './config.service';
import { customFieldDefs } from './custom-fields';
import { channelStatus, notificationInclude, notifyByRules } from './notify.service';
import { canDecide, completeTask, decide, taskOut } from './workflow.service';

export const customizationRouter = Router();

const kindParam = (req: Request): ConfigKind => {
  const k = String(req.params.kind);
  if (!(CONFIG_KINDS as readonly string[]).includes(k)) throw notFound('Configuration type');
  return k as ConfigKind;
};

/** Every nav item of the organisation's active modules (what navigation customisation may hide or reorder). */
function navCatalog(req: Request) {
  return MODULE_CATALOG.flatMap((m) => m.nav.filter((n) => navActive(req.auth!.activeModules, m.id, n.permission)).map((n) => ({ ...n, moduleId: m.id, locked: UNHIDEABLE_PATHS.includes(n.path) })));
}

function summaryOf(kind: ConfigKind, key: string, data: unknown): string {
  const d = data as Record<string, unknown>;
  if (kind === 'fields') return `${(d.fields as unknown[] | undefined)?.length ?? 0} field(s)`;
  if (kind === 'forms' || kind === 'workflows') return String(d.name ?? key);
  if (kind === 'dashboard') return `${(d.widgets as unknown[] | undefined)?.length ?? 0} widget(s)`;
  if (kind === 'navigation') return `${(d.hidden as unknown[] | undefined)?.length ?? 0} hidden, ${(d.order as unknown[] | undefined)?.length ?? 0} ordered`;
  return `${(d.rules as unknown[] | undefined)?.length ?? 0} rule(s)`;
}

// ------------------------------------------------------------------ builder catalogue

customizationRouter.get('/customization/catalog', requirePermission('core.customization.view'), async (req, res) => {
  const [roles, users] = await Promise.all([
    db().role.findMany({ where: { archivedAt: null }, select: { id: true, name: true, key: true }, orderBy: { name: 'asc' } }),
    db().user.findMany({ where: { status: 'active' }, select: { id: true, name: true, email: true }, orderBy: { name: 'asc' } }),
  ]);
  res.json({
    entities: CUSTOM_ENTITY_KEYS.map((k) => ({ key: k, label: CUSTOM_FIELD_ENTITIES[k].label })),
    fieldTypes: FIELD_TYPES, formFieldTypes: FORM_FIELD_TYPES,
    patterns: Object.entries(PATTERN_PRESETS).map(([key, p]) => ({ key, label: p.label })),
    triggers: Object.entries(TRIGGERS).map(([key, t]) => ({ key, ...t, active: req.auth!.activeModules.includes(t.module) || (t.entity === 'expense' && isPermissionActive(req.auth!.activeModules, 'accounting.expense.view')) })),
    widgets: Object.entries(WIDGET_CATALOG).map(([key, w]) => ({ key, ...w })),
    periods: PERIODS,
    // `configured`: whether the server has a provider for the channel (jobs & delivery package)
    channels: Object.fromEntries(Object.entries(CHANNELS).map(([k, c]) => [k, { ...c, configured: channelStatus()[k as keyof typeof CHANNELS] }])),
    events: NOTIFICATION_EVENTS.map((e) => ({ key: e, label: eventLabel(e) })),
    navigation: navCatalog(req),
    roles,
    users,
  });
});

// ------------------------------------------------------------------ versioned configuration

customizationRouter.get('/customization/:kind', requirePermission('core.customization.view'), async (req, res) => {
  const kind = kindParam(req);
  const items = await db().customConfig.findMany({ where: { kind }, orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }] });
  res.json({ items: items.map((c) => ({ key: c.key, version: c.version, status: c.status, updatedAt: c.updatedAt, updatedByName: c.updatedByName, summary: summaryOf(kind, c.key, c.data), data: c.data })) });
});

customizationRouter.get('/customization/:kind/:key', requirePermission('core.customization.view'), async (req, res) => {
  const kind = kindParam(req);
  const c = await db().customConfig.findFirst({ where: { kind, key: String(req.params.key) } });
  if (!c) throw notFound(KIND_LABEL[kind]);
  res.json({ key: c.key, version: c.version, status: c.status, data: c.data, updatedAt: c.updatedAt, updatedByName: c.updatedByName });
});

customizationRouter.put('/customization/:kind/:key', requirePermission('core.customization.configure'), async (req, res) => {
  const kind = kindParam(req);
  const key = String(req.params.key);
  const body = parse(z.object({ data: z.unknown(), expectedVersion: z.number().int().min(0).optional(), note: optStr(200) }), req.body);
  if (kind === 'navigation') {
    const known = new Set(MODULE_CATALOG.flatMap((m) => m.nav.map((n) => n.path)));
    const d = (body.data ?? {}) as Partial<NavigationConfig>;
    const unknown = [...(d.hidden ?? []), ...(d.order ?? [])].filter((p) => !known.has(p));
    if (unknown.length) throw new AppError('VALIDATION_FAILED', 'Navigation can only hide or reorder existing menu items', { fields: { hidden: `Unknown: ${unknown.slice(0, 3).join(', ')}` } });
    if ((d.hidden ?? []).some((p) => UNHIDEABLE_PATHS.includes(p))) throw new AppError('VALIDATION_FAILED', 'Customisation, Modules and Roles cannot be hidden', { fields: { hidden: 'Cannot hide this item' } });
  }
  if (kind === 'workflows' || kind === 'notifications') await assertRecipientsExist(body.data);
  if (kind === 'dashboard' && key.startsWith('role-')) {
    const roleId = key.slice(5).toLowerCase();
    if (!isUuid(roleId) || !(await db().role.findUnique({ where: { id: roleId }, select: { id: true } }))) throw notFound('Role');
  }
  const c = await saveConfig(req, kind, key, body.data, { expectedVersion: body.expectedVersion, note: body.note });
  res.json({ key: c.key, version: c.version, status: c.status, data: c.data });
});

/** Recipients must be roles/users of this organisation (ids from another tenant are refused). */
async function assertRecipientsExist(data: unknown) {
  const found: { kind: string; id: string }[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if ((o.kind === 'role' || o.kind === 'user') && typeof o.id === 'string' && UUID_RE.test(o.id)) found.push({ kind: o.kind, id: o.id.toLowerCase() });
      else Object.values(o).forEach(walk);
    }
  };
  walk(data);
  const roles = [...new Set(found.filter((r) => r.kind === 'role').map((r) => r.id))];
  const users = [...new Set(found.filter((r) => r.kind === 'user').map((r) => r.id))];
  const [nr, nu] = await Promise.all([db().role.count({ where: { id: { in: roles } } }), db().user.count({ where: { id: { in: users } } })]);
  if (nr !== roles.length || nu !== users.length) throw new AppError('VALIDATION_FAILED', 'A chosen role or person does not exist in this organisation', { fields: { recipients: 'Unknown role or user' } });
}

customizationRouter.get('/customization/:kind/:key/versions', requirePermission('core.customization.view'), async (req, res) => {
  const kind = kindParam(req);
  const items = await history(kind, String(req.params.key));
  res.json({ items: items.map((v) => ({ version: v.version, action: v.action, fromVersion: v.fromVersion, note: v.note, createdAt: v.createdAt, createdByName: v.createdByName, data: v.data, summary: summaryOf(kind, v.key, v.data ?? {}) })) });
});

customizationRouter.post('/customization/:kind/:key/rollback', requirePermission('core.customization.configure'), async (req, res) => {
  const kind = kindParam(req);
  const { version } = parse(z.object({ version: z.number().int().min(1) }), req.body);
  const c = await rollbackConfig(req, kind, String(req.params.key), version);
  res.json({ key: c.key, version: c.version, status: c.status, data: c.data });
});

customizationRouter.post('/customization/:kind/:key/archive', requirePermission('core.customization.configure'), async (req, res) => {
  const kind = kindParam(req);
  if (kind === 'fields' || kind === 'navigation' || kind === 'notifications') throw new AppError('INVALID_STATE', 'Save an empty configuration instead of archiving');
  await archiveConfig(req, kind, String(req.params.key));
  res.status(204).end();
});

customizationRouter.post('/customization/:kind/:key/restore', requirePermission('core.customization.configure'), async (req, res) => {
  const kind = kindParam(req);
  const c = await db().customConfig.findFirst({ where: { kind, key: String(req.params.key) } });
  if (!c) throw notFound(KIND_LABEL[kind]);
  if (c.status !== 'archived') throw new AppError('INVALID_STATE', 'Not archived');
  const out = await saveConfig(req, kind, c.key, c.data, { action: 'restore' });
  res.json({ key: out.key, version: out.version, status: out.status, data: out.data });
});

customizationRouter.get('/customization/workflows/:key/runs', requirePermission('core.customization.view'), async (req, res) => {
  const items = await db().workflowRun.findMany({ where: { workflowKey: String(req.params.key) }, orderBy: { createdAt: 'desc' }, take: 30 });
  res.json({ items });
});

// ------------------------------------------------------------------ custom fields at runtime

customizationRouter.get('/custom-fields/:entity', async (req, res) => {
  const entity = String(req.params.entity) as CustomEntity;
  if (!(CUSTOM_ENTITY_KEYS as string[]).includes(entity)) throw notFound('Record type');
  return requireAnyPermission([CUSTOM_FIELD_ENTITIES[entity].view, 'core.customization.view'])(req, res, async () => {
    res.json({ entity, fields: await customFieldDefs(entity) });
  });
});

// ------------------------------------------------------------------ forms at runtime

async function activeForm(key: string) {
  const c = await getConfig<FormConfig>('forms', key);
  if (!c || c.status !== 'active' || c.data.active === false) throw notFound('Form');
  return c;
}

customizationRouter.get('/forms', requireAnyPermission(['core.form.view', 'core.form.create']), async (_req, res) => {
  const [forms, counts] = await Promise.all([
    db().customConfig.findMany({ where: { kind: 'forms', status: 'active' }, orderBy: { updatedAt: 'desc' } }),
    db().formSubmission.groupBy({ by: ['formKey'], _count: { _all: true }, _max: { createdAt: true } }),
  ]);
  const m = new Map(counts.map((c) => [c.formKey, { n: c._count._all, last: c._max.createdAt }]));
  res.json({
    items: forms.filter((f) => (f.data as unknown as FormConfig).active !== false).map((f) => {
      const d = f.data as unknown as FormConfig;
      return { key: f.key, version: f.version, name: d.name, description: d.description, fieldCount: d.fields.length, submissions: m.get(f.key)?.n ?? 0, lastSubmittedAt: m.get(f.key)?.last ?? null };
    }),
  });
});

customizationRouter.get('/forms/:key', requireAnyPermission(['core.form.view', 'core.form.create']), async (req, res) => {
  const c = await activeForm(String(req.params.key));
  res.json({ key: req.params.key, version: c.version, ...c.data });
});

customizationRouter.post('/forms/:key/submissions', requirePermission('core.form.create'), async (req, res) => {
  const key = String(req.params.key);
  const c = await activeForm(key);
  const body = parse(z.object({ values: z.record(z.string(), z.unknown()), branchId: uuid.optional() }), req.body);
  const { values, errors } = validateFormSubmission(c.data, body.values);
  if (Object.keys(errors).length) throw new AppError('VALIDATION_FAILED', 'Some answers need attention', { fields: Object.fromEntries(Object.entries(errors).map(([k, v]) => [`values.${k}`, v])) });
  if (body.branchId && !req.auth!.branchAccess.all && !req.auth!.branchAccess.branchIds.includes(body.branchId)) throw forbidden('You do not have access to this branch');
  const sub = await inTransaction(async (tx) => {
    const number = await nextNumber('FRM', { scope: key.slice(0, 12).toUpperCase(), plain: false, pad: 4 });
    const s = await tx.formSubmission.create({ data: { formKey: key, formVersion: c.version, number, values: values as Prisma.InputJsonValue, branchId: body.branchId, submittedBy: req.auth!.userId, submittedByName: req.auth!.userName } });
    await audit(req, { action: 'form.submitted', entity: 'formSubmission', entityId: s.id, summary: `${c.data.name} ${s.number} submitted` });
    return s;
  });
  await notifyByRules({ event: 'form.submitted', title: `${c.data.name}: ${sub.number}`, body: `Submitted by ${req.auth!.userName}`, link: `/app/forms/${key}` }, { exceptUserId: req.auth!.userId });
  res.status(201).json(sub);
});

customizationRouter.get('/forms/:key/submissions', requirePermission('core.form.view'), async (req, res) => {
  const key = String(req.params.key);
  const { limit, skip, page: p } = page(req);
  const where = { formKey: key, ...branchScopeOptional(req) };
  const [items, total] = await Promise.all([db().formSubmission.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: limit }), db().formSubmission.count({ where })]);
  res.json({ items, total, page: p, limit });
});

/** Submissions without a branch are visible to everyone with form access; branch ones follow branch access. */
function branchScopeOptional(req: Request) {
  const a = req.auth!.branchAccess;
  if (a.all) return {};
  return { OR: [{ branchId: null }, { branchId: { in: [...a.branchIds] } }] };
}

const answerCell = (v: unknown): CsvCell => (v instanceof Date ? businessTime(v) : Array.isArray(v) ? v.join('; ') : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v == null ? '' : String(v));

customizationRouter.get('/forms/:key/submissions/export', requirePermission('core.form.export'), async (req, res) => {
  const key = String(req.params.key);
  const c = await getConfig<FormConfig>('forms', key);
  if (!c) throw notFound('Form');
  const where = { formKey: key, ...branchScopeOptional(req) };
  const page = (after?: string) => db().formSubmission.findMany({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 2_000, ...(after ? { cursor: { id: after }, skip: 1 } : {}) });
  const rows = await page();
  // All of them, read in blocks.
  for (let more = rows; more.length === 2_000;) rows.push(...(more = await page(more.at(-1)!.id)));
  const fields = c.data.fields;
  const header = ['Number', 'Submitted at', 'Submitted by', 'Form version', ...fields.map((f) => f.label)];
  const lines = rows.map((r) => [r.number, r.createdAt, r.submittedByName, r.formVersion, ...fields.map((f) => (r.values as Record<string, unknown> | null)?.[f.key])].map(answerCell));
  await audit(req, { action: 'form.exported', entity: 'form', entityId: undefined, summary: `${c.data.name}: ${rows.length} submission(s) exported` });
  res.setHeader('content-type', 'text/csv; charset=utf-8');
  res.setHeader('content-disposition', `attachment; filename="${key}-${businessDay()}.csv"`);
  res.send(toCsv([header, ...lines]));
});

// ------------------------------------------------------------------ approvals inbox

/** Items assigned to the caller (directly or through a role), or escalated to them. */
function mineFilter(req: Request): Prisma.WorkflowTaskWhereInput {
  const a = req.auth!;
  if (a.grants.includes('*')) return {};
  const ids = [a.userId, ...a.roleIds];
  return { OR: [{ assigneeId: { in: ids } }, { escalatedAt: { not: null }, escalationToId: { in: ids } }] };
}

customizationRouter.get('/approvals', requirePermission('core.approval.view'), async (req, res) => {
  const box = typeof req.query.box === 'string' ? req.query.box : 'mine';
  const { limit, skip, page: p } = page(req, 100);
  let where: Prisma.WorkflowTaskWhereInput;
  if (box === 'mine') where = { kind: 'approval', status: 'pending', ...mineFilter(req) };
  else if (box === 'tasks') where = { kind: 'task', status: req.query.status === 'done' ? 'done' : 'pending', ...mineFilter(req) };
  else if (box === 'requested') where = { requestedBy: req.auth!.userId };
  else if (box === 'decided') where = { kind: 'approval', status: { in: ['approved', 'rejected'] }, ...(req.auth!.grants.includes('*') || evaluate(req.auth!, 'core.customization.view').allowed ? {} : { decidedBy: req.auth!.userId }) };
  else if (box === 'all') {
    if (!evaluate(req.auth!, 'core.customization.view').allowed) throw forbidden('Only customisation admins can see every approval', { permission: 'core.customization.view' });
    where = {};
  } else throw notFound('Inbox');
  const [items, total, mine, tasks] = await Promise.all([
    db().workflowTask.findMany({ where, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], skip, take: limit }),
    db().workflowTask.count({ where }),
    db().workflowTask.count({ where: { kind: 'approval', status: 'pending', ...mineFilter(req) } }),
    db().workflowTask.count({ where: { kind: 'task', status: 'pending', ...mineFilter(req) } }),
  ]);
  const owner = req.auth!.grants.includes('*');
  res.json({ items: items.map((t) => ({ ...taskOut(t), canDecide: t.status === 'pending' && canDecide(req.auth!, t) && (owner || t.kind === 'task' || t.requestedBy !== req.auth!.userId) })), total, page: p, limit, counts: { mine, tasks } });
});

customizationRouter.get('/approvals/:id', requirePermission('core.approval.view'), async (req, res) => {
  // Same visibility as the inboxes: assigned to you (or escalated to you), requested or decided by you, or a customisation admin.
  const a = req.auth!;
  const admin = a.grants.includes('*') || evaluate(a, 'core.customization.view').allowed;
  const mine = mineFilter(req).OR ?? [];
  const t = await db().workflowTask.findFirst({
    where: { id: idParam(req, 'id', 'Approval'), ...(admin ? {} : { OR: [...(Array.isArray(mine) ? mine : [mine]), { requestedBy: a.userId }, { decidedBy: a.userId }] }) },
  });
  if (!t) throw notFound('Approval');
  res.json(taskOut(t));
});

for (const decision of ['approve', 'reject'] as const) {
  customizationRouter.post(`/approvals/:id/${decision}`, requirePermission('core.approval.approve'), async (req, res) => {
    const { comment } = parse(z.object({ comment: optStr(500) }), req.body ?? {});
    res.json(await decide(req, idParam(req, 'id', 'Approval'), decision, comment));
  });
}

customizationRouter.post('/approvals/:id/done', requirePermission('core.approval.view'), async (req, res) => {
  const { comment } = parse(z.object({ comment: optStr(500) }), req.body ?? {});
  res.json(await completeTask(req, idParam(req, 'id', 'Task'), comment));
});

// ------------------------------------------------------------------ notifications

customizationRouter.get('/notifications', requirePermission('core.notification.view'), async (req, res) => {
  const userId = req.auth!.userId;
  const [items, unread] = await Promise.all([
    db().notification.findMany({ where: { userId, ...(req.query.unread === 'true' ? { readAt: null } : {}) }, orderBy: { createdAt: 'desc' }, take: Math.min(Number(req.query.limit) || 30, 100), include: notificationInclude }),
    db().notification.count({ where: { userId, readAt: null } }),
  ]);
  res.json({ items, unread });
});

customizationRouter.post('/notifications/read-all', requirePermission('core.notification.view'), async (req, res) => {
  const r = await db().notification.updateMany({ where: { userId: req.auth!.userId, readAt: null }, data: { readAt: new Date() } });
  res.json({ updated: r.count });
});

customizationRouter.post('/notifications/:id/read', requirePermission('core.notification.view'), async (req, res) => {
  const where = { id: idParam(req, 'id', 'Notification'), userId: req.auth!.userId };
  const r = await db().notification.updateMany({ where, data: { readAt: new Date() } });
  if (!r.count) throw notFound('Notification');
  res.json(await db().notification.findFirst({ where, include: notificationInclude }));
});

// ------------------------------------------------------------------ home dashboard

async function roleDefault(req: Request) {
  for (const id of req.auth!.roleIds) {
    const c = await getConfig<DashboardConfig>('dashboard', `role-${id}`);
    if (c && c.status === 'active') return { data: c.data, roleId: String(id), version: c.version };
  }
  const org = await getConfig<DashboardConfig>('dashboard', 'default');
  if (org && org.status === 'active') return { data: org.data, roleId: null, version: org.version };
  return null;
}

/** Drops widgets the user cannot see (permission or inactive module) so a role default never leaks data. */
function visibleWidgets(req: Request, d: DashboardConfig): DashboardConfig {
  return { widgets: d.widgets.filter((w) => evaluate(req.auth!, WIDGET_CATALOG[w.type].permission).allowed) };
}

customizationRouter.get('/dashboard-layout', requirePermission('core.dashboard.configure'), async (req, res) => {
  const mine = await db().userDashboard.findFirst({ where: { userId: req.auth!.userId } });
  const role = await roleDefault(req);
  const source = mine ? 'user' : role ? (role.roleId ? 'role' : 'org') : 'default';
  const layout = (mine?.data as unknown as DashboardConfig | undefined) ?? role?.data ?? DEFAULT_DASHBOARD;
  res.json({ source, version: mine?.version ?? 0, layout: visibleWidgets(req, layout), hiddenCount: layout.widgets.length - visibleWidgets(req, layout).widgets.length });
});

customizationRouter.put('/dashboard-layout', requirePermission('core.dashboard.configure'), async (req, res) => {
  const data = parse(dashboardConfigSchema, req.body?.layout);
  const denied = data.widgets.filter((w) => !evaluate(req.auth!, WIDGET_CATALOG[w.type].permission).allowed);
  if (denied.length) throw forbidden(`You cannot add "${WIDGET_CATALOG[denied[0]!.type].label}"`, { permission: WIDGET_CATALOG[denied[0]!.type].permission });
  const json = data as unknown as Prisma.InputJsonValue;
  const userId = req.auth!.userId;
  const doc = await db().userDashboard.upsert({
    where: { organizationId_userId: { organizationId: req.auth!.organizationId, userId } },
    update: { data: json, version: { increment: 1 } },
    create: { userId, data: json, version: 1 },
  });
  await audit(req, { action: 'dashboard.saved', entity: 'userDashboard', entityId: doc.id, summary: `Home dashboard saved with ${data.widgets.length} widget(s)` });
  res.json({ source: 'user', version: doc.version, layout: data });
});

customizationRouter.delete('/dashboard-layout', requirePermission('core.dashboard.configure'), async (req, res) => {
  const r = await db().userDashboard.deleteMany({ where: { userId: req.auth!.userId } });
  if (r.count) await audit(req, { action: 'dashboard.reset', entity: 'userDashboard', summary: 'Home dashboard reset to the default layout' });
  res.status(204).end();
});

// ------------------------------------------------------------------ widget data (real records only)

function periodRange(period: Period) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const from = period === 'today' ? today : period === '7d' ? new Date(today.getTime() - 6 * 86_400_000) : period === '30d' ? new Date(today.getTime() - 29 * 86_400_000) : new Date(now.getFullYear(), now.getMonth(), 1);
  return { from, to: now };
}

type BranchWhere = { branchId?: string | { in: string[] } };
const scope = (req: Request) => branchScope(req) as BranchWhere;
const orgId = () => currentTenant()!.organizationId;

/** branchScope as SQL on the invoice alias `i`. */
function branchSql(req: Request) {
  const b = scope(req).branchId;
  if (b === undefined) return Prisma.empty;
  if (typeof b === 'string') return Prisma.sql`AND i."branchId" = ${b}::uuid`;
  return Prisma.sql`AND i."branchId" = ANY(${b.in}::uuid[])`;
}

/** Invoices that count as sales in a period: not void, on or after `from`, in the caller's branches. */
const salesWhere = (req: Request, from: Date, invoicesOnly = false) =>
  Prisma.sql`i."organizationId" = ${orgId()}::uuid AND i.status <> 'void' AND i.date >= ${from} ${invoicesOnly ? Prisma.sql`AND i.kind = 'invoice'` : Prisma.empty} ${branchSql(req)}`;
/** Credit notes count negative. */
const SIGNED_TOTAL = Prisma.sql`CASE WHEN i.kind = 'credit_note' THEN -i."totalMinor" ELSE i."totalMinor" END`;

const WIDGET_DATA: Record<Exclude<WidgetType, 'business_pulse'>, (req: Request, period: Period) => Promise<unknown>> = {
  async sales_summary(req, period) {
    const { from } = periodRange(period);
    const [r] = await rawQuery<{ sales: bigint; bills: bigint; due: bigint }>(Prisma.sql`
      SELECT coalesce(sum(${SIGNED_TOTAL}), 0)::bigint AS sales, count(*) FILTER (WHERE i.kind = 'invoice') AS bills,
             coalesce(sum(i."balanceMinor") FILTER (WHERE i.kind = 'invoice'), 0)::bigint AS due
      FROM sales_invoices i WHERE ${salesWhere(req, from)}`);
    const sales = Number(r?.sales ?? 0);
    const bills = Number(r?.bills ?? 0);
    return { salesMinor: sales, bills, avgMinor: bills ? Math.round(sales / bills) : 0, onCreditMinor: Number(r?.due ?? 0) };
  },
  async sales_trend(req, period) {
    const { from } = periodRange(period);
    const fmt = period === 'today' ? 'HH24' : 'YYYY-MM-DD';
    const rows = await rawQuery<{ k: string; sales: bigint; bills: bigint }>(Prisma.sql`
      SELECT to_char(i.date AT TIME ZONE 'Asia/Kolkata', ${fmt}) AS k, coalesce(sum(${SIGNED_TOTAL}), 0)::bigint AS sales, count(*) FILTER (WHERE i.kind = 'invoice') AS bills
      FROM sales_invoices i WHERE ${salesWhere(req, from)} GROUP BY 1 ORDER BY 1`);
    const m = new Map(rows.map((r) => [r.k, { sales: Number(r.sales), bills: Number(r.bills) }]));
    if (period === 'today') {
      const hours = Array.from({ length: new Date().getHours() + 1 }, (_, h) => String(h).padStart(2, '0'));
      return { unit: 'hour', points: hours.map((h) => ({ key: h, salesMinor: m.get(h)?.sales ?? 0, bills: m.get(h)?.bills ?? 0 })) };
    }
    const days: string[] = [];
    for (let d = new Date(from); d <= new Date(); d = new Date(d.getTime() + 86_400_000)) days.push(d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
    return { unit: 'day', points: [...new Set(days)].map((k) => ({ key: k, salesMinor: m.get(k)?.sales ?? 0, bills: m.get(k)?.bills ?? 0 })) };
  },
  async top_products(req, period) {
    const { from } = periodRange(period);
    const rows = await rawQuery<{ id: string | null; name: string; qty: bigint; amount: bigint }>(Prisma.sql`
      SELECT l."productId" AS id, min(l.name) AS name, sum(l."qtyMilli")::bigint AS qty, sum(l."totalMinor")::bigint AS amount
      FROM sales_invoice_lines l JOIN sales_invoices i ON i."organizationId" = l."organizationId" AND i.id = l."invoiceId"
      WHERE l."organizationId" = ${orgId()}::uuid AND ${salesWhere(req, from, true)}
      GROUP BY l."productId" ORDER BY amount DESC LIMIT 8`);
    return { items: rows.map((r) => ({ id: r.id, name: r.name, qty: Number(r.qty), amount: Number(r.amount) })) };
  },
  async payment_mix(req, period) {
    const { from } = periodRange(period);
    const rows = await rawQuery<{ id: string; amount: bigint }>(Prisma.sql`
      SELECT p.method::text AS id, sum(p."amountMinor")::bigint AS amount
      FROM sales_invoice_payments p JOIN sales_invoices i ON i."organizationId" = p."organizationId" AND i.id = p."invoiceId"
      WHERE p."organizationId" = ${orgId()}::uuid AND ${salesWhere(req, from, true)}
      GROUP BY p.method ORDER BY amount DESC`);
    return { items: rows.map((r) => ({ id: r.id, amount: Number(r.amount) })) };
  },
  async low_stock() {
    const prods = await db().product.findMany({ where: { status: 'active', reorderLevelMilli: { gt: 0 } }, select: { id: true, name: true, reorderLevelMilli: true, unit: true } });
    const bal = prods.length ? await db().stockBalance.groupBy({ by: ['productId'], where: { productId: { in: prods.map((p) => p.id) } }, _sum: { qtyMilli: true } }) : [];
    const m = new Map(bal.map((b) => [b.productId, Number(b._sum.qtyMilli ?? 0)]));
    const designs = await designIds(orgId());
    const low = prods.filter((p) => m.get(p.id) || !designs.has(p.id)).map((p) => ({ id: p.id, name: p.name, unit: p.unit, qtyMilli: m.get(p.id) ?? 0, reorderLevelMilli: p.reorderLevelMilli ?? 0 })).filter((p) => p.qtyMilli <= p.reorderLevelMilli).sort((a, b) => a.qtyMilli - b.qtyMilli);
    return { count: low.length, items: low.slice(0, 10) };
  },
  async receivables() {
    const where = { balanceMinor: { gt: 0 } };
    const [top, sum] = await Promise.all([
      db().customer.findMany({ where, select: { id: true, name: true, balanceMinor: true, creditLimitMinor: true, phone: true }, orderBy: { balanceMinor: 'desc' }, take: 8 }),
      db().customer.aggregate({ where, _sum: { balanceMinor: true }, _count: { _all: true } }),
    ]);
    return { totalMinor: Number(sum._sum.balanceMinor ?? 0), count: sum._count._all, items: top };
  },
  async payables(req) {
    const where = { ...scope(req), kind: 'receipt' as const, balanceMinor: { gt: 0 } };
    const before = { ...scope(req), kind: 'bill' as const, undoneAt: null, supplierId: { not: null }, balanceMinor: { gt: 0 } };
    const late = { dueDate: { lt: new Date() } };
    const [all, overdue, old, oldOverdue, top] = await Promise.all([
      db().purchaseReceipt.aggregate({ where, _sum: { balanceMinor: true } }),
      db().purchaseReceipt.aggregate({ where: { ...where, ...late }, _sum: { balanceMinor: true } }),
      db().openingBill.aggregate({ where: before, _sum: { balanceMinor: true } }),
      db().openingBill.aggregate({ where: { ...before, ...late }, _sum: { balanceMinor: true } }),
      db().supplier.findMany({ where: { balanceMinor: { gt: 0 } }, select: { id: true, name: true, balanceMinor: true }, orderBy: { balanceMinor: 'desc' }, take: 6 }),
    ]);
    const sum = (...parts: (typeof all | typeof old)[]) => parts.reduce((a, p) => a + Number(p._sum.balanceMinor ?? 0), 0);
    return { totalMinor: sum(all, old), overdueMinor: sum(overdue, oldOverdue), items: top };
  },
  async pending_approvals(req) {
    const where: Prisma.WorkflowTaskWhereInput = { kind: 'approval', status: 'pending', ...mineFilter(req) };
    const [count, items] = await Promise.all([
      db().workflowTask.count({ where }),
      db().workflowTask.findMany({ where, select: { id: true, entityLabel: true, workflowName: true, createdAt: true, requestedByName: true, escalatedAt: true }, orderBy: { createdAt: 'asc' }, take: 6 }),
    ]);
    return { count, items };
  },
  async expenses(req, period) {
    const { from } = periodRange(period);
    const rows = await db().expense.groupBy({ by: ['accountId'], where: { ...(scope(req) as Prisma.ExpenseWhereInput), status: 'posted', date: { gte: from } }, _sum: { amountMinor: true }, _count: { _all: true } });
    const accounts = new Map((await db().account.findMany({ where: { id: { in: rows.map((r) => r.accountId) } }, select: { id: true, name: true } })).map((a) => [a.id, a.name]));
    const items = rows.map((r) => ({ name: accounts.get(r.accountId) ?? 'Other', amount: Number(r._sum.amountMinor ?? 0), n: r._count._all })).sort((a, b) => b.amount - a.amount);
    return { totalMinor: items.reduce((a, r) => a + r.amount, 0), items: items.slice(0, 8) };
  },
  async recent_activity() {
    const items = await db().auditLog.findMany({ select: { id: true, actorName: true, action: true, summary: true, at: true }, orderBy: { at: 'desc' }, take: 8 });
    return { items };
  },
};

customizationRouter.get('/widgets/:type', requirePermission('core.dashboard.configure'), async (req: Request, res: Response) => {
  const type = String(req.params.type) as WidgetType;
  if (!(type in WIDGET_CATALOG) || type === 'business_pulse') throw notFound('Widget');
  const w = WIDGET_CATALOG[type];
  const d = evaluate(req.auth!, w.permission);
  if (!d.allowed) throw forbidden(`You cannot see "${w.label}"`, { permission: w.permission });
  const period = (typeof req.query.period === 'string' && req.query.period in PERIODS ? req.query.period : 'today') as Period;
  res.json({ type, period, data: await WIDGET_DATA[type](req, period) });
});
