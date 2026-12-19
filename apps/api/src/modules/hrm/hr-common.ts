/** Helpers shared by reimbursements, performance reviews and exits. */
import type { Request } from 'express';
import { Types } from 'mongoose';
import { evaluate } from '@godevsflow/shared/permissions';
import { DEFAULT_ACCOUNTS } from '../accounting/ledger.service';
import { Employee } from '../../models/industry';

/** Accounts used by reimbursements and settlements; added to every chart of accounts on first posting. */
const HR_ACCOUNTS: typeof DEFAULT_ACCOUNTS = [
  { code: '6030', name: 'Staff expense reimbursements', type: 'expense' },
  { code: '6040', name: 'Leave encashment', type: 'expense', subtype: 'payroll' },
  { code: '6050', name: 'Gratuity', type: 'expense', subtype: 'payroll' },
];
for (const a of HR_ACCOUNTS) if (!DEFAULT_ACCOUNTS.some((x) => x.code === a.code)) DEFAULT_ACCOUNTS.push(a);

export const can = (req: Request, permission: string) => evaluate(req.auth!, permission).allowed;

/** The employee record linked to the signed-in user, if any (exited employees are not linked any more). */
export async function myEmployee(req: Request) {
  return Employee.findOne({ userId: req.auth!.userId, status: { $ne: 'exited' } }, { name: 1, code: 1, branchId: 1, designation: 1, department: 1, status: 1, userId: 1 }).lean();
}

/** Branch limits for people who see other employees' records: own branches plus records with no branch. */
export function branchFilter(req: Request): Record<string, unknown> {
  const a = req.auth!.branchAccess;
  if (a.all) return {};
  return { $or: [{ branchId: null }, { branchId: { $in: a.branchIds.map((b) => new Types.ObjectId(b)) } }] };
}

export function branchAllowed(req: Request, branchId: unknown) {
  const a = req.auth!.branchAccess;
  return a.all || !branchId || a.branchIds.includes(String(branchId));
}

export const idemKey = (req: Request) => req.get('idempotency-key')?.slice(0, 80) || undefined;

export const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Today in India as YYYY-MM-DD. */
export const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export const rupees = (minor: number) => `₹${(minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
