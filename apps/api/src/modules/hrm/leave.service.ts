/** Leave decisions shared by HR's own approve step and the workflow engine. */
import type { Request } from 'express';
import { evaluate } from '@godevsflow/shared/permissions';
import { db, inTransaction } from '../../db/client';
import { audit } from '../../lib/audit';
import { AppError } from '../../lib/errors';
import { notifyRolesWith, registerApprovalHandler } from '../customization/workflow.service';
import { day, leaveOut, orgId } from './hr-out';

type HrLeaveType = 'casual' | 'sick' | 'earned' | 'unpaid' | 'comp_off';
/** A leave request as the API returns it (from/to as YYYY-MM-DD). */
export type Leave = { id: string; employeeId: string; employeeName?: string | null; type: string; from: string; to: string; halfDay?: boolean | null; daysMilli?: number | null; status: string };

/**
 * Approves a pending leave request in one transaction: deducts the balance (paid leave), marks the
 * request approved and marks attendance day by day. Throws INVALID_STATE when the balance is short and
 * CONFLICT when the request moved on (nothing is changed then).
 */
export async function applyLeaveApproval(l: Leave, by: { userName?: string }, note?: string) {
  const type = l.type as HrLeaveType;
  const days = l.daysMilli ?? 0;
  return inTransaction(async (tx) => {
    if (type !== 'unpaid') {
      const r = await tx.employeeLeaveBalance.updateMany({ where: { employeeId: l.employeeId, leaveType: type, balanceMilli: { gte: days } }, data: { balanceMilli: { decrement: days } } });
      if (r.count !== 1) throw new AppError('INVALID_STATE', `${l.employeeName} does not have enough ${l.type} leave. Approve it as unpaid instead.`);
    }
    const u = await tx.leaveRequest.updateMany({ where: { id: l.id, status: 'pending' }, data: { status: 'approved', decidedBy: by.userName, decidedAt: new Date(), decisionNote: note } });
    if (u.count !== 1) throw new AppError('CONFLICT', 'This leave request changed; reload');
    for (const date of leaveDates(l)) {
      const mark = { status: l.halfDay ? ('half_day' as const) : ('leave' as const), note: `${l.type} leave${l.type === 'unpaid' ? ' (unpaid)' : ''}`, markedBy: by.userName };
      await tx.attendance.upsert({ where: { organizationId_employeeId_date: { organizationId: orgId(), employeeId: l.employeeId, date: day(date) } }, update: mark, create: { employeeId: l.employeeId, date: day(date), ...mark } });
    }
    return leaveOut(await tx.leaveRequest.findUniqueOrThrow({ where: { id: l.id } }));
  });
}

/** Puts back the balance an approved paid leave took (cancellation). */
export async function restoreLeaveBalance(l: Pick<Leave, 'employeeId' | 'type' | 'daysMilli'>) {
  if (l.type === 'unpaid') return;
  const type = l.type as HrLeaveType;
  const days = l.daysMilli ?? 0;
  await db().employeeLeaveBalance.upsert({
    where: { employeeId_leaveType: { employeeId: l.employeeId, leaveType: type } },
    update: { balanceMilli: { increment: days } },
    create: { employeeId: l.employeeId, leaveType: type, balanceMilli: days },
  });
}

export function leaveDates(l: { from: string; to: string }) {
  const days: string[] = [];
  for (let d = new Date(`${l.from}T12:00:00`); d <= new Date(`${l.to}T12:00:00`); d = new Date(d.getTime() + 86_400_000)) days.push(d.toISOString().slice(0, 10));
  return days;
}

/** A leave request with the employee's department and branch, as workflow events and holds expect. */
export async function leaveForEvents<T extends { employeeId: string }>(l: T) {
  const e = await db().employee.findUnique({ where: { id: l.employeeId }, select: { department: true, branchId: true } });
  return { ...l, department: e?.department ?? null, branchId: e?.branchId ?? null };
}

/** Notifies every role that can approve leave (HR) about a request that cleared its workflow. */
async function notifyHr(req: Request, l: { employeeName?: string | null; type: string; from: string; to: string }, body: string) {
  await notifyRolesWith('hrm.leave.approve', { event: 'leave.workflow_cleared', title: `Leave ready to approve: ${l.employeeName ?? 'Employee'} (${l.type}, ${l.from} to ${l.to})`, body, link: '/app/leave' }, { exceptUserId: req.auth!.userId });
}

registerApprovalHandler('leaveRequest', {
  /**
   * Every workflow approval on a leave request has cleared. If the approver also holds HR's own
   * `hrm.leave.approve`, the leave is approved now (balance, status, attendance) exactly as HR's
   * Approve button would. Otherwise the request stays pending for HR, who are notified that it has
   * cleared the workflow and can be approved; a short balance is also left to HR.
   */
  async cleared(req, id) {
    const row = await db().leaveRequest.findFirst({ where: { id, status: 'pending' } });
    if (!row) return;
    const l = leaveOut(row);
    if (evaluate(req.auth!, 'hrm.leave.approve').allowed) {
      // Checked before anything is written: this runs inside the decision's transaction.
      const bal = l.type === 'unpaid' ? null : await db().employeeLeaveBalance.findUnique({ where: { employeeId_leaveType: { employeeId: l.employeeId, leaveType: l.type } } });
      if (l.type !== 'unpaid' && (bal?.balanceMilli ?? 0) < l.daysMilli) {
        const msg = `${l.employeeName} does not have enough ${l.type} leave. Approve it as unpaid instead.`;
        await notifyHr(req, l, `Workflow approval cleared, but the leave could not be applied: ${msg}`);
        return `Sent to HR: ${msg}`;
      }
      await applyLeaveApproval(l, { userName: req.auth!.userName }, 'Approved through workflow');
      await audit(req, { action: 'leave.approved', entity: 'leaveRequest', entityId: id, summary: `${l.employeeName}'s ${l.type} leave approved through workflow` });
      return 'Leave approved';
    }
    await notifyHr(req, l, 'All workflow approvals are done. Approve it under Leave.');
    return 'Workflow approval done; HR has been asked to approve the leave';
  },
  async rejected(req, id, comment) {
    const u = await db().leaveRequest.updateMany({ where: { id, status: 'pending' }, data: { status: 'rejected', decidedBy: req.auth!.userName, decidedAt: new Date(), decisionNote: comment } });
    if (u.count === 1) {
      const l = await db().leaveRequest.findUniqueOrThrow({ where: { id }, select: { employeeName: true, type: true } });
      await audit(req, { action: 'leave.rejected', entity: 'leaveRequest', entityId: id, summary: `${l.employeeName}'s ${l.type} leave rejected through workflow` });
      return 'Leave request rejected';
    }
  },
});
