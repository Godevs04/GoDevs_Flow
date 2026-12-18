import type { Request } from 'express';
import type { ClientSession, Types } from 'mongoose';
import { AuditLog, PlatformAuditLog } from '../models';

/** Client IP as recorded in audit logs; IPv4-mapped IPv6 (`::ffff:1.2.3.4`) is stored as plain IPv4. */
export const clientIp = (req: { ip?: string }) => req.ip?.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '');

export interface AuditEntry {
  action: string;
  entity?: string;
  entityId?: string | Types.ObjectId;
  summary?: string;
  changes?: unknown;
  branchId?: Types.ObjectId;
}

/** Writes a tenant audit event; must be called inside the tenant context. */
export async function audit(req: Request, entry: AuditEntry, session?: ClientSession) {
  const actor = req.auth;
  await AuditLog.create(
    [
      {
        actorType: actor ? 'user' : 'system',
        actorId: actor?.userId,
        actorName: actor?.userName,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId?.toString(),
        branchId: entry.branchId,
        summary: entry.summary,
        changes: entry.changes,
        ip: clientIp(req),
        requestId: req.id as string | undefined,
      },
    ],
    { session },
  );
}

export async function platformAudit(req: Request, entry: AuditEntry & { organizationId?: Types.ObjectId }, session?: ClientSession) {
  await PlatformAuditLog.create(
    [
      {
        actorId: req.platform?.userId,
        actorName: req.platform?.name,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId?.toString(),
        organizationId: entry.organizationId,
        summary: entry.summary,
        changes: entry.changes,
        ip: clientIp(req),
        requestId: req.id as string | undefined,
      },
    ],
    { session },
  );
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
