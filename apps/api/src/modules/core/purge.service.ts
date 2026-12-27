import type { Client } from 'pg';
import type { StorageAdapter } from '../documents/storage';

/**
 * Kept after a business is erased: TeamGoDevs' own tax invoices to it, its payments, any deployment contract, and the
 * deletion request itself. Everything else that carries the organisation's id is deleted.
 */
export const KEPT_TABLES = [
  'account_deletion_requests', 'saas_billing_accounts', 'saas_addons', 'saas_invoices', 'saas_invoice_lines', 'saas_payments', 'saas_online_orders', 'saas_payment_refunds', 'marketplace_orders',
  'dedicated_deployments', 'platform_audit_logs',
];

export interface DueClosure { reference: string; organizationId: string; name: string; dueAt: Date; due: boolean }

export async function listClosures(c: Client): Promise<DueClosure[]> {
  const { rows } = await c.query<DueClosure>(`
    SELECT r.reference, r."organizationId", o.name, r."dueAt", r."dueAt" <= now() AS due
    FROM account_deletion_requests r JOIN organizations o ON o.id = r."organizationId"
    WHERE r.kind = 'organization' AND r.status = 'scheduled' ORDER BY r."dueAt"`);
  return rows;
}

/**
 * Erases a business whose grace period is over. `c` must be the schema owner: audit logs and ledgers are append-only
 * for the application role. Files go first, so a run that stops half way can simply be repeated.
 */
export async function purgeOrganization(c: Client, reference: string, files: StorageAdapter): Promise<{ rows: number; files: number }> {
  const req = (await c.query<{ organizationId: string; due: boolean; status: string }>(
    `SELECT "organizationId", "dueAt" <= now() AS due, status FROM account_deletion_requests WHERE reference = $1 AND kind = 'organization'`, [reference])).rows[0];
  if (!req) throw new Error(`No business closure ${reference}`);
  if (req.status !== 'scheduled') throw new Error(`${reference} is ${req.status}`);
  if (!req.due) throw new Error(`${reference} is still in its grace period`);
  const org = req.organizationId;

  // Locks the request for the whole run: a cancellation waits, and then finds nothing left to cancel.
  await c.query('BEGIN');
  try {
    const lock = await c.query(`SELECT 1 FROM account_deletion_requests WHERE reference = $1 AND status = 'scheduled' FOR UPDATE`, [reference]);
    if (lock.rowCount !== 1) throw new Error(`${reference} is no longer scheduled`);
    const keys = (await c.query<{ k: string }>(`
      SELECT "storageKey" AS k FROM stored_document_versions WHERE "organizationId" = $1
      UNION ALL SELECT "storageKey" FROM support_files WHERE "organizationId" = $1
      UNION ALL SELECT "imageKey" FROM products WHERE "organizationId" = $1 AND "imageKey" IS NOT NULL
      UNION ALL SELECT key FROM product_images WHERE "organizationId" = $1
      UNION SELECT "fileStorageKey" FROM job_runs WHERE "organizationId" = $1 AND "fileStorageKey" IS NOT NULL`, [org])).rows;
    for (const { k } of keys) await files.remove(k);

    const tables = (await c.query<{ t: string }>(`
      SELECT c.table_name AS t FROM information_schema.columns c
      JOIN information_schema.tables b ON b.table_schema = c.table_schema AND b.table_name = c.table_name AND b.table_type = 'BASE TABLE'
      WHERE c.table_schema = 'public' AND c.column_name = 'organizationId' AND c.table_name <> ALL($1) ORDER BY 1`, [KEPT_TABLES])).rows.map((r) => r.t);
    // One statement for every table: foreign keys are checked when it ends, so neither the order nor tables that refer
    // to each other (a room and its current stay) matter.
    const rows = Number((await c.query<{ n: string }>(
      `WITH ${tables.map((t, n) => `d${n} AS (DELETE FROM public."${t}" WHERE "organizationId" = $1 RETURNING 1)`).join(', ')}
       SELECT ${tables.map((_, n) => `(SELECT count(*) FROM d${n})`).join(' + ')} AS n`, [org])).rows[0]!.n);
    await c.query(`
      UPDATE organizations SET name = 'Closed business', slug = 'closed-' || id, "legalName" = NULL, gstin = NULL, pan = NULL, phone = NULL, email = NULL,
        address = NULL, "logoUrl" = NULL, "ownerUserId" = NULL, status = 'suspended', "suspendedReason" = 'Closed by its owner', "updatedAt" = now()
      WHERE id = $1`, [org]);
    await c.query(`UPDATE account_deletion_requests SET status = 'completed', "completedAt" = now(), "updatedAt" = now() WHERE reference = $1`, [reference]);
    await c.query('COMMIT');
    return { rows, files: keys.length };
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  }
}
