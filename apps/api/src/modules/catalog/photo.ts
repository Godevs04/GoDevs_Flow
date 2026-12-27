/**
 * The photos of an item. The first one is on the item itself, where lists and bills read it; further ones are rows of their
 * own (product_images). The file sits in document storage; people get a signed link that needs no session, so lists can
 * show it as an ordinary image. The link names the item and the exact photo: a replaced or removed one stops working.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../../config';
import { db, inTransaction, Prisma, rawQuery, type DbClient } from '../../db/client';
import { audit } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { idParam, parse } from '../../lib/http';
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

interface Photo { key: string; mime: string | null; bytes: number | null; createdBy: string | null; createdAt?: Date }
/** All photos of an item, the first one first. */
async function photosOf(id: string): Promise<Photo[]> {
  const p = await db().product.findUnique({ where: { id }, select: { imageKey: true, imageMime: true, imageBytes: true, images: { orderBy: [{ position: 'asc' }, { id: 'asc' }], select: { key: true, mime: true, bytes: true, createdBy: true, createdAt: true } } } });
  return p ? [...(p.imageKey ? [{ key: p.imageKey, mime: p.imageMime, bytes: p.imageBytes, createdBy: null }] : []), ...p.images] : [];
}
/** For the apps: `id` names the photo as long as it exists, wherever it stands. */
export async function photoList(organizationId: string, id: string) {
  return (await photosOf(id)).map((x, i) => ({ id: mark(x.key), url: photoUrl({ organizationId, id, imageKey: x.key }), first: i === 0 }));
}
/** Writes the photos of an item in this order: the first on the item, the others beside it. Call with the item locked. */
async function arrange(tx: DbClient, id: string, photos: Photo[]) {
  const [first, ...rest] = photos;
  await tx.product.update({ where: { id }, data: { imageKey: first?.key ?? null, imageMime: first?.mime ?? null, imageBytes: first?.bytes ?? null } });
  await tx.productImage.deleteMany({ where: { productId: id } });
  if (rest.length) await tx.productImage.createMany({ data: rest.map((x, position) => ({ productId: id, key: x.key, mime: x.mime ?? 'image/jpeg', bytes: x.bytes ?? 0, position, createdBy: x.createdBy, ...(x.createdAt ? { createdAt: x.createdAt } : {}) })) });
}
export const MAX_PHOTOS = 8;

export const photoFilesRouter = Router();
photoFilesRouter.get('/images/:token', async (req, res) => {
  const t = readToken(String(req.params.token));
  if (!t) throw notFound('Photo');
  await runWithTenant({ organizationId: t.org }, async () => {
    const org = await db().organization.findUnique({ where: { id: t.org }, select: { status: true } });
    const photo = org?.status === 'active' ? (await photosOf(t.id)).find((x) => mark(x.key) === t.photo) : undefined;
    if (!photo) throw notFound('Photo');
    await downloadTurn(req, res);
    const file = await storage().open(photo.key);
    res.set({ 'Content-Type': photo.mime ?? 'application/octet-stream', 'Cache-Control': 'private, max-age=43200, immutable', 'Content-Security-Policy': "default-src 'none'; sandbox" });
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
    // The next photo, if there is one, takes its place.
    if (imageKey) await arrange(tx, id, (await photosOf(id)).slice(1));
    return imageKey;
  });
  if (old) {
    await discard(old);
    await audit(req, { action: 'product.photo_removed', entity: 'product', entityId: id, summary: `Photo of ${before.name} removed` });
  }
  res.status(204).end();
});

const named = async (id: string) => { const p = await db().product.findUnique({ where: { id }, select: { name: true } }); if (!p) throw notFound('Product'); return p.name; };

photoRouter.get('/products/:id/photos', requirePermission('catalog.product.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Product');
  await named(id);
  res.json({ items: await photoList(req.auth!.organizationId, id), max: MAX_PHOTOS });
});

/** Adds one more photo at the end. The picture is the request body; several are sent one after the other. */
photoRouter.post('/products/:id/photos', requirePermission('catalog.product.edit'), rawUpload, async (req, res) => {
  const file = fileFromRequest(req);
  if (!file.mime.startsWith('image/')) throw new AppError('VALIDATION_FAILED', 'Choose a picture: JPEG, PNG or WebP');
  const id = idParam(req, 'id', 'Product');
  const name = await named(id);
  const key = newStorageKey(req.auth!.organizationId);
  await storage().put(key, file.data);
  try {
    await inTransaction(async (tx) => {
      await photoToReplace(tx, id);
      const now = await photosOf(id);
      if (now.length >= MAX_PHOTOS) throw new AppError('LIMIT_REACHED', `An item can have ${MAX_PHOTOS} photos. Remove one first.`, { kind: 'photos', limit: MAX_PHOTOS });
      await assertRoomForFile(file.data.length, req.auth!.userId);
      await arrange(tx, id, [...now, { key, mime: file.mime, bytes: file.data.length, createdBy: req.auth!.userId }]);
    });
  } catch (e) {
    await discard(key);
    throw e;
  }
  await audit(req, { action: 'product.photo_changed', entity: 'product', entityId: id, summary: `Photo of ${name} added` });
  res.status(201).json({ items: await photoList(req.auth!.organizationId, id), max: MAX_PHOTOS });
});

/** The order of the photos; the first one is shown in lists. */
photoRouter.put('/products/:id/photos/order', requirePermission('catalog.product.edit'), async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(z.string().max(40)).min(1).max(MAX_PHOTOS) }), req.body);
  const id = idParam(req, 'id', 'Product');
  const name = await named(id);
  await inTransaction(async (tx) => {
    await photoToReplace(tx, id);
    const now = new Map((await photosOf(id)).map((x) => [mark(x.key), x]));
    if (new Set(ids).size !== now.size || ids.length !== now.size || ids.some((x) => !now.has(x))) throw new AppError('CONFLICT', 'The photos changed meanwhile. Reload and try again.');
    await arrange(tx, id, ids.map((x) => now.get(x)!));
  });
  await audit(req, { action: 'product.photo_changed', entity: 'product', entityId: id, summary: `Photos of ${name} put in another order` });
  res.json({ items: await photoList(req.auth!.organizationId, id), max: MAX_PHOTOS });
});

photoRouter.delete('/products/:id/photos/:photo', requirePermission('catalog.product.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Product');
  const name = await named(id);
  const gone = await inTransaction(async (tx) => {
    await photoToReplace(tx, id);
    const now = await photosOf(id);
    const x = now.find((p) => mark(p.key) === req.params.photo);
    if (!x) throw notFound('Photo');
    await arrange(tx, id, now.filter((p) => p !== x));
    return x.key;
  });
  await discard(gone);
  await audit(req, { action: 'product.photo_removed', entity: 'product', entityId: id, summary: `Photo of ${name} removed` });
  res.json({ items: await photoList(req.auth!.organizationId, id), max: MAX_PHOTOS });
});
