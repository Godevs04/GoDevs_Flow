import type { Request } from 'express';
import { db } from '../db/client';
import type { Prisma } from '../generated/prisma/client';

/** Client IP as recorded in audit logs; IPv4-mapped IPv6 (`::ffff:1.2.3.4`) is stored as plain IPv4. */
export const clientIp = (req: { ip?: string }) => req.ip?.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '');

export interface AuditEntry {
  action: string;
  entity?: string;
  entityId?: string;
  summary?: string;
  changes?: unknown;
  branchId?: string | null;
}

const json = (v: unknown) => (v === undefined ? undefined : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));

/** Writes a tenant audit event (in the open transaction, if any); must be called inside the tenant context. */
export async function audit(req: Request, entry: AuditEntry) {
  const actor = req.auth;
  await db().auditLog.create({
    data: {
      actorType: actor ? 'user' : 'system',
      actorId: actor?.userId,
      actorName: actor?.userName,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      branchId: entry.branchId ?? undefined,
      summary: entry.summary,
      changes: json(entry.changes),
      ip: clientIp(req),
      requestId: req.id as string | undefined,
    },
  });
}

export async function platformAudit(req: Request, entry: AuditEntry & { organizationId?: string }) {
  await db().platformAuditLog.create({
    data: {
      actorId: req.platform?.userId,
      actorName: req.platform?.name,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      organizationId: entry.organizationId,
      summary: entry.summary,
      changes: json(entry.changes),
      ip: clientIp(req),
      requestId: req.id as string | undefined,
    },
  });
}

/** Shallow diff of the fields that changed, for audit `changes`. Never include secrets. */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>, fields: string[]) {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const f of fields) {
    const a = JSON.stringify(before[f] ?? null);
    const b = JSON.stringify(after[f] ?? null);
    if (a !== b) out[f] = { from: before[f] ?? null, to: after[f] ?? null };
  }
  return out;
}
