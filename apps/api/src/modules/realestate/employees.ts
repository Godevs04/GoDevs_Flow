/**
 * Employee lookups for the education (faculty) and real-estate (salespeople) packs.
 *
 * The Employee table belongs to the HR module (prisma/schema/hr.prisma), which is converted separately.
 * Until it is in the schema, these lookups find nobody (lists are empty; an employee id given in input is
 * refused as unknown). Once hr.prisma lands, replace `delegate()` with `db().employee`.
 */
import { db } from '../../db/client';

export interface EmployeeRow {
  id: string;
  name: string;
  designation?: string | null;
  status?: string | null;
  commissionRate?: number | null;
  isCommissionEarner?: boolean | null;
}

interface EmployeeDelegate {
  findMany(args: { where: Record<string, unknown>; select?: Record<string, boolean>; orderBy?: Record<string, 'asc' | 'desc'> }): Promise<EmployeeRow[]>;
}

function delegate(): EmployeeDelegate | undefined {
  return (db() as unknown as { employee?: EmployeeDelegate }).employee;
}

/** Employees by id (only those found). */
export async function employeesByIds(ids: string[], select: Record<string, boolean> = { id: true, name: true }) {
  const d = delegate();
  if (!d || !ids.length) return [];
  return d.findMany({ where: { id: { in: ids } }, select: { ...select, id: true } });
}

export async function employeeById(id: string, select?: Record<string, boolean>) {
  return (await employeesByIds([id], select))[0] ?? null;
}

/** Active employees for pickers, by name. */
export async function activeEmployees() {
  const d = delegate();
  if (!d) return [];
  return d.findMany({ where: { status: 'active' }, select: { id: true, name: true, designation: true }, orderBy: { name: 'asc' } });
}
