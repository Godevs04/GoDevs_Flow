/**
 * Workflow engine: trigger → condition → actions, driven by a small in-process event bus.
 *
 * Domain routes call `emitEvent` after their transaction commits. Matching workflows are read
 * from validated configuration; conditions are evaluated by the shared pure evaluator (no eval);
 * actions are a fixed set (approval, notification, assignment, escalation).
 *
 * "Require approval" really blocks: the record's own approval step refuses while a workflow
 * approval is pending (`heldBy`), and the decision drives the record (a purchase order becomes
 * approved when every workflow approval on it is granted, and goes back to draft on rejection).
 */
import type { Request } from 'express';
import { Types } from 'mongoose';
import { evaluateCondition, renderMessage, TRIGGERS, type Recipient, type TriggerKey, type WorkflowConfig } from '@godevsflow/shared/customization';
import { evaluate, hasGrant } from '@godevsflow/shared/permissions';
import { audit } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { AuditLog, Role, User } from '../../models';
import { PurchaseOrder } from '../../models/business';
import { WorkflowRun, WorkflowTask } from '../../models/customization';
import { LeaveRequest } from '../../models/industry';
import { applyLeaveApproval } from '../hrm/leave.service';
import { activeConfigs } from './config.service';
import { deliver, logger, notifyByRules, recipientNames } from './notify.service';

export interface Actor {
  userId?: Types.ObjectId;
  userName?: string;
}

export interface DomainEvent {
  type: TriggerKey;
  entity: string;
  entityId: Types.ObjectId;
  /** Human label, e.g. "PO/MAIN/26-27/00012 · ₹62,400". */
  label: string;
  link?: string;
  branchId?: Types.ObjectId | null;
  payload: Record<string, unknown>;
}

type Wf = { key: string; version: number; data: WorkflowConfig };

async function workflowsFor(type: TriggerKey): Promise<Wf[]> {
  return (await activeConfigs<WorkflowConfig>('workflows')).filter((w) => w.data.enabled !== false && w.data.trigger === type);
}

async function nameOf(r: { kind: 'role' | 'user'; id: string }) {
  const doc = r.kind === 'role' ? await Role.findById(r.id, { name: 1 }).lean() : await User.findById(r.id, { name: 1 }).lean();
  return doc?.name ?? (r.kind === 'role' ? 'Unknown role' : 'Unknown user');
}

async function execute(ev: DomainEvent, wf: Wf, actor: Actor) {
  const done: string[] = [];
  const t = TRIGGERS[ev.type];
  const escalate = wf.data.actions.find((a) => a.type === 'escalate');
  for (const a of wf.data.actions) {
    if (a.type === 'require_approval') {
      const exists = await WorkflowTask.exists({ kind: 'approval', entity: ev.entity, entityId: ev.entityId, workflowKey: wf.key, status: 'pending' });
      if (exists) continue;
      const approverName = await nameOf(a.approver);
      const escalation = escalate ? { afterHours: escalate.afterHours, to: { ...escalate.to, id: new Types.ObjectId(escalate.to.id), name: await nameOf(escalate.to) } } : undefined;
      const [task] = await WorkflowTask.create([{
        kind: 'approval', workflowKey: wf.key, workflowName: wf.data.name, workflowVersion: wf.version, trigger: ev.type,
        entity: ev.entity, entityId: ev.entityId, entityLabel: ev.label, link: ev.link, summary: `${t.label}: ${ev.label}`, note: a.note, payload: ev.payload, branchId: ev.branchId ?? undefined,
        assignee: { kind: a.approver.kind, id: new Types.ObjectId(a.approver.id), name: approverName },
        escalation, escalateAt: escalation ? new Date(Date.now() + escalation.afterHours * 3_600_000) : undefined,
        requestedBy: actor.userId, requestedByName: actor.userName,
      }]);
      const msg = { event: 'approval.requested', title: `Approval needed: ${ev.label}`, body: `${wf.data.name}${a.note ? ` — ${a.note}` : ''}. Requested by ${actor.userName ?? 'system'}.`, link: '/app/approvals' };
      await deliver([a.approver], msg, ['in_app'], { exceptUserId: actor.userId });
      await notifyByRules(msg);
      done.push(`approval:${task!._id}`);
    } else if (a.type === 'notify') {
      await deliver(a.to, { event: ev.type, title: renderMessage(a.message, ev.payload, ev.type), body: `${t.label}: ${ev.label}`, link: ev.link }, a.channels);
      done.push('notify');
    } else if (a.type === 'assign') {
      const name = await nameOf(a.to);
      const [task] = await WorkflowTask.create([{
        kind: 'task', workflowKey: wf.key, workflowName: wf.data.name, workflowVersion: wf.version, trigger: ev.type,
        entity: ev.entity, entityId: ev.entityId, entityLabel: ev.label, link: ev.link, summary: `${t.label}: ${ev.label}`, note: a.note, payload: ev.payload, branchId: ev.branchId ?? undefined,
        assignee: { kind: 'user', id: new Types.ObjectId(a.to.id), name }, requestedBy: actor.userId, requestedByName: actor.userName,
      }]);
      const msg = { event: 'task.assigned', title: `Assigned to you: ${ev.label}`, body: `${wf.data.name}${a.note ? ` — ${a.note}` : ''}`, link: '/app/approvals?box=tasks' };
      await deliver([a.to], msg);
      await notifyByRules(msg);
      done.push(`task:${task!._id}`);
    }
  }
  await WorkflowRun.create([{ workflowKey: wf.key, workflowVersion: wf.version, trigger: ev.type, entity: ev.entity, entityId: ev.entityId, entityLabel: ev.label, matched: true, actions: done }]);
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
  try {
    const fired = await run(ev, actor);
    await notifyByRules({ event: ev.type, title: `${TRIGGERS[ev.type].label}: ${ev.label}`, link: ev.link }, { exceptUserId: actor.userId });
    return fired;
  } catch (err) {
    logger.error({ err, event: ev.type }, 'workflow evaluation failed');
    return [];
  }
}

export async function pendingApprovals(entity: string, entityId: Types.ObjectId) {
  return WorkflowTask.find({ kind: 'approval', entity, entityId, status: 'pending' }).lean();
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
export async function holdFor(req: Request, ev: DomainEvent): Promise<{ held: Awaited<ReturnType<typeof pendingApprovals>>; justSent: boolean }> {
  const pending = await pendingApprovals(ev.entity, ev.entityId);
  if (pending.length) return { held: pending, justSent: false };
  const approved = new Set((await WorkflowTask.find({ kind: 'approval', entity: ev.entity, entityId: ev.entityId, status: 'approved' }, { workflowKey: 1 }).lean()).map((t) => t.workflowKey));
  await run(ev, { userId: req.auth?.userId, userName: req.auth?.userName }, (w) => w.data.actions.some((a) => a.type === 'require_approval') && !approved.has(w.key));
  const now = await pendingApprovals(ev.entity, ev.entityId);
  return { held: now, justSent: now.length > 0 };
}

/** A record changed after submission: its pending/old approvals no longer apply. */
export async function supersede(entity: string, entityId: Types.ObjectId, statuses: string[] = ['pending']) {
  await WorkflowTask.updateMany({ kind: 'approval', entity, entityId, status: { $in: statuses } }, { $set: { status: 'superseded', decidedAt: new Date() } });
}

// ------------------------------------------------------------------ decisions

interface EntityHandler {
  cleared?: (req: Request, entityId: Types.ObjectId) => Promise<string | void>;
  rejected?: (req: Request, entityId: Types.ObjectId, comment?: string) => Promise<string | void>;
}

const HANDLERS: Record<string, EntityHandler> = {
  purchaseOrder: {
    async cleared(req, id) {
      const po = await PurchaseOrder.findOneAndUpdate({ _id: id, status: { $in: ['draft', 'pending_approval'] } }, { $set: { status: 'approved', approvedBy: req.auth!.userId, approvedAt: new Date() } }, { returnDocument: 'after' }).lean();
      if (po) {
        await audit(req, { action: 'purchase_order.approved', entity: 'purchaseOrder', entityId: id, summary: `Purchase order ${po.number} approved through workflow` });
        return `Purchase order ${po.number} is now approved`;
      }
    },
    async rejected(req, id, comment) {
      const po = await PurchaseOrder.findOneAndUpdate({ _id: id, status: 'pending_approval' }, { $set: { status: 'draft' } }, { returnDocument: 'after' }).lean();
      if (po) {
        await audit(req, { action: 'purchase_order.rejected', entity: 'purchaseOrder', entityId: id, summary: `Purchase order ${po.number} sent back by workflow${comment ? `: ${comment}` : ''}` });
        return `Purchase order ${po.number} went back to draft`;
      }
    },
  },
  leaveRequest: {
    /**
     * Every workflow approval on a leave request has cleared. If the approver also holds HR's own
     * `hrm.leave.approve`, the leave is approved now (balance, status, attendance) exactly as HR's
     * Approve button would. Otherwise the request stays pending for HR, who are notified that it has
     * cleared the workflow and can be approved; a short balance is also left to HR.
     */
    async cleared(req, id) {
      const l = await LeaveRequest.findOne({ _id: id, status: 'pending' }).lean();
      if (!l) return;
      const hrCan = evaluate(req.auth!, 'hrm.leave.approve').allowed;
      if (hrCan) {
        try {
          await applyLeaveApproval(l, { userName: req.auth!.userName }, 'Approved through workflow');
          await audit(req, { action: 'leave.approved', entity: 'leaveRequest', entityId: id, summary: `${l.employeeName}'s ${l.type} leave approved through workflow` });
          return 'Leave approved';
        } catch (e) {
          if (!(e instanceof AppError)) throw e;
          await notifyHr(req, l, `Workflow approval cleared, but the leave could not be applied: ${e.message}`);
          return `Sent to HR: ${e.message}`;
        }
      }
      await notifyHr(req, l, 'All workflow approvals are done. Approve it under Leave.');
      return 'Workflow approval done; HR has been asked to approve the leave';
    },
    async rejected(req, id, comment) {
      const l = await LeaveRequest.findOneAndUpdate({ _id: id, status: 'pending' }, { $set: { status: 'rejected', decidedBy: req.auth!.userName, decidedAt: new Date(), decisionNote: comment } }, { returnDocument: 'after' }).lean();
      if (l) {
        await audit(req, { action: 'leave.rejected', entity: 'leaveRequest', entityId: id, summary: `${l.employeeName}'s ${l.type} leave rejected through workflow` });
        return 'Leave request rejected';
      }
    },
  },
};

/** Notifies every role that can approve leave (HR) about a request that cleared its workflow. */
async function notifyHr(req: Request, l: { employeeName?: string | null; type: string; from: string; to: string }, body: string) {
  const roles = (await Role.find({ archivedAt: null }, { permissions: 1 }).lean()).filter((r) => hasGrant(r.permissions ?? [], 'hrm.leave.approve'));
  await deliver(roles.map((r) => ({ kind: 'role' as const, id: r._id })), { event: 'leave.workflow_cleared', title: `Leave ready to approve: ${l.employeeName ?? 'Employee'} (${l.type}, ${l.from} to ${l.to})`, body, link: '/app/leave' }, ['in_app'], { exceptUserId: req.auth!.userId });
}

export function canDecide(auth: NonNullable<Request['auth']>, t: { assignee?: { kind?: string | null; id?: unknown } | null; escalatedAt?: Date | null; escalation?: { to?: { kind?: string | null; id?: unknown } | null } | null }) {
  if (auth.grants.includes('*')) return true;
  const matches = (r?: { kind?: string | null; id?: unknown } | null) =>
    Boolean(r?.id) && (r!.kind === 'user' ? String(r!.id) === String(auth.userId) : auth.roleIds.some((x) => String(x) === String(r!.id)));
  return matches(t.assignee) || (Boolean(t.escalatedAt) && matches(t.escalation?.to));
}

export async function decide(req: Request, id: Types.ObjectId, decision: 'approve' | 'reject', comment?: string) {
  const t = await WorkflowTask.findById(id).lean();
  if (!t || t.kind !== 'approval') throw notFound('Approval');
  if (t.status !== 'pending') throw new AppError('INVALID_STATE', `This approval is already ${t.status}`);
  if (!canDecide(req.auth!, t)) throw new AppError('FORBIDDEN', `This approval is assigned to ${t.assignee?.name ?? 'someone else'}`);
  if (t.requestedBy && String(t.requestedBy) === String(req.auth!.userId) && !req.auth!.grants.includes('*')) throw new AppError('FORBIDDEN', 'You cannot approve your own request');
  if (decision === 'reject' && !comment?.trim()) throw new AppError('VALIDATION_FAILED', 'Say why you are rejecting', { fields: { comment: 'Required when rejecting' } });
  const status = decision === 'approve' ? 'approved' : 'rejected';
  const updated = await WorkflowTask.findOneAndUpdate({ _id: id, status: 'pending' }, { $set: { status, decidedBy: req.auth!.userId, decidedByName: req.auth!.userName, decidedAt: new Date(), comment: comment?.trim() } }, { returnDocument: 'after' }).lean();
  if (!updated) throw new AppError('CONFLICT', 'Someone decided this approval just now');
  await audit(req, { action: `approval.${status}`, entity: 'workflowTask', entityId: id, branchId: (t.branchId as Types.ObjectId) ?? undefined, summary: `${t.workflowName}: ${t.entityLabel} ${status}${comment ? ` — ${comment}` : ''}`, changes: { workflow: t.workflowKey, version: t.workflowVersion, entity: t.entity, entityId: String(t.entityId) } });
  const handler = HANDLERS[t.entity];
  let outcome: string | void = undefined;
  if (status === 'rejected') {
    await supersede(t.entity, t.entityId as Types.ObjectId);
    outcome = await handler?.rejected?.(req, t.entityId as Types.ObjectId, comment);
  } else if (!(await WorkflowTask.exists({ kind: 'approval', entity: t.entity, entityId: t.entityId, status: 'pending' }))) {
    outcome = await handler?.cleared?.(req, t.entityId as Types.ObjectId);
  }
  const msg = { event: 'approval.decided', title: `${t.entityLabel} ${status} by ${req.auth!.userName}`, body: [comment, outcome].filter(Boolean).join(' · ') || undefined, link: t.link ?? '/app/approvals' };
  if (t.requestedBy) await deliver([{ kind: 'user', id: t.requestedBy as Types.ObjectId }], msg, ['in_app'], { exceptUserId: req.auth!.userId });
  await notifyByRules(msg, { exceptUserId: req.auth!.userId });
  return { task: updated, outcome: outcome ?? null };
}

export async function completeTask(req: Request, id: Types.ObjectId, comment?: string) {
  const t = await WorkflowTask.findById(id).lean();
  if (!t || t.kind !== 'task') throw notFound('Task');
  if (t.status !== 'pending') throw new AppError('INVALID_STATE', 'This task is already done');
  if (!canDecide(req.auth!, t)) throw new AppError('FORBIDDEN', `This task is assigned to ${t.assignee?.name ?? 'someone else'}`);
  const updated = await WorkflowTask.findOneAndUpdate({ _id: id, status: 'pending' }, { $set: { status: 'done', decidedBy: req.auth!.userId, decidedByName: req.auth!.userName, decidedAt: new Date(), comment } }, { returnDocument: 'after' }).lean();
  await audit(req, { action: 'workflow_task.done', entity: 'workflowTask', entityId: id, summary: `${t.workflowName}: ${t.entityLabel} marked done` });
  return updated;
}

// ------------------------------------------------------------------ escalations

/**
 * Escalates approvals still pending past their deadline: the escalation recipient becomes an
 * eligible approver and is notified. Runs across tenants; each tenant is processed in its own context.
 */
export async function runEscalations(now = new Date()) {
  const due = await withoutTenant('workflow escalation scan (reads ids only, then re-enters each tenant)', () =>
    WorkflowTask.find({ status: 'pending', kind: 'approval', escalateAt: { $lte: now }, escalatedAt: null }, { organizationId: 1 }).limit(500).lean(),
  );
  const byOrg = new Map<string, Types.ObjectId[]>();
  for (const t of due) byOrg.set(String(t.organizationId), [...(byOrg.get(String(t.organizationId)) ?? []), t._id]);
  let escalated = 0;
  for (const [org, ids] of byOrg) {
    await runWithTenant({ organizationId: new Types.ObjectId(org) }, async () => {
      for (const id of ids) {
        const t = await WorkflowTask.findOneAndUpdate({ _id: id, status: 'pending', escalatedAt: null }, { $set: { escalatedAt: now } }, { returnDocument: 'after' }).lean();
        if (!t?.escalation?.to?.id) continue;
        escalated++;
        const to = { kind: t.escalation.to.kind as 'role' | 'user', id: t.escalation.to.id as Types.ObjectId };
        const hours = t.escalation.afterHours ?? 0;
        const msg = { event: 'approval.escalated', title: `Escalated to you: ${t.entityLabel}`, body: `${t.workflowName}: waiting on ${t.assignee?.name ?? 'the approver'} for more than ${hours} hour${hours === 1 ? '' : 's'}.`, link: '/app/approvals' };
        await deliver([to], msg);
        await notifyByRules(msg);
        await AuditLog.create([{ actorType: 'system', actorName: 'Workflow engine', action: 'approval.escalated', entity: 'workflowTask', entityId: String(t._id), summary: `${t.workflowName}: ${t.entityLabel} escalated to ${t.escalation.to.name ?? 'escalation contact'} after ${hours} h` }]);
      }
    });
  }
  return escalated;
}

let timer: NodeJS.Timeout | null = null;
/** In-process interval worker (no Redis/BullMQ in this deployment). */
export function startWorkflowWorker(everyMs = 5 * 60_000) {
  if (timer) return;
  timer = setInterval(() => void runEscalations().catch((err) => logger.error({ err }, 'escalation run failed')), everyMs);
  timer.unref();
}
export function stopWorkflowWorker() {
  if (timer) clearInterval(timer);
  timer = null;
}

export type { Recipient };
export { recipientNames };
