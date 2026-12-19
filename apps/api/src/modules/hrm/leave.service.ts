/** Leave decisions shared by HR's own approve step and the workflow engine. */
import { Types } from 'mongoose';
import { AppError } from '../../lib/errors';
import { Attendance, Employee, LeaveRequest } from '../../models/industry';

type Leave = { _id: Types.ObjectId; employeeId?: unknown; employeeName?: string | null; type: string; from: string; to: string; halfDay?: boolean | null; daysMilli?: number | null; status: string };

/**
 * Approves a pending leave request: deducts the balance (paid leave), marks the request approved and
 * marks attendance day by day. Throws INVALID_STATE when the balance is short or the request moved on.
 */
export async function applyLeaveApproval(l: Leave, by: { userName?: string }, note?: string) {
  const employeeId = new Types.ObjectId(String(l.employeeId));
  if (l.type !== 'unpaid') {
    const r = await Employee.updateOne({ _id: employeeId, [`leaveBalance.${l.type}`]: { $gte: l.daysMilli } }, { $inc: { [`leaveBalance.${l.type}`]: -(l.daysMilli ?? 0) } });
    if (r.modifiedCount !== 1) throw new AppError('INVALID_STATE', `${l.employeeName} does not have enough ${l.type} leave. Approve it as unpaid instead.`);
  }
  const out = await LeaveRequest.findOneAndUpdate({ _id: l._id, status: 'pending' }, { $set: { status: 'approved', decidedBy: by.userName, decidedAt: new Date(), decisionNote: note } }, { returnDocument: 'after' }).lean();
  if (!out) {
    if (l.type !== 'unpaid') await Employee.updateOne({ _id: employeeId }, { $inc: { [`leaveBalance.${l.type}`]: l.daysMilli ?? 0 } });
    throw new AppError('CONFLICT', 'This leave request changed; reload');
  }
  for (const date of leaveDates(l)) await Attendance.updateOne({ employeeId, date }, { $set: { status: l.halfDay ? 'half_day' : 'leave', note: `${l.type} leave${l.type === 'unpaid' ? ' (unpaid)' : ''}`, markedBy: by.userName } }, { upsert: true });
  return out;
}

export function leaveDates(l: { from: string; to: string }) {
  const days: string[] = [];
  for (let d = new Date(`${l.from}T12:00:00`); d <= new Date(`${l.to}T12:00:00`); d = new Date(d.getTime() + 86_400_000)) days.push(d.toISOString().slice(0, 10));
  return days;
}
