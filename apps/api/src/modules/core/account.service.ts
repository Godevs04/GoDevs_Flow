import { randomBytes } from 'node:crypto';
import { db, inTransaction } from '../../db/client';
import { hashPassword } from '../../lib/auth-tokens';
import { AppError } from '../../lib/errors';

/** Days an owner has to change their mind before a closed business is erased. */
export const CLOSURE_DAYS = 30;
export const DELETED_NAME = 'Deleted user';

const newReference = () => `DEL-${randomBytes(5).toString('hex').toUpperCase()}`;

/**
 * Erases one person's login. The row itself stays, stripped of everything personal, because invoices, journals and
 * stock movements point at its id and those records belong to the business. Runs in the caller's tenant.
 */
export async function eraseUser(userId: string) {
  const passwordHash = await hashPassword(randomBytes(32).toString('hex'));
  return inTransaction(async (tx) => {
    // Conditional on still being active: a second request finds nothing to do.
    const r = await tx.user.updateMany({
      where: { id: userId, status: 'active' },
      data: { name: DELETED_NAME, email: `deleted-${userId}@deleted.invalid`, phone: null, passwordHash, status: 'disabled', allBranches: false, failedLoginCount: 0, lockedUntil: null, lastLoginAt: null, emailVerifiedAt: null },
    });
    if (r.count !== 1) throw new AppError('INVALID_STATE', 'This account has already been deleted');
    await tx.userRole.deleteMany({ where: { userId } });
    await tx.userBranch.deleteMany({ where: { userId } });
    await tx.userDashboard.deleteMany({ where: { userId } });
    await tx.notification.deleteMany({ where: { userId } });
    await tx.accountToken.deleteMany({ where: { userId } });
    await tx.employee.updateMany({ where: { userId }, data: { userId: null } });
    await tx.doctor.updateMany({ where: { userId }, data: { userId: null } });
    // What they asked support stays with the business; planned calls end and their number goes.
    await tx.supportCall.updateMany({ where: { userId, status: { in: ['requested', 'confirmed'] } }, data: { status: 'cancelled', cancelledBy: 'system' } });
    await tx.supportCall.updateMany({ where: { userId }, data: { phone: null } });
    // Sessions hold the IP address and device; removing them also signs the person out everywhere.
    await tx.session.deleteMany({ where: { subjectType: 'user', subjectId: userId } });
    const now = new Date();
    return tx.accountDeletionRequest.create({ data: { reference: newReference(), kind: 'user', userId, status: 'completed', dueAt: now, completedAt: now } });
  });
}

export const openClosure = () => db().accountDeletionRequest.findFirst({ where: { kind: 'organization', status: 'scheduled' } });

/** Schedules the business for erasure; asking again returns the request already made. */
export async function scheduleClosure(organizationId: string, userId: string) {
  return inTransaction(async (tx) => {
    // Locks the organisation row, so two requests at once cannot both schedule a closure.
    await tx.organization.update({ where: { id: organizationId }, data: { updatedAt: new Date() } });
    const open = await openClosure();
    if (open) return { request: open, created: false };
    const dueAt = new Date(Date.now() + CLOSURE_DAYS * 86_400_000);
    return { request: await tx.accountDeletionRequest.create({ data: { reference: newReference(), kind: 'organization', userId, status: 'scheduled', dueAt } }), created: true };
  });
}

export async function cancelClosure() {
  const r = await db().accountDeletionRequest.updateMany({ where: { kind: 'organization', status: 'scheduled', dueAt: { gt: new Date() } }, data: { status: 'cancelled' } });
  if (!r.count) throw new AppError('INVALID_STATE', 'There is no closure to cancel');
}
