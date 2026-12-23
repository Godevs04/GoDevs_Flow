import type { Request } from 'express';
import { CONFIG_SCHEMAS, configKeyProblem, type ConfigKind } from '@godevsflow/shared/customization';
import { audit } from '../../lib/audit';
import { noteSignal, planRequired } from '../../lib/entitlements';
import { AppError, notFound } from '../../lib/errors';
import { db, inTransaction, isDuplicateKey, type Prisma } from '../../db/client';
import { parse } from '../../lib/http';

export const KIND_LABEL: Record<ConfigKind, string> = {
  fields: 'Custom fields', forms: 'Form', workflows: 'Workflow', dashboard: 'Dashboard default', navigation: 'Navigation', notifications: 'Notification rules',
};

export function validateConfig(kind: ConfigKind, data: unknown) {
  return parse(CONFIG_SCHEMAS[kind] as never, data) as unknown;
}

export function assertKey(kind: ConfigKind, key: string) {
  const p = configKeyProblem(kind, key);
  if (p) throw new AppError('VALIDATION_FAILED', p, { fields: { key: p } });
}

export async function getConfig<T = unknown>(kind: ConfigKind, key: string): Promise<{ data: T; version: number; status: string } | null> {
  const c = await db().customConfig.findFirst({ where: { kind, key } });
  return c ? { data: c.data as T, version: c.version, status: c.status } : null;
}

export async function activeConfigs<T = unknown>(kind: ConfigKind) {
  const rows = await db().customConfig.findMany({ where: { kind, status: 'active' } });
  return rows.map((r) => ({ key: r.key, version: r.version, data: r.data as T }));
}

/**
 * Saves a new version. `expectedVersion` gives optimistic concurrency: two admins editing the same
 * config cannot silently overwrite each other.
 */
/** Does this workflow, while switched on, make something wait for a person's approval? */
export function needsApproval(data: unknown) {
  const w = data as { enabled?: boolean; actions?: { type?: string }[] } | null;
  return w?.enabled !== false && Boolean(w?.actions?.some((a) => a.type === 'require_approval'));
}

export async function saveConfig(req: Request, kind: ConfigKind, key: string, raw: unknown, opts: { expectedVersion?: number; note?: string; action?: 'save' | 'rollback' | 'restore'; fromVersion?: number } = {}) {
  assertKey(kind, key);
  const data = validateConfig(kind, raw);
  if (kind === 'workflows' && needsApproval(data) && req.auth && !req.auth.entitlements.switches.includes('automation.approvals')) {
    noteSignal(req.auth.userId, 'automation.approvals', 'refused');
    throw planRequired('automation.approvals');
  }
  const json = data as Prisma.InputJsonValue;
  const out = await inTransaction(async (tx) => {
    const existing = await tx.customConfig.findFirst({ where: { kind, key } });
    if (opts.expectedVersion !== undefined && (existing?.version ?? 0) !== opts.expectedVersion) {
      throw new AppError('CONFLICT', `Someone else saved version ${existing?.version ?? 0} meanwhile. Reload to see their changes.`, { currentVersion: existing?.version ?? 0 });
    }
    const version = (existing?.version ?? 0) + 1;
    await tx.customConfigVersion.create({
      data: { kind, key, version, data: json, action: opts.action ?? 'save', fromVersion: opts.fromVersion, note: opts.note, createdBy: req.auth?.userId, createdByName: req.auth?.userName },
    });
    const fields = { version, data: json, status: 'active' as const, updatedBy: req.auth?.userId, updatedByName: req.auth?.userName };
    return existing
      ? tx.customConfig.update({ where: { id: existing.id }, data: fields })
      : tx.customConfig.create({ data: { kind, key, ...fields } });
  }).catch((e: unknown) => {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', 'This configuration was saved by someone else at the same moment. Reload and try again.');
    throw e;
  });
  const what = opts.action === 'rollback' ? `rolled back to v${opts.fromVersion} (now v${out.version})` : opts.action === 'restore' ? `restored (v${out.version})` : `saved as v${out.version}`;
  await audit(req, { action: `customization.${kind}.${opts.action ?? 'saved'}`, entity: 'customConfig', entityId: out.id, summary: `${KIND_LABEL[kind]} "${key}" ${what}${opts.note ? `: ${opts.note}` : ''}`, changes: { kind, key, version: out.version, fromVersion: opts.fromVersion } });
  return out;
}

export async function rollbackConfig(req: Request, kind: ConfigKind, key: string, version: number) {
  const v = await db().customConfigVersion.findFirst({ where: { kind, key, version } });
  if (!v || v.data === undefined || v.data === null) throw notFound('Version');
  return saveConfig(req, kind, key, v.data, { action: 'rollback', fromVersion: version, note: `Rollback to version ${version}` });
}

export async function archiveConfig(req: Request, kind: ConfigKind, key: string) {
  const c = await db().customConfig.findFirst({ where: { kind, key } });
  if (!c) throw notFound(KIND_LABEL[kind]);
  if (c.status === 'archived') throw new AppError('INVALID_STATE', 'Already archived');
  const version = c.version + 1;
  await inTransaction(async (tx) => {
    await tx.customConfigVersion.create({ data: { kind, key, version, data: c.data as Prisma.InputJsonValue, action: 'archive', createdBy: req.auth?.userId, createdByName: req.auth?.userName } });
    await tx.customConfig.update({ where: { id: c.id }, data: { status: 'archived', version } });
  });
  await audit(req, { action: `customization.${kind}.archived`, entity: 'customConfig', entityId: c.id, summary: `${KIND_LABEL[kind]} "${key}" archived (v${version})` });
}

export async function history(kind: ConfigKind, key: string) {
  return db().customConfigVersion.findMany({ where: { kind, key }, orderBy: { version: 'desc' }, take: 100 });
}
