/**
 * Photos of the supplier's bill on a goods receipt. Every plan with purchasing has them: they follow the rights to the
 * receipt, not the Documents module, and nothing else of that module opens with them. The files are kept in the same
 * place, so a plan that has Documents finds them there too.
 */
import { Router, type Request } from 'express';
import { evaluate } from '@godevsflow/shared/permissions';
import { config } from '../../config';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { idParam } from '../../lib/http';
import { branchScope } from '../../lib/list';
import { requirePermission } from '../../middleware/auth';
import { documentLink } from '../documents/documents.routes';
import { assertRoomForFile } from '../documents/room';
import { discard, newStorageKey, sha256, storage } from '../documents/storage';
import { fileFromRequest, rawUpload } from '../documents/upload';

export const receiptFilesRouter = Router();
const PICTURES = ['image/jpeg', 'image/png', 'image/webp'];
const KIND = 'purchase_receipt' as const;

async function receiptOf(req: Request) {
  const r = await db().purchaseReceipt.findFirst({ where: { id: idParam(req, 'id', 'Goods receipt'), ...branchScope(req) }, select: { id: true, number: true, branchId: true } });
  if (!r) throw notFound('Goods receipt');
  return r;
}
const may = (req: Request, permission: string) => evaluate(req.auth!, permission).allowed;
const canRemove = (req: Request, d: { createdBy: string | null }) => d.createdBy === req.auth!.userId || req.auth!.grants.includes('*') || may(req, 'documents.document.delete');

async function fileOf(req: Request) {
  const r = await receiptOf(req);
  const d = await db().storedDocument.findFirst({ where: { id: idParam(req, 'fileId', 'File'), entityType: KIND, entityId: r.id, deletedAt: null }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } });
  const v = d?.versions[0];
  // Other kinds of file belong to the Documents module and need its permission.
  if (!d || !v || (!PICTURES.includes(v.mime ?? '') && !may(req, 'documents.document.view'))) throw notFound('File');
  return { r, d, v };
}

receiptFilesRouter.get('/purchases/:id/files', requirePermission('purchasing.receipt.view'), async (req, res) => {
  const r = await receiptOf(req);
  const docs = await db().storedDocument.findMany({ where: { entityType: KIND, entityId: r.id, deletedAt: null }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const all = may(req, 'documents.document.view');
  res.json({
    items: docs.flatMap((d) => {
      const v = d.versions[0];
      if (!v || (!all && !PICTURES.includes(v.mime ?? ''))) return [];
      return [{ id: d.id, name: v.originalName ?? d.title, mime: v.mime, sizeBytes: v.sizeBytes, addedBy: v.uploadedByName, at: v.at, canRemove: canRemove(req, d) }];
    }),
    limits: { perReceipt: config.receiptPhotos.perReceipt, maxBytes: config.receiptPhotos.maxBytes },
  });
});

/** The picture is the request body, like every other upload. */
receiptFilesRouter.post('/purchases/:id/files', requirePermission('purchasing.receipt.create'), rawUpload, async (req, res) => {
  const { perReceipt, maxBytes, totalBytes } = config.receiptPhotos;
  const org = req.auth!.organizationId;
  const r = await receiptOf(req);
  const file = fileFromRequest(req);
  if (!PICTURES.includes(file.mime)) throw new AppError('VALIDATION_FAILED', 'Choose a picture: JPEG, PNG or WebP');
  if (file.data.length > maxBytes) throw new AppError('VALIDATION_FAILED', `A picture can be at most ${maxBytes / 1024 / 1024} MB`);
  const assertRoom = async () => {
    if ((await db().storedDocument.count({ where: { entityType: KIND, entityId: r.id, deletedAt: null } })) >= perReceipt) throw new AppError('LIMIT_REACHED', `A receipt can have ${perReceipt} pictures. Remove one to add another.`, { kind: 'receiptPhotos', limit: perReceipt });
    if (!may(req, 'documents.document.view') && !req.auth!.activeModules.includes('documents')) {
      // Removed pictures count too: the file is kept for the audit trail and still takes room.
      const used = await db().storedDocumentVersion.aggregate({ where: { document: { entityType: KIND } }, _sum: { sizeBytes: true } });
      if ((used._sum.sizeBytes ?? 0) + file.data.length > totalBytes) throw new AppError('LIMIT_REACHED', 'The room your plan has for bill pictures is full. The receipt itself is saved.', { kind: 'receiptPhotoStorage', limit: totalBytes });
    }
    await assertRoomForFile(file.data.length, req.auth!.userId);
  };
  await assertRoom();
  // Before the transaction: a slow bucket must not keep a database connection, and with it everybody else, waiting.
  const key = newStorageKey(org);
  await storage().put(key, file.data);
  try {
    const d = await inTransaction(async (tx) => {
      // One picture at a time for each organisation, so that several sent together cannot pass a limit.
      await rawQuery(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`receipt-photos:${org}`}, 0))::text`);
      await assertRoom();
      const doc = await tx.storedDocument.create({
        data: {
          title: file.name.replace(/\.[^.]+$/, ''), entityType: KIND, entityId: r.id, entityLabel: r.number, branchId: r.branchId, currentVersion: 1, createdBy: req.auth!.userId,
          versions: { create: [{ version: 1, storageKey: key, originalName: file.name, mime: file.mime, sizeBytes: file.data.length, sha256: sha256(file.data), uploadedBy: req.auth!.userId, uploadedByName: req.auth!.userName, at: new Date() }] },
        },
      });
      await audit(req, { action: 'purchase.photo_added', entity: 'purchaseReceipt', entityId: r.id, branchId: r.branchId, summary: `Picture ${file.name} added to ${r.number}` });
      return doc;
    });
    res.status(201).json({ id: d.id, name: file.name });
  } catch (e) {
    await discard(key);
    throw e;
  }
});

receiptFilesRouter.post('/purchases/:id/files/:fileId/link', requirePermission('purchasing.receipt.view'), async (req, res) => {
  const { d, v } = await fileOf(req);
  res.json(documentLink(req, d.id, v.version));
});

/** Takes the picture off the receipt. The file is kept, like every removed document. */
receiptFilesRouter.delete('/purchases/:id/files/:fileId', requirePermission('purchasing.receipt.create'), async (req, res) => {
  const { r, d, v } = await fileOf(req);
  if (!canRemove(req, d)) throw forbidden('Only the person who added this picture, or the owner, can remove it');
  await db().storedDocument.updateMany({ where: { id: d.id, deletedAt: null }, data: { deletedAt: new Date(), deletedBy: req.auth!.userId } });
  await audit(req, { action: 'purchase.photo_removed', entity: 'purchaseReceipt', entityId: r.id, branchId: r.branchId, summary: `Picture ${v.originalName ?? d.title} removed from ${r.number}` });
  res.status(204).end();
});
