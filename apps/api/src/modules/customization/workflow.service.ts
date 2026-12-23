/**
 * Workflow engine: trigger → condition → actions, driven by a small in-process event bus.
 *
 * Domain services raise events once their transaction has committed (`afterCommit`, see hooks.ts).
 * Matching workflows are read from validated configuration; conditions are evaluated by the shared pure
 * evaluator (no eval, no customer code or SQL); actions are a fixed set (approval, notification,
 * assignment, escalation).
 *
 * "Require approval" really blocks: the record's own approval step refuses while a workflow
 * approval is pending (`heldBy`), and the decision drives the record (a purchase order becomes
 * approved when every workflow approval on it is granted, and goes back to draft on rejection).
 */
import type { Request } from 'express';
import { evaluateCondition, renderMessage, TRIGGERS, type Recipient, type TriggerKey, type WorkflowConfig } from '@godevsflow/shared/customization';
import { hasGrant } from '@godevsflow/shared/permissions';
import { db, inTransaction, type Prisma } from '../../db/client';
import type { WorkflowTask } from '../../generated/prisma/client';
import { afterCommit } from '../../lib/after-commit';
import { audit } from '../../lib/audit';
import { recordUsage } from '../../lib/entitlements';
import { AppError, notFound } from '../../lib/errors';
import { isUuid } from '../../lib/list';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { activeConfigs } from './config.service';
import { tellWebhooks } from '../integrations/webhooks.service';
import { deliver, logger, notifyByRules, recipientNames } from './notify.service';

export interface Actor {
  userId?: string;
  userName?: string;
}

export interface DomainEvent {
  type: TriggerKey;
  entity: string;
  entityId: string;
  /** Human label, e.g. "PO/MAIN/26-27/00012 · ₹62,400". */
  label: string;
  link?: string;
  branchId?: string | null;
  payload: Record<string, unknown>;
}

type Wf = { key: string; version: number; data: WorkflowConfig };
type Who = { kind: 'role' | 'user'; id: string; name?: string | null };

/** A task as the API returns it: assignee and escalation as nested objects (the shape the web app reads). */
export function taskOut(t: WorkflowTask) {
  const { assigneeKind, assigneeId, assigneeName, escalationAfterHours, escalationToKind, escalationToId, escalationToName, ...rest } = t;
  return {
    ...rest,
    assignee: { kind: assigneeKind, id: assigneeId, name: assigneeName },
    escalation: escalationToId ? { afterHours: escalationAfterHours, to: { kind: escalationToKind, id: escalationToId, name: escalationToName } } : null,
  };
}
export type TaskOut = ReturnType<typeof taskOut>;

const json = (v: unknown) => JSON.parse(JSON.stringify(v ?? {})) as Prisma.InputJsonValue;

async function workflowsFor(type: TriggerKey): Promise<Wf[]> {
  return (await activeConfigs<WorkflowConfig>('workflows')).filter((w) => w.data.enabled !== false && w.data.trigger === type);
}

async function nameOf(r: { kind: 'role' | 'user'; id: string }) {
  const id = String(r.id).toLowerCase();
  const doc = !isUuid(id) ? null : r.kind === 'role' ? await db().role.findUnique({ where: { id }, select: { name: true } }) : await db().user.findUnique({ where: { id }, select: { name: true } });
  return doc?.name ?? (r.kind === 'role' ? 'Unknown role' : 'Unknown user');
}

async function execute(ev: DomainEvent, wf: Wf, actor: Actor) {
  const done: string[] = [];
  const t = TRIGGERS[ev.type];
  const escalate = wf.data.actions.find((a) => a.type === 'escalate');
  const common = {
    workflowKey: wf.key, workflowName: wf.data.name, workflowVersion: wf.version, trigger: ev.type,
    entity: ev.entity, entityId: ev.entityId, entityLabel: ev.label, link: ev.link, summary: `${t.label}: ${ev.label}`, payload: json(ev.payload), branchId: ev.branchId ?? null,
    requestedBy: actor.userId ?? null, requestedByName: actor.userName,
  };
  for (const a of wf.data.actions) {
    if (a.type === 'require_approval') {
      const exists = await db().workflowTask.findFirst({ where: { kind: 'approval', entity: ev.entity, entityId: ev.entityId, workflowKey: wf.key, status: 'pending' }, select: { id: true } });
      if (exists) continue;
      const approverName = await nameOf(a.approver);
      const escalation = escalate
        ? { escalationAfterHours: escalate.afterHours, escalationToKind: escalate.to.kind, escalationToId: escalate.to.id.toLowerCase(), escalationToName: await nameOf(escalate.to), escalateAt: new Date(Date.now() + escalate.afterHours * 3_600_000) }
        : {};
      const task = await db().workflowTask.create({
        data: { ...common, kind: 'approval', note: a.note, assigneeKind: a.approver.kind, assigneeId: a.approver.id.toLowerCase(), assigneeName: approverName, ...escalation },
      });
      const msg = { event: 'approval.requested', title: `Approval needed: ${ev.label}`, body: `${wf.data.name}${a.note ? ` — ${a.note}` : ''}. Requested by ${actor.userName ?? 'system'}.`, link: '/app/approvals' };
      await deliver([a.approver], msg, ['in_app'], { exceptUserId: actor.userId });
      await notifyByRules(msg);
      done.push(`approval:${task.id}`);
    } else if (a.type === 'notify') {
      await deliver(a.to, { event: ev.type, title: renderMessage(a.message, ev.payload, ev.type), body: `${t.label}: ${ev.label}`, link: ev.link }, a.channels);
      done.push('notify');
    } else if (a.type === 'assign') {
      const name = await nameOf(a.to);
      const task = await db().workflowTask.create({ data: { ...common, kind: 'task', note: a.note, assigneeKind: 'user', assigneeId: a.to.id.toLowerCase(), assigneeName: name } });
      const msg = { event: 'task.assigned', title: `Assigned to you: ${ev.label}`, body: `${wf.data.name}${a.note ? ` — ${a.note}` : ''}`, link: '/app/approvals?box=tasks' };
      await deliver([a.to], msg);
      await notifyByRules(msg);
      done.push(`task:${task.id}`);
    }
  }
  const ran = await db().workflowRun.create({ data: { workflowKey: wf.key, workflowVersion: wf.version, trigger: ev.type, entity: ev.entity, entityId: ev.entityId, entityLabel: ev.label, matched: true, actions: done } });
  await recordUsage('automation.runs', ran.id);
  return done;
}

async function run(ev: DomainEvent, actor: Actor, only?: (w: Wf) => boolean) {
  const wfs = (await workflowsFor(ev.type)).filter((w) => !only || only(w));
  const fired: string[] = [];
  for (const wf of wfs) {
    if (!evaluateCondition(wf.data.condition ?? null, ev.payload)) continue;
    await execute(ev, wf, actor);
    fired.push(wf.key);
  }
  return fired;
}

/**
 * Publishes a domain event: runs matching workflows and the org's notification rules.
 * Never throws — a misbehaving configuration must not break billing or purchasing.
 */
export async function emitEvent(req: Request, ev: DomainEvent) {
  return emitEventAs({ userId: req.auth?.userId, userName: req.auth?.userName }, ev);
}

/** `emitEvent` for callers that have the acting user but no request (post-commit callbacks of domain services). */
export async function emitEventAs(actor: Actor, ev: DomainEvent) {
  await tellWebhooks(ev);
  try {
    const fired = await run(ev, actor);
    await notifyByRules({ event: ev.type, title: `${TRIGGERS[ev.type].label}: ${ev.label}`, link: ev.link }, { exceptUserId: actor.userId });
    return fired;
  } catch (err) {
    logger.error({ err, event: ev.type }, 'workflow evaluation failed');
    return [];
  }
}

export async function pendingApprovals(entity: string, entityId: string) {
  const rows = await db().workflowTask.findMany({ where: { kind: 'approval', entity, entityId, status: 'pending' }, orderBy: { createdAt: 'asc' } });
  return rows.map(taskOut);
}

export function heldError(tasks: { assignee?: { name?: string | null } | null; workflowName?: string | null }[], justSent = false) {
  const who = [...new Set(tasks.map((t) => t.assignee?.name).filter(Boolean))].join(', ');
  return new AppError('INVALID_STATE', justSent ? `Sent for workflow approval to ${who}. It can be approved once they agree.` : `Waiting for workflow approval from ${who}`, {
    reason: 'WORKFLOW_APPROVAL_PENDING', approvals: tasks.map((t) => ({ workflow: t.workflowName, approver: t.assignee?.name })),
  });
}

/**
 * Called by a record's own approval step. Returns the approvals holding it (creating them when an
 * applicable approval workflow has not run yet, e.g. a draft approved directly). Empty = clear.
 */
export async function holdFor(req: Request, ev: DomainEvent): Promise<{ held: TaskOut[]; justSent: boolean }> {
  const pending = await pendingApprovals(ev.entity, ev.entityId);
  if (pending.length) return { held: pending, justSent: false };
  const approved = new Set((await db().workflowTask.findMany({ where: { kind: 'approval', entity: ev.entity, entityId: ev.entityId, status: 'approved' }, select: { workflowKey: true } })).map((t) => t.workflowKey));
  await run(ev, { userId: req.auth?.userId, userName: req.auth?.userName }, (w) => w.data.actions.some((a) => a.type === 'require_approval') && !approved.has(w.key));
  const now = await pendingApprovals(ev.entity, ev.entityId);
  return { held: now, justSent: now.length > 0 };
}

/** A record changed after submission: its pending/old approvals no longer apply. */
export async function supersede(entity: string, entityId: string, statuses: ('pending' | 'approved' | 'rejected')[] = ['pending']) {
  await db().workflowTask.updateMany({ where: { kind: 'approval', entity, entityId, status: { in: statuses } }, data: { status: 'superseded', decidedAt: new Date() } });
}

// ------------------------------------------------------------------ decisions

/**
 * What a decision does to the record it holds. Called inside the decision's transaction: a handler that
 * throws rolls the decision back. Returns a short outcome shown to the approver.
 */
export interface EntityHandler {
  cleared?: (req: Request, entityId: string) => Promise<string | void>;
  rejected?: (req: Request, entityId: string, comment?: string) => Promise<string | void>;
}

const HANDLERS = new Map<string, EntityHandler>();

/** Lets the module that owns a record type react to workflow decisions on it (e.g. HR for leave requests). */
export function registerApprovalHandler(entity: string, handler: EntityHandler) {
  HANDLERS.set(entity, handler);
}

registerApprovalHandler('purchaseOrder', {
  async cleared(req, id) {
    const [po] = await db().purchaseOrder.updateManyAndReturn({ where: { id, status: { in: ['draft', 'pending_approval'] } }, data: { status: 'approved', approvedBy: req.auth!.userId, approvedAt: new Date() }, select: { number: true } });
    if (po) {
      await audit(req, { action: 'purchase_order.approved', entity: 'purchaseOrder', entityId: id, summary: `Purchase order ${po.number} approved through workflow` });
      return `Purchase order ${po.number} is now approved`;
    }
  },
  async rejected(req, id, comment) {
    const [po] = await db().purchaseOrder.updateManyAndReturn({ where: { id, status: 'pending_approval' }, data: { status: 'draft' }, select: { number: true } });
    if (po) {
      await audit(req, { action: 'purchase_order.rejected', entity: 'purchaseOrder', entityId: id, summary: `Purchase order ${po.number} sent back by workflow${comment ? `: ${comment}` : ''}` });
      return `Purchase order ${po.number} went back to draft`;
    }
  },
});

/** Notifies (in-app) every active role holding `permission`, e.g. HR about a leave request that cleared its workflow. */
export async function notifyRolesWith(permission: string, msg: { event: string; title: string; body?: string; link?: string }, opts: { exceptUserId?: string } = {}) {
  const roles = await db().role.findMany({ where: { archivedAt: null }, select: { id: true, permissions: { select: { permission: true } } } });
  const holders = roles.filter((r) => hasGrant(r.permissions.map((p) => p.permission), permission));
  return deliver(holders.map((r) => ({ kind: 'role' as const, id: r.id })), msg, ['in_app'], opts);
}

type Assignable = Pick<WorkflowTask, 'assigneeKind' | 'assigneeId' | 'escalatedAt' | 'escalationToKind' | 'escalationToId'>;

export function canDecide(auth: NonNullable<Request['auth']>, t: Assignable) {
  if (auth.grants.includes('*')) return true;
  const matches = (kind: string | null, id: string | null) => Boolean(id) && (kind === 'user' ? id === auth.userId : auth.roleIds.includes(id!));
  return matches(t.assigneeKind, t.assigneeId) || (Boolean(t.escalatedAt) && matches(t.escalationToKind, t.escalationToId));
}

export async function decide(req: Request, id: string, decision: 'approve' | 'reject', comment?: string) {
  const t = await db().workflowTask.findUnique({ where: { id } });
  if (!t || t.kind !== 'approval') throw notFound('Approval');
  if (t.status !== 'pending') throw new AppError('INVALID_STATE', `This approval is already ${t.status}`);
  if (!canDecide(req.auth!, t)) throw new AppError('FORBIDDEN', `This approval is assigned to ${t.assigneeName ?? 'someone else'}`);
  if (t.requestedBy && t.requestedBy === req.auth!.userId && !req.auth!.grants.includes('*')) throw new AppError('FORBIDDEN', 'You cannot approve your own request');
  if (decision === 'reject' && !comment?.trim()) throw new AppError('VALIDATION_FAILED', 'Say why you are rejecting', { fields: { comment: 'Required when rejecting' } });
  const status = decision === 'approve' ? 'approved' : 'rejected';
  return inTransaction(async (tx) => {
    const [updated] = await tx.workflowTask.updateManyAndReturn({ where: { id, status: 'pending' }, data: { status, decidedBy: req.auth!.userId, decidedByName: req.auth!.userName, decidedAt: new Date(), comment: comment?.trim() } });
    if (!updated) throw new AppError('CONFLICT', 'Someone decided this approval just now');
    await audit(req, { action: `approval.${status}`, entity: 'workflowTask', entityId: id, branchId: t.branchId, summary: `${t.workflowName}: ${t.entityLabel} ${status}${comment ? ` — ${comment}` : ''}`, changes: { workflow: t.workflowKey, version: t.workflowVersion, entity: t.entity, entityId: t.entityId } });
    const handler = HANDLERS.get(t.entity);
    let outcome: string | void = undefined;
    if (status === 'rejected') {
      await supersede(t.entity, t.entityId);
      outcome = await handler?.rejected?.(req, t.entityId, comment);
    } else if (!(await tx.workflowTask.findFirst({ where: { kind: 'approval', entity: t.entity, entityId: t.entityId, status: 'pending' }, select: { id: true } }))) {
      outcome = await handler?.cleared?.(req, t.entityId);
    }
    const msg = { event: 'approval.decided', title: `${t.entityLabel} ${status} by ${req.auth!.userName}`, body: [comment, outcome].filter(Boolean).join(' · ') || undefined, link: t.link ?? '/app/approvals' };
    // Told only once the decision (and what it did to the record) is durable.
    afterCommit(async () => {
      if (t.requestedBy) await deliver([{ kind: 'user', id: t.requestedBy }], msg, ['in_app'], { exceptUserId: req.auth!.userId });
      await notifyByRules(msg, { exceptUserId: req.auth!.userId });
    });
    return { task: taskOut(updated), outcome: outcome ?? null };
  });
}

export async function completeTask(req: Request, id: string, comment?: string) {
  const t = await db().workflowTask.findUnique({ where: { id } });
  if (!t || t.kind !== 'task') throw notFound('Task');
  if (t.status !== 'pending') throw new AppError('INVALID_STATE', 'This task is already done');
  if (!canDecide(req.auth!, t)) throw new AppError('FORBIDDEN', `This task is assigned to ${t.assigneeName ?? 'someone else'}`);
  const [updated] = await db().workflowTask.updateManyAndReturn({ where: { id, status: 'pending' }, data: { status: 'done', decidedBy: req.auth!.userId, decidedByName: req.auth!.userName, decidedAt: new Date(), comment } });
  if (!updated) throw new AppError('CONFLICT', 'Someone completed this task just now');
  await audit(req, { action: 'workflow_task.done', entity: 'workflowTask', entityId: id, summary: `${t.workflowName}: ${t.entityLabel} marked done` });
  return taskOut(updated);
}

// ------------------------------------------------------------------ escalations

/**
 * Escalates approvals still pending past their deadline: the escalation recipient becomes an
 * eligible approver and is notified. Runs across tenants; each tenant is processed in its own context.
 */
export async function runEscalations(now = new Date()) {
  const due = await withoutTenant('workflow escalation scan (reads ids only, then re-enters each tenant)', () =>
    db().workflowTask.findMany({ where: { status: 'pending', kind: 'approval', escalateAt: { lte: now }, escalatedAt: null }, select: { id: true, organizationId: true }, take: 500 }),
  );
  const byOrg = new Map<string, string[]>();
  for (const t of due) byOrg.set(t.organizationId, [...(byOrg.get(t.organizationId) ?? []), t.id]);
  let escalated = 0;
  for (const [organizationId, ids] of byOrg) {
    await runWithTenant({ organizationId }, async () => {
      for (const id of ids) {
        const t = await inTransaction(async (tx) => {
          const [row] = await tx.workflowTask.updateManyAndReturn({ where: { id, status: 'pending', escalatedAt: null }, data: { escalatedAt: now } });
          if (!row?.escalationToId || !row.escalationToKind) return null;
          await tx.auditLog.create({ data: { actorType: 'system', actorName: 'Workflow engine', action: 'approval.escalated', entity: 'workflowTask', entityId: row.id, branchId: row.branchId, summary: `${row.workflowName}: ${row.entityLabel} escalated to ${row.escalationToName ?? 'escalation contact'} after ${row.escalationAfterHours ?? 0} h` } });
          return row;
        });
        if (!t?.escalationToId || !t.escalationToKind) continue;
        escalated++;
        const hours = t.escalationAfterHours ?? 0;
        const msg = { event: 'approval.escalated', title: `Escalated to you: ${t.entityLabel}`, body: `${t.workflowName}: waiting on ${t.assigneeName ?? 'the approver'} for more than ${hours} hour${hours === 1 ? '' : 's'}.`, link: '/app/approvals' };
        await deliver([{ kind: t.escalationToKind, id: t.escalationToId }], msg);
        await notifyByRules(msg);
      }
    });
  }
  return escalated;
}

// Escalations run on the job scheduler (`workflow.escalations`, every 5 minutes): see modules/jobs/schedules.ts.

export type { Recipient, Who };
export { recipientNames };
