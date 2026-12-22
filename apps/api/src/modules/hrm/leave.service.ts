/** Leave decisions shared by HR's own approve step and the workflow engine. */
import { db, inTransaction } from '../../db/client';
import { AppError } from '../../lib/errors';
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
