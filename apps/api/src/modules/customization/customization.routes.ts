import { Router, type Request, type Response } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { MODULE_CATALOG } from '@godevsflow/shared/modules';
import { evaluate } from '@godevsflow/shared/permissions';
import {
  CHANNELS, CONFIG_KINDS, CUSTOM_ENTITY_KEYS, CUSTOM_FIELD_ENTITIES, dashboardConfigSchema, DEFAULT_DASHBOARD, eventLabel, FIELD_TYPES, FORM_FIELD_TYPES, NOTIFICATION_EVENTS,
  PATTERN_PRESETS, PERIODS, TRIGGERS, UNHIDEABLE_PATHS, validateFormSubmission, WIDGET_CATALOG, type ConfigKind, type CustomEntity, type DashboardConfig,
  type FormConfig, type NavigationConfig, type Period, type WidgetType,
} from '@godevsflow/shared/customization';
import { audit } from '../../lib/audit';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { branchScope, page } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { optStr } from '../../lib/z';
import { requireAnyPermission, requirePermission } from '../../middleware/auth';
import { AuditLog, Role, User } from '../../models';
import { Account, Customer, Expense, Product, PurchaseReceipt, SalesInvoice, StockBalance, Supplier } from '../../models/business';
import { CustomConfig, CustomConfigVersion, FormSubmission, Notification, UserDashboard, WorkflowRun, WorkflowTask } from '../../models/customization';
import { archiveConfig, getConfig, history, KIND_LABEL, rollbackConfig, saveConfig } from './config.service';
import { customFieldDefs } from './custom-fields';
import { channelStatus, notifyByRules } from './notify.service';
import { canDecide, completeTask, decide } from './workflow.service';

export const customizationRouter = Router();

const kindParam = (req: Request): ConfigKind => {
  const k = String(req.params.kind);
  if (!(CONFIG_KINDS as readonly string[]).includes(k)) throw notFound('Configuration type');
  return k as ConfigKind;
};

/** Every nav item of the organisation's active modules (what navigation customisation may hide or reorder). */
function navCatalog(req: Request) {
  return MODULE_CATALOG.filter((m) => req.auth!.activeModules.includes(m.id)).flatMap((m) => m.nav.map((n) => ({ ...n, moduleId: m.id, locked: UNHIDEABLE_PATHS.includes(n.path) })));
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
    Role.find({ archivedAt: null }, { name: 1, key: 1 }).sort({ name: 1 }).lean(),
    User.find({ status: 'active' }, { name: 1, email: 1 }).sort({ name: 1 }).lean(),
  ]);
  res.json({
    entities: CUSTOM_ENTITY_KEYS.map((k) => ({ key: k, label: CUSTOM_FIELD_ENTITIES[k].label })),
    fieldTypes: FIELD_TYPES, formFieldTypes: FORM_FIELD_TYPES,
    patterns: Object.entries(PATTERN_PRESETS).map(([key, p]) => ({ key, label: p.label })),
    triggers: Object.entries(TRIGGERS).map(([key, t]) => ({ key, ...t, active: req.auth!.activeModules.includes(t.module) })),
    widgets: Object.entries(WIDGET_CATALOG).map(([key, w]) => ({ key, ...w })),
    periods: PERIODS,
    // `configured`: whether the server has a provider for the channel (jobs & delivery package)
    channels: Object.fromEntries(Object.entries(CHANNELS).map(([k, c]) => [k, { ...c, configured: channelStatus()[k as keyof typeof CHANNELS] }])),
    events: NOTIFICATION_EVENTS.map((e) => ({ key: e, label: eventLabel(e) })),
    navigation: navCatalog(req),
    roles: roles.map((r) => ({ _id: r._id, name: r.name, key: r.key })),
    users: users.map((u) => ({ _id: u._id, name: u.name, email: u.email })),
  });
});

// ------------------------------------------------------------------ versioned configuration

customizationRouter.get('/customization/:kind', requirePermission('core.customization.view'), async (req, res) => {
  const kind = kindParam(req);
  const items = await CustomConfig.find({ kind }).sort({ status: 1, updatedAt: -1 }).lean();
  res.json({ items: items.map((c) => ({ key: c.key, version: c.version, status: c.status, updatedAt: (c as { updatedAt?: Date }).updatedAt, updatedByName: c.updatedByName, summary: summaryOf(kind, c.key, c.data), data: c.data })) });
});

customizationRouter.get('/customization/:kind/:key', requirePermission('core.customization.view'), async (req, res) => {
  const kind = kindParam(req);
  const c = await CustomConfig.findOne({ kind, key: String(req.params.key) }).lean();
  if (!c) throw notFound(KIND_LABEL[kind]);
  res.json({ key: c.key, version: c.version, status: c.status, data: c.data, updatedAt: (c as { updatedAt?: Date }).updatedAt, updatedByName: c.updatedByName });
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
  if (kind === 'dashboard' && key.startsWith('role-') && !(await Role.exists({ _id: key.slice(5) }))) throw notFound('Role');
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
      if ((o.kind === 'role' || o.kind === 'user') && typeof o.id === 'string' && /^[a-f\d]{24}$/i.test(o.id)) found.push({ kind: o.kind, id: o.id });
      else Object.values(o).forEach(walk);
    }
  };
  walk(data);
  const roles = found.filter((r) => r.kind === 'role').map((r) => r.id);
  const users = found.filter((r) => r.kind === 'user').map((r) => r.id);
  const [nr, nu] = await Promise.all([Role.countDocuments({ _id: { $in: roles } }), User.countDocuments({ _id: { $in: users } })]);
  if (nr !== new Set(roles).size || nu !== new Set(users).size) throw new AppError('VALIDATION_FAILED', 'A chosen role or person does not exist in this organisation', { fields: { recipients: 'Unknown role or user' } });
}

customizationRouter.get('/customization/:kind/:key/versions', requirePermission('core.customization.view'), async (req, res) => {
  const kind = kindParam(req);
  const items = await history(kind, String(req.params.key));
  res.json({ items: items.map((v) => ({ version: v.version, action: v.action, fromVersion: v.fromVersion, note: v.note, createdAt: (v as { createdAt?: Date }).createdAt, createdByName: v.createdByName, data: v.data, summary: summaryOf(kind, v.key, v.data ?? {}) })) });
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
  const c = await CustomConfig.findOne({ kind, key: String(req.params.key) }).lean();
  if (!c) throw notFound(KIND_LABEL[kind]);
  if (c.status !== 'archived') throw new AppError('INVALID_STATE', 'Not archived');
  const out = await saveConfig(req, kind, c.key, c.data, { action: 'restore' });
  res.json({ key: out.key, version: out.version, status: out.status, data: out.data });
});

customizationRouter.get('/customization/workflows/:key/runs', requirePermission('core.customization.view'), async (req, res) => {
  const items = await WorkflowRun.find({ workflowKey: String(req.params.key) }).sort({ createdAt: -1 }).limit(30).lean();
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
  const forms = await CustomConfig.find({ kind: 'forms', status: 'active' }).sort({ updatedAt: -1 }).lean();
  const counts = await FormSubmission.aggregate<{ _id: string; n: number; last: Date }>([{ $group: { _id: '$formKey', n: { $sum: 1 }, last: { $max: '$createdAt' } } }]);
  const m = new Map(counts.map((c) => [c._id, c]));
  res.json({
    items: forms.filter((f) => (f.data as FormConfig).active !== false).map((f) => {
      const d = f.data as FormConfig;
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
  const body = parse(z.object({ values: z.record(z.string(), z.unknown()), branchId: z.string().regex(/^[a-f\d]{24}$/i).optional() }), req.body);
  const { values, errors } = validateFormSubmission(c.data, body.values);
  if (Object.keys(errors).length) throw new AppError('VALIDATION_FAILED', 'Some answers need attention', { fields: Object.fromEntries(Object.entries(errors).map(([k, v]) => [`values.${k}`, v])) });
  if (body.branchId && !req.auth!.branchAccess.all && !req.auth!.branchAccess.branchIds.includes(body.branchId)) throw forbidden('You do not have access to this branch');
  const sub = await inTransaction(async (session) => {
    const number = await nextNumber(session, 'FRM', { scope: key.slice(0, 12).toUpperCase(), plain: false, pad: 4 });
    const [s] = await FormSubmission.create([{ formKey: key, formVersion: c.version, number, values, branchId: body.branchId, submittedBy: req.auth!.userId, submittedByName: req.auth!.userName }], { session });
    return s!;
  });
  await audit(req, { action: 'form.submitted', entity: 'formSubmission', entityId: sub._id, summary: `${c.data.name} ${sub.number} submitted` });
  await notifyByRules({ event: 'form.submitted', title: `${c.data.name}: ${sub.number}`, body: `Submitted by ${req.auth!.userName}`, link: `/app/forms/${key}` }, { exceptUserId: req.auth!.userId });
  res.status(201).json(sub);
});

customizationRouter.get('/forms/:key/submissions', requirePermission('core.form.view'), async (req, res) => {
  const key = String(req.params.key);
  const { limit, skip, page: p } = page(req);
  const filter = { formKey: key, ...branchScopeOptional(req) };
  const [items, total] = await Promise.all([FormSubmission.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(), FormSubmission.countDocuments(filter)]);
  res.json({ items, total, page: p, limit });
});

/** Submissions without a branch are visible to everyone with form access; branch ones follow branch access. */
function branchScopeOptional(req: Request) {
  const a = req.auth!.branchAccess;
  if (a.all) return {};
  return { $or: [{ branchId: null }, { branchId: { $in: a.branchIds.map((id) => new Types.ObjectId(id)) } }] };
}

function csvCell(v: unknown) {
  let s = v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 16).replace('T', ' ') : Array.isArray(v) ? v.join('; ') : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

customizationRouter.get('/forms/:key/submissions/export', requirePermission('core.form.export'), async (req, res) => {
  const key = String(req.params.key);
  const c = await getConfig<FormConfig>('forms', key);
  if (!c) throw notFound('Form');
  const rows = await FormSubmission.find({ formKey: key, ...branchScopeOptional(req) }).sort({ createdAt: 1 }).limit(20_000).lean();
  const fields = c.data.fields;
  const header = ['Number', 'Submitted at', 'Submitted by', 'Form version', ...fields.map((f) => f.label)];
  const lines = rows.map((r) => [r.number, (r as { createdAt?: Date }).createdAt, r.submittedByName, r.formVersion, ...fields.map((f) => (r.values as Record<string, unknown>)?.[f.key])].map(csvCell).join(','));
  await audit(req, { action: 'form.exported', entity: 'form', entityId: undefined, summary: `${c.data.name}: ${rows.length} submission(s) exported` });
  res.setHeader('content-type', 'text/csv; charset=utf-8');
  res.setHeader('content-disposition', `attachment; filename="${key}-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(`\ufeff${[header.map(csvCell).join(','), ...lines].join('\r\n')}`);
});

// ------------------------------------------------------------------ approvals inbox

function mineFilter(req: Request) {
  const a = req.auth!;
  if (a.grants.includes('*')) return {};
  const ids = [a.userId, ...a.roleIds];
  return { $or: [{ 'assignee.id': { $in: ids } }, { escalatedAt: { $ne: null }, 'escalation.to.id': { $in: ids } }] };
}

customizationRouter.get('/approvals', requirePermission('core.approval.view'), async (req, res) => {
  const box = typeof req.query.box === 'string' ? req.query.box : 'mine';
  const { limit, skip, page: p } = page(req, 100);
  let filter: Record<string, unknown>;
  if (box === 'mine') filter = { kind: 'approval', status: 'pending', ...mineFilter(req) };
  else if (box === 'tasks') filter = { kind: 'task', ...(req.query.status === 'done' ? { status: 'done' } : { status: 'pending' }), ...mineFilter(req) };
  else if (box === 'requested') filter = { requestedBy: req.auth!.userId };
  else if (box === 'decided') filter = { kind: 'approval', status: { $in: ['approved', 'rejected'] }, ...(req.auth!.grants.includes('*') || evaluate(req.auth!, 'core.customization.view').allowed ? {} : { decidedBy: req.auth!.userId }) };
  else if (box === 'all') {
    if (!evaluate(req.auth!, 'core.customization.view').allowed) throw forbidden('Only customisation admins can see every approval', { permission: 'core.customization.view' });
    filter = {};
  } else throw notFound('Inbox');
  const [items, total, mine, tasks] = await Promise.all([
    WorkflowTask.find(filter).sort({ status: 1, createdAt: -1 }).skip(skip).limit(limit).lean(),
    WorkflowTask.countDocuments(filter),
    WorkflowTask.countDocuments({ kind: 'approval', status: 'pending', ...mineFilter(req) }),
    WorkflowTask.countDocuments({ kind: 'task', status: 'pending', ...mineFilter(req) }),
  ]);
  const owner = req.auth!.grants.includes('*');
  res.json({ items: items.map((t) => ({ ...t, canDecide: t.status === 'pending' && canDecide(req.auth!, t) && (owner || t.kind === 'task' || String(t.requestedBy ?? '') !== String(req.auth!.userId)) })), total, page: p, limit, counts: { mine, tasks } });
});

customizationRouter.get('/approvals/:id', requirePermission('core.approval.view'), async (req, res) => {
  // Same visibility as the inboxes: assigned to you (or escalated to you), requested or decided by you, or a customisation admin.
  const a = req.auth!;
  const admin = a.grants.includes('*') || evaluate(a, 'core.customization.view').allowed;
  const t = await WorkflowTask.findOne({
    _id: idParam(req, 'id', 'Approval'),
    ...(admin ? {} : { $or: [...(mineFilter(req).$or ?? []), { requestedBy: a.userId }, { decidedBy: a.userId }] }),
  }).lean();
  if (!t) throw notFound('Approval');
  res.json(t);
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
  const filter: Record<string, unknown> = { userId: req.auth!.userId };
  if (req.query.unread === 'true') filter.readAt = null;
  const [items, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).limit(Math.min(Number(req.query.limit) || 30, 100)).lean(),
    Notification.countDocuments({ userId: req.auth!.userId, readAt: null }),
  ]);
  res.json({ items, unread });
});

customizationRouter.post('/notifications/read-all', requirePermission('core.notification.view'), async (req, res) => {
  const r = await Notification.updateMany({ userId: req.auth!.userId, readAt: null }, { $set: { readAt: new Date() } });
  res.json({ updated: r.modifiedCount });
});

customizationRouter.post('/notifications/:id/read', requirePermission('core.notification.view'), async (req, res) => {
  const n = await Notification.findOneAndUpdate({ _id: idParam(req, 'id', 'Notification'), userId: req.auth!.userId }, { $set: { readAt: new Date() } }, { returnDocument: 'after' }).lean();
  if (!n) throw notFound('Notification');
  res.json(n);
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
  const mine = await UserDashboard.findOne({ userId: req.auth!.userId }).lean();
  const role = await roleDefault(req);
  const source = mine ? 'user' : role ? (role.roleId ? 'role' : 'org') : 'default';
  const layout = (mine?.data as DashboardConfig | undefined) ?? role?.data ?? DEFAULT_DASHBOARD;
  res.json({ source, version: mine?.version ?? 0, layout: visibleWidgets(req, layout), hiddenCount: layout.widgets.length - visibleWidgets(req, layout).widgets.length });
});

customizationRouter.put('/dashboard-layout', requirePermission('core.dashboard.configure'), async (req, res) => {
  const data = parse(dashboardConfigSchema, req.body?.layout);
  const denied = data.widgets.filter((w) => !evaluate(req.auth!, WIDGET_CATALOG[w.type].permission).allowed);
  if (denied.length) throw forbidden(`You cannot add "${WIDGET_CATALOG[denied[0]!.type].label}"`, { permission: WIDGET_CATALOG[denied[0]!.type].permission });
  const doc = await UserDashboard.findOneAndUpdate({ userId: req.auth!.userId }, { $set: { data }, $inc: { version: 1 } }, { upsert: true, returnDocument: 'after' }).lean();
  await audit(req, { action: 'dashboard.saved', entity: 'userDashboard', entityId: doc!._id, summary: `Home dashboard saved with ${data.widgets.length} widget(s)` });
  res.json({ source: 'user', version: doc!.version, layout: data });
});

customizationRouter.delete('/dashboard-layout', requirePermission('core.dashboard.configure'), async (req, res) => {
  const r = await UserDashboard.deleteOne({ userId: req.auth!.userId });
  if (r.deletedCount) await audit(req, { action: 'dashboard.reset', entity: 'userDashboard', summary: 'Home dashboard reset to the default layout' });
  res.status(204).end();
});

// ------------------------------------------------------------------ widget data (real records only)

function periodRange(period: Period) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const from = period === 'today' ? today : period === '7d' ? new Date(today.getTime() - 6 * 86_400_000) : period === '30d' ? new Date(today.getTime() - 29 * 86_400_000) : new Date(now.getFullYear(), now.getMonth(), 1);
  return { from, to: now };
}
const signedTotal = { $cond: [{ $eq: ['$kind', 'credit_note'] }, { $multiply: ['$totalMinor', -1] }, '$totalMinor'] };

const WIDGET_DATA: Record<Exclude<WidgetType, 'business_pulse'>, (req: Request, period: Period) => Promise<unknown>> = {
  async sales_summary(req, period) {
    const { from } = periodRange(period);
    const [r] = await SalesInvoice.aggregate([{ $match: { ...branchScope(req), status: { $ne: 'void' }, date: { $gte: from } } }, { $group: { _id: null, sales: { $sum: signedTotal }, bills: { $sum: { $cond: [{ $eq: ['$kind', 'invoice'] }, 1, 0] } }, due: { $sum: { $cond: [{ $eq: ['$kind', 'invoice'] }, '$balanceMinor', 0] } } } }]);
    return { salesMinor: r?.sales ?? 0, bills: r?.bills ?? 0, avgMinor: r?.bills ? Math.round(r.sales / r.bills) : 0, onCreditMinor: r?.due ?? 0 };
  },
  async sales_trend(req, period) {
    const { from } = periodRange(period);
    const fmt = period === 'today' ? '%H' : '%Y-%m-%d';
    const rows = await SalesInvoice.aggregate([{ $match: { ...branchScope(req), status: { $ne: 'void' }, date: { $gte: from } } }, { $group: { _id: { $dateToString: { format: fmt, date: '$date', timezone: 'Asia/Kolkata' } }, sales: { $sum: signedTotal }, bills: { $sum: { $cond: [{ $eq: ['$kind', 'invoice'] }, 1, 0] } } } }, { $sort: { _id: 1 } }]);
    const m = new Map(rows.map((r) => [r._id as string, r]));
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
    const items = await SalesInvoice.aggregate([{ $match: { ...branchScope(req), status: { $ne: 'void' }, kind: 'invoice', date: { $gte: from } } }, { $unwind: '$lines' }, { $group: { _id: '$lines.productId', name: { $first: '$lines.name' }, qty: { $sum: '$lines.qtyMilli' }, amount: { $sum: '$lines.totalMinor' } } }, { $sort: { amount: -1 } }, { $limit: 8 }]);
    return { items };
  },
  async payment_mix(req, period) {
    const { from } = periodRange(period);
    const items = await SalesInvoice.aggregate([{ $match: { ...branchScope(req), status: { $ne: 'void' }, kind: 'invoice', date: { $gte: from } } }, { $unwind: '$payments' }, { $group: { _id: '$payments.method', amount: { $sum: '$payments.amountMinor' } } }, { $sort: { amount: -1 } }]);
    return { items };
  },
  async low_stock() {
    const prods = await Product.find({ status: 'active', reorderLevelMilli: { $gt: 0 } }, { name: 1, reorderLevelMilli: 1, unit: 1 }).lean();
    const bal = await StockBalance.aggregate<{ _id: Types.ObjectId; q: number }>([{ $match: { productId: { $in: prods.map((p) => p._id) } } }, { $group: { _id: '$productId', q: { $sum: '$qtyMilli' } } }]);
    const m = new Map(bal.map((b) => [String(b._id), b.q]));
    const low = prods.map((p) => ({ _id: p._id, name: p.name, unit: p.unit, qtyMilli: m.get(String(p._id)) ?? 0, reorderLevelMilli: p.reorderLevelMilli ?? 0 })).filter((p) => p.qtyMilli <= p.reorderLevelMilli).sort((a, b) => a.qtyMilli - b.qtyMilli);
    return { count: low.length, items: low.slice(0, 10) };
  },
  async receivables() {
    const [top, sum] = await Promise.all([
      Customer.find({ balanceMinor: { $gt: 0 } }, { name: 1, balanceMinor: 1, creditLimitMinor: 1, phone: 1 }).sort({ balanceMinor: -1 }).limit(8).lean(),
      Customer.aggregate([{ $match: { balanceMinor: { $gt: 0 } } }, { $group: { _id: null, total: { $sum: '$balanceMinor' }, n: { $sum: 1 } } }]),
    ]);
    return { totalMinor: sum[0]?.total ?? 0, count: sum[0]?.n ?? 0, items: top };
  },
  async payables(req) {
    const now = new Date();
    const [sum, top] = await Promise.all([
      PurchaseReceipt.aggregate([{ $match: { ...branchScope(req), kind: 'receipt', balanceMinor: { $gt: 0 } } }, { $group: { _id: null, total: { $sum: '$balanceMinor' }, overdue: { $sum: { $cond: [{ $lt: ['$dueDate', now] }, '$balanceMinor', 0] } } } }]),
      Supplier.find({ balanceMinor: { $gt: 0 } }, { name: 1, balanceMinor: 1 }).sort({ balanceMinor: -1 }).limit(6).lean(),
    ]);
    return { totalMinor: sum[0]?.total ?? 0, overdueMinor: sum[0]?.overdue ?? 0, items: top };
  },
  async pending_approvals(req) {
    const filter = { kind: 'approval', status: 'pending', ...mineFilter(req) };
    const [count, items] = await Promise.all([WorkflowTask.countDocuments(filter), WorkflowTask.find(filter, { entityLabel: 1, workflowName: 1, createdAt: 1, requestedByName: 1, escalatedAt: 1 }).sort({ createdAt: 1 }).limit(6).lean()]);
    return { count, items };
  },
  async expenses(req, period) {
    const { from } = periodRange(period);
    const rows = await Expense.aggregate<{ _id: Types.ObjectId; amount: number; n: number }>([{ $match: { ...branchScope(req), status: 'posted', date: { $gte: from } } }, { $group: { _id: '$accountId', amount: { $sum: '$amountMinor' }, n: { $sum: 1 } } }, { $sort: { amount: -1 } }]);
    const accounts = new Map((await Account.find({ _id: { $in: rows.map((r) => r._id) } }, { name: 1 }).lean()).map((a) => [String(a._id), a.name]));
    return { totalMinor: rows.reduce((a, r) => a + r.amount, 0), items: rows.slice(0, 8).map((r) => ({ name: accounts.get(String(r._id)) ?? 'Other', amount: r.amount, n: r.n })) };
  },
  async recent_activity() {
    const items = await AuditLog.find({}, { actorName: 1, action: 1, summary: 1, at: 1 }).sort({ at: -1 }).limit(8).lean();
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

// Keep `CustomConfigVersion` referenced for model registration in this router's import graph.
void CustomConfigVersion;
