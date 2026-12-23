import { db, Prisma, rawQuery } from '../../db/client';
import { loadEntitlements, noteSignal } from '../../lib/entitlements';
import { AppError } from '../../lib/errors';
import { requireTenant } from '../../lib/tenant-context';

const MB = 1024 * 1024;
/** Files of the business in bytes. Removed ones count too: they are kept for the audit trail and still take room. */
export async function storedBytes() {
  return Number((await db().storedDocumentVersion.aggregate({ _sum: { sizeBytes: true } }))._sum.sizeBytes ?? 0);
}

/** Refuses a file that does not fit. Call it in the transaction that adds the file: the lock makes files sent together wait. */
export async function assertRoomForFile(bytes: number, userId?: string) {
  const limit = (await loadEntitlements()).limits['storage.files_mb'];
  if (limit == null) return;
  await rawQuery(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`files:${requireTenant().organizationId}`}, 0))::text`);
  if ((await storedBytes()) + bytes <= limit * MB) return;
  noteSignal(userId, 'storage.files_mb', 'limit');
  throw new AppError('LIMIT_REACHED', 'Your file storage is full. Nothing you have stored is affected, but this file was not added.', { kind: 'storage', limit, feature: 'storage.files_mb' });
}
