import { db } from '../../db/client';
import { withoutTenant } from '../../lib/tenant-context';
import { getBillingSettings } from './billing.service';
import { closureReadyMail } from './mail-templates';
import { mailConfigured, sendSystemMail } from './system-mail';

/**
 * Tells TeamGoDevs about closed businesses whose 30 days are over. Erasing needs the owner of the database and a person who
 * confirms it (`accounts:purge`), so it cannot happen here; what the privacy notice promises must not be forgotten either.
 * Told once for each. Safe to run at any time.
 */
export async function remindClosures(now = new Date()) {
  const { email } = await getBillingSettings();
  if (!email || !mailConfigured()) return { due: 0 };
  const due = await withoutTenant('closed businesses: ready to be erased', () =>
    db().accountDeletionRequest.findMany({ where: { kind: 'organization', status: 'scheduled', dueAt: { lte: now } }, select: { reference: true, organizationId: true, dueAt: true }, orderBy: { dueAt: 'asc' }, take: 100 }));
  for (const r of due) sendSystemMail(email, { ...closureReadyMail(r.reference, r.dueAt), organizationId: r.organizationId });
  return { due: due.length };
}
