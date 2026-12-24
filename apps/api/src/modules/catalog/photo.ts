/**
 * The photo of an item. The file sits in document storage; people get a signed link that needs no session, so lists can
 * show it as an ordinary image. The link names the item and the exact photo: a replaced or removed one stops working.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { config } from '../../config';
import { db, inTransaction, Prisma, rawQuery, type DbClient } from '../../db/client';
import { audit } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { idParam } from '../../lib/http';
import { requireTenant, runWithTenant } from '../../lib/tenant-context';
import { UUID_RE } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { assertRoomForFile } from '../documents/room';
import { downloadTurn, sendStream } from '../documents/download';
import { discard, newStorageKey, storage } from '../documents/storage';
import { fileFromRequest, rawUpload } from '../documents/upload';

const signingKey = createHmac('sha256', config.jwtSecret).update('godevsflow:item-photo:v1').digest();
const sign = (body: string) => createHmac('sha256', signingKey).update(body).digest('base64url');
const mark = (key: string) => createHash('sha256').update(key).digest('base64url').slice(0, 12);
/** The same link for half a day, so phones and browsers can keep the picture; it works for 12 to 24 hours. */
const HALF_DAY = 12 * 3_600_000;

export function photoUrl(p: { organizationId: string; id: string; imageKey: string }) {
  const body = [p.organizationId, p.id, mark(p.imageKey), Math.floor(Date.now() / HALF_DAY) + 2].join('.');
  return `/api/v1/images/${body}.${sign(body)}`;
}

function readToken(token: string) {
  const at = token.lastIndexOf('.');
  const body = token.slice(0, at);
  const got = Buffer.from(token.slice(at + 1));
  const want = Buffer.from(sign(body));
  if (at < 1 || got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const [org, id, photo, until] = body.split('.') as [string, string, string, string];
  return UUID_RE.test(org) && UUID_RE.test(id) && Number(until) * HALF_DAY > Date.now() ? { org, id, photo } : null;
}

export const photoFilesRouter = Router();
photoFilesRouter.get('/images/:token', async (req, res) => {
  const t = readToken(String(req.params.token));
  if (!t) throw notFound('Photo');
  await runWithTenant({ organizationId: t.org }, async () => {
    const org = await db().organization.findUnique({ where: { id: t.org }, select: { status: true } });
    const p = org?.status === 'active' ? await db().product.findUnique({ where: { id: t.id }, select: { imageKey: true, imageMime: true } }) : null;
    if (!p?.imageKey || mark(p.imageKey) !== t.photo) throw notFound('Photo');
    await downloadTurn(req, res);
    const file = await storage().open(p.imageKey);
    res.set({ 'Content-Type': p.imageMime ?? 'application/octet-stream', 'Cache-Control': 'private, max-age=43200, immutable', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    await sendStream(res, file);
  });
});

export const photoRouter = Router();

/** The photo an item has now. The item is held until the transaction ends: of two changes at once, the second must see, and delete, the photo of the first. */
async function photoToReplace(tx: DbClient, id: string) {
  await rawQuery(Prisma.sql`SELECT id FROM products WHERE id = ${id}::uuid AND "organizationId" = ${requireTenant().organizationId}::uuid FOR UPDATE`);
  return tx.product.findUniqueOrThrow({ where: { id }, select: { imageKey: true, imageBytes: true } });
}

/** The picture is the request body. An earlier one is replaced and deleted. */
photoRouter.put('/products/:id/photo', requirePermission('catalog.product.edit'), rawUpload, async (req, res) => {
  const file = fileFromRequest(req);
  if (!file.mime.startsWith('image/')) throw new AppError('VALIDATION_FAILED', 'Choose a picture: JPEG, PNG or WebP');
  const id = idParam(req, 'id', 'Product');
  const before = await db().product.findUnique({ where: { id }, select: { imageKey: true, name: true } });
  if (!before) throw notFound('Product');
  const imageKey = newStorageKey(req.auth!.organizationId);
  await storage().put(imageKey, file.data);
  let old: string | null;
  try {
    old = await inTransaction(async (tx) => {
      const now = await photoToReplace(tx, id);
      await assertRoomForFile(file.data.length - (now.imageBytes ?? 0), req.auth!.userId);
      await tx.product.update({ where: { id }, data: { imageKey, imageMime: file.mime, imageBytes: file.data.length } });
      return now.imageKey;
    });
  } catch (e) {
    await discard(imageKey);
    throw e;
  }
  // The new photo is saved: that the old one could not be deleted is no reason to report a failure.
  if (old) await discard(old);
  await audit(req, { action: 'product.photo_changed', entity: 'product', entityId: id, summary: `Photo of ${before.name} ${before.imageKey ? 'replaced' : 'added'}` });
  res.json({ imageUrl: photoUrl({ organizationId: req.auth!.organizationId, id, imageKey }) });
});

photoRouter.delete('/products/:id/photo', requirePermission('catalog.product.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Product');
  const before = await db().product.findUnique({ where: { id }, select: { name: true } });
  if (!before) throw notFound('Product');
  const old = await inTransaction(async (tx) => {
    const { imageKey } = await photoToReplace(tx, id);
    if (imageKey) await tx.product.update({ where: { id }, data: { imageKey: null, imageMime: null, imageBytes: null } });
    return imageKey;
  });
  if (old) {
    await discard(old);
    await audit(req, { action: 'product.photo_removed', entity: 'product', entityId: id, summary: `Photo of ${before.name} removed` });
  }
  res.status(204).end();
});
