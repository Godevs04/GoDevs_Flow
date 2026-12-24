import { db } from '../../db/client';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { trialEndedMail, trialEndingMail, type SystemMail } from './mail-templates';
import { mailConfigured, sendSystemMail } from './system-mail';

/** To the business's billing address, or else its owner. Sent once the transaction has committed. Runs as the tenant. */
export async function mailBusiness(organizationId: string, mail: SystemMail) {
  if (!mailConfigured()) return false;
  const org = await db().organization.findUnique({ where: { id: organizationId }, select: { email: true, ownerUserId: true } });
  const to = org?.email ?? (org?.ownerUserId ? (await db().user.findFirst({ where: { id: org.ownerUserId, status: 'active' }, select: { email: true } }))?.email : null);
  return to ? sendSystemMail(to, { ...mail, organizationId }) : false;
}

const DAY = 86_400_000;

/**
 * Three days and one day before a trial ends, and when it has ended. Safe to run at any time and as often as you like:
 * each of the three is told once. Only to owners who confirmed their address, so that nobody who was registered by a
 * stranger is written to again and again.
 */
export async function remindTrials(now = new Date()) {
  const out = { reminders: 0 };
  if (!mailConfigured()) return out;
  const at = (days: number) => new Date(now.getTime() + days * DAY);
  const trials = await withoutTenant('trial reminders: trials that end soon', () =>
    db().subscription.findMany({
      where: { status: 'trialing', trialEndsAt: { gt: at(-2), lte: at(3) }, organization: { status: 'active' } },
      select: { id: true, organizationId: true, trialEndsAt: true, currentPeriodStart: true, organization: { select: { ownerUserId: true } } }, orderBy: { trialEndsAt: 'asc' }, take: 500,
    }));
  for (const t of trials) {
    const ends = t.trialEndsAt!;
    const left = ends.getTime() - now.getTime();
    // Nobody needs a reminder on the day they start.
    if (left > 0 && now.getTime() - t.currentPeriodStart.getTime() < DAY) continue;
    await runWithTenant({ organizationId: t.organizationId }, async () => {
      const owner = t.organization.ownerUserId && (await db().user.findFirst({ where: { id: t.organization.ownerUserId, status: 'active', emailVerifiedAt: { not: null } }, select: { id: true, email: true } }));
      if (!owner) return;
      // A trial that was extended is a new date, and is told again.
      const key = `${t.id}:${ends.toISOString().slice(0, 10)}`;
      const mail = left <= 0 ? trialEndedMail(key) : trialEndingMail(key, left <= DAY ? 1 : 3, ends);
      if (sendSystemMail(owner.email, { ...mail, organizationId: t.organizationId, userId: owner.id })) out.reminders++;
    });
  }
  return out;
}
