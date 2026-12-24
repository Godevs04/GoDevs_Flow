import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { db } from '../../db/client';
import { audit } from '../../lib/audit';
import { clearRefreshCookie, verifyPassword } from '../../lib/auth-tokens';
import { AppError, forbidden } from '../../lib/errors';
import { parse } from '../../lib/http';
import { authLimiter, isMobileClient } from '../../middleware/security';
import { closureCancelledMail, closureScheduledMail, type SystemMail } from '../platform/mail-templates';
import { sendSystemMail } from '../platform/system-mail';
import { cancelClosure, CLOSURE_DAYS, DELETED_NAME, eraseUser, openClosure, scheduleClosure } from './account.service';

/** The signed-in person's own account. No permission is needed: everyone may delete their own login. */
export const accountRouter = Router();

const isOwner = async (req: Request) =>
  (await db().organization.findUnique({ where: { id: req.auth!.organizationId }, select: { ownerUserId: true } }))?.ownerUserId === req.auth!.userId;

async function confirmPassword(req: Request, password: string) {
  const u = await db().user.findUnique({ where: { id: req.auth!.userId }, select: { passwordHash: true } });
  // Not 401: that would make clients refresh the session and try again.
  if (!u || !(await verifyPassword(u.passwordHash, password))) throw new AppError('VALIDATION_FAILED', 'The password is incorrect', { fields: { password: 'Incorrect password' } });
}

const closureOut = (r: { reference: string; dueAt: Date; createdAt: Date } | null) => (r ? { reference: r.reference, requestedAt: r.createdAt, dueAt: r.dueAt } : null);

accountRouter.get('/account/deletion', async (req, res) => {
  res.json({ isOwner: await isOwner(req), organizationName: req.auth!.organizationName, closureDays: CLOSURE_DAYS, closure: closureOut(await openClosure()) });
});

/** Only at an address they have confirmed. The app shows the same. */
async function tellOwner(req: Request, mail: SystemMail) {
  const u = await db().user.findUnique({ where: { id: req.auth!.userId }, select: { email: true, emailVerifiedAt: true } });
  if (u?.emailVerifiedAt) sendSystemMail(u.email, { ...mail, userId: req.auth!.userId });
}

const password = z.string().min(1, 'Enter your password').max(128);

accountRouter.post('/account/deletion', authLimiter, async (req: Request, res: Response) => {
  const input = parse(z.object({ password, confirm: z.literal('DELETE', 'Type DELETE to confirm') }), req.body);
  if (await isOwner(req)) throw new AppError('INVALID_STATE', 'You own this business. To delete your account, close the business.');
  await confirmPassword(req, input.password);
  const r = await eraseUser(req.auth!.userId);
  // The entry must not bring the erased name back.
  req.auth = { ...req.auth!, userName: DELETED_NAME, email: '' };
  await audit(req, { action: 'user.account_deleted', entity: 'user', entityId: req.auth.userId, summary: `Deleted their own account (${r.reference})` });
  if (!isMobileClient(req)) clearRefreshCookie(res, 'tenant');
  res.json({ reference: r.reference, status: r.status, completedAt: r.completedAt });
});

accountRouter.post('/account/business-closure', authLimiter, async (req, res) => {
  const input = parse(z.object({ password, businessName: z.string().trim().min(1, 'Type the business name') }), req.body);
  if (!(await isOwner(req))) throw forbidden('Only the owner can close the business');
  if (input.businessName !== req.auth!.organizationName.trim()) throw new AppError('VALIDATION_FAILED', 'The business name does not match', { fields: { businessName: 'Type it exactly as shown' } });
  await confirmPassword(req, input.password);
  const { request, created } = await scheduleClosure(req.auth!.organizationId, req.auth!.userId);
  if (created) await audit(req, { action: 'organization.closure_scheduled', entity: 'organization', entityId: req.auth!.organizationId, summary: `Business closure ${request.reference} requested; data is erased after ${request.dueAt.toISOString().slice(0, 10)}` });
  if (created) await tellOwner(req, closureScheduledMail(req.auth!.organizationId, request.reference, request.dueAt));
  res.status(created ? 201 : 200).json(closureOut(request));
});

accountRouter.post('/account/business-closure/cancel', async (req, res) => {
  if (!(await isOwner(req))) throw forbidden('Only the owner can do this');
  await cancelClosure();
  await audit(req, { action: 'organization.closure_cancelled', entity: 'organization', entityId: req.auth!.organizationId, summary: 'Business closure cancelled' });
  await tellOwner(req, closureCancelledMail(req.auth!.organizationId));
  res.status(204).end();
});
