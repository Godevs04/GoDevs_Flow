/** Helpers shared by reimbursements, performance reviews and exits. */
import type { Request } from 'express';
import { evaluate } from '@godevsflow/shared/permissions';
import { db, Prisma, rawQuery } from '../../db/client';
import { DEFAULT_ACCOUNTS } from '../accounting/ledger.service';
import { orgId } from './hr-out';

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
  return db().employee.findFirst({
    where: { userId: req.auth!.userId, status: { not: 'exited' } },
    select: { id: true, name: true, code: true, branchId: true, designation: true, department: true, status: true, userId: true },
  });
}

/** Branch limits for people who see other employees' records: own branches plus records with no branch. */
export function branchFilter(req: Request): { OR?: ({ branchId: null } | { branchId: { in: string[] } })[] } {
  const a = req.auth!.branchAccess;
  if (a.all) return {};
  return { OR: [{ branchId: null }, { branchId: { in: [...a.branchIds] } }] };
}

export function branchAllowed(req: Request, branchId: string | null | undefined) {
  const a = req.auth!.branchAccess;
  return a.all || !branchId || a.branchIds.includes(branchId);
}

export const idemKey = (req: Request) => req.get('idempotency-key')?.slice(0, 80) || undefined;

export const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Today in India as YYYY-MM-DD. */
export const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export const rupees = (minor: number) => `₹${(minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Bills attached to records through the Documents module (stored_documents, not deleted), per record id.
 * Raw SQL so HR does not depend on the Documents module's Prisma model.
 */
export async function attachedCount(entityType: string, ids: string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rows = await rawQuery<{ entityId: string; n: number }>(Prisma.sql`
    SELECT "entityId"::text AS "entityId", count(*)::int AS n FROM stored_documents
    WHERE "organizationId" = ${orgId()}::uuid AND "entityType" = ${entityType} AND "entityId"::text = ANY(${ids}::text[]) AND "deletedAt" IS NULL
    GROUP BY "entityId"`);
  return new Map(rows.map((r) => [r.entityId, r.n]));
}
