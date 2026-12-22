/**
 * Employee lookups for the education (faculty) and real-estate (salespeople) packs. The Employee table
 * belongs to the HR module (prisma/schema/hr.prisma).
 */
import { db } from '../../db/client';

const BASIC = { id: true, name: true, designation: true, commissionRate: true, isCommissionEarner: true } as const;

/** Employees by id (only those found). */
export async function employeesByIds(ids: string[]) {
  if (!ids.length) return [];
  return db().employee.findMany({ where: { id: { in: ids } }, select: BASIC });
}

export async function employeeById(id: string) {
  return db().employee.findFirst({ where: { id }, select: BASIC });
}

/** Active employees for pickers, by name. */
export async function activeEmployees() {
  return db().employee.findMany({ where: { status: 'active' }, select: { id: true, name: true, designation: true }, orderBy: { name: 'asc' } });
}
